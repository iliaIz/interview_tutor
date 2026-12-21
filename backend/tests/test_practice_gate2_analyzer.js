const assert = require('assert');
const Database = require('better-sqlite3');

console.log('========================================================================');
console.log('🧪 SPEC 72 P1a (T03) GATE 2 REAL-WIRE ANALYZER & ANALYSIS_UNAVAILABLE TESTS');
console.log('========================================================================\n');

const { ChallengeEvaluationSession } = require('../dist/services/sandbox/ChallengeEvaluationSession');
const { ChallengeSubmissionRepository } = require('../dist/services/sandbox/ChallengeSubmissionRepository');
const { JvmDaemonClient } = require('../dist/services/sandbox/JvmDaemonClient');

function createDb() {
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
    'kata_gate2_real',
    'kata-gate2-real',
    JSON.stringify({
      id: 'kata_gate2_real', slug: 'kata-gate2-real', title: 'Gate 2 Real Wire Kata',
      category: 'machine_coding', track: 'core', badge: 'Kata', difficulty: 'Senior',
      targetStack: 'Java 21', timeLimitMinutes: 30, shortDescription: 'Gate 2 real wire',
      instructionsMarkdown: 'Solve', workspaceFiles: []
    })
  );
  return memDb;
}

function passingJvmRunner() {
  return async () => ({
    success: true, isCompilable: true, compilationTimeMs: 8, executionTimeMs: 12, totalDurationMs: 20,
    passedCount: 1, failedCount: 0, testResults: [{ testName: 'T1', status: 'PASSED', durationMs: 4 }]
  });
}

function passingLlmJudge() {
  return async () => ({
    compilationStatus: { isCompilable: true, syntaxErrors: [] },
    virtualExecutionResult: { passCount: 1, failCount: 0, testCases: [] },
    concurrencyAnalysis: { hasRaceConditions: false, hasJmmVisibilityIssues: false, hasCarrierThreadPinning: false, findings: [] },
    architecturalCompliance: { isSolidCompliant: true, springBootBestPracticesViolations: [], modernJava21IdiomAdoption: ['Records'] },
    scoreBreakdown: { correctnessScore: 95, concurrencyScore: 90, architectureScore: 92, modernIdiomsScore: 94, overallScore: 92, summaryReview: 'Clean.' },
    evaluationTimestamp: new Date().toISOString(),
    astSignalsSummary: []
  });
}

async function collectEvents(session, files) {
  const events = [];
  for await (const ev of session.runGates({
    challengeId: 'kata-gate2-real',
    userId: 'tenant_gate2',
    codeFiles: files,
    activePhase: 1,
    timeSpentSeconds: 40
  })) {
    events.push(ev);
  }
  return events;
}

const calcSource = `package com.example;
public class Calc {
    public int compute() { return 1; }
}
`;

const cleanTestSource = `package com.example;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
class CleanGateTwoTest {
    @Test
    void computesValue() {
        assertEquals(1, new Calc().compute());
    }
}
`;

const tautologyTestSource = `package com.example;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
class TautologyGateTwoTest {
    @Test
    void tautology() {
        assertTrue(true);
        assertEquals(1, new Calc().compute());
    }
}
`;

const warningOnlyTestSource = `package com.example;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
class WarningOnlyGateTwoTest {
    @Test
    void rouletteWarningsOnly() {
        assertEquals(1, new Calc().compute());
        assertTrue(new Calc().compute() > 0);
    }
}
`;

const brokenTestSource = `package com.example;
class BrokenGateTwoTest {
    void broken( {
}
`;

