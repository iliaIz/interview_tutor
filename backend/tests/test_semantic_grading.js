/**
 * Spec 72 P2b / T06: semantic_v2 scoring, oracle diversity, hard gates and legacy dual contract.
 * Real-wire: ChallengeEvaluationSession Gate 2/3 with real JvmMutationEngine, real daemon,
 * real compiler-grade analyzers, and real SQLite repository. Zero internal mocks.
 */
const assert = require('assert');
const Database = require('better-sqlite3');

const { ChallengeEvaluationSession } = require('../dist/services/sandbox/ChallengeEvaluationSession');
const { ChallengeSubmissionRepository } = require('../dist/services/sandbox/ChallengeSubmissionRepository');
const { JvmMutationEngine } = require('../dist/services/sandbox/JvmMutationEngine');
const { computeSemanticScore, computeOracleDiversity } = require('../dist/services/sandbox/SemanticGrading');

const BILLING_SERVICE = `package com.core;
public class BillingService {
    public int applyDiscount(int amount, int code) {
        if (amount <= 0 || code < 0) {
            throw new IllegalArgumentException("invalid amount or code");
        }
        return amount - code;
    }
}`;

const BILLING_TEST = `package com.core;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
public class BillingServiceTest {
    @Test void rejectsInvalidInputs() {
        BillingService service = new BillingService();
        assertThrows(Exception.class, () -> service.applyDiscount(0, 1));
        assertThrows(Exception.class, () -> service.applyDiscount(1, -1));
        assertThrows(Exception.class, () -> service.applyDiscount(0, -1));
    }
    @Test void appliesDiscount() {
        assertEquals(8, new BillingService().applyDiscount(10, 2));
    }
}`;

const CALIBRATION_FILES = [
  { path: 'src/main/java/com/core/BillingService.java', content: BILLING_SERVICE },
  { path: 'src/test/java/com/core/BillingServiceTest.java', content: BILLING_TEST }
];

function billingMutant(id, methodBody) {
  return {
    id,
    name: id,
    file: 'src/main/java/com/core/BillingService.java',
    line: 1,
    mutatedContent: `package com.core;
public class BillingService {
    public int applyDiscount(int amount, int code) {
${methodBody}
    }
}`
  };
}

const GUARD = `        if (amount <= 0 || code < 0) {
            throw new IllegalArgumentException("invalid amount or code");
        }`;

const EXPLICIT_MUTANTS = [
  billingMutant('m_return_plus_one', `${GUARD}\n        return amount - code + 1;`),
  billingMutant('m_add_instead_of_subtract', `${GUARD}\n        return amount + code;`),
  billingMutant('m_boundary_strict', `        if (amount < 0 || code < 0) {
            throw new IllegalArgumentException("invalid amount or code");
        }\n        return amount - code;`),
  billingMutant('m_code_threshold', `        if (amount <= 0 || code < -100) {
            throw new IllegalArgumentException("invalid amount or code");
        }\n        return amount - code;`)
];

const CRASH_MUTANT = billingMutant(
  'm_divide_by_zero',
  `${GUARD}\n        return (amount - code) / 0;`
);

// Interruptible hang: an uninterruptible busy loop leaks a pinned carrier thread in the
// resident daemon and starves subsequent baseline runs (observed on CI at test 6).
const TIMEOUT_MUTANT = billingMutant(
  'm_infinite_loop',
  `${GUARD}\n        try { Thread.sleep(60000L); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }\n        return amount - code;`
);

const STILLBORN_MUTANT = billingMutant(
  'm_uncompilable',
  `        return "not-an-int";`
);

function createInMemoryDb(manifests) {
  const memDb = new Database(':memory:');
  memDb.exec(`
    CREATE TABLE coding_challenges (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE,
      manifest_json TEXT NOT NULL
    );
    CREATE TABLE coding_submissions (
      id TEXT PRIMARY KEY,
      challenge_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      files_json TEXT,
      active_phase INTEGER DEFAULT 1,
      status TEXT,
      score INTEGER,
      evaluation_json TEXT,
      time_spent_seconds INTEGER DEFAULT 0,
      updated_at TEXT
    );
  `);
  const insert = memDb.prepare('INSERT INTO coding_challenges (id, slug, manifest_json) VALUES (?, ?, ?)');
  for (const manifest of manifests) {
    insert.run(manifest.id, manifest.slug, JSON.stringify(manifest));
  }
  return memDb;
}

