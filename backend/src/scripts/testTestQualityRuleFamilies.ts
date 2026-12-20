import assert from 'assert';
import { TestQualityAnalyzerClient } from '../services/sandbox/TestQualityAnalyzerClient';
import { TestQualityFinding } from '../services/sandbox/testQualityTypes';

console.log('========================================================================');
console.log('🧪 SPEC 72 P1b (T04) TEST QUALITY RULE FAMILIES FIXTURES');
console.log('========================================================================\n');

interface SourceFile { path: string; content: string; }

const LEGACY_IDS = [
  'FLAKY_SLEEP',
  'NO_ASSERTIONS',
  'OVER_MOCKING',
  'IGNORED_TEST',
  'TAUTOLOGY_ASSERTION'
];

const productionFiles: SourceFile[] = [
  {
    path: 'src/main/java/com/example/Worker.java',
    content: `package com.example;
public class Worker {
    public int compute() { return 1; }
    public String name() { return "worker"; }
    public void run() {}
    public void fail() { throw new IllegalArgumentException("boom"); }
}
`
  },
  {
    path: 'src/main/java/com/example/Order.java',
    content: `package com.example;
public record Order(String id, int total) {}
`
  },
  {
    path: 'src/main/java/com/example/NotificationClient.java',
    content: `package com.example;
public interface NotificationClient {
    void notify(String message);
}
`
  }
];

const exceptionTestPath = 'src/test/java/com/example/ExceptionRulesTest.java';
const exceptionTestSource = `package com.example;
class ExceptionRulesTest {
    private final java.util.concurrent.ExecutorService executor =
        java.util.concurrent.Executors.newSingleThreadExecutor();
    @Test
    void unguardedTry() {
        try {
            new Worker().run();
        } catch (RuntimeException e) {
            // swallowed execution error
        }
        assertEquals(1, new Worker().compute(), "compute after try");
    }
    @Test
    void assertionFailureIgnored() {
        try {
            assertEquals(1, new Worker().compute(), "inside try");
        } catch (Throwable t) {
            // swallowed assertion failure
        }
    }
    @Test
    void overbroadOracle() {
        assertThrows(Exception.class, () -> new Worker().fail());
    }
    @Test
    void multipleStatementsLambda() {
        assertThrows(IllegalArgumentException.class, () -> {
            new Worker().run();
            new Worker().fail();
        });
    }
    @Test
    void runnableVariableSetupExempt() {
        Runnable worker = () -> {
            try {
                new Worker().run();
            } catch (Exception e) {
                // setup failure is not an assertion
            }
        };
        worker.run();
        assertEquals(1, new Worker().compute(), "after setup");
    }
    @Test
    void executorSubmitExempt() {
        executor.submit(() -> {
            try {
                new Worker().run();
            } catch (Exception e) {
                // worker failure is not an assertion
            }
        });
        assertEquals(1, new Worker().compute(), "after submit");
    }
    @Test
    void guardedTryWithFail() {
        try {
            new Worker().run();
        } catch (Exception e) {
            fail("run must not throw");
        }
    }
}
`;

const mockingTestPath = 'src/test/java/com/example/MockingRulesTest.java';
const mockingTestSource = `package com.example;
class MockingRulesTest {
    @Mock private NotificationClient collaborator;
    @Mock private java.util.List<String> listMock;
    @Mock private String stringMock;
    @Mock private java.util.Optional<String> optionalMock;
    @Mock private java.time.Instant instantMock;
    @Mock private Order orderMock;
    @Mock private Worker workerMock;
    @Test
    void mockFieldsAndFactories() {
        var mapMock = mock(java.util.Map.class);
        var streamMock = mock(java.util.stream.Stream.class);
        var clientMock = mock(NotificationClient.class);
        assertEquals(1, new Worker().compute(), "mocks created");
    }
}
`;

