const assert = require('assert');
const Database = require('better-sqlite3');

console.log('========================================================================');
console.log('🧪 SPEC 43 CHALLENGE EVALUATION SESSION & REPOSITORY PORT TESTS');
console.log('========================================================================\n');

const { ChallengeEvaluationSession } = require('../dist/services/sandbox/ChallengeEvaluationSession');
const {
  ChallengeSubmissionRepository,
  validateWorkspaceFiles,
  WorkspaceValidationError
} = require('../dist/services/sandbox/ChallengeSubmissionRepository');

function createInMemoryPracticeDb() {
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
  memDb.prepare('INSERT INTO coding_challenges (id, slug, manifest_json) VALUES (?, ?, ?)').run(
    'kata_spec43',
    'kata-spec43-slug',
    JSON.stringify({
      id: 'kata_spec43',
      slug: 'kata-spec43-slug',
      title: 'Spec 43 Mutation Kata',
      category: 'machine_coding',
      track: 'core',
      badge: 'Kata',
      difficulty: 'Senior',
      targetStack: 'Java 21',
      timeLimitMinutes: 30,
      shortDescription: 'Spec 43 test challenge',
      instructionsMarkdown: 'Solve it',
      workspaceFiles: [],
      requiredMutationScore: 75,
      mutants: [{ id: 'm1', name: 'Negate condition', file: 'Main.java', line: 5 }]
    })
  );
  return memDb;
}