function manifestOf(id, mutants, extra = {}) {
  return {
    id,
    slug: `${id}-slug`,
    title: `Semantic Contract ${id}`,
    category: 'machine_coding',
    track: 'core',
    badge: 'Kata',
    difficulty: 'Senior',
    targetStack: 'Java 21 LTS',
    timeLimitMinutes: 30,
    shortDescription: 'Spec 72 T06 semantic grading fixture',
    instructionsMarkdown: 'Implement BillingService',
    workspaceFiles: [],
    requiredMutationScore: 80,
    mutants,
    ...extra
  };
}

function stubLlmJudge() {
  return async () => ({
    compilationStatus: { isCompilable: true, syntaxErrors: [] },
    virtualExecutionResult: { passCount: 2, failCount: 0, testCases: [] },
    concurrencyAnalysis: { hasRaceConditions: false, hasJmmVisibilityIssues: false, hasCarrierThreadPinning: false, findings: [] },
    architecturalCompliance: { isSolidCompliant: true, springBootBestPracticesViolations: [], modernJava21IdiomAdoption: ['Records'] },
    scoreBreakdown: { correctnessScore: 90, concurrencyScore: 90, architectureScore: 90, modernIdiomsScore: 90, overallScore: 90, summaryReview: 'Stub judge.' },
    evaluationTimestamp: new Date().toISOString(),
    astSignalsSummary: []
  });
}

async function runSession(repo, challengeId, userId, files) {
  const session = new ChallengeEvaluationSession({ submissionRepo: repo, llmJudge: stubLlmJudge() });
  const events = [];
  for await (const ev of session.runGates({
    challengeId, userId, codeFiles: files, activePhase: 1, timeSpentSeconds: 10
  })) {
    events.push(ev);
  }
  return { session, events, verdict: session.getTerminalVerdict() };
}

function findGate(events, gate, status) {
  return events.find((e) => e.gate === gate && (status ? e.status === status : e.status !== 'RUNNING'));
}

async function testCalibrationFail79(repo, db) {
  console.log('=== 1. Calibration: 4 explicit + 1 crash semantic_v2 = 79 (fail) ===');
  const { events, verdict } = await runSession(repo, 'kata_sem_calib_fail', 'u_calib_fail', CALIBRATION_FILES);

  const gate2 = findGate(events, 'AST_INVARIANTS', 'PASSED');
  assert.ok(gate2, `Gate 2 must pass with warnings only: ${JSON.stringify(events.map((e) => [e.gate, e.status, e.payload && e.payload.error]))}`);
  assert(Array.isArray(gate2.payload.qualityWarnings) && gate2.payload.qualityWarnings.length >= 3,
    'Gate 2 must surface the three OVERBROAD_EXCEPTION_ORACLE warnings');

  const gate3 = findGate(events, 'MUTATION_TESTS', 'FAILED');
  assert.ok(gate3, 'Gate 3 must FAIL at score 79 < required 80');
  const payload = gate3.payload.mutationScore;
  assert.strictEqual(payload.percentage, 79, `effective semantic score must be 79, got ${payload.percentage}`);
  assert.strictEqual(payload.gradingContract, 'semantic_v2', `gradingContract=${payload.gradingContract}`);
  assert.strictEqual(payload.explicitKills, 4, `explicitKills=${payload.explicitKills}`);
  assert.strictEqual(payload.crashKills, 1, `crashKills=${payload.crashKills}`);
  assert.strictEqual(payload.killedMutants, 5, `killedMutants=${payload.killedMutants}`);
  assert.strictEqual(payload.totalMutants, 5, `totalMutants=${payload.totalMutants}`);
  assert.strictEqual(payload.timedOutCount, 0, `timedOutCount=${payload.timedOutCount}`);
  assert.strictEqual(payload.abortedCount, 0, `abortedCount=${payload.abortedCount}`);
  assert.strictEqual(payload.oracleDiversity, 0.67, `oracleDiversity=${payload.oracleDiversity}`);
  assert.strictEqual(payload.warningPenalty, 0.6, `warningPenalty=${payload.warningPenalty}`);
  assert.strictEqual(payload.rawKillPercentage, 100, `rawKillPercentage=${payload.rawKillPercentage}`);
  assert.deepStrictEqual(Object.keys(payload.killMatrix || {}).sort(), ['appliesDiscount', 'rejectsInvalidInputs'],
    `killMatrix=${JSON.stringify(payload.killMatrix)}`);

  const broadFindings = (payload.qualityFindings || []).filter((f) => f.rule === 'OVERBROAD_EXCEPTION_ORACLE');
  assert.strictEqual(broadFindings.length, 3, `expected 3 OVERBROAD_EXCEPTION_ORACLE findings, got ${broadFindings.length}`);
  assert(broadFindings.every((f) => f.severity === 'WARNING'), 'OVERBROAD_EXCEPTION_ORACLE must be WARNING');

  assert.strictEqual(verdict.status, 'FAILED', `terminal verdict must be FAILED, got ${verdict.status}`);

  const row = db.prepare('SELECT * FROM coding_submissions WHERE challenge_id = ? AND user_id = ?')
    .get('kata_sem_calib_fail', 'u_calib_fail');
  assert.ok(row, 'Gate 3 failure must persist a submission row');
  const evalJson = JSON.parse(row.evaluation_json);
  assert.strictEqual(evalJson.schemaVersion, 2, `schemaVersion=${evalJson.schemaVersion}`);
  assert.strictEqual(evalJson.status, 'FAILED');
  assert.strictEqual(evalJson.mutationScore.percentage, 79, `persisted percentage=${evalJson.mutationScore.percentage}`);
  assert.strictEqual(evalJson.mutationScore.gradingContract, 'semantic_v2');
  assert.strictEqual(evalJson.mutationScore.explicitKills, 4);
  assert.strictEqual(evalJson.mutationScore.crashKills, 1);
  assert.strictEqual(evalJson.mutationScore.oracleDiversity, 0.67);
  assert.strictEqual(evalJson.mutationScore.warningPenalty, 0.6);
  assert(Array.isArray(evalJson.qualityFindings) && evalJson.qualityFindings.length >= 3,
    'canonical persisted evaluation must carry qualityFindings');
}

