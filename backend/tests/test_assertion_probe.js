/**
 * Spec 74 P3 / T12: baseline assertion-execution probe, fail-closed gate & persistence.
 * Real-wire: real JvmExecutionService / resident sandbox daemon / SQLite repository.
 */
const assert = require('assert');
const Database = require('better-sqlite3');

const { JvmExecutionService } = require('../dist/services/sandbox/JvmExecutionService');
const { JvmDaemonClient } = require('../dist/services/sandbox/JvmDaemonClient');
const { ChallengeEvaluationSession } = require('../dist/services/sandbox/ChallengeEvaluationSession');
const { ChallengeSubmissionRepository } = require('../dist/services/sandbox/ChallengeSubmissionRepository');
const { evaluateAssertionProbeGate } = require('../dist/services/sandbox/AssertionProbeGate');

const CALC_SERVICE = `package com.core;
public class Calculator {
    public int divide(int a, int b) {
        if (b == 0) { throw new IllegalArgumentException("division by zero"); }
        return a / b;
    }
}`;
const CALC_TEST = `package com.core;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.assertj.core.api.Assertions.assertThat;
public class CalculatorTest {
    @Test void divides() {
        Calculator c = new Calculator();
        assertEquals(5, c.divide(10, 2));
        assertAll(
            () -> assertEquals(3, c.divide(9, 3)),
            () -> assertThat(c.divide(8, 2)).isEqualTo(4)
        );
        assertThrows(IllegalArgumentException.class, () -> c.divide(1, 0));
    }
    @Test void assertJChain() { assertThat(new Calculator().divide(6, 2)).isEqualTo(3); }
}`;
const FLAG_SERVICE = `package com.core;
public class FlagService {
    public int value(boolean enabled) {
        if (enabled) { return 7; }
        return 3;
    }
}`;
const FLAG_TEST = `package com.core;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
public class FlagServiceTest {
    @Test void returnsDefaultWhenDisabled() {
        FlagService service = new FlagService();
        int actual = service.value(false);
        assertEquals(3, actual);
        boolean enabled = actual > 100;
        if (enabled) {
            assertEquals(7, service.value(true));
        }
    }
}`;
const PARITY_SERVICE = `package com.core;
public class ParityService {
    public String classify(int value) {
        if (value % 2 == 0) { return "even"; }
        return "odd";
    }
}`;
const PARITY_TEST = `package com.core;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import static org.junit.jupiter.api.Assertions.*;
public class ParityServiceTest {
    @ParameterizedTest
    @ValueSource(ints = {2, 3})
    void classifies(int value) {
        ParityService service = new ParityService();
        if (value % 2 == 0) {
            assertEquals("even", service.classify(value));
        } else {
            assertEquals("odd", service.classify(value));
        }
    }
}`;
const RUNTIME_COLLISION = `package com.assessment.sandbox;
public final class AssertionProbeRuntime {
}`;

const CALC_FILES = [
  { path: 'src/main/java/com/core/Calculator.java', content: CALC_SERVICE },
  { path: 'src/test/java/com/core/CalculatorTest.java', content: CALC_TEST }
];
const FLAG_FILES = [
  { path: 'src/main/java/com/core/FlagService.java', content: FLAG_SERVICE },
  { path: 'src/test/java/com/core/FlagServiceTest.java', content: FLAG_TEST }
];
const PARITY_FILES = [
  { path: 'src/main/java/com/core/ParityService.java', content: PARITY_SERVICE },
  { path: 'src/test/java/com/core/ParityServiceTest.java', content: PARITY_TEST }
];

function createInMemoryDb(manifests) {
  const memDb = new Database(':memory:');
  memDb.exec(`
    CREATE TABLE coding_challenges (id TEXT PRIMARY KEY, slug TEXT UNIQUE, manifest_json TEXT NOT NULL);
    CREATE TABLE coding_submissions (
      id TEXT PRIMARY KEY, challenge_id TEXT NOT NULL, user_id TEXT NOT NULL, files_json TEXT,
      active_phase INTEGER DEFAULT 1, status TEXT, score INTEGER, evaluation_json TEXT,
      time_spent_seconds INTEGER DEFAULT 0, updated_at TEXT
    );
  `);
  const insert = memDb.prepare('INSERT INTO coding_challenges (id, slug, manifest_json) VALUES (?, ?, ?)');
  for (const m of manifests) insert.run(m.id, m.slug, JSON.stringify(m));
  return memDb;
}

