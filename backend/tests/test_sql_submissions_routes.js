process.env.DB_PATH = ':memory:';

const assert = require('assert');
const express = require('express');
const http = require('http');

const { db } = require('../dist/services/db');
const sqlChallengesRouter = require('../dist/routes/sqlChallenges').default;
const { SqlSubmissionRepository } = require('../dist/services/companies/SqlSubmissionRepository');
const { CompanyReadinessRepository } = require('../dist/services/companies/CompanyReadinessRepository');

async function run() {
  console.log('🧪 Running Spec 63 T2 SQL Submissions Persistence & CRI Tests...');

  db.prepare('INSERT OR IGNORE INTO users (id, name, role) VALUES (?, ?, ?)').run('user_alice', 'Alice', 'user');
  db.prepare('INSERT OR IGNORE INTO users (id, name, role) VALUES (?, ?, ?)').run('user_bob', 'Bob', 'user');

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const uid = req.headers['x-test-user'];
    if (uid) req.user = { id: String(uid), role: 'user' };
    next();
  });
  app.use('/api/sql-challenges', sqlChallengesRouter);

  const server = await new Promise((resolve) => {
    const s = http.createServer(app);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/sql-challenges`;

  try {
    // 1. Validation checks (404 missing challenge, 400 empty SQL)
    const r404 = await fetch(`${baseUrl}/sql-does-not-exist/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user_alice' },
      body: JSON.stringify({ sqlQuery: 'SELECT 1;', passed: true })
    });
    assert.strictEqual(r404.status, 404);

    const r400 = await fetch(`${baseUrl}/sql-alfa-01/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user_alice' },
      body: JSON.stringify({ sqlQuery: '   ', passed: true })
    });
    assert.strictEqual(r400.status, 400);

    // 2. Alice solves sql-alfa-01 and sql-alfa-07
    const r1 = await fetch(`${baseUrl}/sql-alfa-01/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user_alice' },
      body: JSON.stringify({ sqlQuery: 'SELECT c.name FROM customer c;', passed: true, executionTimeMs: 4 })
    });
    assert.strictEqual(r1.status, 200);
    const j1 = await r1.json();
    assert.strictEqual(j1.status, 'PASSED');
    assert.deepStrictEqual(j1.solvedIds, ['sql-alfa-01']);

    // Monotonic PASSED retention: subsequent FAILED trial must NOT clear PASSED status
    const rFailAfterPass = await fetch(`${baseUrl}/sql-alfa-01/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user_alice' },
      body: JSON.stringify({ sqlQuery: 'SELECT 1;', passed: false })
    });
    assert.strictEqual(rFailAfterPass.status, 200);
    assert.strictEqual((await rFailAfterPass.json()).status, 'PASSED');

    const r7 = await fetch(`${baseUrl}/sql-alfa-07/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user_alice' },
      body: JSON.stringify({ sqlQuery: 'SELECT 1;', passed: true, executionTimeMs: 3 })
    });
    assert.strictEqual(r7.status, 200);

    // 3. Progress route returns Alice's solvedIds and isolates Bob
    const pAlice = await (await fetch(`${baseUrl}/progress`, { headers: { 'x-test-user': 'user_alice' } })).json();
    assert.strictEqual(pAlice.solvedIds.length, 2);
    assert.ok(pAlice.solvedIds.includes('sql-alfa-01') && pAlice.solvedIds.includes('sql-alfa-07'));

    const pBob = await (await fetch(`${baseUrl}/progress`, { headers: { 'x-test-user': 'user_bob' } })).json();
    assert.strictEqual(pBob.solvedIds.length, 0, 'Tenants must remain isolated in sql_submissions');

    // 4. CompanyReadinessRepository counts sql_submissions toward CRI sql dimension (2 / 7 = 29%)
    const readiness = CompanyReadinessRepository.calculateReadiness('alfa_digital', 'user_alice', db);
    assert.strictEqual(readiness.sql.completed, 2);
    assert.strictEqual(readiness.sql.total, 7);
    assert.strictEqual(readiness.sql.percentage, 29);

    const bobReadiness = CompanyReadinessRepository.calculateReadiness('alfa_digital', 'user_bob', db);
    assert.strictEqual(bobReadiness.sql.completed, 0);

    // 5. Spec 64 T2: Durable SQL Drafts (PUT /draft, DELETE /draft, passedSql vs draftSql separation, UTC ISO)
    // 5a. Draft-only task must NOT inflate CRI or solvedIds
    const dDraft = await fetch(`${baseUrl}/sql-alfa-02/draft`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user_alice' },
      body: JSON.stringify({ sqlQuery: 'SELECT AVG(age) FROM clients;' })
    });
    assert.strictEqual(dDraft.status, 200, 'PUT /draft must succeed with 200');
    const dJson = await dDraft.json();
    assert.strictEqual(dJson.draftSql, 'SELECT AVG(age) FROM clients;');
    assert.ok(typeof dJson.savedAt === 'string' && dJson.savedAt.endsWith('Z'), 'savedAt must be strict UTC ISO ending with Z');

    const pAfterDraft = await (await fetch(`${baseUrl}/progress`, { headers: { 'x-test-user': 'user_alice' } })).json();
    assert.strictEqual(pAfterDraft.solvedIds.length, 2, 'Draft must NOT mark challenge as solved');
    const alfa02Prog = pAfterDraft.submissions.find((s) => s.challengeId === 'sql-alfa-02');
    assert.ok(alfa02Prog, 'Progress must return DRAFT submission record');
    assert.strictEqual(alfa02Prog.status, 'DRAFT');
    assert.strictEqual(alfa02Prog.draftSql, 'SELECT AVG(age) FROM clients;');
    assert.ok(alfa02Prog.draftUpdatedAt?.endsWith('Z'));
    assert.strictEqual(
      CompanyReadinessRepository.calculateReadiness('alfa_digital', 'user_alice', db).sql.completed,
      2,
      'DRAFT row must NOT increment CRI'
    );

    // 5b. Editing an already PASSED challenge via PUT /draft preserves PASSED status, score=100, and passedSql
    const dPassedEdit = await fetch(`${baseUrl}/sql-alfa-01/draft`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user_alice' },
      body: JSON.stringify({ sqlQuery: 'SELECT c.name FROM customer c WHERE 1=0;' })
    });
    assert.strictEqual(dPassedEdit.status, 200);
    const pAfterPassedEdit = await (await fetch(`${baseUrl}/progress`, { headers: { 'x-test-user': 'user_alice' } })).json();
    const alfa01Prog = pAfterPassedEdit.submissions.find((s) => s.challengeId === 'sql-alfa-01');
    assert.strictEqual(alfa01Prog.status, 'PASSED', 'PUT /draft must NEVER downgrade PASSED');
    assert.strictEqual(alfa01Prog.score, 100);
    assert.strictEqual(alfa01Prog.passedSql, 'SELECT c.name FROM customer c;', 'Original accepted passedSql must stay intact');
    assert.strictEqual(alfa01Prog.draftSql, 'SELECT c.name FROM customer c WHERE 1=0;', 'New unfinished draftSql must be stored separately');

    // 5c. DELETE /draft clears draftSql while preserving PASSED & passedSql
    const dDel = await fetch(`${baseUrl}/sql-alfa-01/draft`, {
      method: 'DELETE',
      headers: { 'x-test-user': 'user_alice' }
    });
    assert.strictEqual(dDel.status, 200);
    const pAfterDel = await (await fetch(`${baseUrl}/progress`, { headers: { 'x-test-user': 'user_alice' } })).json();
    const alfa01AfterDel = pAfterDel.submissions.find((s) => s.challengeId === 'sql-alfa-01');
    assert.strictEqual(alfa01AfterDel.status, 'PASSED');
    assert.strictEqual(alfa01AfterDel.passedSql, 'SELECT c.name FROM customer c;');
    assert.strictEqual(alfa01AfterDel.draftSql, undefined);

    // 5d. Oversized or non-string draft rejected with 400; unknown challenge 404
    const d404 = await fetch(`${baseUrl}/sql-unknown/draft`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user_alice' },
      body: JSON.stringify({ sqlQuery: 'SELECT 1;' })
    });
    assert.strictEqual(d404.status, 404);

    const d400 = await fetch(`${baseUrl}/sql-alfa-01/draft`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user_alice' },
      body: JSON.stringify({ sqlQuery: 'x'.repeat(100_001) })
    });
    assert.strictEqual(d400.status, 400);

    // 5e. Spec 64 hardening: strict boolean/bounds validation, auth enforcement, submit clearing pre-existing draft, and stale clientUpdatedAt barrier
    const sBadBool = await fetch(`${baseUrl}/sql-alfa-01/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user_alice' },
      body: JSON.stringify({ sqlQuery: 'SELECT 1;', passed: 'false' })
    });
    assert.strictEqual(sBadBool.status, 400, 'String "false" must NOT coerce to boolean passed');

    const sTooBig = await fetch(`${baseUrl}/sql-alfa-01/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user_alice' },
      body: JSON.stringify({ sqlQuery: 'x'.repeat(100_001), passed: true })
    });
    assert.strictEqual(sTooBig.status, 400, 'Oversized submit sqlQuery must return 400');

    const sBadExec = await fetch(`${baseUrl}/sql-alfa-01/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user_alice' },
      body: JSON.stringify({ sqlQuery: 'SELECT 1;', passed: true, executionTimeMs: -5 })
    });
    assert.strictEqual(sBadExec.status, 400, 'Negative executionTimeMs must return 400');

    const unauthProg = await fetch(`${baseUrl}/progress`);
    assert.strictEqual(unauthProg.status, 401, 'Unauthenticated GET /progress must fail closed with 401');

    // Out-of-order stale PUT /draft after DELETE /draft must NOT resurrect draft
    await fetch(`${baseUrl}/sql-alfa-02/draft`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user_alice' },
      body: JSON.stringify({ sqlQuery: 'SELECT 42;' })
    });
    await fetch(`${baseUrl}/sql-alfa-02/draft`, {
      method: 'DELETE',
      headers: { 'x-test-user': 'user_alice' }
    });
    const stalePut = await fetch(`${baseUrl}/sql-alfa-02/draft`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user_alice' },
      body: JSON.stringify({ sqlQuery: 'SELECT stale_resurrected;', clientUpdatedAt: '2020-01-01T00:00:00.000Z' })
    });
    assert.strictEqual(stalePut.status, 200);
    const staleJson = await stalePut.json();
    assert.strictEqual(staleJson.staleIgnored, true, 'Older clientUpdatedAt PUT must not resurrect cleared draft');
    const progAfterStale = await (await fetch(`${baseUrl}/progress`, { headers: { 'x-test-user': 'user_alice' } })).json();
    assert.strictEqual(progAfterStale.submissions.find((s) => s.challengeId === 'sql-alfa-02'), undefined, 'Cleared DRAFT row must not emit phantom draft after stale PUT');

    // Passing submit clears pre-existing draft_sql while leaving CRI consistent
    await fetch(`${baseUrl}/sql-alfa-01/draft`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user_alice' },
      body: JSON.stringify({ sqlQuery: 'SELECT 99;' })
    });
    const rePass = await fetch(`${baseUrl}/sql-alfa-01/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user_alice' },
      body: JSON.stringify({ sqlQuery: 'SELECT c.name FROM customer c;', passed: true })
    });
    const rePassJson = await rePass.json();
    assert.strictEqual(rePassJson.draftSql, null, 'Passing submit must clear draft_sql');

    // Direct repository check
    const repo = new SqlSubmissionRepository(db);
    assert.strictEqual(repo.getProgress('user_alice').submissions.length, 2);

    // 6. Legacy duplicate-row deduplication & passed_sql backfill migration test
    const Database = require('better-sqlite3');
    const { runSchemaMigrations } = require('../dist/services/dbIndexes');
    const legacyDb = new Database(':memory:');
    legacyDb.pragma('foreign_keys = ON');
    legacyDb.exec(`
      CREATE TABLE sql_submissions (
        id TEXT PRIMARY KEY,
        challenge_id TEXT NOT NULL,
        user_id TEXT NOT NULL DEFAULT 'default_user',
        sql_query TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'FAILED',
        score INTEGER NOT NULL DEFAULT 0,
        execution_time_ms INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO sql_submissions (id, challenge_id, user_id, sql_query, status, score)
      VALUES ('dup1', 'sql-alfa-01', 'u1', 'SELECT wrong;', 'FAILED', 0),
             ('dup2', 'sql-alfa-01', 'u1', 'SELECT ok;', 'PASSED', 100),
             ('score85', 'sql-alfa-02', 'u1', 'SELECT partial;', 'FAILED', 85);
    `);
    runSchemaMigrations(legacyDb);
    const deduped = legacyDb.prepare('SELECT id, status, passed_sql FROM sql_submissions WHERE user_id = ? AND challenge_id = ?').all('u1', 'sql-alfa-01');
    assert.strictEqual(deduped.length, 1, 'Legacy duplicate (user_id, challenge_id) rows must deduplicate safely');
    assert.strictEqual(deduped[0].status, 'PASSED', 'Deduplication must retain PASSED row');
    assert.strictEqual(deduped[0].passed_sql, 'SELECT ok;', 'Migration must backfill passed_sql');
    const backfilledByScore = legacyDb.prepare('SELECT passed_sql FROM sql_submissions WHERE user_id = ? AND challenge_id = ?').get('u1', 'sql-alfa-02');
    assert.strictEqual(backfilledByScore.passed_sql, 'SELECT partial;', 'score >= 80 must also backfill passed_sql');
    assert.throws(() => {
      legacyDb.prepare("INSERT INTO sql_submissions (id, challenge_id, user_id, sql_query, status, score) VALUES ('dup3', 'sql-alfa-01', 'u1', 'x', 'DRAFT', 0)").run();
    }, /UNIQUE/i, 'idx_sql_sub_unique_user_chall must reject duplicate inserts post-migration');
    legacyDb.close();
    console.log('  ✅ Legacy duplicate deduplication & passed_sql backfill migration verified');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }

  console.log('✅ ALL SPEC 63 T2 SQL SUBMISSIONS & CRI TESTS PASSED!');
}

run().catch((err) => {
  console.error('❌ T2 test failed:', err);
  process.exit(1);
});
