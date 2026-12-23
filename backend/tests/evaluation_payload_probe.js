/**
 * evaluation_payload_probe.js
 * Real-wire probe for Spec 78 T27: seeds real manifests into :memory: SQLite,
 * runs real ChallengeEvaluationSession.runGates(...) with real repository persistence
 * and emits persisted/SSE payloads for semantic_v2 pass, semantic_v2 hard-gate fail
 * and legacy scenarios. Used by the frontend semantic telemetry contract test.
 */
process.env.DB_PATH = ':memory:';

const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

const { ChallengeEvaluationSession } = require('../dist/services/sandbox/ChallengeEvaluationSession');
const { ChallengeSubmissionRepository } = require('../dist/services/sandbox/ChallengeSubmissionRepository');

const SERVICE_PATH = 'src/main/java/com/core/PriceService.java';
const TEST_PATH = 'src/test/java/com/core/PriceServiceTest.java';
const SERVICE = `package com.core;
public class PriceService {
    public int finalPrice(int price, int discount) {
        return price - discount;
    }
}`;
const REFACTORED = `package com.core;
public class PriceService {
    public int finalPrice(int price, int discount) {
        int base = price;
        int rebate = discount;
        return base - rebate;
    }
}`;
const TEST_FILE = `package com.core;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.assertEquals;
public class PriceServiceTest {
    @Test void appliesDiscount() {
        assertEquals(90, new PriceService().finalPrice(100, 10));
    }
}`;

const MUTANTS = [1, 2, 3, 4, 5].map((n) => ({
  id: `m_probe_${n}`,
  name: `Probe mutant ${n}`,
  file: SERVICE_PATH,
  line: 4 + n
}));

const PROBE_SITE_UNEXECUTED = { file: TEST_PATH, line: 21, column: 9, executedInBaseline: false };
const ASSERTION_PROBE_OK = {
  status: 'OK',
  sites: [{ file: TEST_PATH, line: 12, column: 9, executedInBaseline: true }, PROBE_SITE_UNEXECUTED],
  unexecutedSites: [PROBE_SITE_UNEXECUTED]
};
const ASSERTION_PROBE_FAILED = {
  status: 'FAILED',
  code: 'ASSERTION_SITES_UNEXECUTED',
  sites: [{ file: TEST_PATH, line: 12, column: 9, executedInBaseline: false }],
  unexecutedSites: [{ file: TEST_PATH, line: 12, column: 9, executedInBaseline: false }]
};

const WARNING_FINDING = {
  rule: 'OVERBROAD_EXCEPTION_ORACLE',
  file: TEST_PATH,
  lineNumber: 14,
  column: 5,
  snippet: 'catch (Exception e)',
  message: 'Catch block swallows every exception type',
  severity: 'WARNING'
};
const ERROR_FINDING = {
  rule: 'TAUTOLOGICAL_SELF_ASSERTION',
  file: TEST_PATH,
  lineNumber: 18,
  column: 9,
  snippet: 'assertThat(result).isEqualTo(result)',
  message: 'Assertion compares a value to itself',
  severity: 'ERROR'
};
const SENSITIVE_FINDING = {
  rule: 'SENSITIVE_EQUALITY',
  file: TEST_PATH,
  lineNumber: 24,
  column: 9,
  snippet: 'assertThat(price).isEqualTo(90.0)',
  message: 'Floating-point equality without tolerance',
  severity: 'WARNING'
};

const KILL_MATRIX = Object.fromEntries(MUTANTS.map((m) => [m.id, ['PriceServiceTest.appliesDiscount']]));
const KILLED_RESULTS = MUTANTS.map((m) => ({
  id: m.id,
  mutantId: m.id,
  name: m.name,
  file: m.file,
  line: m.line,
  status: 'KILLED',
  killedBy: 'PriceServiceTest.appliesDiscount'
}));

function manifestOf(id, extra = {}) {
  return {
    id,
    slug: `${id}-slug`,
    title: `Probe ${id}`,
    category: 'testing_mutation',
    track: 'testing_mutation',
    badge: 'Testing',
    difficulty: 'Senior',
    targetStack: 'Java 21',
    timeLimitMinutes: 25,
    shortDescription: 'Spec 78 T27 telemetry probe',
    instructionsMarkdown: 'Write tests',
    workspaceFiles: [
      { path: SERVICE_PATH, content: SERVICE, readOnly: false, hidden: false },
      { path: TEST_PATH, content: TEST_FILE, readOnly: false, hidden: false }
    ],
    mutants: MUTANTS,
    ...extra
  };
}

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
  for (const manifest of manifests) insert.run(manifest.id, manifest.slug, JSON.stringify(manifest));
  return memDb;
}

const jvmRunnerFor = (assertionProbe) => async () => ({
  success: true,
  isCompilable: true,
  compilationTimeMs: 9,
  executionTimeMs: 14,
  totalDurationMs: 23,
  passedCount: 1,
  failedCount: 0,
  testResults: [{ testName: 'appliesDiscount', status: 'PASSED', durationMs: 4 }],
  ...(assertionProbe ? { assertionProbe } : {})
});

const staticAnalyzer = () => ({ passed: true, violations: [] });

