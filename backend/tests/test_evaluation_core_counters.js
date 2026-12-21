/**
 * Spec 72 P2a / T05: baseline counters, honest mutation outcome attribution and killMatrix.
 * Real-wire only: real ResidentSandboxDaemon / CompilerService, zero internal mocks.
 */
const assert = require('assert');
const { JvmExecutionService } = require('../dist/services/sandbox/JvmExecutionService');

const COUNTERS_FILES = [
  {
    path: 'src/main/java/com/core/Calc.java',
    content: 'package com.core; public class Calc { public int one() { return 1; } }'
  },
  {
    path: 'src/test/java/com/core/CalcTest.java',
    content: `package com.core;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.Assumptions;
import static org.junit.jupiter.api.Assertions.*;
public class CalcTest {
    @Test void runs() { assertEquals(1, new Calc().one()); }
    @Test @Disabled void skippedByDisabled() { assertEquals(1, new Calc().one()); }
    @Test void abortedByAssumption() { Assumptions.assumeTrue(false); }
}`
  }
];

const ATTRIBUTION_SERVICE = `package com.core;
public class AttributionService {
    public int add(int a, int b) { return a + b; }
    public int scale(int x) { return x * 2; }
    public boolean ready() { return true; }
    public int answer() { return 42; }
}`;

const ATTRIBUTION_TEST = `package com.core;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Assumptions;
import static org.junit.jupiter.api.Assertions.*;
public class AttributionServiceTest {
    @Test void killsAdd() { assertEquals(5, new AttributionService().add(2, 3)); }
    @Test void killsScale() { assertEquals(8, new AttributionService().scale(4)); }
    @Test void abortsWhenNotReady() {
        Assumptions.assumeTrue(new AttributionService().ready());
        assertEquals(42, new AttributionService().answer());
    }
}`;

function mutant(id, method, replacement) {
  return {
    id,
    name: id,
    file: 'src/main/java/com/core/AttributionService.java',
    line: 3,
    mutatedContent: ATTRIBUTION_SERVICE.replace(method, replacement)
  };
}

async function testBaselineCounters() {
  console.log('=== 1. Baseline counters: executed / skipped / aborted ===');
  const res = await JvmExecutionService.execute({
    files: COUNTERS_FILES,
    timeoutMs: 15000
  });
  assert.strictEqual(res.isCompilable, true,
    `Counter suite must compile: ${res.error || JSON.stringify(res.syntaxErrors)}`);
  assert.strictEqual(res.passedCount, 1, `passedCount=${res.passedCount}`);
  assert.strictEqual(res.failedCount, 0, `failedCount=${res.failedCount}`);
  assert.strictEqual(res.executedTestCount, 1, `executedTestCount=${res.executedTestCount}`);
  assert.strictEqual(res.skippedCount, 1, `skippedCount=${res.skippedCount}`);
  assert.strictEqual(res.abortedCount, 1, `abortedCount=${res.abortedCount}`);
  const aborted = res.testResults.find((t) => t.status === 'ABORTED');
  assert(aborted && aborted.testName.includes('abortedByAssumption'),
    `Expected ABORTED test result, got ${JSON.stringify(res.testResults)}`);
  assert(!res.testResults.some((t) => t.testName.includes('skippedByDisabled') || t.status === 'PASSED' && t.testName.includes('skipped')),
    'Disabled test must not appear as PASSED');

  console.log('=== 2. Zero-executed suite: no fabricated PASSED fallback ===');
  const zero = await JvmExecutionService.execute({
    files: [{
      path: 'src/main/java/com/core/Plain.java',
      content: 'package com.core; public class Plain { public int value() { return 1; } }'
    }]
  });
  assert.strictEqual(zero.isCompilable, true, 'Production-only sources must compile');
  assert.strictEqual(zero.executedTestCount, 0, `executedTestCount=${zero.executedTestCount}`);
  assert.strictEqual(zero.passedCount, 0, `passedCount=${zero.passedCount}`);
  assert.strictEqual(zero.failedCount, 0, `failedCount=${zero.failedCount}`);
  assert.strictEqual(zero.testResults.length, 0, `Fabricated testResults present: ${JSON.stringify(zero.testResults)}`);
  assert(!zero.testResults.some((t) => String(t.testName).includes('VerifyClassStructure')),
    'Fabricated VerifyClassStructure PASSED must be removed');
}