async function testCalibrationPass86(repo, db) {
  console.log('=== 2. Calibration: 4 explicit only semantic_v2 = 86 (pass) ===');
  const { events, verdict } = await runSession(repo, 'kata_sem_calib_pass', 'u_calib_pass', CALIBRATION_FILES);

  const gate3 = findGate(events, 'MUTATION_TESTS', 'PASSED');
  assert.ok(gate3, `Gate 3 must PASS at 86 >= 80: ${JSON.stringify(events.map((e) => [e.gate, e.status, e.payload && e.payload.error]))}`);
  const payload = gate3.payload.mutationScore;
  assert.strictEqual(payload.percentage, 86, `effective semantic score must be 86, got ${payload.percentage}`);
  assert.strictEqual(payload.gradingContract, 'semantic_v2');
  assert.strictEqual(payload.explicitKills, 4);
  assert.strictEqual(payload.crashKills, 0);
  assert.strictEqual(payload.oracleDiversity, 0.67);
  assert.strictEqual(payload.warningPenalty, 0.6);
  assert.strictEqual(payload.rawKillPercentage, 100);

  assert.strictEqual(verdict.status, 'PASSED', `terminal verdict must be PASSED, got ${verdict.status}`);

  const row = db.prepare('SELECT * FROM coding_submissions WHERE challenge_id = ? AND user_id = ?')
    .get('kata_sem_calib_pass', 'u_calib_pass');
  const evalJson = JSON.parse(row.evaluation_json);
  assert.strictEqual(evalJson.status, 'PASSED');
  assert.strictEqual(evalJson.mutationScore.percentage, 86);
  assert.strictEqual(evalJson.mutationScore.gradingContract, 'semantic_v2');
  assert(Array.isArray(evalJson.qualityFindings) && evalJson.qualityFindings.length >= 3);
}

async function testZeroExecutedHardGate(repo) {
  console.log('=== 3. Hard gate: zero executed baseline tests rejected ===');
  const productionOnly = [{ path: 'src/main/java/com/core/BillingService.java', content: BILLING_SERVICE }];
  const { events } = await runSession(repo, 'kata_sem_zero_executed', 'u_zero_exec', productionOnly);
  const gate3 = findGate(events, 'MUTATION_TESTS', 'FAILED');
  assert.ok(gate3, 'Gate 3 must fail when baseline executed 0 tests');
  const error = String(gate3.payload.error || '');
  assert(error.includes('BASELINE_EXECUTED_TESTS_ZERO'), `expected BASELINE_EXECUTED_TESTS_ZERO, got: ${error}`);
}

