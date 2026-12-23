/**
 * Spec 75 4.6 (T22): advanced ArchUnit rule fidelity from compiled bytecode.
 * Proves lambda-only calls, field injection, annotation/record rules, and
 * synthetic/bridge filtering work through the real sandbox pipeline.
 */
const CASE1_FILES = [
  {
    path: 'src/test/java/com/stubs/adv/behavior/AdvancedBytecodeEvidenceTest.java',
    content: `package com.stubs.adv.behavior;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.domain.JavaMethodCall;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;
import org.junit.jupiter.api.Test;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
public class AdvancedBytecodeEvidenceTest {
    private String lambdaViolation(JavaClasses classes) {
        try {
            noClasses().that().resideInAPackage("com.stubs.adv.behavior")
                .should().callMethod(OrderRepository.class, "save").check(classes);
            return "";
        } catch (AssertionError expected) {
            return expected.getMessage();
        }
    }
    private String diagnostics(JavaClasses classes) {
        StringBuilder sb = new StringBuilder();
        for (JavaClass c : classes) {
            sb.append(c.getName()).append("{");
            for (JavaMethodCall call : c.getMethodCallsFromSelf()) {
                sb.append(call.describe()).append(";");
            }
            sb.append("} ");
        }
        return sb.toString();
    }
    private String clockViolation(JavaClasses classes) {
        ArchCondition<JavaClass> noInstantNow = new ArchCondition<JavaClass>("not call Instant.now()") {
            @Override
            public void check(JavaClass item, ConditionEvents events) {
                for (JavaMethodCall call : item.getMethodCallsFromSelf()) {
                    if ("java.time.Instant".equals(call.getTargetOwnerName())
                        && "now".equals(call.getName())
                        && "()Ljava/time/Instant;".equals(call.getDescriptor())) {
                        events.add(SimpleConditionEvent.violated(item, call.describe()));
                    }
                }
            }
        };
        try {
            noClasses().that().resideInAPackage("com.stubs.adv.behavior")
                .should(noInstantNow).check(classes);
            return "";
        } catch (AssertionError expected) {
            return expected.getMessage();
        }
    }
    @Test
    public void lambdaOnlyCallAndZeroArgClockCallCarryMethodAndLineEvidence() {
        JavaClasses classes = new ClassFileImporter().importPackages("com.stubs.adv.behavior");
        String lambdaMessage = lambdaViolation(classes);
        if (!lambdaMessage.contains("OrderRepository.save()V")) {
            throw new AssertionError("LAMBDA_DIAG msg=[" + lambdaMessage + "] all=" + diagnostics(classes));
        }
        if (!lambdaMessage.contains("(line ") || lambdaMessage.contains("(line 0)")) {
            throw new AssertionError("LAMBDA_LINE_DIAG msg=[" + lambdaMessage + "]");
        }
        assertEquals(lambdaMessage, lambdaViolation(classes), "lambda evidence must be deterministic");
        String clockMessage = clockViolation(classes);
        if (!clockMessage.contains("OrderPolicy.stamp -> java.time.Instant.now()Ljava/time/Instant;")) {
            throw new AssertionError("CLOCK_DIAG msg=[" + clockMessage + "] all=" + diagnostics(classes));
        }
        assertTrue(clockMessage.contains("(line 11)"), "CLOCK_LINE_DIAG msg=[" + clockMessage + "]");
    }
    @Test
    public void syntheticBridgeAndAccessorMembersAreFilteredFromMethods() {
        JavaClasses classes = new ClassFileImporter().importPackages("com.stubs.adv.behavior");
        JavaClass handler = classes.get("com.stubs.adv.behavior.StringHandler");
        long handleCount = handler.getMethods().stream().filter(m -> "handle".equals(m.getName())).count();
        assertEquals(1L, handleCount, "bridge handle(Object) must be filtered");
        assertFalse(handler.getMethods().stream().anyMatch(m -> m.isSynthetic() || m.isBridge()));
    }
}`
  },
  {
    path: 'src/main/java/com/stubs/adv/behavior/OrderRepository.java',
    content: `package com.stubs.adv.behavior;
public interface OrderRepository { void save(); }`
  },
  {
    path: 'src/main/java/com/stubs/adv/behavior/OrderPolicy.java',
    content: `package com.stubs.adv.behavior;
import java.time.Instant;
public class OrderPolicy {
    private final OrderRepository repository;
    public OrderPolicy(OrderRepository repository) { this.repository = repository; }
    public void approve() {
        Runnable task = () -> repository.save();
        task.run();
    }
    public Instant stamp() {
        return Instant.now();
    }
}`
  },
  {
    path: 'src/main/java/com/stubs/adv/behavior/Handler.java',
    content: `package com.stubs.adv.behavior;
public interface Handler<T> { void handle(T value); }`
  },
  {
    path: 'src/main/java/com/stubs/adv/behavior/StringHandler.java',
    content: `package com.stubs.adv.behavior;
public class StringHandler implements Handler<String> {
    private int count;
    public void handle(String value) { bump(); }
    private void bump() { count++; }
}`
  }
];