function manifestOf(id, extra = {}) {
  return {
    id, slug: `${id}-slug`, title: `Assertion Probe ${id}`, category: 'machine_coding',
    track: 'core', badge: 'Kata', difficulty: 'Senior', targetStack: 'Java 21 LTS',
    timeLimitMinutes: 30, shortDescription: 'Spec 74 T12 assertion probe fixture',
    instructionsMarkdown: 'Implement the service', workspaceFiles: [], ...extra
  };
}

function stubLlmJudge() {
  return async () => ({
    compilationStatus: { isCompilable: true, syntaxErrors: [] },
    virtualExecutionResult: { passCount: 2, failCount: 0, testCases: [] },
    concurrencyAnalysis: { hasRaceConditions: false, hasJmmVisibilityIssues: false, hasCarrierThreadPinning: false, findings: [] },
    architecturalCompliance: { isSolidCompliant: true, springBootBestPracticesViolations: [], modernJava21IdiomAdoption: ['Records'] },
    scoreBreakdown: { correctnessScore: 90, concurrencyScore: 90, architectureScore: 90, modernIdiomsScore: 90, overallScore: 90, summaryReview: 'Stub judge.' },
    evaluationTimestamp: new Date().toISOString(), astSignalsSummary: []
  });
}

async function runSession(repo, challengeId, userId, files) {
  const session = new ChallengeEvaluationSession({ submissionRepo: repo, llmJudge: stubLlmJudge() });
  const events = [];
  for await (const ev of session.runGates({ challengeId, userId, codeFiles: files, activePhase: 1, timeSpentSeconds: 10 })) {
    events.push(ev);
  }
  return { session, events, verdict: session.getTerminalVerdict() };
}

const findGate = (events, gate) => events.find((e) => e.gate === gate && e.status !== 'RUNNING');

async function testBaselineProbeOk() {
  console.log('=== 1. Real baseline probe: JUnit + AssertJ + assertAll + assertThrows ===');
  const res = await JvmExecutionService.execute({ files: CALC_FILES, skipPreScan: true });
  assert.strictEqual(res.isCompilable, true, `compile failed: ${JSON.stringify(res.syntaxErrors)}`);
  assert.strictEqual(res.success, true, `baseline failed: ${res.error}`);
  assert.strictEqual(res.failedCount, 0);
  assert(res.assertionProbe, 'baseline response must carry assertionProbe');
  assert.strictEqual(res.assertionProbe.status, 'OK', `probe=${JSON.stringify(res.assertionProbe)}`);
  assert(res.assertionProbe.sites.length >= 5, `expected >=5 sites, got ${res.assertionProbe.sites.length}`);
  assert(res.assertionProbe.sites.every((s) => s.executedInBaseline === true), 'all baseline sites executed');
  assert.strictEqual(res.assertionProbe.unexecutedSites, undefined);
  assert(res.assertionProbe.sites.every((s) => s.file === 'com.core.CalculatorTest'), 'sites use FQN file keys');
  assert(res.assertionProbe.sites.every((s) => s.line > 0), 'sites carry 1-based lines');
  console.log(`  ? ${res.assertionProbe.sites.length} assertion sites instrumented and executed`);
}

async function testUntakenBranchFlagged() {
  console.log('=== 2. Untaken branch: unexecuted assertion site fails probe ===');
  const res = await JvmExecutionService.execute({ files: FLAG_FILES, skipPreScan: true });
  assert.strictEqual(res.success, true, `baseline must still pass tests: ${res.error}`);
  assert(res.assertionProbe, 'probe missing');
  assert.strictEqual(res.assertionProbe.status, 'FAILED');
  assert.strictEqual(res.assertionProbe.code, 'ASSERTION_SITES_UNEXECUTED');
  const unexecuted = res.assertionProbe.unexecutedSites || [];
  assert.strictEqual(unexecuted.length, 1, `expected one unexecuted site: ${JSON.stringify(res.assertionProbe)}`);
  assert.strictEqual(unexecuted[0].file, 'com.core.FlagServiceTest');
  assert.strictEqual(unexecuted[0].executedInBaseline, false);
  assert.strictEqual(res.assertionProbe.sites.filter((s) => s.executedInBaseline).length, 1);
  console.log('  ? untaken branch site reported as unexecuted');
}