const gatingTestPath = 'src/test/java/com/example/GatingRulesTest.java';
const gatingTestSource = `package com.example;
class GatingRulesTest {
    private static final String[] EXPECTED = {"a", "b"};
    @Test
    void ifGated() {
        if (new Worker().compute() > 0) {
            assertEquals(1, new Worker().compute(), "if branch");
        }
    }
    @Test
    void dynamicLoop(java.util.List<String> items) {
        for (String item : items) {
            assertNotNull(item, "item present");
        }
    }
    @Test
    void whileGated() {
        int i = 0;
        while (i < 1) {
            assertEquals(1, new Worker().compute(), "while branch");
            i++;
        }
    }
    @Test
    void guardedDynamicLoop(java.util.List<String> items) {
        assertThat(items).as("items present").isNotEmpty();
        for (String item : items) {
            assertEquals("a", item, "item equals");
        }
    }
    @Test
    void deterministicStaticTableLoop() {
        for (int i = 0; i < EXPECTED.length; i++) {
            assertEquals(EXPECTED[i], new Worker().name(), "expected name");
        }
    }
    @ParameterizedTest
    void parameterizedBranch(int input) {
        if (input > 0) {
            assertEquals(input, Math.abs(input), "abs");
        }
    }
}
`;

const sensitiveTestPath = 'src/test/java/com/example/SensitiveEqualityTest.java';
const sensitiveTestSource = `package com.example;
class SensitiveEqualityTest {
    @Test
    void domainToString() {
        Order order = new Order("A", 1);
        assertEquals("A", order.toString(), "order id");
    }
    @Test
    void domainHasToString() {
        Order order = new Order("A", 1);
        assertThat(order).as("order text").hasToString("Order[id=A, total=1]");
    }
    @Test
    void domainFieldAllowed() {
        Order order = new Order("A", 1);
        assertEquals("A", order.id(), "order id field");
    }
    @Test
    void stringToStringAllowed() {
        String id = "A";
        assertEquals("A", id.toString(), "string id");
    }
    @Test
    void charSequenceToStringAllowed() {
        CharSequence seq = "A";
        assertEquals("A", seq.toString(), "char sequence id");
    }
}
`;

const rouletteTestPath = 'src/test/java/com/example/RouletteRulesTest.java';
const rouletteTestSource = `package com.example;
class RouletteRulesTest {
    @Test
    void roulettePositive() {
        assertEquals(1, new Worker().compute());
        assertTrue(new Worker().compute() > 0);
    }
    @Test
    void messagesAdded() {
        assertEquals(1, new Worker().compute(), "compute");
        assertTrue(new Worker().compute() > 0, "positive");
    }
    @Test
    void descriptionsAdded() {
        assertThat(new Worker().compute()).as("compute").isEqualTo(1);
        assertThat(new Worker().name()).as("name").isEqualTo("worker");
    }
    @Test
    void aggregateAssertionsSkipped() {
        assertAll(
            () -> assertEquals(1, new Worker().compute()),
            () -> assertTrue(new Worker().compute() > 0)
        );
    }
    @Test
    void softAssertionsSkipped() {
        SoftAssertions.assertSoftly(softly -> {
            softly.assertThat(new Worker().compute()).isEqualTo(1);
            softly.assertThat(new Worker().name()).isNotNull();
        });
    }
    @Test
    void fluentChainCountsAsOne() {
        assertThat(new Worker()).isNotNull().extracting(Worker::compute).isEqualTo(1);
    }
}
`;

function byRule(findings: TestQualityFinding[], rule: string): TestQualityFinding[] {
  return findings.filter((f) => f.rule === rule);
}

function assertRuleCount(
  findings: TestQualityFinding[],
  rule: string,
  expected: number,
  file?: string
): void {
  const scoped = file ? findings.filter((f) => f.file === file) : findings;
  const matches = byRule(scoped, rule);
  assert.strictEqual(
    matches.length,
    expected,
    `Expected ${expected} ${rule}${file ? ` in ${file}` : ''}, got ${matches.length}: ${JSON.stringify(matches)}`
  );
}

