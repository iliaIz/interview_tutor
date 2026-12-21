/**
 * Spec 74 P3 / T13: observe-only Refactor-Resilience Probe, real fixture loader & telemetry.
 * Real-wire: real daemon / JvmMutationEngine / SQLite repository / fs fixture files.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

const { JvmMutationEngine } = require('../dist/services/sandbox/JvmMutationEngine');
const { ChallengeEvaluationSession } = require('../dist/services/sandbox/ChallengeEvaluationSession');
const { ChallengeSubmissionRepository } = require('../dist/services/sandbox/ChallengeSubmissionRepository');
const {
  loadRefactorResilienceFixture,
  validateRefactorResilienceFixture,
  runGoldenRefactorResilienceProbe
} = require('../dist/services/sandbox/RefactorResilienceProbe');

const SERVICE_PATH = 'src/main/java/com/core/PriceService.java';
const TEST_PATH = 'src/test/java/com/core/PriceServiceTest.java';
const SERVICE = `package com.core;
public class PriceService {
    public int finalPrice(int price, int discount) {
        return price - discount;
    }
}`;
const REFACTORED_OK = `package com.core;
public class PriceService {
    public int finalPrice(int price, int discount) {
        int base = price;
        int rebate = discount;
        return base - rebate;
    }
}`;
const REFACTORED_BUGGY = `package com.core;
public class PriceService {
    // REFACTORY_MARKER_7731
    public int finalPrice(int price, int discount) {
        int base = price;
        int rebate = discount;
        return base - rebate - 1;
    }
}`;
const GOLDEN_TEST = `package com.core;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.assertEquals;
public class PriceServiceTest {
    @Test void appliesDiscount() {
        assertEquals(90, new PriceService().finalPrice(100, 10));
    }
}`;
const MUTANT_KILLED = {
  id: 'm_sub_add',
  name: 'subtract becomes add',
  file: SERVICE_PATH,
  line: 4,
  mutatedContent: SERVICE.replace('return price - discount;', 'return price + discount;')
};
const MUTANT_SURVIVED = {
  id: 'm_harmless',
  name: 'local base init',
  file: SERVICE_PATH,
  line: 4,
  mutatedContent: SERVICE.replace('return price - discount;', 'return (price + 0) - discount;')
};
const MARKER = 'REFACTORY_MARKER_7731';

function makeFixtureDir(kataId, fixture) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refactor-probe-'));
  if (fixture !== undefined) {
    fs.writeFileSync(path.join(dir, `${kataId}.json`), JSON.stringify(fixture), 'utf-8');
  }
  return dir;
}

function fixtureOf(kataId, refactoredContent) {
  return {
    fixtureId: `fixture_${kataId}`,
    description: 'Semantics-preserving refactor of PriceService',
    refactoredWorkspaceFiles: [{ path: SERVICE_PATH, content: refactoredContent }]
  };
}

function manifestOf(id, extra = {}) {
  return {
    id, slug: `${id}-slug`, title: `Refactor Probe ${id}`, category: 'machine_coding',
    track: 'core', badge: 'Kata', difficulty: 'Senior', targetStack: 'Java 21 LTS',
    timeLimitMinutes: 30, shortDescription: 'Spec 74 T13 refactor probe fixture',
    instructionsMarkdown: 'Implement PriceService',
    workspaceFiles: [
      { path: SERVICE_PATH, content: SERVICE },
      { path: TEST_PATH, content: GOLDEN_TEST }
    ],
    referenceSolutionFiles: [],
    requiredMutationScore: 80,
    mutants: [MUTANT_KILLED],
    ...extra
  };
}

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

function stubLlmJudge() {
  return async () => ({
    compilationStatus: { isCompilable: true, syntaxErrors: [] },
    virtualExecutionResult: { passCount: 1, failCount: 0, testCases: [] },
    concurrencyAnalysis: { hasRaceConditions: false, hasJmmVisibilityIssues: false, hasCarrierThreadPinning: false, findings: [] },
    architecturalCompliance: { isSolidCompliant: true, springBootBestPracticesViolations: [], modernJava21IdiomAdoption: ['Records'] },
    scoreBreakdown: { correctnessScore: 90, concurrencyScore: 90, architectureScore: 90, modernIdiomsScore: 90, overallScore: 90, summaryReview: 'Stub judge.' },
    evaluationTimestamp: new Date().toISOString(), astSignalsSummary: []
  });
}

async function runSession(repo, challengeId, userId, files, fixturesDir) {
  const session = new ChallengeEvaluationSession({
    submissionRepo: repo,
    llmJudge: stubLlmJudge(),
    ...(fixturesDir ? { refactorResilienceFixturesDir: fixturesDir } : {})
  });
  const events = [];
  for await (const ev of session.runGates({ challengeId, userId, codeFiles: files, activePhase: 1, timeSpentSeconds: 10 })) {
    events.push(ev);
  }
  return { events, verdict: session.getTerminalVerdict() };
}

const findGate = (events, gate) => events.find((e) => e.gate === gate && e.status !== 'RUNNING');
const candidateFiles = () => [
  { path: SERVICE_PATH, content: SERVICE },
  { path: TEST_PATH, content: GOLDEN_TEST }
];

function testFixtureValidation() {
  console.log('=== 1. Fixture schema validation & fail-closed missing refactoredWorkspaceFiles ===');
  const valid = validateRefactorResilienceFixture(fixtureOf('k1', REFACTORED_OK));
  assert.strictEqual(valid.ok, true);
  assert.strictEqual(valid.fixture.fixtureId, 'fixture_k1');
  assert.strictEqual(valid.fixture.refactoredWorkspaceFiles.length, 1);

  const missing = validateRefactorResilienceFixture({ fixtureId: 'f', description: 'd' });
  assert.strictEqual(missing.ok, false);
  assert(String(missing.error).includes('refactoredWorkspaceFiles'), missing.error);

  const empty = validateRefactorResilienceFixture({ fixtureId: 'f', description: 'd', refactoredWorkspaceFiles: [] });
  assert.strictEqual(empty.ok, false);
  assert(String(empty.error).includes('non-empty'), empty.error);

  const unsafe = validateRefactorResilienceFixture(fixtureOf('f', REFACTORED_OK).refactoredWorkspaceFiles
    ? { ...fixtureOf('f', REFACTORED_OK), refactoredWorkspaceFiles: [{ path: '../evil.java', content: 'x' }] }
    : {});
  assert.strictEqual(unsafe.ok, false);

  const dup = validateRefactorResilienceFixture({
    ...fixtureOf('f', REFACTORED_OK),
    refactoredWorkspaceFiles: [
      { path: SERVICE_PATH, content: REFACTORED_OK },
      { path: SERVICE_PATH, content: REFACTORED_OK }
    ]
  });
  assert.strictEqual(dup.ok, false);

  const dir = makeFixtureDir('k_real', fixtureOf('k_real', REFACTORED_OK));
  const loaded = loadRefactorResilienceFixture('k_real', dir);
  assert.strictEqual(loaded.ok, true, loaded.error);
  assert.strictEqual(loaded.fixture.fixtureId, 'fixture_k_real');

  const absent = loadRefactorResilienceFixture('k_absent', dir);
  assert.strictEqual(absent.ok, false);
  assert(String(absent.error).includes('REFACTOR_FIXTURE_MISSING'), absent.error);

  const badJsonDir = fs.mkdtempSync(path.join(os.tmpdir(), 'refactor-probe-'));
  fs.writeFileSync(path.join(badJsonDir, 'k_bad.json'), '{not json', 'utf-8');
  const badJson = loadRefactorResilienceFixture('k_bad', badJsonDir);
  assert.strictEqual(badJson.ok, false);
  assert(String(badJson.error).includes('REFACTOR_FIXTURE_INVALID'), badJson.error);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(badJsonDir, { recursive: true, force: true });
  console.log('  ? fixture validation accepts valid fixture and rejects missing/unsafe/duplicate/invalid JSON');
}

async function testGoldenProbePassAndFail() {
  console.log('=== 2. Golden probe real-wire: PASS, below-threshold FAIL, buggy refactor FAIL, missing fixture FAIL ===');
  const okDir = makeFixtureDir('k_golden_ok', fixtureOf('k_golden_ok', REFACTORED_OK));
  const ok = await runGoldenRefactorResilienceProbe({
    manifest: manifestOf('k_golden_ok'), fixturesDir: okDir
  });
  assert.strictEqual(ok.status, 'PASSED', `golden probe failed: ${ok.error}`);
  assert.strictEqual(ok.mode, 'observe_only');
  assert.strictEqual(ok.baselinePassed, true);
  assert.strictEqual(ok.stillbornCount, 0);
  assert(ok.mutationScore >= 80, `golden score=${ok.mutationScore}`);

  const weakManifest = manifestOf('k_golden_weak', { mutants: [MUTANT_KILLED, MUTANT_SURVIVED] });
  const weakDir = makeFixtureDir('k_golden_weak', fixtureOf('k_golden_weak', REFACTORED_OK));
  const weak = await runGoldenRefactorResilienceProbe({ manifest: weakManifest, fixturesDir: weakDir });
  assert.strictEqual(weak.status, 'FAILED', `below-threshold golden must fail: ${JSON.stringify(weak)}`);
  assert.strictEqual(weak.baselinePassed, true);
  assert(weak.mutationScore < 80, `expected score < 80, got ${weak.mutationScore}`);
  assert(String(weak.error).includes('below requiredMutationScore'), weak.error);

  const buggyDir = makeFixtureDir('k_golden_buggy', fixtureOf('k_golden_buggy', REFACTORED_BUGGY));
  const buggy = await runGoldenRefactorResilienceProbe({
    manifest: manifestOf('k_golden_buggy'), fixturesDir: buggyDir
  });
  assert.strictEqual(buggy.status, 'FAILED', `buggy refactor must fail: ${JSON.stringify(buggy)}`);
  assert.strictEqual(buggy.baselinePassed, false);
  assert(String(buggy.error).includes('baseline failed'), buggy.error);

  const missing = await runGoldenRefactorResilienceProbe({
    manifest: manifestOf('k_golden_absent'), fixturesDir: okDir
  });
  assert.strictEqual(missing.status, 'FAILED');
  assert(String(missing.error).includes('REFACTOR_FIXTURE_MISSING'), missing.error);
  for (const d of [okDir, weakDir, buggyDir]) fs.rmSync(d, { recursive: true, force: true });
  console.log('  ? golden probe passes only with baseline pass, zero stillborn, score >= required');
}

async function testCandidateObserveOnly() {
  console.log('=== 3. Candidate probe observe-only: PASSED/FAILED telemetry, score/verdict unchanged, no fixture leak ===');
  const okDir = makeFixtureDir('k_cand_ok', fixtureOf('k_cand_ok', REFACTORED_OK));
  const okDb = createInMemoryDb([manifestOf('k_cand_ok', { refactorResilienceProbe: true })]);
  const okRepo = new ChallengeSubmissionRepository(okDb);
  const okRun = await runSession(okRepo, 'k_cand_ok', 'u_probe_ok', candidateFiles(), okDir);
  const okGate3 = findGate(okRun.events, 'MUTATION_TESTS');
  assert.strictEqual(okGate3.status, 'PASSED', `Gate 3 failed: ${JSON.stringify(okGate3.payload)}`);
  assert.strictEqual(okRun.verdict.status, 'PASSED');
  const okProbe = okGate3.payload.mutationScore.refactorResilienceProbe;
  assert(okProbe, 'Gate 3 mutationScore must carry candidate refactor probe');
  assert.strictEqual(okProbe.status, 'PASSED', `candidate probe=${JSON.stringify(okProbe)}`);
  assert.strictEqual(okProbe.mode, 'observe_only');
  assert.strictEqual(okProbe.fixtureId, 'fixture_k_cand_ok');

  const buggyDir = makeFixtureDir('k_cand_buggy', fixtureOf('k_cand_buggy', REFACTORED_BUGGY));
  const buggyDb = createInMemoryDb([manifestOf('k_cand_buggy', { refactorResilienceProbe: true })]);
  const buggyRepo = new ChallengeSubmissionRepository(buggyDb);
  const buggyRun = await runSession(buggyRepo, 'k_cand_buggy', 'u_probe_bad', candidateFiles(), buggyDir);
  const buggyGate3 = findGate(buggyRun.events, 'MUTATION_TESTS');
  assert.strictEqual(buggyGate3.status, 'PASSED', `probe FAILED must not fail Gate 3: ${JSON.stringify(buggyGate3.payload)}`);
  const buggyProbe = buggyGate3.payload.mutationScore.refactorResilienceProbe;
  assert.strictEqual(buggyProbe.status, 'FAILED', `buggy probe=${JSON.stringify(buggyProbe)}`);
  assert.strictEqual(buggyProbe.mode, 'observe_only');
  assert.strictEqual(buggyProbe.baselinePassed, false);
  assert.strictEqual(buggyGate3.payload.mutationScore.percentage, 100, 'mutationScore unchanged by probe');
  assert.strictEqual(buggyRun.verdict.status, 'PASSED', 'verdict unchanged by probe');

  const ctrlDb = createInMemoryDb([manifestOf('k_cand_ctrl')]);
  const ctrlRepo = new ChallengeSubmissionRepository(ctrlDb);
  const ctrlRun = await runSession(ctrlRepo, 'k_cand_ctrl', 'u_probe_ctrl', candidateFiles());
  const ctrlGate3 = findGate(ctrlRun.events, 'MUTATION_TESTS');
  assert.strictEqual(ctrlGate3.payload.mutationScore.refactorResilienceProbe, undefined,
    'manifest without flag must not run/record probe');
  assert.strictEqual(buggyGate3.payload.mutationScore.percentage, ctrlGate3.payload.mutationScore.percentage);
  assert.strictEqual(buggyRun.verdict.status, ctrlRun.verdict.status);
  assert.strictEqual(buggyRun.verdict.score, ctrlRun.verdict.score);

  const row = buggyDb.prepare('SELECT * FROM coding_submissions WHERE challenge_id = ? AND user_id = ?')
    .get('k_cand_buggy', 'u_probe_bad');
  assert(row, 'Gate 5 must persist row');
  const evalJson = JSON.parse(row.evaluation_json);
  assert.strictEqual(evalJson.schemaVersion, 2);
  assert.strictEqual(evalJson.status, 'PASSED');
  assert.deepStrictEqual(evalJson.refactorResilienceProbe, buggyProbe);
  assert.deepStrictEqual(evalJson.mutationScore.refactorResilienceProbe, buggyProbe);
  assert.strictEqual(evalJson.mutationScore.percentage, 100, 'persisted mutationScore unchanged by probe');
  assert(!row.evaluation_json.includes(MARKER), 'fixture refactored source must never leak into persisted payload');
  assert(!String(row.files_json).includes(MARKER), 'candidate workspace files must never contain fixture source');
  for (const d of [okDir, buggyDir]) fs.rmSync(d, { recursive: true, force: true });
  console.log('  ? observe-only probe persisted/telemetered, score/threshold/verdict unchanged, fixture source not leaked');
}

async function testCandidateMissingFixtureFailsClosedTelemetry() {
  console.log('=== 4. Candidate probe with missing fixture -> FAILED telemetry, verdict/score still unchanged ===');
  const db = createInMemoryDb([manifestOf('k_cand_missing', { refactorResilienceProbe: true })]);
  const repo = new ChallengeSubmissionRepository(db);
  const emptyDir = makeFixtureDir('k_cand_missing', undefined);
  const { events, verdict } = await runSession(repo, 'k_cand_missing', 'u_missing', candidateFiles(), emptyDir);
  const gate3 = findGate(events, 'MUTATION_TESTS');
  assert.strictEqual(gate3.status, 'PASSED', `Gate 3 failed: ${JSON.stringify(gate3.payload)}`);
  const probe = gate3.payload.mutationScore.refactorResilienceProbe;
  assert.strictEqual(probe.status, 'FAILED');
  assert.strictEqual(probe.mode, 'observe_only');
  assert(String(probe.error).includes('REFACTOR_FIXTURE_MISSING'), probe.error);
  assert.strictEqual(verdict.status, 'PASSED');
  assert.strictEqual(gate3.payload.mutationScore.percentage, 100);
  fs.rmSync(emptyDir, { recursive: true, force: true });
  console.log('  ? missing fixture fails closed in telemetry without altering candidate score/verdict');
}

(async () => {
  testFixtureValidation();
  await testGoldenProbePassAndFail();
  await testCandidateObserveOnly();
  await testCandidateMissingFixtureFailsClosedTelemetry();
  console.log('\nALL SPEC 74 T13 REFACTOR-RESILIENCE PROBE TESTS PASSED!');
})().catch((err) => {
  console.error('T13 refactor resilience probe test failed:', err);
  process.exit(1);
});