async function testParameterizedUnionExemption() {
  console.log('=== 3. @ParameterizedTest union: sites reached by any invocation are executed ===');
  const res = await JvmExecutionService.execute({ files: PARITY_FILES, skipPreScan: true });
  assert.strictEqual(res.success, true, `baseline failed: ${res.error}`);
  assert.strictEqual(res.failedCount, 0);
  assert(res.assertionProbe, 'probe missing');
  assert.strictEqual(res.assertionProbe.status, 'OK', `probe=${JSON.stringify(res.assertionProbe)}`);
  assert.strictEqual(res.assertionProbe.sites.length, 2);
  assert(res.assertionProbe.sites.every((s) => s.executedInBaseline === true),
    'both branch sites must count as executed across invocations');
  assert.strictEqual(res.assertionProbe.unexecutedSites, undefined);
  console.log('  ? branch-union across parameterized invocations marked executed');
}

async function testMutationPipelineIgnoresProbe() {
  console.log('=== 4. Mutation pipeline never runs the assertion probe ===');
  const raw = await JvmDaemonClient.runCompiler(JSON.stringify({
    files: FLAG_FILES,
    mutants: [{
      id: 'm_default_value', name: 'default value becomes 4',
      file: 'src/main/java/com/core/FlagService.java', line: 5,
      mutatedContent: FLAG_SERVICE.replace('return 3;', 'return 4;')
    }]
  }), 15000);
  assert.strictEqual(raw.error, undefined, `daemon error: ${raw.error}`);
  const parsed = JSON.parse(raw.output);
  assert.strictEqual(parsed.isMutationRun, true);
  assert.strictEqual(parsed.baselinePassed, true, `mutation baseline must pass without probe gate: ${parsed.error}`);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(parsed, 'assertionProbe'), false,
    'mutant pipeline output must not contain assertionProbe');
  assert.strictEqual(parsed.killedCount, 1, `mutant should be killed: ${JSON.stringify(parsed)}`);
  console.log('  ? mutant baseline ignores untaken-branch probe and omits assertionProbe');
}

async function testRequiredSessionFailsOnUnexecuted() {
  console.log('=== 5. Session required probe: Gate 1 fails closed on unexecuted site ===');
  const db = createInMemoryDb([manifestOf('kata_probe_required', { assertionProbeRequired: true })]);
  const repo = new ChallengeSubmissionRepository(db);
  const { events, verdict } = await runSession(repo, 'kata_probe_required', 'u_req', FLAG_FILES);
  const gate1 = findGate(events, 'JVM_UNIT_TESTS');
  assert(gate1, `missing Gate 1 event: ${JSON.stringify(events)}`);
  assert.strictEqual(gate1.status, 'FAILED');
  assert.strictEqual(gate1.payload.code, 'ASSERTION_SITES_UNEXECUTED');
  assert(gate1.payload.assertionProbe && gate1.payload.assertionProbe.status === 'FAILED');
  assert(String(gate1.payload.error || '').includes('ASSERTION_SITES_UNEXECUTED'), gate1.payload.error);
  assert.strictEqual(verdict.status, 'FAILED');
  assert.strictEqual(verdict.score, 0);
  const row = db.prepare('SELECT * FROM coding_submissions WHERE challenge_id = ? AND user_id = ?')
    .get('kata_probe_required', 'u_req');
  assert(row, 'Gate 1 probe failure must persist a row');
  assert.strictEqual(row.status, 'FAILED');
  const evalJson = JSON.parse(row.evaluation_json);
  assert.strictEqual(evalJson.schemaVersion, 2);
  assert.strictEqual(evalJson.assertionProbe.code, 'ASSERTION_SITES_UNEXECUTED');
  assert.strictEqual(evalJson.assertionProbe.status, 'FAILED');
  console.log('  ? required Gate 1 failure payload + canonical persistence verified');
}