async function run(): Promise<void> {
  const files: SourceFile[] = [
    ...productionFiles,
    { path: exceptionTestPath, content: exceptionTestSource },
    { path: mockingTestPath, content: mockingTestSource },
    { path: gatingTestPath, content: gatingTestSource },
    { path: sensitiveTestPath, content: sensitiveTestSource },
    { path: rouletteTestPath, content: rouletteTestSource }
  ];

  const result = await TestQualityAnalyzerClient.analyze({ operation: 'analyzeTestQuality', files });
  assert.ok(
    result.response,
    `Analyzer must return a response. attempts=${JSON.stringify(result.attempts)} error=${result.error}`
  );
  const response = result.response!;
  assert.strictEqual(response.ok, true, `Fixture suite must analyze ok:true: ${JSON.stringify(response)}`);
  const findings = response.findings;

  for (const legacyId of LEGACY_IDS) {
    assert.strictEqual(
      byRule(findings, legacyId).length,
      0,
      `Retired legacy rule ID ${legacyId} must be absent from production findings`
    );
  }

  // Exception family
  assertRuleCount(findings, 'UNGUARDED_TRY_CATCH', 1, exceptionTestPath);
  assertRuleCount(findings, 'ASSERTION_FAILURE_IGNORED', 1, exceptionTestPath);
  assertRuleCount(findings, 'OVERBROAD_EXCEPTION_ORACLE', 1, exceptionTestPath);
  assertRuleCount(findings, 'ASSERT_THROWS_MULTIPLE_STATEMENTS', 1, exceptionTestPath);
  assert.strictEqual(byRule(findings, 'UNGUARDED_TRY_CATCH')[0].severity, 'ERROR');
  assert.strictEqual(byRule(findings, 'OVERBROAD_EXCEPTION_ORACLE')[0].severity, 'WARNING');
  console.log('  ✅ Exception family: positive/negative + setup/executor exemptions');

  // Mocking family
  assertRuleCount(findings, 'DO_NOT_MOCK_VALUE_OR_COLLECTION', 7, mockingTestPath);
  assertRuleCount(findings, 'MOCKING_CUT', 1, mockingTestPath);
  assert.strictEqual(byRule(findings, 'MOCKING_CUT')[0].severity, 'ERROR');
  console.log('  ✅ Mocking family: value/collection/record flagged, collaborator interfaces allowed');

  // Gating family
  assertRuleCount(findings, 'CONDITIONAL_OR_LOOP_GATED_ASSERTION', 3, gatingTestPath);
  assert.strictEqual(byRule(findings, 'CONDITIONAL_OR_LOOP_GATED_ASSERTION')[0].severity, 'WARNING');
  console.log('  ✅ Gating family: if/loop flagged, static-table/isNotEmpty/@ParameterizedTest exempt');

  // Sensitive equality family
  assertRuleCount(findings, 'SENSITIVE_EQUALITY', 2, sensitiveTestPath);
  assert.ok(byRule(findings, 'SENSITIVE_EQUALITY').every((f) => f.severity === 'WARNING'));
  console.log('  ✅ Sensitive equality: domain types flagged, String/CharSequence/field access allowed');

  // Assertion roulette family
  assertRuleCount(findings, 'ASSERTION_ROULETTE', 1, rouletteTestPath);
  assert.strictEqual(byRule(findings, 'ASSERTION_ROULETTE')[0].severity, 'WARNING');
  console.log('  ✅ Assertion roulette: unlabeled independent asserts warned, aggregates/messages/chains exempt');

  console.log('\n========================================================================');
  console.log('🎉 ALL SPEC 72 P1b RULE FAMILY FIXTURES PASSED!');
  console.log('========================================================================');
}

run().catch((err) => {
  console.error('❌ Spec 72 P1b rule family fixtures failed:', err);
  process.exit(1);
});
