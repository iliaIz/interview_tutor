import assert from 'assert';
import { TestQualityAnalyzerClient } from '../services/sandbox/TestQualityAnalyzerClient';
import { JavaStaticAnalysisEngine } from '../services/sandbox/JavaStaticAnalysisEngine';
import { TestQualityFinding } from '../services/sandbox/testQualityTypes';

console.log('========================================================================');
console.log('🧪 COMPILER-GRADE TEST QUALITY ANALYZER REAL-WIRE SUITE (Spec 72 P1a / T03)');
console.log('========================================================================\n');

interface SourceFile { path: string; content: string; }

async function analyze(files: SourceFile[]) {
  const result = await TestQualityAnalyzerClient.analyze({ operation: 'analyzeTestQuality', files });
  assert.ok(
    result.response,
    `Analyzer must return a response from daemon or CLI. attempts=${JSON.stringify(result.attempts)} error=${result.error}`
  );
  return { response: result.response!, attempts: result.attempts };
}

function byRule(findings: TestQualityFinding[], rule: string): TestQualityFinding[] {
  return findings.filter((f) => f.rule === rule);
}

function lineOf(source: string, needle: string): number {
  const idx = source.split('\n').findIndex((l) => l.includes(needle));
  assert.ok(idx >= 0, `Fixture must contain line: ${needle}`);
  return idx + 1;
}

const tautologySource = `package com.example;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
class TautologyFixtureTest {
    private static final int BASE = 5;
    @Test
    void constantAssertions() {
        assertTrue(true);
        assertFalse(2 + 2 == 5);
        assertEquals(BASE, 2 + 3);
        assertNull(null);
        assertNotNull("fixed");
        assertNotEquals(1, 2);
        assertTrue(!false);
        assertEquals(10, 5 * 2);
    }
    @Test
    void selfAssertions() {
        var order = service.findOrder("1");
        assertEquals(order.total(), order.total());
        assertSame(order.item(), order.item());
        org.assertj.core.api.Assertions.assertThat(order.total()).isEqualTo(order.total());
        org.assertj.core.api.Assertions.assertThat(true).isTrue();
        org.assertj.core.api.Assertions.assertThat("x").isEqualTo("x");
    }
    @Test
    void equalsContractReflexive() {
        var order = new Order("A", 1);
        assertEquals(order, order);
        org.assertj.core.api.Assertions.assertThat(order).isEqualTo(order);
    }
}
`;

const rawSleepSource = `package com.example;
import org.junit.jupiter.api.Test;
import java.util.concurrent.TimeUnit;
class RawAssertAndSleepTest {
    @Test
    void rawAssertStatement() {
        assert 1 == 1;
        assertEquals(1, compute());
    }
    @Test
    void sleepsWithBothApis() throws Exception {
        Thread.sleep(50);
        TimeUnit.MILLISECONDS.sleep(10);
        assertEquals(2, compute());
    }
}
`;

const unknownDisabledSource = `package com.example;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.Nested;
class UnknownDisabledTest {
    @Test
    void noVerificationAtAll() {
        int x = 1 + 1;
    }
    @Test
    @Disabled("flaky")
    void disabledMethod() {
        assertEquals(42, compute());
    }
    @Test
    void helperDelegation() {
        assertEverything();
    }
    private void assertEverything() {
        assertEquals(17, compute());
    }
    @Nested
    class NestedHelper {
        @Test
        void nestedHelperDelegation() {
            checkNested();
        }
        private void checkNested() {
            org.assertj.core.api.Assertions.assertThat(compute()).isEqualTo(17);
        }
    }
}
`;

const disabledSuiteSource = `package com.example;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Disabled;
@Disabled("suite disabled")
class DisabledSuiteTest {
    @Test
    void first() {
        assertEquals(1, compute());
    }
    @Test
    void second() {
        assertEquals(2, compute());
    }
}
`;