async function testAdvisoryNeverChangesVerdict() {
  console.log('=== 6. Advisory probe (flag absent): unexecuted sites do not change verdict ===');
  const db = createInMemoryDb([manifestOf('kata_probe_advisory')]);
  const repo = new ChallengeSubmissionRepository(db);
  const { events, verdict } = await runSession(repo, 'kata_probe_advisory', 'u_adv', FLAG_FILES);
  const gate1 = findGate(events, 'JVM_UNIT_TESTS');
  assert(gate1, `missing Gate 1 event: ${JSON.stringify(events.map((e) => [e.gate, e.status, e.payload && e.payload.error]))}`);
  assert.strictEqual(gate1.status, 'PASSED', `advisory probe must not fail Gate 1: ${gate1.payload.error}`);
  assert(gate1.payload.assertionProbe && gate1.payload.assertionProbe.status === 'FAILED',
    'advisory Gate 1 still reports probe payload');
  assert.strictEqual(verdict.status, 'PASSED', `verdict=${verdict.status}`);
  assert.strictEqual(verdict.score, 90);
  const row = db.prepare('SELECT * FROM coding_submissions WHERE challenge_id = ? AND user_id = ?')
    .get('kata_probe_advisory', 'u_adv');
  assert.ok(row, 'PASSED row persisted');
  const evalJson = JSON.parse(row.evaluation_json);
  assert.strictEqual(evalJson.status, 'PASSED');
  assert(evalJson.assertionProbe, 'top-level canonical assertionProbe persisted');
  assert.strictEqual(evalJson.assertionProbe.code, 'ASSERTION_SITES_UNEXECUTED');
  assert.deepStrictEqual(evalJson.assertionProbe, evalJson.sandboxResult.assertionProbe);
  console.log('  ? advisory probe carried in events + persistence without altering verdict');
}

async function testUnavailableCollision() {
  console.log('=== 7. Required probe unavailable via real runtime FQN collision ===');
  const db = createInMemoryDb([manifestOf('kata_probe_unavailable', { assertionProbeRequired: true })]);
  const repo = new ChallengeSubmissionRepository(db);
  const files = [
    CALC_FILES[0],
    { path: 'src/main/java/com/assessment/sandbox/AssertionProbeRuntime.java', content: RUNTIME_COLLISION },
    CALC_FILES[1]
  ];
  const { events, verdict } = await runSession(repo, 'kata_probe_unavailable', 'u_unavail', files);
  const gate1 = findGate(events, 'JVM_UNIT_TESTS');
  assert(gate1, 'missing Gate 1 event');
  assert.strictEqual(gate1.status, 'FAILED', `expected Gate 1 failure: ${JSON.stringify(gate1.payload)}`);
  assert.strictEqual(gate1.payload.code, 'ASSERTION_PROBE_UNAVAILABLE');
  assert.strictEqual(gate1.payload.assertionProbe.status, 'FAILED');
  assert.deepStrictEqual(gate1.payload.assertionProbe.sites, []);
  assert(String(gate1.payload.error || '').includes('ASSERTION_PROBE_UNAVAILABLE'), gate1.payload.error);
  assert.strictEqual(verdict.status, 'FAILED');
  const row = db.prepare('SELECT * FROM coding_submissions WHERE challenge_id = ? AND user_id = ?')
    .get('kata_probe_unavailable', 'u_unavail');
  assert(row && row.status === 'FAILED');
  const evalJson = JSON.parse(row.evaluation_json);
  assert.strictEqual(evalJson.assertionProbe.code, 'ASSERTION_PROBE_UNAVAILABLE');
  console.log('  ? runtime collision degrades to fail-closed unavailable probe');
}