async function testMutationAttributionAndKillMatrix() {
  console.log('=== 3. Explicit / crash / timeout / aborted attribution + killMatrix ===');
  const files = [
    { path: 'src/main/java/com/core/AttributionService.java', content: ATTRIBUTION_SERVICE },
    { path: 'src/test/java/com/core/AttributionServiceTest.java', content: ATTRIBUTION_TEST }
  ];
  const mutants = [
    mutant('m_add_explicit', 'return a + b;', 'return a - b;'),
    mutant('m_scale_crash', 'return x * 2;', 'return x / 0;'),
    mutant('m_answer_abort', 'public boolean ready() { return true; }', 'public boolean ready() { return false; }'),
    // Interruptible hang: an uninterruptible busy loop leaks a pinned carrier thread in the
    // resident daemon and starves subsequent baseline runs.
    mutant('m_add_timeout', 'return a + b;',
      'try { Thread.sleep(60000L); } catch (InterruptedException e) { Thread.currentThread().interrupt(); } return a + b;')
  ];
  const res = await JvmExecutionService.executeMutation({
    files, mutants, requiredScore: 50, timeoutMs: 15000
  });
  assert.strictEqual(res.baselinePassed, true, `Baseline failed: ${res.error}`);
  assert.strictEqual(res.totalMutants, 4, `totalMutants=${res.totalMutants}`);
  assert.strictEqual(res.explicitKills, 1, `explicitKills=${res.explicitKills}`);
  assert.strictEqual(res.crashKills, 1, `crashKills=${res.crashKills}`);
  assert.strictEqual(res.killedCount, 2, `killedCount=${res.killedCount}`);
  assert.strictEqual(res.timedOutCount, 1, `timedOutCount=${res.timedOutCount}`);
  assert.strictEqual(res.abortedCount, 1, `abortedCount=${res.abortedCount}`);
  assert.strictEqual(res.survivedCount, 2, `survivedCount=${res.survivedCount}`);

  const byId = (id) => res.mutantResults.find((m) => m.id === id);
  const explicit = byId('m_add_explicit');
  assert.strictEqual(explicit.status, 'KILLED', `explicit status=${explicit.status}`);
  assert.strictEqual(explicit.killAttribution, 'EXPLICIT', `explicit attribution=${explicit.killAttribution}`);
  assert.strictEqual(explicit.killWeight, 1, `explicit weight=${explicit.killWeight}`);
  assert.strictEqual(explicit.killedBy, 'killsAdd', `explicit killedBy=${explicit.killedBy}`);

  const crash = byId('m_scale_crash');
  assert.strictEqual(crash.status, 'KILLED', `crash status=${crash.status}`);
  assert.strictEqual(crash.killAttribution, 'CRASH', `crash attribution=${crash.killAttribution}`);
  assert.strictEqual(crash.killWeight, 0.5, `crash weight=${crash.killWeight}`);
  assert.strictEqual(crash.killedBy, 'killsScale', `crash killedBy=${crash.killedBy}`);

  const timedOut = byId('m_add_timeout');
  assert.strictEqual(timedOut.status, 'SURVIVED', `timeout must not be KILLED, got ${timedOut.status}`);
  assert.strictEqual(timedOut.timedOut, true, `timeout flag missing: ${JSON.stringify(timedOut)}`);
  assert.strictEqual(timedOut.killWeight, 0, `timeout weight=${timedOut.killWeight}`);
  assert(!timedOut.killedBy, `timeout must not have killedBy, got ${timedOut.killedBy}`);

  const aborted = byId('m_answer_abort');
  assert.strictEqual(aborted.status, 'SURVIVED', `aborted must not be KILLED, got ${aborted.status}`);
  assert.strictEqual(aborted.aborted, true, `aborted flag missing: ${JSON.stringify(aborted)}`);
  assert.strictEqual(aborted.killWeight, 0, `aborted weight=${aborted.killWeight}`);

  assert.deepStrictEqual(res.killMatrix, {
    killsAdd: ['m_add_explicit'],
    killsScale: ['m_scale_crash']
  }, `killMatrix=${JSON.stringify(res.killMatrix)}`);

  console.log('=== 4. killMatrix determinism across repeated runs ===');
  const smallFiles = [
    { path: 'src/main/java/com/core/AttributionService.java', content: ATTRIBUTION_SERVICE },
    { path: 'src/test/java/com/core/AttributionServiceTest.java', content: ATTRIBUTION_TEST }
  ];
  const smallMutants = [
    mutant('m_add_explicit', 'return a + b;', 'return a - b;'),
    mutant('m_scale_crash', 'return x * 2;', 'return x / 0;')
  ];
  const runA = await JvmExecutionService.executeMutation({ files: smallFiles, mutants: smallMutants, requiredScore: 50, timeoutMs: 15000 });
  const runB = await JvmExecutionService.executeMutation({ files: smallFiles, mutants: smallMutants, requiredScore: 50, timeoutMs: 15000 });
  assert.deepStrictEqual(runA.killMatrix, runB.killMatrix, 'killMatrix must be deterministic');
  assert.deepStrictEqual(Object.keys(runA.killMatrix), ['killsAdd', 'killsScale'], 'killMatrix keys must be sorted');
}

