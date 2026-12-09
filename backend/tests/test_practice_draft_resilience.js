/**
 * test_practice_draft_resilience.js
 * Spec 64 T3 Real-Wire Seam Tests (:memory: SQLite with PRAGMA foreign_keys = ON + Express HTTP):
 * - coding_submissions draftUpdatedAt returned separately from catalog manifest updatedAt (UTC ISO 'Z')
 * - Transaction Lab draft persistence inside spring_transaction_submissions (no FK crash on coding_challenges)
 * - Monotonic passed/score retention across PUT/DELETE draft operations
 * - Multi-tenant isolation across invite-code users
 */

process.env.DB_PATH = ':memory:';

const assert = require('assert');
const express = require('express');
const http = require('http');

const { db } = require('../dist/services/db');
const { authService } = require('../dist/services/authService');
const practiceRouter = require('../dist/routes/practice').default || require('../dist/routes/practice');
const { RoadmapProgressionEngine } = require('../dist/services/RoadmapProgressionEngine');

async function run() {
  console.log('🧪 Running Spec 64 T3 Practice & Transaction Lab Draft Resilience Tests...');

  db.pragma('foreign_keys = ON');
  db.prepare('INSERT OR IGNORE INTO users (id, name, role) VALUES (?, ?, ?)').run('alice', 'Alice', 'user');
  db.prepare('INSERT OR IGNORE INTO users (id, name, role) VALUES (?, ?, ?)').run('bob', 'Bob', 'user');
  const aliceToken = authService.createSession('alice', 'TestAgent/1.0', '127.0.0.1');
  const bobToken = authService.createSession('bob', 'TestAgent/1.0', '127.0.0.1');

  db.prepare(`
    INSERT OR REPLACE INTO coding_challenges (
      id, slug, title, category, track, badge, difficulty, target_stack, time_limit_minutes,
      short_description, instructions_markdown, manifest_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'kata-t3-test',
    'kata-t3-test',
    'T3 Test Kata',
    'testing_mutation',
    'testing_mutation',
    'Testing',
    'Middle',
    'Java 21',
    30,
    'Short',
    'Instructions',
    JSON.stringify({
      id: 'kata-t3-test',
      slug: 'kata-t3-test',
      title: 'T3 Test Kata',
      category: 'testing_mutation',
      track: 'testing_mutation',
      badge: 'Testing',
      difficulty: 'Middle',
      targetStack: 'Java 21',
      timeLimitMinutes: 30,
      shortDescription: 'Short',
      instructionsMarkdown: 'Instructions',
      requiredMutationScore: 90,
      mutants: [{ id: 'm1', name: 'M1', file: 'src/Main.java', line: 1, mutatedContent: 'class Main {}' }],
      workspaceFiles: [{ path: 'src/Test.java', content: 'class Test {}' }],
      referenceSolutionFiles: [{ path: 'src/SecretGoldenTest.java', content: 'class SecretGoldenTest {}' }]
    }),
    '2099-01-01 00:00:00' // Simulated future catalog re-seed timestamp
  );

  db.prepare(`
    INSERT OR REPLACE INTO spring_transaction_challenges (
      id, scenario_number, slug, title, domain, difficulty, badge, manifest_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'self_invocation_bypass',
    1,
    'self_invocation_bypass',
    'Self Invocation Bypass',
    'Spring Tx',
    'Middle',
    'Tx',
    JSON.stringify({ id: 'self_invocation_bypass', title: 'Self Invocation Bypass', services: [] }),
    '2026-01-01 00:00:00'
  );

  const app = express();
  app.use(express.json());
  app.use('/api/practice', practiceRouter);

  const server = await new Promise((resolve) => {
    const s = http.createServer(app);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/practice`;
  const aliceHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` };
  const bobHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${bobToken}` };

  try {
    // 1. Save Practice draft -> returns ISO UTC savedAt; DRAFT must show IN_PROGRESS (not FAILED!); time_spent never regresses
    const pSave = await fetch(`${baseUrl}/draft`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({
        challengeId: 'kata-t3-test',
        files: [{ path: 'src/Test.java', content: 'class Test { int a = 1; }' }],
        activePhase: 2,
        timeSpentSeconds: 45
      })
    });
    assert.strictEqual(pSave.status, 200);
    const pSaveJson = await pSave.json();
    assert.ok(typeof pSaveJson.savedAt === 'string' && pSaveJson.savedAt.endsWith('Z'), 'Practice draft savedAt must be ISO UTC');

    await fetch(`${baseUrl}/draft`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({
        challengeId: 'kata-t3-test',
        files: [{ path: 'src/Test.java', content: 'class Test { int a = 2; }' }],
        activePhase: 2,
        timeSpentSeconds: 10
      })
    });

    const listAlice = await (await fetch(`${baseUrl}/challenges`, { headers: aliceHeaders })).json();
    const kataItem = listAlice.find((c) => c.id === 'kata-t3-test');
    assert.strictEqual(kataItem.status, 'IN_PROGRESS', 'DRAFT row with null score MUST NOT misclassify as FAILED');
    assert.strictEqual(kataItem.timeSpentSeconds, 45, 'time_spent_seconds must be monotonic MAX');
    assert.strictEqual(kataItem.mutantsCount, 1, 'List item exposes lightweight mutantsCount');
    assert.strictEqual(kataItem.requiredMutationScore, 90, 'List item exposes requiredMutationScore');
    assert.strictEqual('referenceSolutionFiles' in kataItem, false, 'Public list DTO MUST omit referenceSolutionFiles');

    const pGet = await (await fetch(`${baseUrl}/challenges/kata-t3-test`, { headers: aliceHeaders })).json();
    assert.strictEqual('referenceSolutionFiles' in pGet.challenge, false, 'Public challenge DTO MUST redact referenceSolutionFiles');
    const rawManifest = JSON.parse(db.prepare('SELECT manifest_json FROM coding_challenges WHERE id = ?').get('kata-t3-test').manifest_json);
    assert.strictEqual(rawManifest.referenceSolutionFiles.length, 1, 'Server-side SQLite manifest retains referenceSolutionFiles for tutor & CI');
    assert.ok(pGet.savedDraft && pGet.savedDraft[0].content.includes('int a = 2;'));
    assert.strictEqual(pGet.activePhase, 2);
    assert.ok(typeof pGet.draftUpdatedAt === 'string' && pGet.draftUpdatedAt.endsWith('Z'), 'Must expose submission draftUpdatedAt in UTC ISO');
    assert.notStrictEqual(pGet.draftUpdatedAt, '2099-01-01T00:00:00.000Z', 'draftUpdatedAt must not conflate with catalog updatedAt');

    // Bob does not see Alice's practice draft
    const pGetBob = await (await fetch(`${baseUrl}/challenges/kata-t3-test`, { headers: bobHeaders })).json();
    assert.strictEqual(pGetBob.savedDraft, null);

    // 1b. Zip-Slip path traversal & unknown challenge FK guard + DELETE /draft preserves PASSED status
    const zipSlipRes = await fetch(`${baseUrl}/draft`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({
        challengeId: 'kata-t3-test',
        files: [{ path: 'src/../../../../etc/passwd', content: 'pwn' }]
      })
    });
    assert.strictEqual(zipSlipRes.status, 400, 'Zip-Slip path traversal must be rejected with HTTP 400');

    const unknownRes = await fetch(`${baseUrl}/draft`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({
        challengeId: 'does-not-exist-anywhere',
        files: [{ path: 'Test.java', content: 'class Test {}' }]
      })
    });
    assert.strictEqual(unknownRes.status, 404, 'Unknown challenge must return 404, not SQLite FK 500');

    db.prepare("UPDATE coding_submissions SET status = 'PASSED', score = 92 WHERE challenge_id = ? AND user_id = ?").run('kata-t3-test', 'alice');
    const pDel = await fetch(`${baseUrl}/draft/kata-t3-test`, { method: 'DELETE', headers: aliceHeaders });
    assert.strictEqual(pDel.status, 200);
    const rowAfterDel = db.prepare('SELECT status, score, files_json FROM coding_submissions WHERE challenge_id = ? AND user_id = ?').get('kata-t3-test', 'alice');
    assert.strictEqual(rowAfterDel.status, 'PASSED', 'DELETE /draft must preserve PASSED grade');
    assert.strictEqual(rowAfterDel.score, 92, 'DELETE /draft must preserve score');
    assert.strictEqual(rowAfterDel.files_json, '[]');

    // 2. Transaction Lab draft saves into spring_transaction_submissions without polluting user_configs_json
    const txSave = await fetch(`${baseUrl}/transaction-lab/draft`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({
        scenarioId: 'self_invocation_bypass',
        userConfigs: { 'OrderService#place': { propagation: 'REQUIRES_NEW' } },
        threads: 4
      })
    });
    assert.strictEqual(txSave.status, 200, 'Transaction Lab draft must NOT hit coding_submissions FK violation');
    const txSaveJson = await txSave.json();
    assert.ok(typeof txSaveJson.savedAt === 'string' && txSaveJson.savedAt.endsWith('Z'));

    // Unpassed draft clear does NOT resurrect draft in manifest or leave scenario IN_PROGRESS
    await fetch(`${baseUrl}/transaction-lab/draft/self_invocation_bypass`, { method: 'DELETE', headers: aliceHeaders });
    const txManifestAfterClear = await (await fetch(`${baseUrl}/challenges/self_invocation_bypass`, { headers: aliceHeaders })).json();
    assert.strictEqual(txManifestAfterClear.savedDraft, null, 'Cleared unpassed TxLab draft must NOT resurrect from user_configs_json');
    const txListAfterClear = await (await fetch(`${baseUrl}/challenges?category=spring_transactions`, { headers: aliceHeaders })).json();
    assert.strictEqual(txListAfterClear[0].status, 'NOT_STARTED', 'Cleared unsubmitted TxLab scenario must return to NOT_STARTED');

    // Re-save draft then pass via RoadmapProgressionEngine (even when legacy row had custom PK id!)
    await fetch(`${baseUrl}/transaction-lab/draft`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({
        scenarioId: 'self_invocation_bypass',
        userConfigs: { 'OrderService#place': { propagation: 'REQUIRES_NEW' } },
        threads: 4
      })
    });
    RoadmapProgressionEngine.recordTransactionSubmission('alice', 'self_invocation_bypass', true, 95, { m1: { propagation: 'REQUIRED' } });
    const txRowAfterPass = db.prepare('SELECT passed, score, user_configs_json, draft_configs_json FROM spring_transaction_submissions WHERE user_id = ? AND scenario_id = ?').get('alice', 'self_invocation_bypass');
    assert.strictEqual(txRowAfterPass.passed, 1);
    assert.strictEqual(txRowAfterPass.score, 95);
    assert.strictEqual(txRowAfterPass.draft_configs_json, null, 'Passing submit clears active draft');
    assert.ok(txRowAfterPass.user_configs_json.includes('REQUIRED'), 'Accepted user_configs_json must be preserved');

    // Saving & deleting a draft AFTER pass preserves passed=1, score=95, and user_configs_json
    const txSaveAfterPass = await fetch(`${baseUrl}/transaction-lab/draft`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({
        scenarioId: 'self_invocation_bypass',
        userConfigs: { 'OrderService#place': { propagation: 'NONE' } },
        threads: 2
      })
    });
    assert.strictEqual(txSaveAfterPass.status, 200);

    const txDel = await fetch(`${baseUrl}/transaction-lab/draft/self_invocation_bypass`, {
      method: 'DELETE',
      headers: aliceHeaders
    });
    assert.strictEqual(txDel.status, 200);

    const txRowFinal = db.prepare('SELECT passed, score, user_configs_json, draft_configs_json FROM spring_transaction_submissions WHERE user_id = ? AND scenario_id = ?').get('alice', 'self_invocation_bypass');
    assert.strictEqual(txRowFinal.passed, 1);
    assert.strictEqual(txRowFinal.score, 95);
    assert.ok(txRowFinal.user_configs_json.includes('REQUIRED'), 'user_configs_json must remain intact after draft deletion');
    assert.strictEqual(txRowFinal.draft_configs_json, null);

    // Tenant isolation for TxLab
    const txGetBob = await (await fetch(`${baseUrl}/transaction-lab/draft/self_invocation_bypass`, { headers: bobHeaders })).json();
    assert.strictEqual(txGetBob.draft, null);

    // 3. Legacy spring_transaction_submissions dedupe migration + custom id ON CONFLICT test
    const Database = require('better-sqlite3');
    const { runSchemaMigrations } = require('../dist/services/dbIndexes');
    const legacyTx = new Database(':memory:');
    legacyTx.exec(`
      CREATE TABLE spring_transaction_submissions (
        id TEXT PRIMARY KEY,
        user_id TEXT DEFAULT 'default_user',
        scenario_id TEXT NOT NULL,
        passed INTEGER DEFAULT 0,
        score INTEGER DEFAULT 0,
        user_configs_json TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO spring_transaction_submissions (id, user_id, scenario_id, passed, score, user_configs_json)
      VALUES ('legacy_1', 'alice', 'self_invocation_bypass', 0, 20, '{}'),
             ('legacy_2', 'alice', 'self_invocation_bypass', 1, 90, '{"m1":{"propagation":"REQUIRED"}}');
    `);
    runSchemaMigrations(legacyTx);
    const dedupedTx = legacyTx.prepare('SELECT id, passed, score FROM spring_transaction_submissions WHERE user_id = ? AND scenario_id = ?').all('alice', 'self_invocation_bypass');
    assert.strictEqual(dedupedTx.length, 1, 'Legacy duplicate (user_id, scenario_id) must deduplicate safely');
    assert.strictEqual(dedupedTx[0].passed, 1, 'Dedupe must retain passed=1 row');
    legacyTx.close();

    console.log('✅ ALL SPEC 64 T3 PRACTICE & TRANSACTION LAB DRAFT RESILIENCE TESTS PASSED!');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
}

run().catch((err) => {
  console.error('❌ T3 backend test failed:', err);
  process.exit(1);
});