function testGateUnitMatrix() {
  console.log('=== 8. AssertionProbeGate fail-closed & advisory matrix ===');
  const okSite = { file: 'T.java', line: 4, column: 5, executedInBaseline: true };
  const badSite = { file: 'T.java', line: 9, column: 7, executedInBaseline: false };
  assert.strictEqual(evaluateAssertionProbeGate(undefined, undefined).passed, true);
  assert.strictEqual(evaluateAssertionProbeGate({ assertionProbeRequired: false }, { assertionProbe: { status: 'FAILED', sites: [] } }).passed, true,
    'explicit false flag stays advisory');
  assert.strictEqual(evaluateAssertionProbeGate({}, { assertionProbe: { status: 'FAILED', sites: [] } }).passed, true,
    'absent flag stays advisory');
  const missing = evaluateAssertionProbeGate({ assertionProbeRequired: true }, {});
  assert.strictEqual(missing.passed, false);
  assert.strictEqual(missing.code, 'ASSERTION_PROBE_UNAVAILABLE');
  const malformed = evaluateAssertionProbeGate({ assertionProbeRequired: true }, { assertionProbe: { status: 'OK', sites: [{ file: 'T.java' }] } });
  assert.strictEqual(malformed.passed, false);
  assert.strictEqual(malformed.code, 'ASSERTION_PROBE_UNAVAILABLE');
  const emptyFailed = evaluateAssertionProbeGate({ assertionProbeRequired: true }, { assertionProbe: { status: 'FAILED', sites: [] } });
  assert.strictEqual(emptyFailed.passed, false);
  assert.strictEqual(emptyFailed.code, 'ASSERTION_PROBE_UNAVAILABLE');
  const unexecuted = evaluateAssertionProbeGate(
    { assertionProbeRequired: true },
    { assertionProbe: { status: 'FAILED', sites: [okSite, badSite], unexecutedSites: [badSite], code: 'ASSERTION_SITES_UNEXECUTED' } }
  );
  assert.strictEqual(unexecuted.passed, false);
  assert.strictEqual(unexecuted.code, 'ASSERTION_SITES_UNEXECUTED');
  assert(String(unexecuted.error).includes('T.java:9'), unexecuted.error);
  assert(String(unexecuted.error).includes('1 assertion site(s)'), `duplicate site must be deduplicated: ${unexecuted.error}`);
  const passed = evaluateAssertionProbeGate({ assertionProbeRequired: true }, { assertionProbe: { status: 'OK', sites: [okSite] } });
  assert.strictEqual(passed.passed, true);
  assert.strictEqual(passed.required, true);
  console.log('  ? gate matrix accepts advisory/OK and rejects missing/malformed/unexecuted');
}

function testHistoricalRowCompatibility(db) {
  console.log('=== 9. Historical v2 rows without assertionProbe remain readable ===');
  db.prepare('INSERT INTO coding_submissions (id, challenge_id, user_id, files_json, active_phase, status, score, evaluation_json, time_spent_seconds, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('sub_historical_probe', 'kata_probe_advisory', 'u_historical', '[]', 1, 'FAILED', 25,
      JSON.stringify({
        schemaVersion: 2, status: 'FAILED',
        compilationStatus: { isCompilable: true, syntaxErrors: [] },
        mutationScore: { killedMutants: 1, totalMutants: 4, percentage: 25 },
        scoreBreakdown: { overallScore: 25, summaryReview: 'historical row' }
      }), 12, '2025-01-01T00:00:00.000Z');
  const row = db.prepare('SELECT * FROM coding_submissions WHERE id = ?').get('sub_historical_probe');
  const evaluation = JSON.parse(row.evaluation_json);
  assert.strictEqual(evaluation.schemaVersion, 2);
  assert.strictEqual(evaluation.assertionProbe, undefined, 'historical row carries no probe');
  assert.strictEqual(evaluation.mutationScore.percentage, 25);
  console.log('  ? historical row parses unchanged');
}

(async () => {
  await testBaselineProbeOk();
  await testUntakenBranchFlagged();
  await testParameterizedUnionExemption();
  await testMutationPipelineIgnoresProbe();
  await testRequiredSessionFailsOnUnexecuted();
  await testAdvisoryNeverChangesVerdict();
  await testUnavailableCollision();
  testGateUnitMatrix();
  testHistoricalRowCompatibility(createInMemoryDb([]));
  console.log('\nALL SPEC 74 T12 ASSERTION PROBE TESTS PASSED!');
})().catch((err) => {
  console.error('T12 assertion probe test failed:', err);
  process.exit(1);
});