const CASE2_FILES = [
  {
    path: 'src/test/java/com/stubs/adv/rules/RuleEvidenceTest.java',
    content: `package com.stubs.adv.rules;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.domain.JavaField;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.library.GeneralCodingRules;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.annotation.Transactional;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.fields;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.methods;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
public class RuleEvidenceTest {
    private JavaClasses all() {
        return new ClassFileImporter().importPackages("com.stubs.adv.rules");
    }
    @Test
    public void fieldInjectionIsReportedWithClassFieldAndAnnotationEvidence() {
        String message = "";
        try {
            GeneralCodingRules.NO_CLASSES_SHOULD_USE_FIELD_INJECTION.check(all());
        } catch (AssertionError expected) {
            message = expected.getMessage();
        }
        assertTrue(message.contains("InjectedController"), message);
        assertTrue(message.contains("repository"), message);
        assertTrue(message.contains("@Autowired"), message);
    }
    @Test
    public void classMethodAndFieldAnnotationsAreReadFromBytecode() {
        JavaClasses classes = all();
        classes().that().resideInAPackage("com.stubs.adv.rules.services")
            .should().beAnnotatedWith(Transactional.class).check(classes);
        boolean classViolation = false;
        try {
            classes().that().resideInAPackage("com.stubs.adv.rules.web")
                .should().beAnnotatedWith(Transactional.class).check(classes);
        } catch (AssertionError expected) {
            classViolation = expected.getMessage().contains("InjectedController");
        }
        assertTrue(classViolation, "unannotated web controller must violate class annotation rule");
        boolean methodViolation = false;
        try {
            methods().that().areAnnotatedWith(Deprecated.class)
                .should().bePublic().check(classes);
        } catch (AssertionError expected) {
            methodViolation = expected.getMessage().contains("AnnotatedService.hidden()");
        }
        assertTrue(methodViolation, "private @Deprecated method must violate public rule");
        JavaClass service = classes.get("com.stubs.adv.rules.services.AnnotatedService");
        assertTrue(service.isAnnotatedWith(Transactional.class));
        JavaField counter = service.getFields().stream()
            .filter(f -> "counter".equals(f.getName())).findFirst().orElseThrow();
        assertTrue(counter.isAnnotatedWith(Deprecated.class));
    }
    @Test
    public void recordComponentsAreFinalButMutableDtoFieldsViolate() {
        JavaClasses classes = all();
        fields().that().areDeclaredInClassesThat().areRecords()
            .should().beFinal().andShould().bePrivate().check(classes);
        JavaClass receipt = classes.get("com.stubs.adv.rules.dto.Receipt");
        assertTrue(receipt.isRecord(), "record classification must come from bytecode");
        boolean mutableViolation = false;
        try {
            fields().that().areDeclaredInClassesThat()
                .resideInAPackage("com.stubs.adv.rules.dto")
                .should().beFinal().check(classes);
        } catch (AssertionError expected) {
            mutableViolation = expected.getMessage().contains("MutableDto.value");
        }
        assertTrue(mutableViolation, "mutable DTO field must violate final rule");
        assertFalse(classes.get("com.stubs.adv.rules.dto.MutableDto").isRecord());
    }
}`
  },
  {
    path: 'src/main/java/com/stubs/adv/rules/web/InjectedController.java',
    content: `package com.stubs.adv.rules.web;
import com.stubs.adv.rules.data.Repo;
import org.springframework.beans.factory.annotation.Autowired;
public class InjectedController {
    @Autowired
    private Repo repository;
    public Repo repo() { return repository; }
}`
  },
  {
    path: 'src/main/java/com/stubs/adv/rules/data/Repo.java',
    content: `package com.stubs.adv.rules.data;
public interface Repo { }`
  },
  {
    path: 'src/main/java/com/stubs/adv/rules/services/AnnotatedService.java',
    content: `package com.stubs.adv.rules.services;
import org.springframework.transaction.annotation.Transactional;
@Transactional(rollbackFor = Exception.class)
public class AnnotatedService {
    @Deprecated
    private int counter;
    @Deprecated
    public void legacy() { }
    @Deprecated
    private void hidden() { }
}`
  },
  {
    path: 'src/main/java/com/stubs/adv/rules/dto/Receipt.java',
    content: `package com.stubs.adv.rules.dto;
public record Receipt(String id, int cents) { }`
  },
  {
    path: 'src/main/java/com/stubs/adv/rules/dto/MutableDto.java',
    content: `package com.stubs.adv.rules.dto;
public class MutableDto {
    public int value;
}`
  }
];

async function runArchUnitAdvancedFidelitySuite(harness) {
  console.log('  --- Advanced ArchUnit rules fidelity (Spec 75 4.6 / T22) ---');
  await harness('ArchUnit lambda-only calls, zero-arg clock and synthetic filtering', CASE1_FILES);
  await harness('ArchUnit field injection, annotation presence and record immutability', CASE2_FILES);
}

module.exports = { runArchUnitAdvancedFidelitySuite };