async function runSpec43Tests() {
  // 1. validateWorkspaceFiles boundary checks
  assert.throws(() => validateWorkspaceFiles(null), (err) => err instanceof WorkspaceValidationError && err.code === 'INVALID_FILES' && err.statusCode === 400);
  assert.throws(() => validateWorkspaceFiles([]), (err) => err instanceof WorkspaceValidationError && err.code === 'EMPTY_FILES');
  assert.doesNotThrow(() => validateWorkspaceFiles([], { allowEmpty: true }));
  const tooMany = Array.from({ length: 16 }, (_, i) => ({ path: `F${i}.java`, content: 'class F {}' }));
  assert.throws(() => validateWorkspaceFiles(tooMany), (err) => err instanceof WorkspaceValidationError && err.code === 'MAX_FILES_EXCEEDED');
  assert.throws(
    () => validateWorkspaceFiles([{ path: 'Huge.java', content: 'a'.repeat(200_001) }]),
    (err) => err instanceof WorkspaceValidationError && err.code === 'MAX_FILE_BYTES_EXCEEDED'
  );
  console.log('  ✅ validateWorkspaceFiles boundary checks passed');

  // 2. Repository manifest slug resolution + canonical v2 persistence
  const memDb = createInMemoryPracticeDb();
  const repo = new ChallengeSubmissionRepository(memDb);
  assert.strictEqual(repo.resolveCanonicalChallengeId('kata-spec43-slug'), 'kata_spec43', 'Must resolve slug -> canonical id');
  assert.ok(repo.loadManifest('kata-spec43-slug')?.title === 'Spec 43 Mutation Kata', 'Must load manifest by slug');

  // 3. Full 5-gate happy path with skipPreScan=true on Gate 3 & tenant userId forwarding to llmJudge
  let seenSkipPreScan = false;
  let seenLlmUserId = null;
  const sessionOk = new ChallengeEvaluationSession({
    submissionRepo: repo,
    jvmRunner: async () => ({
      success: true, isCompilable: true, compilationTimeMs: 12, executionTimeMs: 20, totalDurationMs: 32,
      passedCount: 2, failedCount: 0, testResults: [{ testName: 'T1', status: 'PASSED', durationMs: 5 }]
    }),
    staticAnalyzer: () => ({ passed: true, violations: [] }),
    mutationRunner: async (req) => {
      seenSkipPreScan = Boolean(req.skipPreScan);
      return {
        isMutationRun: true, baselinePassed: true, totalMutants: 4, killedCount: 4, survivedCount: 0,
        mutationScore: 100, passedThreshold: true, requiredScore: 75, executionTimeMs: 40, mutantResults: []
      };
    },
    llmJudge: async (req) => {
      seenLlmUserId = req.userId;
      return {
        compilationStatus: { isCompilable: true, syntaxErrors: [] },
        virtualExecutionResult: { passCount: 2, failCount: 0, testCases: [] },
        concurrencyAnalysis: { hasRaceConditions: false, hasJmmVisibilityIssues: false, hasCarrierThreadPinning: false, findings: [] },
        architecturalCompliance: { isSolidCompliant: true, springBootBestPracticesViolations: [], modernJava21IdiomAdoption: ['Records'] },
        scoreBreakdown: { correctnessScore: 95, concurrencyScore: 90, architectureScore: 92, modernIdiomsScore: 94, overallScore: 93, summaryReview: 'Clean.' },
        evaluationTimestamp: new Date().toISOString(),
        astSignalsSummary: []
      };
    }
  });

  const okEvents = [];
  for await (const ev of sessionOk.runGates({
    challengeId: 'kata-spec43-slug',
    userId: 'tenant_alice',
    codeFiles: [{ path: 'Main.java', content: 'public class Main {}' }],
    activePhase: 1,
    timeSpentSeconds: 95
  })) {
    okEvents.push(ev);
  }
  assert.strictEqual(seenSkipPreScan, true, 'Gate 3 mutationRunner must receive skipPreScan=true after Gate 2');
  assert.strictEqual(seenLlmUserId, 'tenant_alice', 'Gate 4 llmJudge must receive tenant userId');
  assert.strictEqual(okEvents[okEvents.length - 1].gate, 'PERSISTENCE');
  assert.strictEqual(okEvents[okEvents.length - 1].status, 'PASSED');
  assert.strictEqual(sessionOk.getTerminalVerdict()?.status, 'PASSED');

  const aliceSub = memDb.prepare('SELECT * FROM coding_submissions WHERE challenge_id = ? AND user_id = ?').get('kata_spec43', 'tenant_alice');
  assert.ok(aliceSub, 'Submission must persist under canonical challengeId for tenant_alice');
  const aliceEval = JSON.parse(aliceSub.evaluation_json);
  assert.strictEqual(aliceEval.schemaVersion, 2, 'Canonical persisted evaluation must have schemaVersion: 2');
  console.log('  ✅ Happy path port test (skipPreScan, userId propagation, v2 schema) passed');

  // 4. Gate 3 MUTATION_TESTS failure persists FAILED verdict & skips LLM judge
  let llmCalledOnMutationFail = false;
  const sessionMutFail = new ChallengeEvaluationSession({
    submissionRepo: repo,
    jvmRunner: async () => ({
      success: true, isCompilable: true, compilationTimeMs: 10, executionTimeMs: 10, totalDurationMs: 20,
      passedCount: 1, failedCount: 0, testResults: [{ testName: 'T1', status: 'PASSED', durationMs: 3 }]
    }),
    staticAnalyzer: () => ({ passed: true, violations: [] }),
    mutationRunner: async () => ({
      isMutationRun: true, baselinePassed: true, totalMutants: 4, killedCount: 1, survivedCount: 3,
      mutationScore: 25, passedThreshold: false, requiredScore: 75, executionTimeMs: 30, mutantResults: []
    }),
    llmJudge: async () => {
      llmCalledOnMutationFail = true;
      throw new Error('Should not invoke LLM on Gate 3 failure');
    }
  });

  const mutEvents = [];
  for await (const ev of sessionMutFail.runGates({
    challengeId: 'kata-spec43-slug',
    userId: 'tenant_bob',
    codeFiles: [{ path: 'Main.java', content: 'public class Main {}' }],
    activePhase: 1,
    timeSpentSeconds: 30
  })) {
    mutEvents.push(ev);
  }
  const mutFailEv = mutEvents.find((e) => e.gate === 'MUTATION_TESTS' && e.status === 'FAILED');
  assert.ok(mutFailEv, 'Must emit MUTATION_TESTS FAILED event');
  assert.ok(mutFailEv.payload?.evaluation, 'MUTATION_TESTS FAILED must attach structured evaluation payload');
  assert.strictEqual(llmCalledOnMutationFail, false, 'LLM judge must NOT be invoked when Gate 3 fails');
  assert.strictEqual(sessionMutFail.getTerminalVerdict()?.status, 'FAILED', 'getTerminalVerdict must reflect Gate 3 failure');
  assert.strictEqual(sessionMutFail.getTerminalVerdict()?.score, 25);

  const bobSub = memDb.prepare('SELECT * FROM coding_submissions WHERE challenge_id = ? AND user_id = ?').get('kata_spec43', 'tenant_bob');
  assert.ok(bobSub, 'Gate 3 FAILED must persist row in coding_submissions');
  assert.strictEqual(bobSub.status, 'FAILED');
  assert.strictEqual(bobSub.score, 25);
  assert.strictEqual(JSON.parse(bobSub.evaluation_json).schemaVersion, 2);
  console.log('  ✅ Gate 3 MUTATION_TESTS terminal persistence & early exit verified');

  // 5. Spec 66 T2: Gate 3 fails closed when mutationRunner throws (never passes or reaches LLM judge)
  let llmCalledOnThrow = false;
  const sessionMutThrow = new ChallengeEvaluationSession({
    submissionRepo: repo,
    jvmRunner: async () => ({
      success: true, isCompilable: true, compilationTimeMs: 10, executionTimeMs: 10, totalDurationMs: 20,
      passedCount: 1, failedCount: 0, testResults: [{ testName: 'T1', status: 'PASSED', durationMs: 2 }]
    }),
    staticAnalyzer: () => ({ passed: true, violations: [] }),
    mutationRunner: async () => {
      throw new Error('Resident sandbox daemon connection lost');
    },
    llmJudge: async () => {
      llmCalledOnThrow = true;
      throw new Error('LLM judge MUST NOT run when Gate 3 throws');
    }
  });

  const throwEvents = [];
  for await (const ev of sessionMutThrow.runGates({
    challengeId: 'kata-spec43-slug',
    userId: 'tenant_carol',
    codeFiles: [{ path: 'Main.java', content: 'public class Main {}' }],
    activePhase: 1,
    timeSpentSeconds: 12
  })) {
    throwEvents.push(ev);
  }
  const throwFailEv = throwEvents.find((e) => e.gate === 'MUTATION_TESTS' && e.status === 'FAILED');
  assert.ok(throwFailEv, 'Gate 3 exception MUST emit MUTATION_TESTS FAILED (fail-closed)');
  assert.ok(throwFailEv.payload?.error?.includes('Resident sandbox daemon connection lost'));
  assert.strictEqual(llmCalledOnThrow, false, 'LLM judge MUST NOT be called when Gate 3 throws');
  assert.strictEqual(sessionMutThrow.getTerminalVerdict()?.status, 'FAILED');
  assert.strictEqual(sessionMutThrow.getTerminalVerdict()?.score, 0);
  const carolSub = memDb.prepare('SELECT status, score FROM coding_submissions WHERE challenge_id = ? AND user_id = ?').get('kata_spec43', 'tenant_carol');
  assert.strictEqual(carolSub?.status, 'FAILED', 'Gate 3 throw must persist FAILED status');
  assert.strictEqual(carolSub?.score, 0);
  console.log('  ✅ Gate 3 fail-closed on mutationRunner exception verified');

  // 6. Spec 66 T2: Gate 3 fails closed on zero-mutant execution & uses DEFAULT_REQUIRED_MUTATION_SCORE (80)
  const { DEFAULT_REQUIRED_MUTATION_SCORE } = require('@interview-prep/shared');
  assert.strictEqual(DEFAULT_REQUIRED_MUTATION_SCORE, 80);
  memDb.prepare('INSERT INTO coding_challenges (id, slug, manifest_json) VALUES (?, ?, ?)').run(
    'kata_spec66_default_score',
    'kata-spec66-default',
    JSON.stringify({
      id: 'kata_spec66_default_score',
      slug: 'kata-spec66-default',
      title: 'Default Threshold Kata',
      category: 'testing_mutation',
      track: 'testing_mutation',
      badge: 'Testing',
      difficulty: 'Middle',
      targetStack: 'Java 21',
      timeLimitMinutes: 20,
      shortDescription: 'Default threshold test',
      instructionsMarkdown: 'Solve',
      workspaceFiles: [],
      mutants: [{ id: 'm1', name: 'M1', file: 'Main.java', line: 2 }]
    })
  );

  let observedDefaultRequired = null;
  let llmCalledOnZeroMutants = false;
  const sessionZeroMutants = new ChallengeEvaluationSession({
    submissionRepo: repo,
    jvmRunner: async () => ({
      success: true, isCompilable: true, compilationTimeMs: 5, executionTimeMs: 5, totalDurationMs: 10,
      passedCount: 1, failedCount: 0, testResults: [{ testName: 'T1', status: 'PASSED', durationMs: 2 }]
    }),
    staticAnalyzer: () => ({ passed: true, violations: [] }),
    mutationRunner: async (req) => {
      observedDefaultRequired = req.requiredScore;
      return {
        isMutationRun: true, baselinePassed: true, totalMutants: 0, killedCount: 0, survivedCount: 0,
        mutationScore: 100, passedThreshold: true, requiredScore: req.requiredScore, executionTimeMs: 10, mutantResults: []
      };
    },
    llmJudge: async () => {
      llmCalledOnZeroMutants = true;
      throw new Error('Should not run LLM on 0 mutants');
    }
  });

  const zeroEvents = [];
  for await (const ev of sessionZeroMutants.runGates({
    challengeId: 'kata-spec66-default',
    userId: 'tenant_dave',
    codeFiles: [{ path: 'Main.java', content: 'public class Main {}' }],
    activePhase: 1,
    timeSpentSeconds: 10
  })) {
    zeroEvents.push(ev);
  }
  assert.strictEqual(observedDefaultRequired, 80, 'ChallengeEvaluationSession must default requiredScore to DEFAULT_REQUIRED_MUTATION_SCORE (80)');
  assert.ok(zeroEvents.some((e) => e.gate === 'MUTATION_TESTS' && e.status === 'FAILED'), 'Zero-mutant execution must fail closed');
  assert.strictEqual(llmCalledOnZeroMutants, false, 'LLM judge must abort on zero-mutant Gate 3 failure');
  console.log('  ✅ Gate 3 zero-mutant fail-closed & DEFAULT_REQUIRED_MUTATION_SCORE (80) verified');

  console.log('\n🎉 All Spec 43 + Spec 66 T2 ChallengeEvaluationSession tests PASSED!\n');
  // 8. Spec 78 T27: Gate 3 payload maps passedThreshold/requiredScore/stillbornCount verbatim when present,
  // and omits them for legacy runner results (no fabricated defaults).
  const { buildGate3MutationScorePayload } = require('../dist/services/sandbox/gate3MutationPayload');
  const semanticPayload = buildGate3MutationScorePayload({
    mutResult: {
      isMutationRun: true, baselinePassed: true, totalMutants: 5, killedCount: 5, survivedCount: 0,
      stillbornCount: 0, mutationScore: 100, passedThreshold: false, requiredScore: 0,
      explicitKills: 4, crashKills: 1, timedOutCount: 0, abortedCount: 0,
      oracleDiversity: 0.75, warningPenalty: 0, gradingContract: 'semantic_v2', rawKillPercentage: 90,
      killMatrix: { m1: ['T1'] }, executionTimeMs: 25, mutantResults: []
    },
    totalMutants: 5,
    mutationScore: 100,
    assertionProbe: { status: 'OK', sites: [] },
    qualityFindings: []
  });
  assert.strictEqual(semanticPayload.passedThreshold, false, 'passedThreshold=false must be preserved (not dropped by truthiness filter)');
  assert.strictEqual(semanticPayload.requiredScore, 0, 'requiredScore=0 must be preserved');
  assert.strictEqual(semanticPayload.stillbornCount, 0, 'stillbornCount=0 must be preserved');
  assert.strictEqual(semanticPayload.gradingContract, 'semantic_v2');
  assert.strictEqual(semanticPayload.explicitKills, 4);
  assert.strictEqual(semanticPayload.crashKills, 1);
  assert.strictEqual(semanticPayload.oracleDiversity, 0.75);
  assert.strictEqual(semanticPayload.warningPenalty, 0);
  assert.deepStrictEqual(semanticPayload.killMatrix, { m1: ['T1'] });
  assert.strictEqual(semanticPayload.percentage, 100);
  assert.ok(semanticPayload.assertionProbe, 'assertionProbe telemetry carried without altering score');
  assert.strictEqual('qualityFindings' in semanticPayload, false, 'Empty explicit qualityFindings stays omitted');

  const legacyPayload = buildGate3MutationScorePayload({
    mutResult: {
      isMutationRun: true, baselinePassed: true, totalMutants: 4, killedCount: 4, survivedCount: 0,
      mutationScore: 100, passedThreshold: true, requiredScore: 75, executionTimeMs: 40, mutantResults: []
    },
    totalMutants: 4,
    mutationScore: 100,
    qualityFindings: []
  });
  assert.strictEqual(legacyPayload.passedThreshold, true, 'Legacy engine reported passedThreshold still maps');
  assert.strictEqual(legacyPayload.requiredScore, 75);
  assert.strictEqual('stillbornCount' in legacyPayload, false, 'Legacy result without stillbornCount must omit it');
  assert.strictEqual('gradingContract' in legacyPayload, false, 'Legacy result without gradingContract must omit it');
  assert.strictEqual('explicitKills' in legacyPayload, false, 'Legacy result without explicitKills must omit it');
  assert.strictEqual(legacyPayload.killedMutants, 4);
  assert.strictEqual(legacyPayload.percentage, 100);
  const okMutationEvent = okEvents.find((e) => e.gate === 'MUTATION_TESTS' && e.status === 'PASSED');
  assert.strictEqual(okMutationEvent?.payload?.mutationScore?.passedThreshold, true, 'Session Gate 3 event exposes server passedThreshold');
  assert.strictEqual(okMutationEvent?.payload?.mutationScore?.requiredScore, 75, 'Session Gate 3 event exposes server requiredScore');
  console.log('  ? Spec 78 T27 Gate 3 payload mapping (present/legacy) verified');
}

runSpec43Tests().catch((err) => {
  console.error('❌ Spec 43 test suite failed:', err);
  process.exit(1);
});
