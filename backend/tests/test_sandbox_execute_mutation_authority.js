/**
 * Spec 72 P2c / T07: server-authoritative manifest resolution, endpoint authority,
 * mutant metadata, additive persistence and historical compatibility.
 * Real-wire: real Express route + auth, real JvmMutationEngine/daemon, real SQLite (:memory:).
 */
process.env.DB_PATH = ':memory:';

const assert = require('assert');
const express = require('express');
const http = require('http');

const { Value, CodingChallengeSchema, ChallengeMutantSchema } = require('@interview-prep/shared');
const { db } = require('../dist/services/db');
const { authService } = require('../dist/services/authService');
const { requireAuth } = require('../dist/middleware/auth');
const sandboxRouter = require('../dist/routes/sandbox').sandboxRouter
  || require('../dist/routes/sandbox').default;
const { ChallengeSubmissionRepository } = require('../dist/services/sandbox/ChallengeSubmissionRepository');
const { ChallengeEvaluationSession } = require('../dist/services/sandbox/ChallengeEvaluationSession');
const { JvmMutationEngine } = require('../dist/services/sandbox/JvmMutationEngine');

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

function billingMutant(id, methodBody, metadata = {}) {
  return {
    id,
    name: id,
    file: 'src/main/java/com/core/BillingService.java',
    line: 1,
    mutatedContent: `package com.core;\npublic class BillingService {\n    public int applyDiscount(int amount, int code) {\n${methodBody}\n    }\n}`,
    ...metadata
  };
}

const GUARD = `        if (amount <= 0 || code < 0) {\n            throw new IllegalArgumentException("invalid amount or code");\n        }`;

const EXPLICIT_MUTANTS = [
  billingMutant('m_return_plus_one', `${GUARD}\n        return amount - code + 1;`, {
    mutatorType: 'ReturnValsMutator', riprStage: 'RIPR_2', faultClass: 'RETURN_VALUE', expectedKillMode: 'ASSERTION_ONLY'
  }),
  billingMutant('m_add_instead_of_subtract', `${GUARD}\n        return amount + code;`, {
    mutatorType: 'MathMutator', riprStage: 'RIPR_2', faultClass: 'ARITHMETIC', expectedKillMode: 'ASSERTION_ONLY'
  }),
  billingMutant('m_boundary_strict', `        if (amount < 0 || code < 0) {\n            throw new IllegalArgumentException("invalid amount or code");\n        }\n        return amount - code;`, {
    mutatorType: 'NegateConditionalsMutator', riprStage: 'RIPR_3', faultClass: 'BOUNDARY', expectedKillMode: 'unified'
  }),
  billingMutant('m_code_threshold', `        if (amount <= 0 || code < -100) {\n            throw new IllegalArgumentException("invalid amount or code");\n        }\n        return amount - code;`, {
    mutatorType: 'ConditionalsBoundaryMutator', riprStage: 'RIPR_2', faultClass: 'BOUNDARY', expectedKillMode: 'ASSERTION_ONLY'
  })
];

const CRASH_MUTANT = billingMutant(
  'm_divide_by_zero',
  `${GUARD}\n        return (amount - code) / 0;`
);

function manifestOf(id, mutants, extra = {}) {
  return {
    id,
    slug: `${id}-slug`,
    title: `Authority Contract ${id}`,
    category: 'testing_mutation',
    track: 'testing_mutation',
    badge: 'Kata',
    difficulty: 'Senior',
    targetStack: 'Java 21 LTS',
    timeLimitMinutes: 30,
    shortDescription: 'Spec 72 T07 authority fixture',
    instructionsMarkdown: 'Implement BillingService',
    workspaceFiles: [{ path: 'src/main/java/com/core/BillingService.java', content: BILLING_SERVICE }],
    requiredMutationScore: 80,
    mutants,
    ...extra
  };
}