async function testSemanticHardGates() {
  console.log('=== 4. Semantic hard gates: skipped / aborted / stillborn / ERROR findings ===');
  const requiredScore = 80;
  const baseRequest = (files, mutants, extra = {}) => ({
    files, mutants, requiredScore, gradingContract: 'semantic_v2', ...extra
  });

  const skippedTest = `package com.core;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Disabled;
import static org.junit.jupiter.api.Assertions.*;
public class BillingServiceTest {
    @Test void appliesDiscount() { assertEquals(8, new BillingService().applyDiscount(10, 2)); }
    @Test @Disabled void skippedByDisabled() { assertEquals(8, new BillingService().applyDiscount(10, 2)); }
}`;
  const abortedTest = `package com.core;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Assumptions;
import static org.junit.jupiter.api.Assertions.*;
public class BillingServiceTest {
    @Test void appliesDiscount() { assertEquals(8, new BillingService().applyDiscount(10, 2)); }
    @Test void abortedByAssumption() { Assumptions.assumeTrue(false); }
}`;
  const errorFindingTest = `package com.core;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
public class BillingServiceTest {
    @Test void appliesDiscount() { assertEquals(8, new BillingService().applyDiscount(10, 2)); }
    @Test void tautology() { assertTrue(true); }
}`;

  const skipped = await JvmMutationEngine.execute(baseRequest(
    [CALIBRATION_FILES[0], { path: 'src/test/java/com/core/BillingServiceTest.java', content: skippedTest }],
    EXPLICIT_MUTANTS
  ));
  assert.strictEqual(skipped.passedThreshold, false, 'skipped tests must fail the semantic hard gates');
  assert(String(skipped.error || '').includes('SKIPPED_TESTS_PRESENT'), `expected SKIPPED_TESTS_PRESENT, got: ${skipped.error}`);

  const aborted = await JvmMutationEngine.execute(baseRequest(
    [CALIBRATION_FILES[0], { path: 'src/test/java/com/core/BillingServiceTest.java', content: abortedTest }],
    EXPLICIT_MUTANTS
  ));
  assert.strictEqual(aborted.passedThreshold, false, 'aborted tests must fail the semantic hard gates');
  assert(String(aborted.error || '').includes('ABORTED_TESTS_PRESENT'), `expected ABORTED_TESTS_PRESENT, got: ${aborted.error}`);

  const stillborn = await JvmMutationEngine.execute(baseRequest(
    CALIBRATION_FILES,
    [...EXPLICIT_MUTANTS, STILLBORN_MUTANT]
  ));
  assert.strictEqual(stillborn.passedThreshold, false, 'stillborn mutants must fail the semantic hard gates');
  assert.strictEqual(stillborn.stillbornCount, 1, `stillbornCount=${stillborn.stillbornCount}`);
  assert(String(stillborn.error || '').includes('STILLBORN_MUTANTS_PRESENT'), `expected STILLBORN_MUTANTS_PRESENT, got: ${stillborn.error}`);

  const errorFindings = await JvmMutationEngine.execute(baseRequest(
    [CALIBRATION_FILES[0], { path: 'src/test/java/com/core/BillingServiceTest.java', content: errorFindingTest }],
    EXPLICIT_MUTANTS
  ));
  assert.strictEqual(errorFindings.passedThreshold, false, 'ERROR findings must fail the semantic hard gates');
  assert(String(errorFindings.error || '').includes('QUALITY_ERROR_FINDINGS'), `expected QUALITY_ERROR_FINDINGS, got: ${errorFindings.error}`);
  assert((errorFindings.qualityFindings || []).some((f) => f.severity === 'ERROR' && f.rule === 'CONSTANT_TAUTOLOGY'),
    'CONSTANT_TAUTOLOGY ERROR finding must be reported in qualityFindings');
}