const zeroFpSource = `package com.example;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.params.ParameterizedTest;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Random;
import static org.junit.jupiter.api.Assertions.*;
class ZeroFalsePositiveTest {
    private static final int[] EXPECTED = {1, 2, 3};
    @Test
    void assertAllAggregatesChecks() {
        assertAll(
            () -> assertEquals(1, compute()),
            () -> assertEquals(2, compute())
        );
    }
    @Test
    void softAssertionsWithoutStub() {
        SoftAssertions.assertSoftly(softly -> {
            softly.assertThat(compute()).isEqualTo(1);
            softly.assertThat(value()).isNotNull();
        });
    }
    @Test
    void deterministicLoopOverStaticTable() {
        for (int i = 0; i < EXPECTED.length; i++) {
            assertEquals(EXPECTED[i], compute());
        }
    }
    @Test
    void seededRandomAndFixedClock() {
        Random random = new Random(42L);
        Clock clock = Clock.fixed(Instant.EPOCH, ZoneOffset.UTC);
        int sample = random.nextInt(10);
        Instant now = clock.instant();
        assertTrue(sample >= 0, "seeded sample is non-negative");
        assertEquals(0, now.compareTo(Instant.EPOCH), "fixed clock stays at epoch");
    }
    @ParameterizedTest
    void parameterizedBranches(int input) {
        if (input > 0) {
            assertEquals(input, Math.abs(input));
        } else {
            assertEquals(-input, Math.abs(input));
        }
    }
    @Test
    void equalsHashCodeReflexivityContract() {
        ValueObject value = new ValueObject("A", 1);
        assertEquals(value, value, "reflexive equality holds");
        org.assertj.core.api.Assertions.assertThat(value).as("reflexive equality holds").isEqualTo(value);
    }
    @Test
    void typedExceptionOracle() {
        assertThrows(IllegalArgumentException.class, () -> compute(-1));
    }
    @Test
    void intraClassHelper() {
        verifyComputedValue(compute());
    }
    private void verifyComputedValue(int actual) {
        assertEquals(17, actual);
    }
    @Nested
    class NestedAssertionHelper {
        @Test
        void nestedHelperVerification() {
            verifyNested(compute());
        }
        private void verifyNested(int actual) {
            org.assertj.core.api.Assertions.assertThat(actual).isEqualTo(17);
        }
    }
}
`;

const productionWorkerSource = `package com.example;
public class AsyncWorker {
    public void waitForIo() throws InterruptedException {
        Thread.sleep(25);
    }
}
`;

