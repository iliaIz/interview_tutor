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
      workspaceFiles: [{ path: 'src/Test.java', content: 'class Test {}' }]
    }),
    '2099-01-01 00:00:00' // Simulated future catalog re-seed timestamp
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
    // 1. Save Practice draft -> returns ISO UTC savedAt; manifest exposes draftUpdatedAt separately from catalog updatedAt
    const pSave = await fetch(`${baseUrl}/draft`, {
      method: 'POST',
      headers: aliceHeaders,
      body: JSON.stringify({
        challengeId: 'kata-t3-test',
        files: [{ path: 'src/Test.java', content: 'class Test { int a = 1; }' }],
        activePhase: 1,
        timeSpentSeconds: 15
      })
    });
    assert.strictEqual(pSave.status, 200);
    const pSaveJson = await pSave.json();
    assert.ok(typeof pSaveJson.savedAt === 'string' && pSaveJson.savedAt.endsWith('Z'), 'Practice draft savedAt must be ISO UTC');

    const pGet = await (await fetch(`${baseUrl}/challenges/kata-t3-test`, { headers: aliceHeaders })).json();
    assert.ok(pGet.savedDraft && pGet.savedDraft[0].content.includes('int a = 1;'));
    assert.ok(typeof pGet.draftUpdatedAt === 'string' && pGet.draftUpdatedAt.endsWith('Z'), 'Must expose submission draftUpdatedAt in UTC ISO');
    assert.notStrictEqual(pGet.draftUpdatedAt, '2099-01-01T00:00:00.000Z', 'draftUpdatedAt must not conflate with catalog updatedAt');

    // Bob does not see Alice's practice draft
    const pGetBob = await (await fetch(`${baseUrl}/challenges/kata-t3-test`, { headers: bobHeaders })).json();
    assert.strictEqual(pGetBob.savedDraft, null);

    // 2. Transaction Lab draft for scenario NOT in coding_challenges must succeed under PRAGMA foreign_keys = ON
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

    const txGet = await (await fetch(`${baseUrl}/transaction-lab/draft/self_invocation_bypass`, { headers: aliceHeaders })).json();
    assert.ok(txGet.draft, 'Transaction Lab draft must be retrieved');
    assert.strictEqual(txGet.draft.threads, 4);
    assert.strictEqual(txGet.draft.userConfigs['OrderService#place'].propagation, 'REQUIRES_NEW');
    assert.ok(typeof txGet.draft.updatedAt === 'string' && txGet.draft.updatedAt.endsWith('Z'));

    // 3. Monotonic passed/score retention when saving or deleting TxLab draft
    RoadmapProgressionEngine.recordTransactionSubmission('alice', 'self_invocation_bypass', true, 95, { m1: { propagation: 'REQUIRED' } });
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

    const subs = RoadmapProgressionEngine.getTransactionSubmissions('alice');
    const sub = subs.find((s) => s.scenario_id === 'self_invocation_bypass');
    assert.strictEqual(sub.passed, 1, 'TxLab draft save/delete must preserve passed=1');
    assert.strictEqual(sub.score, 95, 'TxLab draft save/delete must preserve score=95');

    const txGetAfterDel = await (await fetch(`${baseUrl}/transaction-lab/draft/self_invocation_bypass`, { headers: aliceHeaders })).json();
    assert.strictEqual(txGetAfterDel.draft, null);

    // Tenant isolation for TxLab
    const txGetBob = await (await fetch(`${baseUrl}/transaction-lab/draft/self_invocation_bypass`, { headers: bobHeaders })).json();
    assert.strictEqual(txGetBob.draft, null);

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
