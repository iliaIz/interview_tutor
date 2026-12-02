process.env.DB_PATH = ':memory:';

const assert = require('assert');
const express = require('express');
const http = require('http');

const { Value, SqlChallengeSchema, normalizeSqlArenaContext } = require('../../shared/dist');
const sqlRouterModule = require('../dist/routes/sqlChallenges');
const { TreeEditDistanceGuard } = require('../dist/services/sandbox/TreeEditDistanceGuard');

const sqlChallengesRouter = sqlRouterModule.default;
const { loadSqlChallenges } = sqlRouterModule;

async function run() {
  console.log('🧪 Running Spec 63 T1 SQL Catalog, Filter & SQL Anti-Spoiler Guard Tests...');

  const all = loadSqlChallenges(true);
  assert.strictEqual(all.length, 12, 'Expected 12 SQL challenges (5 Raiffeisen + 7 Alfa)');

  const raiff = all.filter((c) => c.companyContext?.company === 'raiffeisen');
  const alfa = all.filter((c) => c.companyContext?.company === 'alfa');
  assert.strictEqual(raiff.length, 5, 'Expected 5 Raiffeisen SQL challenges');
  assert.strictEqual(alfa.length, 7, 'Expected 7 Alfa Bank SQL challenges (sql-alfa-01..07)');

  for (const ch of all) {
    assert.strictEqual(Value.Check(SqlChallengeSchema, ch), true, `Challenge ${ch.id} must validate against SqlChallengeSchema`);
    assert.ok(ch.companyContext.interviewTrapDescription.trim().length > 10, `${ch.id} must have non-empty interviewTrapDescription`);
  }

  // Test HTTP filter ?company=alfa_digital vs raiffeisen_dgtl
  const app = express();
  app.use(express.json());
  app.use('/api/sql-challenges', sqlChallengesRouter);
  const server = await new Promise((resolve) => {
    const s = http.createServer(app);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/sql-challenges`;

  try {
    const alfaRes = await fetch(`${baseUrl}?company=alfa_digital`);
    assert.strictEqual(alfaRes.status, 200);
    const alfaRows = await alfaRes.json();
    assert.strictEqual(alfaRows.length, 7);
    assert.ok(alfaRows.every((r) => r.id.startsWith('sql-alfa-')));

    const raiffRes = await fetch(`${baseUrl}?company=raiffeisen_dgtl`);
    assert.strictEqual(raiffRes.status, 200);
    const raiffRows = await raiffRes.json();
    assert.strictEqual(raiffRows.length, 5);
    assert.ok(raiffRows.every((r) => r.id.startsWith('sql-raiff-')));

    const a7Res = await fetch(`${baseUrl}/sql-alfa-07`);
    assert.strictEqual(a7Res.status, 200);
    const a7 = await a7Res.json();
    assert.strictEqual(a7.id, 'sql-alfa-07');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  // Test SQL-aware TreeEditDistanceGuard
  const targetSql = alfa[5].expectedQuery;
  const leakedMarkdown = `Попробуй вот такой запрос:\n\`\`\`sql\n${targetSql}\n\`\`\``;
  const guarded = TreeEditDistanceGuard.guardResponse(leakedMarkdown, [targetSql], { isSocraticEnforced: true });
  assert.strictEqual(guarded.leakDetected, true, 'SQL code block matching expectedQuery must be flagged by TreeEditDistanceGuard');
  assert.ok(guarded.redactedText.includes('-- 💡 [Socratic Guard]'));

  const rawCheck = TreeEditDistanceGuard.guardRawSnippet(targetSql, [targetSql], { isSocraticEnforced: true });
  assert.strictEqual(rawCheck.leakDetected, true);

  // Test enriched normalizeSqlArenaContext
  const ctx = normalizeSqlArenaContext({
    challenge: alfa[6],
    companyId: 'alfa_digital',
    companyContextName: 'АО «Альфа-Банк»',
    currentSql: 'SELECT * FROM accounts;',
    selectedCodeSnippet: 'FROM accounts',
    cursorLine: 1,
    sqlTables: [{
      name: 'accounts',
      rowCount: 4,
      columns: [{ name: 'id', dataType: 'int4', nullable: false, isPrimaryKey: true }],
      sampleRows: [{ id: 1 }]
    }],
    executionResult: {
      success: false,
      columns: ['id'],
      rows: [{ id: 1 }],
      diff: {
        isMatched: false,
        columnMismatch: true,
        orderMismatch: false,
        expectedColumns: ['account_id', 'owner'],
        actualColumns: ['id'],
        expectedRowCount: 2,
        actualRowCount: 1,
        missingRows: [{ account_id: 1 }],
        unexpectedRows: [{ id: 1 }]
      }
    }
  });
  assert.strictEqual(ctx.companyContext.companyId, 'alfa_digital');
  assert.strictEqual(ctx.executionDiff.columnMismatch, true);
  assert.strictEqual(ctx.sqlTables.length, 1);
  assert.strictEqual(ctx.selectedCodeSnippet, 'FROM accounts');

  console.log('✅ ALL SPEC 63 T1 SQL CATALOG & GUARD TESTS PASSED!');
}

run().catch((err) => {
  console.error('❌ T1 test failed:', err);
  process.exit(1);
});