const llmJudge = async () => ({
  compilationStatus: { isCompilable: true, syntaxErrors: [] },
  virtualExecutionResult: { passCount: 1, failCount: 0, testCases: [] },
  concurrencyAnalysis: {
    hasRaceConditions: false,
    hasJmmVisibilityIssues: false,
    hasCarrierThreadPinning: false,
    findings: []
  },
  architecturalCompliance: {
    isSolidCompliant: true,
    springBootBestPracticesViolations: [],
    modernJava21IdiomAdoption: ['Records']
  },
  scoreBreakdown: {
    correctnessScore: 90,
    concurrencyScore: 90,
    architectureScore: 90,
    modernIdiomsScore: 90,
    overallScore: 90,
    summaryReview: 'Probe judge.'
  },
  evaluationTimestamp: '2026-12-23T10:00:00.000Z',
  astSignalsSummary: []
});

const semanticResultBase = {
  isMutationRun: true,
  baselinePassed: true,
  totalMutants: 5,
  validMutants: 5,
  killedCount: 5,
  survivedCount: 0,
  stillbornCount: 0,
  executionTimeMs: 28,
  mutantResults: KILLED_RESULTS,
  qualityViolations: []
};

const semanticPassResult = {
  ...semanticResultBase,
  mutationScore: 80,
  passedThreshold: true,
  requiredScore: 80,
  gradingContract: 'semantic_v2',
  rawKillPercentage: 90,
  explicitKills: 4,
  crashKills: 1,
  timedOutCount: 0,
  abortedCount: 0,
  oracleDiversity: 0.75,
  warningPenalty: 15,
  killMatrix: KILL_MATRIX,
  qualityFindings: [WARNING_FINDING]
};

const semanticHardFailResult = {
  ...semanticResultBase,
  mutationScore: 100,
  passedThreshold: false,
  requiredScore: 80,
  gradingContract: 'semantic_v2',
  rawKillPercentage: 100,
  explicitKills: 5,
  crashKills: 0,
  timedOutCount: 0,
  abortedCount: 1,
  oracleDiversity: 0.5,
  warningPenalty: 15,
  killMatrix: KILL_MATRIX,
  qualityFindings: [ERROR_FINDING, SENSITIVE_FINDING]
};

const legacyResult = {
  isMutationRun: true,
  baselinePassed: true,
  totalMutants: 4,
  killedCount: 4,
  survivedCount: 0,
  mutationScore: 100,
  passedThreshold: true,
  requiredScore: 75,
  executionTimeMs: 31,
  mutantResults: KILLED_RESULTS.slice(0, 4)
};

async function runScenario(params) {
  const session = new ChallengeEvaluationSession({
    submissionRepo: params.repo,
    jvmRunner: jvmRunnerFor(params.assertionProbe),
    staticAnalyzer,
    mutationRunner: async () => params.mutationResult,
    llmJudge,
    ...(params.fixturesDir ? { refactorResilienceFixturesDir: params.fixturesDir } : {})
  });
  const events = [];
  for await (const ev of session.runGates({
    challengeId: params.challengeId,
    userId: params.userId,
    codeFiles: [
      { path: SERVICE_PATH, content: SERVICE },
      { path: TEST_PATH, content: TEST_FILE }
    ],
    activePhase: 1,
    timeSpentSeconds: 42
  })) {
    events.push(ev);
  }
  const row = params.memDb
    .prepare('SELECT status, score, evaluation_json FROM coding_submissions WHERE challenge_id = ? AND user_id = ?')
    .get(params.challengeId, params.userId);
  const persisted = row
    ? { status: row.status, score: row.score, evaluation: JSON.parse(row.evaluation_json) }
    : { status: null, score: null, evaluation: null };
  return { persisted, events, terminalVerdict: session.getTerminalVerdict(), mutationResponse: params.mutationResult };
}

async function main() {
  const fixturesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-payload-probe-'));
  fs.writeFileSync(
    path.join(fixturesDir, 'kata_probe_semantic.json'),
    JSON.stringify({
      fixtureId: 'fixture_probe_semantic_refactor',
      description: 'Semantics-preserving refactor of PriceService',
      refactoredWorkspaceFiles: [{ path: SERVICE_PATH, content: REFACTORED }]
    }),
    'utf-8'
  );

  const manifests = [
    manifestOf('kata_probe_semantic', {
      gradingContract: 'semantic_v2',
      requiredMutationScore: 80,
      refactorResilienceProbe: true
    }),
    manifestOf('kata_probe_semantic_hardfail', {
      gradingContract: 'semantic_v2',
      requiredMutationScore: 80
    }),
    manifestOf('kata_probe_legacy', {
      requiredMutationScore: 75
    })
  ];
  const memDb = createInMemoryDb(manifests);
  const repo = new ChallengeSubmissionRepository(memDb);

  try {
    const semanticPass = await runScenario({
      repo,
      memDb,
      challengeId: 'kata_probe_semantic',
      userId: 'probe_semantic_pass',
      assertionProbe: ASSERTION_PROBE_OK,
      mutationResult: semanticPassResult,
      fixturesDir
    });
    const semanticHardFail = await runScenario({
      repo,
      memDb,
      challengeId: 'kata_probe_semantic_hardfail',
      userId: 'probe_semantic_hardfail',
      assertionProbe: ASSERTION_PROBE_FAILED,
      mutationResult: semanticHardFailResult
    });
    const legacy = await runScenario({
      repo,
      memDb,
      challengeId: 'kata_probe_legacy',
      userId: 'probe_legacy',
      mutationResult: legacyResult
    });

    process.stdout.write(`__EVAL_PROBE__${JSON.stringify({
      semanticPass,
      semanticHardFail,
      legacy
    })}\n`);
  } finally {
    memDb.close();
    fs.rmSync(fixturesDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