async function runTests(): Promise<void> {
  // 1. Tautological self assertion, constant tautology, equals contract exemption, exact finding shape
  const tautologyPath = 'src/test/java/com/example/TautologyFixtureTest.java';
  const firstRun = await analyze([{ path: tautologyPath, content: tautologySource }]);
  const tautologyResponse = firstRun.response;
  assert.strictEqual(tautologyResponse.ok, true, 'Valid fixture must analyze ok:true');
  const tautologyFindings = tautologyResponse.findings;
  assert.strictEqual(
    byRule(tautologyFindings, 'CONSTANT_TAUTOLOGY').length,
    10,
    `Expected 10 CONSTANT_TAUTOLOGY findings, got ${JSON.stringify(byRule(tautologyFindings, 'CONSTANT_TAUTOLOGY'))}`
  );
  assert.strictEqual(
    byRule(tautologyFindings, 'TAUTOLOGICAL_SELF_ASSERTION').length,
    3,
    `Expected 3 TAUTOLOGICAL_SELF_ASSERTION findings, got ${JSON.stringify(byRule(tautologyFindings, 'TAUTOLOGICAL_SELF_ASSERTION'))}`
  );
  assert.strictEqual(byRule(tautologyFindings, 'UNKNOWN_TEST').length, 0, 'Asserting tests must not be UNKNOWN_TEST');
  assert.strictEqual(byRule(tautologyFindings, 'RAW_JAVA_ASSERT').length, 0, 'JUnit APIs must not be RAW_JAVA_ASSERT');

  const firstTautology = tautologyFindings.find(
    (f) => f.rule === 'CONSTANT_TAUTOLOGY' && f.snippet.includes('assertTrue(true)')
  );
  assert.ok(firstTautology, 'Must locate assertTrue(true) finding by snippet');
  assert.strictEqual(firstTautology!.rule, 'CONSTANT_TAUTOLOGY');
  assert.strictEqual(firstTautology!.file, tautologyPath);
  assert.strictEqual(typeof firstTautology!.lineNumber, 'number');
  assert.strictEqual(firstTautology!.lineNumber, lineOf(tautologySource, 'assertTrue(true);'));
  assert.ok(typeof firstTautology!.column === 'number' && firstTautology!.column >= 1, 'column must be location-addressable');
  assert.ok(typeof firstTautology!.endLine === 'number' && firstTautology!.endLine >= firstTautology!.lineNumber);
  assert.strictEqual(firstTautology!.severity, 'ERROR');
  assert.ok(firstTautology!.message.includes('assertTrue'), 'Message must describe the assertion');
  assert.strictEqual(typeof firstTautology!.snippet, 'string');
  assert.ok(firstTautology!.snippet.length > 0);

  // Determinism: identical sources produce identical findings
  const secondRun = await analyze([{ path: tautologyPath, content: tautologySource }]);
  assert.deepStrictEqual(
    secondRun.response.findings,
    tautologyFindings,
    'Analyzer must be deterministic for identical sources'
  );
  console.log('✅ Test 1 Passed: CONSTANT_TAUTOLOGY + TAUTOLOGICAL_SELF_ASSERTION exact findings & determinism');

  // 2. RAW_JAVA_ASSERT and THREAD_SLEEP semantics
  const rawSleepPath = 'src/test/java/com/example/RawAssertAndSleepTest.java';
  const rawSleep = await analyze([{ path: rawSleepPath, content: rawSleepSource }]);
  assert.strictEqual(rawSleep.response.ok, true);
  const rawAsserts = byRule(rawSleep.response.findings, 'RAW_JAVA_ASSERT');
  assert.strictEqual(rawAsserts.length, 1, `Expected 1 RAW_JAVA_ASSERT, got ${JSON.stringify(rawAsserts)}`);
  assert.strictEqual(rawAsserts[0].lineNumber, lineOf(rawSleepSource, 'assert 1 == 1;'));
  const sleeps = byRule(rawSleep.response.findings, 'THREAD_SLEEP');
  assert.strictEqual(sleeps.length, 2, `Expected 2 THREAD_SLEEP findings, got ${JSON.stringify(sleeps)}`);
  assert.ok(sleeps.some((f) => f.snippet.includes('Thread.sleep(50)')));
  assert.ok(sleeps.some((f) => f.snippet.includes('TimeUnit.MILLISECONDS.sleep(10)')));
  assert.strictEqual(sleeps[0].severity, 'ERROR');
  assert.strictEqual(byRule(rawSleep.response.findings, 'UNKNOWN_TEST').length, 0);
  console.log('✅ Test 2 Passed: RAW_JAVA_ASSERT and Thread/TimeUnit.sleep flagged with locations');

  // 3. UNKNOWN_TEST + DISABLED_TEST (method annotation, helper propagation, @Nested helper)
  const unknownPath = 'src/test/java/com/example/UnknownDisabledTest.java';
  const unknown = await analyze([{ path: unknownPath, content: unknownDisabledSource }]);
  assert.strictEqual(unknown.response.ok, true);
  const unknowns = byRule(unknown.response.findings, 'UNKNOWN_TEST');
  assert.strictEqual(unknowns.length, 1, `Expected 1 UNKNOWN_TEST, got ${JSON.stringify(unknowns)}`);
  assert.strictEqual(unknowns[0].lineNumber, lineOf(unknownDisabledSource, 'void noVerificationAtAll()'));
  assert.strictEqual(unknowns[0].severity, 'ERROR');
  const disabled = byRule(unknown.response.findings, 'DISABLED_TEST');
  assert.strictEqual(disabled.length, 1, `Expected 1 DISABLED_TEST, got ${JSON.stringify(disabled)}`);
  assert.strictEqual(disabled[0].lineNumber, lineOf(unknownDisabledSource, '@Disabled("flaky")'));
  assert.strictEqual(byRule(unknown.response.findings, 'CONSTANT_TAUTOLOGY').length, 0);
  console.log('✅ Test 3 Passed: UNKNOWN_TEST and @Disabled method flagged; intra-class & @Nested helpers recognized');

  // 4. Class-level @Disabled
  const disabledSuitePath = 'src/test/java/com/example/DisabledSuiteTest.java';
  const disabledSuite = await analyze([{ path: disabledSuitePath, content: disabledSuiteSource }]);
  assert.strictEqual(disabledSuite.response.ok, true);
  const disabledClass = byRule(disabledSuite.response.findings, 'DISABLED_TEST');
  assert.strictEqual(disabledClass.length, 1, `Expected 1 class-level DISABLED_TEST, got ${JSON.stringify(disabledClass)}`);
  assert.ok(disabledClass[0].snippet.includes('@Disabled'));
  assert.strictEqual(byRule(disabledSuite.response.findings, 'UNKNOWN_TEST').length, 0, 'Disabled class tests are exempt from UNKNOWN_TEST');
  console.log('✅ Test 4 Passed: class-level @Disabled flagged once and exempted from UNKNOWN_TEST');

  // 5. Zero-FP suite + production Thread.sleep ignored
  const zeroFpFiles: SourceFile[] = [
    { path: 'src/test/java/com/example/ZeroFalsePositiveTest.java', content: zeroFpSource },
    { path: 'src/main/java/com/example/AsyncWorker.java', content: productionWorkerSource }
  ];
  const zeroFp = await analyze(zeroFpFiles);
  assert.strictEqual(zeroFp.response.ok, true);
  assert.deepStrictEqual(
    zeroFp.response.findings,
    [],
    `Zero-FP suite must produce 0 findings, got ${JSON.stringify(zeroFp.response.findings)}`
  );
  console.log('✅ Test 5 Passed: zero errors on assertAll, assertSoftly, loops, Random/Clock, branches, equals contract, helpers, production sleep');

  // 6. Parse failure propagates structured parseErrors and fails closed in JavaStaticAnalysisEngine
  const brokenPath = 'src/test/java/com/example/BrokenSyntaxTest.java';
  const broken = await analyze([{ path: brokenPath, content: 'class BrokenSyntaxTest {\n    @Test void broken( {\n}\n' }]);
  assert.strictEqual(broken.response.ok, false, 'Broken syntax must return ok:false');
  assert.ok(Array.isArray(broken.response.parseErrors) && broken.response.parseErrors.length > 0, 'parseErrors must be populated');
  assert.strictEqual(broken.response.parseErrors![0].file, brokenPath);
  assert.ok(broken.response.parseErrors![0].lineNumber >= 1);
  assert.ok(broken.response.findings.length === 0);

  const engineVerdict = await JavaStaticAnalysisEngine.verify(
    [{ path: brokenPath, content: 'class BrokenSyntaxTest {\n    @Test void broken( {\n}\n' }],
    { enforceTestQuality: true }
  );
  assert.strictEqual(engineVerdict.passed, false, 'Parse failure must never pass Gate 2');
  assert.strictEqual(engineVerdict.analysisStatus, 'ANALYSIS_UNAVAILABLE');
  assert.ok(engineVerdict.blockingFailure, 'Must carry blockingFailure');
  assert.strictEqual(engineVerdict.blockingFailure!.gate, 'AST_INVARIANTS');
  assert.strictEqual(engineVerdict.blockingFailure!.score, 0);
  assert.strictEqual(engineVerdict.blockingFailure!.code, 'ANALYSIS_UNAVAILABLE');
  assert.ok(engineVerdict.blockingFailure!.error.startsWith('ANALYSIS_UNAVAILABLE'));

  const cleanEngineVerdict = await JavaStaticAnalysisEngine.verify(zeroFpFiles, { enforceTestQuality: true });
  assert.strictEqual(cleanEngineVerdict.passed, true, 'Zero-FP files must pass JavaStaticAnalysisEngine');
  assert.strictEqual(cleanEngineVerdict.analysisStatus, 'OK');
  console.log('✅ Test 6 Passed: parse failure returns ok:false parseErrors and fail-closed ANALYSIS_UNAVAILABLE');

  console.log('\n========================================================================');
  console.log('🎉 ALL COMPILER-GRADE ANALYZER REAL-WIRE TESTS PASSED (6/6)!');
  console.log('========================================================================');
}

runTests().catch((err) => {
  console.error('❌ Compiler-grade analyzer real-wire suite failed:', err);
  process.exit(1);
});