function seedChallenge(manifest) {
  db.prepare(`
    INSERT OR REPLACE INTO coding_challenges (
      id, slug, title, category, track, badge, difficulty, target_stack, time_limit_minutes,
      short_description, instructions_markdown, manifest_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    manifest.id, manifest.slug, manifest.title, manifest.category, manifest.track, manifest.badge,
    manifest.difficulty, manifest.targetStack, manifest.timeLimitMinutes, manifest.shortDescription,
    manifest.instructionsMarkdown, JSON.stringify(manifest), new Date().toISOString()
  );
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

async function postMutation(baseUrl, headers, body) {
  const res = await fetch(`${baseUrl}/execute-mutation`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body)
  });
  return { status: res.status, json: await res.json() };
}

function assertRejectedEnvelope(result, status, code) {
  assert.strictEqual(result.status, status, `expected HTTP ${status}, got ${result.status}: ${JSON.stringify(result.json)}`);
  assert.deepStrictEqual(result.json, { isMutationRun: true, baselinePassed: false, error: code });
}

async function runSession(manifest, repo, files, llmJudge) {
  const session = new ChallengeEvaluationSession({
    submissionRepo: repo,
    llmJudge: llmJudge || stubLlmJudge()
  });
  const events = [];
  for await (const ev of session.runGates({
    challengeId: manifest.id, userId: 'alice', manifest, codeFiles: files, activePhase: 1, timeSpentSeconds: 20
  })) {
    events.push(ev);
  }
  return { events, verdict: session.getTerminalVerdict() };
}

async function main() {
  console.log('=== Spec 72 P2c / T07 endpoint authority tests ===');

  db.prepare('INSERT OR IGNORE INTO users (id, name, role) VALUES (?, ?, ?)').run('alice', 'Alice', 'user');
  const token = authService.createSession('alice', 'TestAgent/1.0', '127.0.0.1');

  const semanticManifest = manifestOf('kata_authority_semantic', EXPLICIT_MUTANTS, { gradingContract: 'semantic_v2' });
  const legacyManifest = manifestOf('kata_authority_legacy', [...EXPLICIT_MUTANTS, CRASH_MUTANT]);
  seedChallenge(semanticManifest);
  seedChallenge(legacyManifest);

  // 1. Schema acceptance of additive metadata incl. legacy 'unified'
  assert.strictEqual(Value.Check(CodingChallengeSchema, semanticManifest), true,
    'CodingChallengeSchema must accept mutant metadata fields');
  assert.strictEqual(Value.Check(ChallengeMutantSchema, {
    id: 'm_meta', name: 'Meta', file: 'A.java', line: 1, mutatedContent: 'class A {}',
    riprStage: 'RIPR_4', faultClass: 'NEGATION', expectedKillMode: 'unified'
  }), true, 'ChallengeMutantSchema must accept legacy expectedKillMode unified');
  assert.strictEqual(Value.Check(ChallengeMutantSchema, {
    id: 'm_meta', name: 'Meta', file: 'A.java', line: 1, mutatedContent: 'class A {}',
    riprStage: 'RIPR_4', faultClass: 'NEGATION'
  }), true, 'ChallengeMutantSchema metadata fields are optional');
  console.log('  ✅ 1. mutant metadata schema accepted');

  const app = express();
  app.use(express.json());
  app.use('/api/sandbox', requireAuth, sandboxRouter);
  const server = await new Promise((resolve) => {
    const s = http.createServer(app);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/sandbox`;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  try {
    // 2. Exact error envelopes
    assertRejectedEnvelope(
      await postMutation(baseUrl, headers, { challengeId: semanticManifest.id, files: [] }),
      400, 'MUTATION_FILES_REQUIRED'
    );
    assertRejectedEnvelope(
      await postMutation(baseUrl, headers, { challengeId: semanticManifest.id }),
      400, 'MUTATION_FILES_REQUIRED'
    );
    assertRejectedEnvelope(
      await postMutation(baseUrl, headers, { challengeId: 'missing_kata', files: CALIBRATION_FILES, mutants: EXPLICIT_MUTANTS }),
      404, 'CHALLENGE_NOT_FOUND'
    );
    assertRejectedEnvelope(
      await postMutation(baseUrl, headers, { challengeId: semanticManifest.id, files: CALIBRATION_FILES, timeoutMs: 3600000 }),
      400, 'TIMEOUT_MS_OUT_OF_RANGE'
    );
    assertRejectedEnvelope(
      await postMutation(baseUrl, headers, { challengeId: semanticManifest.id, files: CALIBRATION_FILES, timeoutMs: -1 }),
      400, 'TIMEOUT_MS_OUT_OF_RANGE'
    );
    console.log('  ✅ 2. MUTATION_FILES_REQUIRED (400) and CHALLENGE_NOT_FOUND (404) envelopes exact');

    // 3. Client overrides rejected (mutants / threshold / contract)
    assertRejectedEnvelope(
      await postMutation(baseUrl, headers, { challengeId: semanticManifest.id, files: CALIBRATION_FILES, mutants: EXPLICIT_MUTANTS.slice(0, 1) }),
      400, 'CLIENT_CONTRACT_OVERRIDE_REJECTED'
    );
    assertRejectedEnvelope(
      await postMutation(baseUrl, headers, { challengeId: semanticManifest.id, files: CALIBRATION_FILES, requiredScore: 50 }),
      400, 'CLIENT_CONTRACT_OVERRIDE_REJECTED'
    );
    assertRejectedEnvelope(
      await postMutation(baseUrl, headers, { challengeId: semanticManifest.id, files: CALIBRATION_FILES, gradingContract: 'legacy_percentage' }),
      400, 'CLIENT_CONTRACT_OVERRIDE_REJECTED'
    );
    assertRejectedEnvelope(
      await postMutation(baseUrl, headers, { challengeId: legacyManifest.id, files: CALIBRATION_FILES, gradingContract: 'semantic_v2' }),
      400, 'CLIENT_CONTRACT_OVERRIDE_REJECTED'
    );
    console.log('  ✅ 3. conflicting client mutants/threshold/contract rejected with exact envelope');

    // 4. Identical client values accepted + server values echoed
    const identical = await postMutation(baseUrl, headers, {
      challengeId: semanticManifest.id,
      files: CALIBRATION_FILES,
      mutants: semanticManifest.mutants,
      requiredScore: 80,
      gradingContract: 'semantic_v2'
    });
    assert.strictEqual(identical.status, 200, `identical overrides must pass: ${JSON.stringify(identical.json)}`);
    assert.strictEqual(identical.json.isMutationRun, true);
    assert.strictEqual(identical.json.gradingContract, 'semantic_v2');
    assert.strictEqual(identical.json.requiredScore, 80);
    assert.strictEqual(identical.json.mutationScore, 86, `semantic server resolution must yield 86, got ${identical.json.mutationScore}`);
    assert.strictEqual(identical.json.passedThreshold, true);
    assert.strictEqual(identical.json.explicitKills, 4);
    assert.strictEqual(identical.json.crashKills, 0);
    console.log('  ✅ 4. identical client values accepted, semantic_v2 echoed');

    // 5. Omitted client contract resolves server-side (semantic and legacy)
    const semServer = await postMutation(baseUrl, headers, { challengeId: semanticManifest.id, files: CALIBRATION_FILES });
    assert.strictEqual(semServer.status, 200, JSON.stringify(semServer.json));
    assert.strictEqual(semServer.json.gradingContract, 'semantic_v2');
    assert.strictEqual(semServer.json.requiredScore, 80);
    assert.strictEqual(semServer.json.mutationScore, 86);
    assert.strictEqual(semServer.json.totalMutants, 4);

    const legacyServer = await postMutation(baseUrl, headers, { challengeId: legacyManifest.id, files: CALIBRATION_FILES });
    assert.strictEqual(legacyServer.status, 200, JSON.stringify(legacyServer.json));
    assert.strictEqual(legacyServer.json.gradingContract, 'legacy_percentage');
    assert.strictEqual(legacyServer.json.requiredScore, 80);
    assert.strictEqual(legacyServer.json.mutationScore, 100, 'legacy formula stays killed/valid*100');
    assert.strictEqual(legacyServer.json.killedCount, 5);
    assert.strictEqual(legacyServer.json.crashKills, 1);
    console.log('  ✅ 5. omitted contract resolved server-side on both contracts');

    // 6. No challengeId keeps client-provided contract (default legacy)
    const noChallenge = await postMutation(baseUrl, headers, {
      files: CALIBRATION_FILES,
      mutants: EXPLICIT_MUTANTS,
      requiredScore: 80
    });
    assert.strictEqual(noChallenge.status, 200, JSON.stringify(noChallenge.json));
    assert.strictEqual(noChallenge.json.gradingContract, 'legacy_percentage');
    assert.strictEqual(noChallenge.json.requiredScore, 80);
    assert.strictEqual(noChallenge.json.mutationScore, 100);
    console.log('  ✅ 6. challenge-free request keeps client contract and echoes defaults');

    // 7. Metadata never affects attribution or scoring
    const withMeta = await JvmMutationEngine.execute({
      files: CALIBRATION_FILES, mutants: semanticManifest.mutants, requiredScore: 80, gradingContract: 'semantic_v2'
    });
    const stripped = await JvmMutationEngine.execute({
      files: CALIBRATION_FILES,
      mutants: EXPLICIT_MUTANTS.map(({ riprStage, faultClass, expectedKillMode, ...rest }) => rest),
      requiredScore: 80,
      gradingContract: 'semantic_v2'
    });
    assert.strictEqual(withMeta.mutationScore, stripped.mutationScore);
    assert.strictEqual(withMeta.explicitKills, stripped.explicitKills);
    assert.strictEqual(withMeta.crashKills, stripped.crashKills);
    assert.strictEqual(withMeta.oracleDiversity, stripped.oracleDiversity);
    assert.strictEqual(withMeta.warningPenalty, stripped.warningPenalty);
    assert.deepStrictEqual(withMeta.killMatrix, stripped.killMatrix);
    console.log('  ✅ 7. mutant metadata does not affect attribution or scoring');

    // 8. Persisted evaluation carries additive fields; canonical identity idempotent
    const repo = new ChallengeSubmissionRepository(db);
    const first = await runSession(semanticManifest, repo, CALIBRATION_FILES);
    const gate3 = first.events.find((e) => e.gate === 'MUTATION_TESTS' && e.status !== 'RUNNING');
    assert.strictEqual(gate3 && gate3.status, 'PASSED', `Gate 3 must pass at 86: ${JSON.stringify(first.events.map((e) => [e.gate, e.status, e.payload && e.payload.error]))}`);
    assert.strictEqual(first.verdict && first.verdict.status, 'PASSED');

    const rowId = 'sub_kata_authority_semantic_alice';
    const row = db.prepare('SELECT * FROM coding_submissions WHERE id = ?').get(rowId);
    assert.ok(row, 'session must persist under canonical submission identity');
    const persisted = JSON.parse(row.evaluation_json);
    assert.strictEqual(persisted.schemaVersion, 2);
    assert.strictEqual(persisted.status, 'PASSED');
    assert.strictEqual(persisted.mutationScore.percentage, 86);
    assert.strictEqual(persisted.mutationScore.gradingContract, 'semantic_v2');
    assert.strictEqual(persisted.mutationScore.rawKillPercentage, 100);
    assert.strictEqual(persisted.mutationScore.explicitKills, 4);
    assert.strictEqual(persisted.mutationScore.crashKills, 0);
    assert.strictEqual(persisted.mutationScore.oracleDiversity, 0.67);
    assert.strictEqual(persisted.mutationScore.warningPenalty, 0.6);
    assert.deepStrictEqual(Object.keys(persisted.mutationScore.killMatrix).sort(), ['appliesDiscount', 'rejectsInvalidInputs']);
    assert(Array.isArray(persisted.qualityFindings) && persisted.qualityFindings.length >= 3);

    const retry = await runSession(semanticManifest, repo, CALIBRATION_FILES);
    assert.strictEqual(retry.verdict && retry.verdict.status, 'PASSED');
    const rows = db.prepare('SELECT * FROM coding_submissions WHERE challenge_id = ? AND user_id = ?')
      .all(semanticManifest.id, 'alice');
    assert.strictEqual(rows.length, 1, 'retries are idempotent by canonical submission identity');
    const retried = JSON.parse(rows[0].evaluation_json);
    assert.strictEqual(retried.mutationScore.percentage, 86);
    assert.strictEqual(retried.mutationScore.gradingContract, 'semantic_v2');
    console.log('  ✅ 8. additive evaluation fields persisted, retry idempotent');

    // 9. Persistence failure never yields a passing verdict
    const failingRepo = {
      loadManifest: () => semanticManifest,
      persistSubmission: () => { throw new Error('SQLITE_READONLY: simulated persistence failure'); }
    };
    const failedPersist = await runSession(semanticManifest, failingRepo, CALIBRATION_FILES);
    const lastEvent = failedPersist.events[failedPersist.events.length - 1];
    assert.strictEqual(lastEvent.gate, 'PERSISTENCE');
    assert.strictEqual(lastEvent.status, 'FAILED');
    assert.strictEqual(failedPersist.verdict, null,
      'persistence failure must not expose a passing terminal verdict');
    console.log('  ✅ 9. persistence failure never yields passing verdict');

    // 10. Historical rows remain readable without new optional fields
    db.prepare(`
      INSERT or REPLACE INTO coding_submissions
        (id, challenge_id, user_id, files_json, active_phase, status, score, evaluation_json, time_spent_seconds, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'sub_kata_authority_semantic_historical',
      semanticManifest.id,
      'bob',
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
      5,
      '2025-01-01T00:00:00.000Z'
    );
    const historical = JSON.parse(
      db.prepare('SELECT evaluation_json FROM coding_submissions WHERE id = ?').get('sub_kata_authority_semantic_historical').evaluation_json
    );
    assert.strictEqual(historical.schemaVersion, 2);
    assert.strictEqual(historical.mutationScore.percentage, 25);
    assert.strictEqual(historical.mutationScore.gradingContract, undefined);
    assert.strictEqual(historical.qualityFindings, undefined);
    console.log('  ✅ 10. historical row payload remains readable');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('\nALL SPEC 72 P2c / T07 ENDPOINT AUTHORITY TESTS PASSED!');
}

main().catch((err) => {
  console.error('❌ T07 test failed:', err);
  process.exit(1);
});
