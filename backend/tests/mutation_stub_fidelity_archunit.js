/**
 * Spec 75 4.6 (T21): real-wire fidelity for bytecode-backed ArchUnit stubs.
 * Proves rules use compiled class bytes (not source text), reflection works for
 * golden annotation conditions, malformed bytes fail closed, concurrent
 * evaluations stay isolated, and repeated runs are deterministic.
 */
const assert = require('assert');
const { JvmExecutionService } = require('../dist/services/sandbox/JvmExecutionService');
const CASE1_FILES = [
  {
    path: 'src/test/java/com/stubs/bytecode/BytecodeEvidenceTest.java',
    content: `package com.stubs.bytecode;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import org.junit.jupiter.api.Test;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static org.junit.jupiter.api.Assertions.assertTrue;
public class BytecodeEvidenceTest {
    private boolean callViolates(JavaClasses classes, String pkg) {
        try {
            noClasses().that().resideInAPackage(pkg)
                .should().callMethod(System.class, "currentTimeMillis").check(classes);
            return false;
        } catch (AssertionError expected) {
            return expected.getMessage().contains("LeakyController");
        }
    }
    private boolean dateViolates(JavaClasses classes, String pkg) {
        try {
            noClasses().that().resideInAPackage(pkg)
                .should().dependOnClassesThat().haveFullyQualifiedName("java.util.Date").check(classes);
            return false;
        } catch (AssertionError expected) {
            return expected.getMessage().contains("LeakyController");
        }
    }
    @Test
    public void detectsBodyOnlyBytecodeEvidenceAndIgnoresSourceText() {
        JavaClasses classes = new ClassFileImporter().importPackages("com.stubs.bytecode");
        assertTrue(classes.asCollection().size() >= 3, "expected test and fixture classes");
        assertTrue(callViolates(classes, "..leaky.."), "body-only System.currentTimeMillis() must violate");
        assertTrue(dateViolates(classes, "..leaky.."), "body-only new Date() dependency must violate");
        assertTrue(!callViolates(classes, "..safe.."), "comment/string mentions must not violate");
        assertTrue(!dateViolates(classes, "..safe.."), "string Date token must not create dependency");
        for (int i = 0; i < 2; i++) {
            assertTrue(callViolates(classes, "..leaky.."), "repeated check must stay deterministic");
            assertTrue(dateViolates(classes, "..leaky.."), "repeated dependency check must stay deterministic");
        }
    }
}`
  },
  {
    path: 'src/main/java/com/stubs/bytecode/leaky/LeakyController.java',
    content: `package com.stubs.bytecode.leaky;
public class LeakyController {
    public long now() {
        return System.currentTimeMillis();
    }
    public Object legacy() {
        return new java.util.Date();
    }
}`
  },
  {
    path: 'src/main/java/com/stubs/bytecode/safe/CommentOnlyController.java',
    content: `package com.stubs.bytecode.safe;
// Mention only: System.currentTimeMillis(); new java.util.Date(); import java.util.Date;
public class CommentOnlyController {
    private static final String DOC = "System.currentTimeMillis(); new java.util.Date(); java.util.Date";
    public String describe() {
        return DOC;
    }
}`
  }
];
const CASE2_FILES = [
  {
    path: 'src/test/java/com/stubs/tx/TransactionalGoldenCompatibilityTest.java',
    content: `package com.stubs.tx;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.domain.JavaMethod;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;
import java.io.IOException;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.annotation.Transactional;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.methods;
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
public class TransactionalGoldenCompatibilityTest {
    public static ArchCondition<JavaMethod> declareExplicitRollbackForAttribute() {
        return new ArchCondition<>("declare explicit rollbackFor") {
            @Override
            public void check(JavaMethod method, ConditionEvents events) {
                method.tryGetAnnotationOfType(Transactional.class).ifPresent(tx -> {
                    Class<? extends Throwable>[] rollbackForClasses = tx.rollbackFor();
                    String[] rollbackForNames = tx.rollbackForClassName();
                    if (rollbackForClasses.length == 0 && rollbackForNames.length == 0) {
                        events.add(SimpleConditionEvent.violated(method, "missing rollbackFor"));
                        return;
                    }
                    for (Class<?> thrown : method.getReflectedMethod().getExceptionTypes()) {
                        boolean covered = false;
                        for (Class<? extends Throwable> rollbackType : rollbackForClasses) {
                            if (rollbackType.isAssignableFrom(thrown)) covered = true;
                        }
                        for (String rollbackName : rollbackForNames) {
                            if (rollbackName.equals(thrown.getName())) covered = true;
                        }
                        if (!covered) {
                            events.add(SimpleConditionEvent.violated(method, "uncovered " + thrown.getName()));
                        }
                    }
                });
            }
        };
    }
    public static ArchCondition<JavaMethod> declareClassLevelRollbackForAttribute() {
        return new ArchCondition<>("class-level rollbackFor") {
            @Override
            public void check(JavaMethod method, ConditionEvents events) {
                method.getOwner().tryGetAnnotationOfType(Transactional.class).ifPresent(tx -> {
                    if (tx.rollbackFor().length == 0 && tx.rollbackForClassName().length == 0) {
                        events.add(SimpleConditionEvent.violated(method, "class lacks rollbackFor"));
                    }
                });
            }
        };
    }
    @Test
    public void goodPackageSatisfiesGoldenTransactionalRules() throws Exception {
        JavaClasses classes = new ClassFileImporter().importPackages("com.stubs.tx.good");
        assertThat(classes.asCollection()).isNotEmpty();
        methods().that().areAnnotatedWith(Transactional.class)
            .or().areAnnotatedWith(jakarta.transaction.Transactional.class)
            .should().bePublic().check(classes);
        methods().that().areAnnotatedWith(Transactional.class)
            .should(declareExplicitRollbackForAttribute()).check(classes);
        methods().that().areAnnotatedWith(Transactional.class)
            .should(declareClassLevelRollbackForAttribute()).check(classes);
        JavaClass owner = classes.get("com.stubs.tx.good.GoodLedger");
        JavaMethod post = owner.getMethods().stream()
            .filter(m -> m.getName().equals("post")).findFirst().orElseThrow();
        assertTrue(post.tryGetAnnotationOfType(Transactional.class).isPresent());
        assertEquals(1, post.tryGetAnnotationOfType(Transactional.class).get().rollbackFor().length);
        Class<?>[] declared = post.getReflectedMethod().getExceptionTypes();
        assertTrue(declared.length == 1 && declared[0] == IOException.class);
        assertTrue(owner.tryGetAnnotationOfType(Transactional.class).isPresent());
    }
    @Test
    public void badPackageTriggersAllThreeGoldenViolations() {
        JavaClasses bad = new ClassFileImporter().importPackages("com.stubs.tx.bad");
        boolean visibility = false;
        try {
            methods().that().areAnnotatedWith(Transactional.class).should().bePublic().check(bad);
        } catch (AssertionError expected) { visibility = true; }
        assertTrue(visibility, "private @Transactional method must violate bePublic");
        boolean explicit = false;
        try {
            methods().that().areAnnotatedWith(Transactional.class)
                .should(declareExplicitRollbackForAttribute()).check(bad);
        } catch (AssertionError expected) { explicit = true; }
        assertTrue(explicit, "missing rollbackFor must violate method condition");
        boolean classLevel = false;
        try {
            methods().that().areAnnotatedWith(Transactional.class)
                .should(declareClassLevelRollbackForAttribute()).check(bad);
        } catch (AssertionError expected) { classLevel = true; }
        assertTrue(classLevel, "class-level @Transactional without rollbackFor must violate");
    }
}`
  },
  {
    path: 'src/main/java/com/stubs/tx/good/GoodLedger.java',
    content: `package com.stubs.tx.good;
import java.io.IOException;
import org.springframework.transaction.annotation.Transactional;
@Transactional(rollbackFor = Exception.class)
public class GoodLedger {
    @Transactional(rollbackFor = Exception.class)
    public void post() throws IOException {
    }
    @Transactional(readOnly = true, rollbackFor = Exception.class)
    public String read() {
        return "ok";
    }
}`
  },
  {
    path: 'src/main/java/com/stubs/tx/bad/BadLedger.java',
    content: `package com.stubs.tx.bad;
import java.io.IOException;
import org.springframework.transaction.annotation.Transactional;
@Transactional
public class BadLedger {
    @Transactional(rollbackFor = Exception.class)
    private void hidden() {
    }
    @Transactional(rollbackFor = Exception.class)
    public void post() throws IOException {
    }
    @Transactional
    public void missingRollback() {
    }
}`
  }
];
const CASE3_FILES = [{
  path: 'src/test/java/com/stubs/malformed/MalformedBytecodeTest.java',
  content: `package com.stubs.malformed;
import com.tngtech.archunit.core.importer.ClassFileAnalysisException;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.assertTrue;
public class MalformedBytecodeTest {
    private static final String PREFIX = "CLASS_FILE_ANALYSIS_ERROR: ";
    @Test
    public void malformedBytesFailClosedAndNeverRegisterSilently() {
        boolean shortRejected = false;
        try {
            ClassFileImporter.registerClassBytes("com.stubs.malformed.Broken", new byte[]{1, 2, 3, 4});
        } catch (ClassFileAnalysisException e) {
            shortRejected = e.getMessage() != null && e.getMessage().startsWith(PREFIX);
        }
        assertTrue(shortRejected, "short bytes must raise explicit analysis error");
        byte[] truncated = new byte[]{(byte) 0xCA, (byte) 0xFE, (byte) 0xBA, (byte) 0xBE, 0, 0, 0, 65, 0, 1};
        boolean truncatedRejected = false;
        try {
            ClassFileImporter.registerClassBytes("com.stubs.malformed.Truncated", truncated);
        } catch (ClassFileAnalysisException e) {
            truncatedRejected = e.getMessage() != null && e.getMessage().startsWith(PREFIX);
        }
        assertTrue(truncatedRejected, "truncated class file must raise explicit analysis error");
        assertTrue(new ClassFileImporter().importPackages("com.stubs.malformed.none").asCollection().isEmpty());
    }
}`
}];
const CASE5_FILES = [
  {
    path: 'src/test/java/com/stubs/determinism/DeterministicRuleTest.java',
    content: `package com.stubs.determinism;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import org.junit.jupiter.api.Test;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static org.junit.jupiter.api.Assertions.assertTrue;
public class DeterministicRuleTest {
    private String violation(JavaClasses classes) {
        try {
            noClasses().that().resideInAPackage("..service..")
                .should().callMethod(System.class, "currentTimeMillis").check(classes);
            return "";
        } catch (AssertionError expected) {
            return expected.getMessage();
        }
    }
    @Test
    public void repeatedImportsProduceIdenticalViolationEvidence() {
        JavaClasses first = new ClassFileImporter().importPackages("com.stubs.determinism");
        JavaClasses second = new ClassFileImporter().importPackages("com.stubs.determinism");
        String message = violation(first);
        assertTrue(message.contains("DetService"), "expected DetService violation: " + message);
        assertTrue(message.equals(violation(first)), "same instance must be deterministic");
        assertTrue(message.equals(violation(second)), "fresh import must be deterministic");
    }
}`
  },
  {
    path: 'src/main/java/com/stubs/determinism/service/DetService.java',
    content: `package com.stubs.determinism.service;
public class DetService {
    public long now() {
        return System.currentTimeMillis();
    }
}`
  }
];
function buildIsolationFiles(pkg, ownClass) {
  const foreign = ownClass === 'isoa' ? 'isob' : 'isoa';
  return [
    {
      path: `src/main/java/com/stubs/${ownClass}/IsolatedMarker.java`,
      content: `package com.stubs.${ownClass};
public class IsolatedMarker { public String id() { return "${ownClass}"; } }`
    },
    {
      path: `src/test/java/com/stubs/${ownClass}/IsolationProbeTest.java`,
      content: `package com.stubs.${ownClass};
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import org.junit.jupiter.api.Test;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import static org.junit.jupiter.api.Assertions.assertTrue;
public class IsolationProbeTest {
    @Test
    public void registryIsIsolatedAndInheritedByVirtualThreads() throws Exception {
        JavaClasses own = new ClassFileImporter().importPackages("${pkg}");
        assertTrue(own.get("${pkg}.IsolatedMarker") != null);
        JavaClasses foreign = new ClassFileImporter().importPackages("com.stubs.${foreign}");
        assertTrue(foreign.asCollection().isEmpty(), "foreign package must be absent");
        ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor();
        try {
            Future<Boolean> inherited = pool.submit(() ->
                new ClassFileImporter().importPackages("${pkg}").get("${pkg}.IsolatedMarker") != null
                    && new ClassFileImporter().importPackages("com.stubs.${foreign}").asCollection().isEmpty());
            assertTrue(inherited.get(), "virtual thread must inherit isolated registry");
        } finally {
            pool.shutdownNow();
        }
    }
}`
    }
  ];
}
async function runArchUnitBytecodeFidelitySuite(harness) {
  console.log('  --- Bytecode ArchUnit classifier fidelity (Spec 75 4.6) ---');
  await harness('ArchUnit bytecode evidence ignores source text and detects body-only calls', CASE1_FILES);
  await harness('ArchUnit reflection annotations match golden transactional conditions', CASE2_FILES);
  await harness('ArchUnit malformed class bytes fail closed with explicit analysis error', CASE3_FILES);
  const payloadA = { files: buildIsolationFiles('com.stubs.isoa', 'isoa'), timeoutMs: 20000 };
  const payloadB = { files: buildIsolationFiles('com.stubs.isob', 'isob'), timeoutMs: 20000 };
  const [resultA, resultB] = await Promise.all([
    JvmExecutionService.execute(payloadA),
    JvmExecutionService.execute(payloadB)
  ]);
  for (const result of [resultA, resultB]) {
    assert.strictEqual(result.isCompilable, true,
      `Isolation suite must compile: ${result.error || JSON.stringify(result.syntaxErrors)}`);
    assert.strictEqual(result.failedCount, 0, `Isolation failures: ${JSON.stringify(result.testResults)}`);
    assert(result.passedCount >= 1, `Isolation passedCount=${result.passedCount}`);
  }
  console.log(`  ? ArchUnit concurrent evaluations isolate and inherit registry (${resultA.passedCount + resultB.passedCount} passed)`);
  const first = await JvmExecutionService.execute({ files: CASE5_FILES, timeoutMs: 20000 });
  const second = await JvmExecutionService.execute({ files: CASE5_FILES, timeoutMs: 20000 });
  assert.strictEqual(first.isCompilable, true, `Determinism payload compile: ${first.error}`);
  assert.strictEqual(second.isCompilable, true, `Determinism payload compile: ${second.error}`);
  assert.strictEqual(first.failedCount, 0, `Determinism failures: ${JSON.stringify(first.testResults)}`);
  assert.strictEqual(second.failedCount, 0, `Determinism failures: ${JSON.stringify(second.testResults)}`);
  assert.strictEqual(first.passedCount, second.passedCount);
  assert.deepStrictEqual(first.testResults.map((t) => [t.testName, t.status]),
    second.testResults.map((t) => [t.testName, t.status]));
  console.log(`  ? ArchUnit repeated bytecode evaluation is deterministic (${first.passedCount} passed)`);
}
module.exports = { runArchUnitBytecodeFidelitySuite };