async function testTimeoutIsNotAKill() {
  console.log('=== 5. Timeout mutant weighs 0.0 and stays in N_valid ===');
  const res = await JvmMutationEngine.execute({
    files: CALIBRATION_FILES,
    mutants: [...EXPLICIT_MUTANTS, TIMEOUT_MUTANT],
    requiredScore: 80,
    gradingContract: 'semantic_v2',
    timeoutMs: 15000
  });
  assert.strictEqual(res.baselinePassed, true, `baseline must pass: ${res.error}`);
  assert.strictEqual(res.explicitKills, 4, `explicitKills=${res.explicitKills}`);
  assert.strictEqual(res.crashKills, 0, `crashKills=${res.crashKills}`);
  assert.strictEqual(res.timedOutCount, 1, `timedOutCount=${res.timedOutCount}`);
  assert.strictEqual(res.totalMutants, 5, `totalMutants=${res.totalMutants}`);
  assert.strictEqual(res.validMutants, 5, `validMutants=${res.validMutants}`);
  assert.strictEqual(res.killedCount, 4, `timeout must not be counted as killed: ${res.killedCount}`);
  assert.strictEqual(res.mutationScore, 72, `70*(4/5)+10+6 = 72, got ${res.mutationScore}`);
  assert.strictEqual(res.passedThreshold, false, '72 < 80 must fail threshold');
}

async function testOracleOverrides() {
  console.log('=== 6. Oracle diversity overrides are AST-validated ===');
  const run = (oracleDimensions) => JvmMutationEngine.execute({
    files: CALIBRATION_FILES,
    mutants: EXPLICIT_MUTANTS,
    requiredScore: 80,
    gradingContract: 'semantic_v2',
    oracleDimensions
  });

  const narrowed = await run(['VALUE_STATE_EQUALITY']);
  assert.strictEqual(narrowed.passedThreshold, true, `narrowed override must pass: ${narrowed.error}`);
  assert.strictEqual(narrowed.oracleDiversity, 1, `narrowed oracleDiversity=${narrowed.oracleDiversity}`);
  assert.strictEqual(narrowed.mutationScore, 91, `70 + 15*1 + 6 = 91, got ${narrowed.mutationScore}`);

  const emptyOverride = await run([]);
  assert.strictEqual(emptyOverride.oracleDiversity, 0.67,
    `empty override must behave as absent override, got ${emptyOverride.oracleDiversity}`);

  const notApplicable = await run(['SELECTIVE_NON_STUBBED_INTERACTION']);
  assert.strictEqual(notApplicable.passedThreshold, false, 'non-applicable override must fail closed');
  assert(String(notApplicable.error || '').includes('ORACLE_DIMENSIONS_INVALID'),
    `expected ORACLE_DIMENSIONS_INVALID, got: ${notApplicable.error}`);
  assert(String(notApplicable.error || '').includes('SELECTIVE_NON_STUBBED_INTERACTION'));

  const unknown = await run(['NOT_A_REAL_DIMENSION']);
  assert.strictEqual(unknown.passedThreshold, false, 'unknown override dimension must fail closed');
  assert(String(unknown.error || '').includes('ORACLE_DIMENSIONS_INVALID'),
    `expected ORACLE_DIMENSIONS_INVALID, got: ${unknown.error}`);
}

async function testLegacyDualContract(repo, db) {
  console.log('=== 7. Legacy contract unchanged for katas without gradingContract ===');
  const { events, verdict } = await runSession(repo, 'kata_legacy_dual', 'u_legacy', CALIBRATION_FILES);

  const gate3 = findGate(events, 'MUTATION_TESTS', 'PASSED');
  assert.ok(gate3, `legacy Gate 3 must PASS on raw formula: ${JSON.stringify(events.map((e) => [e.gate, e.status, e.payload && e.payload.error]))}`);
  const payload = gate3.payload.mutationScore;
  assert.strictEqual(payload.gradingContract, 'legacy_percentage', `gradingContract=${payload.gradingContract}`);
  assert.strictEqual(payload.percentage, 100, `legacy formula stays killed/valid*100 = 100, got ${payload.percentage}`);
  assert.strictEqual(payload.rawKillPercentage, 100, `rawKillPercentage=${payload.rawKillPercentage}`);
  assert.strictEqual(payload.explicitKills, 4);
  assert.strictEqual(payload.crashKills, 1);
  assert.strictEqual((payload.qualityFindings || []).length, 0,
    'legacy contract does not carry compiler-grade quality findings');
  assert.strictEqual(verdict.status, 'PASSED');

  const row = db.prepare('SELECT * FROM coding_submissions WHERE challenge_id = ? AND user_id = ?')
    .get('kata_legacy_dual', 'u_legacy');
  const evalJson = JSON.parse(row.evaluation_json);
  assert.strictEqual(evalJson.mutationScore.percentage, 100);
  assert.strictEqual(evalJson.mutationScore.gradingContract, 'legacy_percentage');
}

