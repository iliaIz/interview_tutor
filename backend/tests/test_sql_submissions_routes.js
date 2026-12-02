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

    // Direct repository check
    const repo = new SqlSubmissionRepository(db);
    assert.strictEqual(repo.getProgress('user_alice').submissions.length, 2);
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