async function runTests() {
  const memDb = createDb();
  const repo = new ChallengeSubmissionRepository(memDb);

  // 1. Gate 2 awaits the real async compiler-grade analyzer and passes clean tests
  const cleanSession = new ChallengeEvaluationSession({
    submissionRepo: repo,
    jvmRunner: passingJvmRunner(),
    llmJudge: passingLlmJudge()
  });
  const cleanEvents = await collectEvents(cleanSession, [
    { path: 'src/main/java/com/example/Calc.java', content: calcSource },
    { path: 'src/test/java/com/example/CleanGateTwoTest.java', content: cleanTestSource }
  ]);
  const cleanGate2 = cleanEvents.find((e) => e.gate === 'AST_INVARIANTS' && e.status === 'PASSED');
  assert.ok(cleanGate2, `Clean test suite must pass Gate 2 through real daemon, events=${JSON.stringify(cleanEvents.map((e) => [e.gate, e.status, e.payload?.error]))}`);
  assert.strictEqual(cleanSession.getTerminalVerdict()?.status, 'PASSED', 'Clean session must reach PASSED terminal verdict');
  console.log('  ✅ Gate 2 awaits real analyzer and passes clean test suite');

  // 2. Gate 2 blocks constant tautology with MUTATION_TESTS failure from compiler-grade analyzer
  const tautologySession = new ChallengeEvaluationSession({
    submissionRepo: repo,
    jvmRunner: passingJvmRunner(),
    llmJudge: passingLlmJudge()
  });
  const tautologyEvents = await collectEvents(tautologySession, [
    { path: 'src/main/java/com/example/Calc.java', content: calcSource },
    { path: 'src/test/java/com/example/TautologyGateTwoTest.java', content: tautologyTestSource }
  ]);
  const tautologyFail = tautologyEvents.find((e) => e.gate === 'MUTATION_TESTS' && e.status === 'FAILED');
  assert.ok(tautologyFail, `assertTrue(true) must fail Gate 2 via test quality findings, events=${JSON.stringify(tautologyEvents.map((e) => [e.gate, e.status]))}`);
  assert.strictEqual(tautologyFail.payload?.evaluation?.analysisStatus, undefined, 'Analyzer completed: not ANALYSIS_UNAVAILABLE');
  assert.ok(String(tautologyFail.payload?.error).includes('проверкой качества тестов'), 'Blocking error must name test quality gate');
  assert.strictEqual(tautologySession.getTerminalVerdict()?.status, 'FAILED');

  // 2b. @Test methods in a production-looking path must not bypass Gate 2 quality rules
  const hiddenTautologyTestSource = `package com.example;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
class HiddenGateTwoChecks {
    @Test
    void tautology() {
        assertTrue(true);
        assertEquals(1, new Calc().compute());
    }
}
`;
  const hiddenSession = new ChallengeEvaluationSession({
    submissionRepo: repo,
    jvmRunner: passingJvmRunner(),
    llmJudge: passingLlmJudge()
  });
  const hiddenEvents = await collectEvents(hiddenSession, [
    { path: 'src/main/java/com/example/Calc.java', content: calcSource },
    { path: 'src/main/java/com/example/HiddenGateTwoChecks.java', content: hiddenTautologyTestSource }
  ]);
  const hiddenFail = hiddenEvents.find((e) => e.status === 'FAILED' && e.gate !== 'JVM_UNIT_TESTS');
  assert.ok(hiddenFail, `@Test in src/main path must still fail Gate 2, events=${JSON.stringify(hiddenEvents.map((e) => [e.gate, e.status]))}`);
  assert.strictEqual(hiddenFail.gate, 'MUTATION_TESTS', 'Test quality ERROR must block via Gate 2 quality gate');
  assert.strictEqual(
    hiddenFail.payload?.evaluation?.scoreBreakdown?.overallScore,
    20,
    `Expected Gate 2 test quality blocking score 20, got ${JSON.stringify(hiddenFail.payload)}`
  );
  assert.strictEqual(hiddenSession.getTerminalVerdict()?.status, 'FAILED');
  console.log('  ? Gate 2 classifies @Test methods in src/main paths as tests');
  console.log('  ✅ Gate 2 blocks CONSTANT_TAUTOLOGY with real analyzer finding');

  // 3. Parse failure fails closed: AST_INVARIANTS FAILED + ANALYSIS_UNAVAILABLE (never pass or skip)
  let llmCalled = false;
  const parseFailSession = new ChallengeEvaluationSession({
    submissionRepo: repo,
    jvmRunner: passingJvmRunner(),
    llmJudge: async () => { llmCalled = true; throw new Error('LLM MUST NOT run when parsing did not complete'); }
  });
  const parseEvents = await collectEvents(parseFailSession, [
    { path: 'src/main/java/com/example/Calc.java', content: calcSource },
    { path: 'src/test/java/com/example/BrokenGateTwoTest.java', content: brokenTestSource }
  ]);
  const parseFailEvent = parseEvents.find((e) => e.gate === 'AST_INVARIANTS' && e.status === 'FAILED');
  assert.ok(parseFailEvent, 'Parse failure must emit AST_INVARIANTS FAILED');
  assert.strictEqual(parseFailEvent.payload?.code, 'ANALYSIS_UNAVAILABLE');
  assert.strictEqual(parseFailEvent.payload?.analysisStatus, 'ANALYSIS_UNAVAILABLE');
  assert.ok(String(parseFailEvent.payload?.error).startsWith('ANALYSIS_UNAVAILABLE'), 'Error must start with ANALYSIS_UNAVAILABLE');
  assert.ok(Array.isArray(parseFailEvent.payload?.attempts) && parseFailEvent.payload.attempts.length >= 1, 'Attempts must be recorded');
  assert.strictEqual(parseFailEvent.payload?.evaluation?.analysisStatus, 'ANALYSIS_UNAVAILABLE');
  assert.strictEqual(parseFailEvent.payload?.evaluation?.errorCode, 'ANALYSIS_UNAVAILABLE');
  assert.strictEqual(parseFailSession.getTerminalVerdict()?.status, 'FAILED');
  assert.strictEqual(parseFailSession.getTerminalVerdict()?.score, 0);
  assert.strictEqual(llmCalled, false, 'LLM judge must not run after ANALYSIS_UNAVAILABLE');
  assert.ok(!parseEvents.some((e) => e.status === 'PASSED' && e.gate === 'AST_INVARIANTS'), 'Gate 2 must never PASSED when parsing failed');
  const persistedRow = memDb.prepare(
    'SELECT status, score, evaluation_json FROM coding_submissions WHERE challenge_id = ? AND user_id = ?'
  ).get('kata_gate2_real', 'tenant_gate2');
  assert.ok(persistedRow, 'ANALYSIS_UNAVAILABLE failure must persist a submission row');
  assert.strictEqual(persistedRow.status, 'FAILED');
  assert.strictEqual(persistedRow.score, 0);
  const persistedEval = JSON.parse(persistedRow.evaluation_json);
  assert.strictEqual(persistedEval.analysisStatus, 'ANALYSIS_UNAVAILABLE');
  assert.strictEqual(persistedEval.errorCode, 'ANALYSIS_UNAVAILABLE');
  assert.ok(Array.isArray(persistedEval.analysisAttempts) && persistedEval.analysisAttempts.length >= 1);
  console.log('  ✅ Parse failure fails closed with ANALYSIS_UNAVAILABLE and recorded attempts');

  // 4. Both channels fail (transport fault injection): daemon and CLI attempts recorded, fail closed
  const originalPort = JvmDaemonClient.daemonPort;
  const originalPath = process.env.PATH;
  let bothFailEvents = [];
  const bothFailSession = new ChallengeEvaluationSession({
    submissionRepo: repo,
    jvmRunner: passingJvmRunner(),
    llmJudge: async () => { throw new Error('LLM MUST NOT run when both analyzer channels fail'); }
  });
  try {
    JvmDaemonClient.daemonPort = 59997;
    process.env.PATH = '';
    bothFailEvents = await collectEvents(bothFailSession, [
      { path: 'src/main/java/com/example/Calc.java', content: calcSource },
      { path: 'src/test/java/com/example/CleanGateTwoTest.java', content: cleanTestSource }
    ]);
  } finally {
    JvmDaemonClient.daemonPort = originalPort;
    process.env.PATH = originalPath;
  }
  const bothFailEvent = bothFailEvents.find((e) => e.gate === 'AST_INVARIANTS' && e.status === 'FAILED');
  assert.ok(bothFailEvent, 'Both-channel failure must emit AST_INVARIANTS FAILED');
  assert.strictEqual(bothFailEvent.payload?.code, 'ANALYSIS_UNAVAILABLE');
  const attempts = bothFailEvent.payload?.attempts || [];
  const channels = new Set(attempts.map((a) => a.channel));
  assert.ok(channels.has('daemon'), `Must record daemon attempt: ${JSON.stringify(attempts)}`);
  assert.ok(channels.has('cli'), `Must record CLI fallback attempt: ${JSON.stringify(attempts)}`);
  assert.ok(attempts.every((a) => typeof a.error === 'string' && a.error.length > 0), 'Each attempt must carry an error');
  assert.ok(String(bothFailEvent.payload?.error).startsWith('ANALYSIS_UNAVAILABLE'));
  assert.strictEqual(bothFailSession.getTerminalVerdict()?.status, 'FAILED');
  assert.strictEqual(bothFailSession.getTerminalVerdict()?.score, 0);
  assert.ok(!bothFailEvents.some((e) => e.status === 'PASSED' && e.gate === 'AST_INVARIANTS'));
  console.log('  ✅ Both analyzer channels failing records daemon + cli attempts and fails closed');

  // 5. WARNING findings do not block Gate 2 and are exposed in the PASSED payload
  const warningSession = new ChallengeEvaluationSession({
    submissionRepo: repo,
    jvmRunner: passingJvmRunner(),
    llmJudge: passingLlmJudge()
  });
  const warningEvents = await collectEvents(warningSession, [
    { path: 'src/main/java/com/example/Calc.java', content: calcSource },
    { path: 'src/test/java/com/example/WarningOnlyGateTwoTest.java', content: warningOnlyTestSource }
  ]);
  const warningGate2 = warningEvents.find((e) => e.gate === 'AST_INVARIANTS' && e.status === 'PASSED');
  assert.ok(warningGate2, `WARNING-only test suite must pass Gate 2, events=${JSON.stringify(warningEvents.map((e) => [e.gate, e.status, e.payload?.error]))}`);
  const qualityWarnings = warningGate2.payload?.qualityWarnings || [];
  assert.ok(Array.isArray(qualityWarnings) && qualityWarnings.length >= 1, 'Gate 2 PASSED payload must expose qualityWarnings');
  assert.strictEqual(qualityWarnings[0].rule, 'ASSERTION_ROULETTE');
  assert.ok(qualityWarnings[0].message.includes('WarningOnlyGateTwoTest.java'), 'Warning must carry file location');
  assert.strictEqual(warningSession.getTerminalVerdict()?.status, 'PASSED', 'WARNING findings must not penalize Gate 2');
  console.log('  ✅ Gate 2 exposes TEST_QUALITY WARNING findings without blocking');

  console.log('\n🎉 All Spec 72 P1a Gate 2 real-wire analyzer tests PASSED!\n');
}

runTests().catch((err) => {
  console.error('❌ Spec 72 P1a Gate 2 analyzer test suite failed:', err);
  process.exit(1);
});