function testPureScoreAndHistoricalRows(db) {
  console.log('=== 8. Pure score math + historical row compatibility ===');
  const fail = computeSemanticScore({
    explicitKills: 4, crashKills: 1, validMutants: 5,
    oracleDiversity: computeOracleDiversity(
      ['VALUE_STATE_EQUALITY', 'TYPED_NEGATIVE_EXCEPTION', 'BOUNDARY_PARAMETERIZED_INPUT'],
      ['VALUE_STATE_EQUALITY', 'BOUNDARY_PARAMETERIZED_INPUT']
    ),
    warningCount: 3
  });
  assert.strictEqual(fail.score, 79, `calibrated fail score=${fail.score}`);
  assert.strictEqual(fail.warningPenalty, 0.6);

  const pass = computeSemanticScore({
    explicitKills: 4, crashKills: 0, validMutants: 4,
    oracleDiversity: 2 / 3, warningCount: 3
  });
  assert.strictEqual(pass.score, 86, `calibrated pass score=${pass.score}`);

  // Aborted and timed-out mutants never add weight; they only dilute N_valid.
  const aborted = computeSemanticScore({
    explicitKills: 4, crashKills: 0, validMutants: 5, oracleDiversity: 2 / 3, warningCount: 3
  });
  assert.strictEqual(aborted.score, 72, `aborted/timeout outcome score=${aborted.score}`);

  // Very high warning count clamps the penalty at 1.0 (warning component 0).
  const clamped = computeSemanticScore({
    explicitKills: 4, crashKills: 0, validMutants: 4, oracleDiversity: 1, warningCount: 9
  });
  assert.strictEqual(clamped.warningPenalty, 1, `warningPenalty=${clamped.warningPenalty}`);
  assert.strictEqual(clamped.score, 85, `70 + 15 + 0 = 85, got ${clamped.score}`);

  // Historical row written by a pre-semantic_v2 backend remains readable as-is.
  db.prepare('INSERT INTO coding_submissions (id, challenge_id, user_id, files_json, active_phase, status, score, evaluation_json, time_spent_seconds, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(
      'sub_kata_legacy_dual_u_historical',
      'kata_legacy_dual',
      'u_historical',
      '[]',
      1,
      'FAILED',
      25,
      JSON.stringify({
        schemaVersion: 2,
        status: 'FAILED',
        compilationStatus: { isCompilable: true, syntaxErrors: [] },
        mutationScore: { killedMutants: 1, totalMutants: 4, percentage: 25 },
        scoreBreakdown: { overallScore: 25, summaryReview: 'historical row' }
      }),
      12,
      '2025-01-01T00:00:00.000Z'
    );
  const historicalRow = db.prepare('SELECT * FROM coding_submissions WHERE id = ?').get('sub_kata_legacy_dual_u_historical');
  const historicalEval = JSON.parse(historicalRow.evaluation_json);
  assert.strictEqual(historicalEval.schemaVersion, 2);
  assert.strictEqual(historicalEval.mutationScore.percentage, 25);
  assert.strictEqual(historicalEval.mutationScore.gradingContract, undefined,
    'historical rows carry no gradingContract and must still parse');
  assert.strictEqual(historicalEval.qualityFindings, undefined);
}

async function run() {
  const db = createInMemoryDb([
    manifestOf('kata_sem_calib_fail', [...EXPLICIT_MUTANTS, CRASH_MUTANT], { gradingContract: 'semantic_v2' }),
    manifestOf('kata_sem_calib_pass', [...EXPLICIT_MUTANTS], { gradingContract: 'semantic_v2' }),
    manifestOf('kata_sem_zero_executed', [...EXPLICIT_MUTANTS], { gradingContract: 'semantic_v2' }),
    manifestOf('kata_legacy_dual', [...EXPLICIT_MUTANTS, CRASH_MUTANT])
  ]);
  const repo = new ChallengeSubmissionRepository(db);

  await testCalibrationFail79(repo, db);
  await testCalibrationPass86(repo, db);
  await testZeroExecutedHardGate(repo);
  await testSemanticHardGates();
  await testTimeoutIsNotAKill();
  await testOracleOverrides();
  await testLegacyDualContract(repo, db);
  testPureScoreAndHistoricalRows(db);

  console.log('\nALL SPEC 72 P2b / T06 SEMANTIC GRADING TESTS PASSED!');
}

run().catch((err) => {
  console.error('❌ T06 test failed:', err);
  process.exit(1);
});