async function testStructuredStillbornReasons() {
  console.log('=== 5. Structured stillborn reasons ===');
  const baseService = `package com.seam.demo;
public class SeamService {
    public static long stamp() { return 1L; }
}`;
  const baseTest = `package com.seam.demo;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
public class SeamServiceTest {
    @Test void baseline() { assertEquals(1L, SeamService.stamp()); }
}`;
  const files = [
    { path: 'src/main/java/com/seam/demo/SeamService.java', content: baseService },
    { path: 'src/test/java/com/seam/demo/SeamServiceTest.java', content: baseTest }
  ];
  const unresolvedMutant = `package com.seam.demo;
public class SeamService {
    public static long stamp() { return Instant.now().toEpochMilli(); }
}`;
  const brokenMutant = `package com.seam.demo;
public class SeamService {
    public static long stamp() { return "INVALID"; }
}`;
  const otherInstant = `package com.other;
public class Instant {
    public static Instant now() { return new Instant(); }
    public long toEpochMilli() { return 0L; }
}`;
  const ambiguousMutant = `package com.seam.demo;
import java.time.*;
import com.other.*;
public class SeamService {
    public static long stamp() { return Instant.now().toEpochMilli(); }
}`;

  const res = await JvmExecutionService.executeMutation({
    files: [files[0], files[1], { path: 'src/main/java/com/other/Instant.java', content: otherInstant }],
    mutants: [
      { id: 'm_unmapped', name: 'unmapped', file: 'src/main/java/com/seam/demo/Missing.java', line: 1, mutatedContent: brokenMutant },
      { id: 'm_broken', name: 'broken', file: 'src/main/java/com/seam/demo/SeamService.java', line: 1, mutatedContent: brokenMutant },
      { id: 'm_unresolved', name: 'unresolved', file: 'src/main/java/com/seam/demo/SeamService.java', line: 1, mutatedContent: unresolvedMutant },
      { id: 'm_ambiguous', name: 'ambiguous', file: 'src/main/java/com/seam/demo/SeamService.java', line: 1, mutatedContent: ambiguousMutant }
    ],
    requiredScore: 100,
    timeoutMs: 15000
  });
  assert.strictEqual(res.baselinePassed, true, `Baseline failed: ${res.error}`);
  const byId = (id) => res.mutantResults.find((m) => m.id === id);
  const expectations = {
    m_unmapped: 'TARGET_FILE_UNMAPPED',
    m_broken: 'COMPILATION_ERROR',
    m_unresolved: 'STATIC_SEAM_UNRESOLVED',
    m_ambiguous: 'STATIC_SEAM_AMBIGUOUS'
  };
  for (const [id, expectedReason] of Object.entries(expectations)) {
    const m = byId(id);
    assert(m && m.status === 'STILLBORN', `${id} must be STILLBORN, got ${m && m.status}`);
    assert.strictEqual(m.stillbornReason, expectedReason, `${id} stillbornReason=${m.stillbornReason}`);
  }
  assert.strictEqual(res.stillbornCount, 4, `stillbornCount=${res.stillbornCount}`);
  assert.strictEqual(res.killedCount, 0, `stillborn mutants must never be killed: ${res.killedCount}`);
}

async function testLegacyAbortedBaselineFailsClosed() {
  console.log('=== 6. Legacy contract treats aborted baseline tests as failure ===');
  const files = [
    { path: 'src/main/java/com/core/AttributionService.java', content: ATTRIBUTION_SERVICE },
    {
      path: 'src/test/java/com/core/AbortedBaselineTest.java',
      content: `package com.core;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Assumptions;
import static org.junit.jupiter.api.Assertions.*;
public class AbortedBaselineTest {
    @Test void abortBaseline() {
        Assumptions.assumeTrue(false);
        assertEquals(2, new AttributionService().add(1, 1));
    }
}`
    }
  ];
  const res = await JvmExecutionService.executeMutation({
    files,
    mutants: [mutant('m_add_explicit', 'return a + b;', 'return a - b;')],
    requiredScore: 50,
    timeoutMs: 15000
  });
  assert.strictEqual(res.baselinePassed, false, 'Aborted baseline must not pass under legacy contract');
  assert.ok(String(res.error || '').includes('aborted on baseline'),
    `Expected aborted baseline error, got: ${res.error}`);
  assert.strictEqual(res.passedThreshold, false, 'Aborted baseline must not satisfy threshold');
}

async function run() {
  await testBaselineCounters();
  await testMutationAttributionAndKillMatrix();
  await testStructuredStillbornReasons();
  await testLegacyAbortedBaselineFailsClosed();
  console.log('\nALL SPEC 72 P2a / T05 COUNTER & ATTRIBUTION TESTS PASSED!');
}

run().catch((err) => {
  console.error('❌ T05 test failed:', err);
  process.exit(1);
});
