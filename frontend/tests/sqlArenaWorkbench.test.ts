/**
 * sqlArenaWorkbench.test.ts
 * Spec 63 T4 Verification Suite (real @electric-sql/pglite WASM PostgreSQL 16 engine):
 * - Runs all 12 catalog challenges (5 Raiffeisen + 7 Alfa Bank) against expectedQuery
 * - Inspects live PGlite metadata (PK, FK, row counts, sample rows)
 * - Verifies isolated Scratch (BEGIN...ROLLBACK) & EXPLAIN ANALYZE plan output
 * - Verifies multiset diff evaluator for mismatched row counts, columns, and ORDER BY
 * - Verifies SQL TutorActiveContext & Live Voice sql_pair session param contracts
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { SqlChallenge } from '@interview-prep/shared';
import type { InterviewConfig } from '../src/types/interviewConfig';
import {
  executeSqlChallenge,
  inspectSqlDatabase,
  runSqlScratchOrExplain
} from '../src/services/sql/pgliteExecutionEngine';
import { evaluateSqlResultDiff } from '../src/services/sql/tableDiffEvaluator';
import { buildSqlTutorContext } from '../src/components/sql/sqlContextBuilder';
import { buildSqlSessionParams } from '../src/components/practice/tutor/sqlSessionParamsBuilder';
import { MarkdownRenderer } from '../src/components/MarkdownRenderer';
import { SqlDataGrid } from '../src/components/sql/SqlDataGrid';
import { evaluateSqlTabularDiff } from '../src/services/sql/tableDiffEvaluator';
import {
  resolveSqlInitialState,
  resolveTargetSqlChallenge,
  saveSqlLocalDraft,
  computeSqlDraftIds
} from '../src/components/sql/sqlDraftPersistence';
import { SqlWorkbenchPanel } from '../src/components/sql/components/SqlWorkbenchPanel';
import { removeTenantDraft } from '../src/services/tenantDraftStorage';

async function runSqlArenaWorkbenchTests() {
  console.log('🧪 Running Spec 63 T4 Real PGlite & Workbench Contract Suite...');

  const catalogPath = path.resolve(process.cwd(), '../json/sql_challenges.json');
  const catalog: SqlChallenge[] = JSON.parse(fs.readFileSync(catalogPath, 'utf-8'));

  assert.strictEqual(catalog.length, 12, `Expected 12 SQL challenges (5 Raiff + 7 Alfa), got ${catalog.length}`);
  const alfaChallenges = catalog.filter((c) => c.companyContext.company === 'alfa');
  const raiffChallenges = catalog.filter((c) => c.companyContext.company === 'raiffeisen');
  assert.strictEqual(alfaChallenges.length, 7, 'Must have 7 Alfa Bank challenges');
  assert.strictEqual(raiffChallenges.length, 5, 'Must have 5 Raiffeisen challenges');

  // 1. Real PGlite execution + introspection for all 12 challenges
  for (const ch of catalog) {
    const res = await executeSqlChallenge(ch, ch.expectedQuery);
    assert.strictEqual(res.success, true, `[${ch.id}] expectedQuery execution failed: ${res.error}`);
    assert.strictEqual(res.diff?.isMatched, true, `[${ch.id}] expectedQuery must self-match 100%`);
    assert.ok(res.rowCount > 0, `[${ch.id}] expectedQuery must return non-zero sample rows`);

    const tables = await inspectSqlDatabase(ch.schemaSql, ch.seedSql, 50);
    assert.ok(tables.length >= 1, `[${ch.id}] inspectSqlDatabase must detect at least 1 table`);
    for (const tbl of tables) {
      assert.ok(tbl.columns.length > 0, `[${ch.id}.${tbl.name}] must expose columns`);
      assert.ok(typeof tbl.rowCount === 'number' && tbl.rowCount >= 0, `[${ch.id}.${tbl.name}] must count rows`);
    }
  }
  console.log('  ✅ All 12 Raiffeisen + Alfa SQL challenges execute cleanly & self-match in real PostgreSQL 16 (PGlite)');

  // 2. PK/FK inspection + Date normalization on sql-alfa-01
  const alfa01 = catalog.find((c) => c.id === 'sql-alfa-01')!;
  const alfa01Tables = await inspectSqlDatabase(alfa01.schemaSql, alfa01.seedSql);
  const purchaseTbl = alfa01Tables.find((t) => t.name === 'purchase');
  assert.ok(purchaseTbl, 'sql-alfa-01 must expose purchase table');
  assert.ok(
    purchaseTbl.columns.some((c) => c.name === 'customer_key' && c.isForeignKey),
    'inspectSqlDatabase must mark FK constraint columns'
  );
  assert.strictEqual(typeof purchaseTbl.sampleRows?.[0]?.date, 'string', 'Date columns serialize to ISO string cleanly');
  console.log('  ✅ PGlite introspection detects PK/FK constraints and normalizes dates cleanly');

  // 3. Isolated Scratch (BEGIN...ROLLBACK) & EXPLAIN ANALYZE
  const scratchRes = await runSqlScratchOrExplain(
    alfa01.schemaSql,
    alfa01.seedSql,
    "UPDATE product SET name = 'Mutated'; SELECT COUNT(*)::int AS cnt FROM product;",
    'scratch'
  );
  assert.strictEqual(scratchRes.error, undefined, `Scratch failed: ${scratchRes.error}`);
  assert.strictEqual(Number(scratchRes.rows[0]?.cnt), 3);

  const explainRes = await runSqlScratchOrExplain(
    alfa01.schemaSql,
    alfa01.seedSql,
    alfa01.expectedQuery,
    'explain'
  );
  assert.strictEqual(explainRes.error, undefined, `EXPLAIN failed: ${explainRes.error}`);
  assert.ok(explainRes.explainLines.some((l) => l.includes('Execution Time') || l.includes('Cost') || l.includes('cost=')));
  console.log('  ✅ Isolated Scratch (BEGIN...ROLLBACK) & EXPLAIN ANALYZE verified');

  // 4. Multiset tableDiffEvaluator (length mismatch + duplicates + ORDER BY + column mismatch)
  {
    const diff = evaluateSqlResultDiff(
      [{ id: 1 }, { id: 1 }, { id: 2 }],
      [{ id: 1 }, { id: 3 }],
      false
    );
    assert.strictEqual(diff.isMatched, false);
    assert.strictEqual(diff.missingRows.length, 2, 'Multiset diff must retain second duplicate {id:1} and {id:2}');
    assert.strictEqual(diff.unexpectedRows.length, 1, 'Multiset diff must isolate {id:3}');

    const colDiff = evaluateSqlResultDiff([{ a: 1 }], [{ b: 1 }], false);
    assert.strictEqual(colDiff.columnMismatch, true);
    console.log('  ✅ Multiset tableDiffEvaluator verified for duplicates & column mismatches');
  }

  // 5. SQL Workbench context + Live Voice sql_pair params (zero Java bleed)
  {
    const execRes = await executeSqlChallenge(alfa01, 'SELECT name FROM customer;');
    const ctx = buildSqlTutorContext({
      activeChallenge: alfa01,
      editorSql: 'SELECT name FROM customer;',
      executionResult: execRes,
      companyId: 'alfa_digital',
      companyName: 'Альфа-Банк (Alfa Digital)',
      sqlTables: alfa01Tables,
      selectedCodeSnippet: 'FROM customer',
      cursorLine: 2,
      activeWhiteboardSnippet: { title: 'ERD', language: 'mermaid', code: 'erDiagram\ncustomer ||--o{ purchase : buys' },
      persona: 'senior_socratic',
      assistanceLevel: 2
    });
    assert.strictEqual(ctx.arena, 'sql_arena');
    assert.strictEqual(ctx.companyContext?.companyId, 'alfa_digital');
    assert.ok(ctx.companyContext?.companyName.includes('Альфа-Банк'));
    assert.ok((ctx.sqlTables?.length || 0) >= 3);
    assert.strictEqual(ctx.selectedCodeSnippet, 'FROM customer');
    assert.strictEqual(ctx.activeWhiteboardSnippet?.language, 'mermaid');

    const dummyConfig = {
      voice: 'Kore',
      userGender: 'female',
      turnMode: 'auto',
      liveModel: 'gemini-live',
      vadPauseMs: 1800,
      enableSilenceClarification: true,
      targetGrade: 'L5_SENIOR',
      strictness: 'standard',
      deepDive: true,
      liveCoaching: false,
      maxProbes: 3
    } as InterviewConfig;

    const liveParams = buildSqlSessionParams({
      activeContext: ctx,
      interviewConfig: dummyConfig,
      tutorPersona: 'senior_socratic',
      selectedCodeSnippet: 'FROM customer',
      cursorLine: 2
    });
    assert.strictEqual(liveParams.tutorMode, 'sql_pair');
    assert.strictEqual(liveParams.questionId, 'sql-alfa-01');
    assert.strictEqual(liveParams.challengeTrack, 'sql');
    assert.ok(liveParams.topic?.includes('Альфа-Банк'));
    assert.ok(liveParams.workspaceManifest?.projectTree?.includes('query.sql'));
    assert.ok(!JSON.stringify(liveParams).includes('Testing & Mutation'), 'SQL Live Voice must never bleed Java defaults');
    console.log('  ✅ SQL TutorActiveContext & Live Voice sql_pair params verified');
  }

  // 6. SSR regression check for ReactMarkdown v9 inline code vs block code across all 12 tasks
  {
    for (const ch of catalog) {
      const instrHtml = renderToStaticMarkup(
        React.createElement(MarkdownRenderer, {
          content: ch.instructionsMarkdown,
          compact: true,
          defaultCodeLanguage: 'sql'
        })
      );
      assert.ok(
        !instrHtml.includes('Копировать'),
        `[${ch.id}] Inline backticks in instructionsMarkdown must NOT render as CodeViewer blocks`
      );
      assert.ok(
        instrHtml.includes('<code'),
        `[${ch.id}] Inline code pills must still render <code> elements`
      );

      if (ch.explanationMarkdown) {
        const expHtml = renderToStaticMarkup(
          React.createElement(MarkdownRenderer, {
            content: ch.explanationMarkdown,
            compact: true,
            defaultCodeLanguage: 'sql'
          })
        );
        assert.ok(
          !expHtml.includes('Копировать'),
          `[${ch.id}] Inline backticks in explanationMarkdown must NOT render as CodeViewer blocks`
        );
      }
    }

    const fencedHtml = renderToStaticMarkup(
      React.createElement(MarkdownRenderer, {
        content: 'Текст `inline_col` и блок:\n\n```sql\nSELECT 1;\n```',
        compact: true,
        defaultCodeLanguage: 'sql'
      })
    );
    assert.ok(fencedHtml.includes('Копировать'), 'Fenced ```sql``` block must render CodeViewer block');
    assert.ok(fencedHtml.includes('>inline_col</code>'), 'Inline code must render inline alongside fenced block');
    console.log('  ✅ MarkdownRenderer v9 inline vs fenced block rendering verified across all 12 tasks');
  }

  // 7. Positional duplicate columns, 0-row columns, TZ preservation, numeric equivalence & alternate solutions
  {
    const userDupQuery = `
      SELECT c.name, pr.name
      FROM customer c
      JOIN purchase p ON p.customer_key = c.customer_key
      JOIN product pr ON pr.product_key = p.product_key
      WHERE p.date BETWEEN '2024-03-01' AND '2024-03-31'
      GROUP BY c.name, pr.name
    `;
    const dupRes = await executeSqlChallenge(alfa01, userDupQuery);
    assert.strictEqual(dupRes.success, true);
    assert.deepStrictEqual(dupRes.columns, ['name', 'name']);
    assert.strictEqual(dupRes.diff?.columnMismatch, true, '2 "name" cols must not falsely match 1 "name" col');
    assert.deepStrictEqual(dupRes.diff?.actualColumns, ['name', 'name']);

    const hasDistinctPair = dupRes.rowCells?.some(
      (r) => String(r[0]) === 'Иван Иванов' && (String(r[1]) === 'Laptop' || String(r[1]) === 'Monitor')
    );
    assert.ok(hasDistinctPair, 'Duplicate column names c.name & pr.name must retain distinct values');

    const gridHtml = renderToStaticMarkup(
      React.createElement(SqlDataGrid, {
        columns: dupRes.columns,
        rows: dupRes.rows,
        rowCells: dupRes.rowCells
      })
    );
    assert.ok(gridHtml.includes('Иван Иванов') && gridHtml.includes('Laptop'), 'SqlDataGrid renders distinct cells for duplicate column names');

    // 0-row NOT IN NULL trap must report actual columns cleanly
    const raiff01 = catalog.find((c) => c.id === 'sql-raiff-01')!;
    const emptyTrapRes = await executeSqlChallenge(
      raiff01,
      "SELECT c.id, c.name FROM customers c JOIN cards cd ON cd.customer_id = c.id AND cd.status = 'ACTIVE' WHERE c.id NOT IN (SELECT customer_id FROM transactions);"
    );
    assert.strictEqual(emptyTrapRes.rowCount, 0);
    assert.strictEqual(emptyTrapRes.diff?.columnMismatch, false, '0 rows with valid columns must NOT be reported as columnMismatch');
    assert.deepStrictEqual(emptyTrapRes.diff?.actualColumns, ['id', 'name']);
    assert.strictEqual(emptyTrapRes.diff?.missingRows.length, 2);

    // TIMESTAMP WITHOUT TIME ZONE must preserve exact HH:mm:ss across timezones
    const raiff02 = catalog.find((c) => c.id === 'sql-raiff-02')!;
    const tsRes = await executeSqlChallenge(raiff02, raiff02.expectedQuery);
    assert.strictEqual(tsRes.rows[0]?.first_date, '2026-09-01 10:00:00');

    // Numeric formatting equivalence ('30.00' === 30) & string zip safety ('007' !== '7')
    const alfa02 = catalog.find((c) => c.id === 'sql-alfa-02')!;
    const floatRes = await executeSqlChallenge(
      alfa02,
      "SELECT AVG(c.age)::float8 AS avg_age FROM clients c WHERE EXISTS (SELECT 1 FROM orders o JOIN items i ON o.item_id = i.id WHERE o.client_id = c.id AND i.name = 'Smartwatch' AND o.order_date >= '2024-01-01' AND o.order_date < '2025-01-01');"
    );
    assert.strictEqual(floatRes.diff?.isMatched, true, 'Numeric string "30.00" and float 30 must compare equal');

    const zipDiff = evaluateSqlTabularDiff({
      expectedColumns: ['code'],
      actualColumns: ['code'],
      expectedRows: [['007']],
      actualRows: [['7']],
      orderMatters: false
    });
    assert.strictEqual(zipDiff.isMatched, false, 'Zero-padded string codes "007" vs "7" must stay distinct');

    // Alternative INTERSECT solution on sql-alfa-01
    const intersectRes = await executeSqlChallenge(
      alfa01,
      `
      SELECT name FROM (
        SELECT c.customer_key, c.name FROM customer c JOIN purchase p ON p.customer_key = c.customer_key JOIN product pr ON pr.product_key = p.product_key
        WHERE pr.name = 'Laptop' AND p.date BETWEEN '2024-03-01' AND '2024-03-31'
        INTERSECT
        SELECT c.customer_key, c.name FROM customer c JOIN purchase p ON p.customer_key = c.customer_key JOIN product pr ON pr.product_key = p.product_key
        WHERE pr.name = 'Monitor' AND p.date BETWEEN '2024-03-01' AND '2024-03-31'
      ) t ORDER BY name;
      `
    );
    assert.strictEqual(intersectRes.diff?.isMatched, true, 'INTERSECT alternative solution matches sql-alfa-01');
    console.log('  ✅ Duplicate columns, 0-row checks, TZ timestamps, numeric equivalence, and INTERSECT alt verified');
  }

  // 8. Spec 64 T2: SQL Draft Restoration, Passed SQL fallback, Tenant Isolation & Draft Badges
  {
    const memStore = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => memStore.get(k) ?? null,
      setItem: (k: string, v: string) => memStore.set(k, String(v)),
      removeItem: (k: string) => memStore.delete(k),
      clear: () => memStore.clear(),
      key: (i: number) => Array.from(memStore.keys())[i] ?? null,
      get length() {
        return memStore.size;
      }
    };

    const alfa02 = catalog.find((c) => c.id === 'sql-alfa-02')!;

    // 8a. Untouched task starts from starter
    const untouched = resolveSqlInitialState({ challenge: alfa01, userId: 'alice' });
    assert.strictEqual(untouched.editorSql, alfa01.initialEditorSql);
    assert.strictEqual(untouched.hasDraft, false);

    // 8b. PASSED task without unfinished draft restores accepted passedSql
    const solvedClean = resolveSqlInitialState({
      challenge: alfa01,
      userId: 'alice',
      serverSubmission: {
        challengeId: alfa01.id,
        status: 'PASSED',
        score: 100,
        passedSql: alfa01.expectedQuery,
        updatedAt: '2026-12-03T12:00:00.000Z'
      }
    });
    assert.strictEqual(solvedClean.editorSql, alfa01.expectedQuery);
    assert.strictEqual(solvedClean.passedSql, alfa01.expectedQuery);
    assert.strictEqual(solvedClean.hasDraft, false);

    // 8c. PASSED task WITH unfinished draftSql restores draftSql while keeping passedSql for "Вернуть принятый SQL"
    const solvedWithDraft = resolveSqlInitialState({
      challenge: alfa01,
      userId: 'alice',
      serverSubmission: {
        challengeId: alfa01.id,
        status: 'PASSED',
        score: 100,
        passedSql: alfa01.expectedQuery,
        draftSql: 'SELECT c.name FROM customer c WHERE 1=1;',
        draftUpdatedAt: '2026-12-03T12:10:00.000Z',
        updatedAt: '2026-12-03T12:10:00.000Z'
      }
    });
    assert.strictEqual(solvedWithDraft.editorSql, 'SELECT c.name FROM customer c WHERE 1=1;');
    assert.strictEqual(solvedWithDraft.passedSql, alfa01.expectedQuery);
    assert.strictEqual(solvedWithDraft.hasDraft, true);

    // 8d. Newer local draft (tenant-scoped) beats older server draft for alice, never leaks to bob
    saveSqlLocalDraft(alfa02, 'SELECT AVG(age) FROM clients;', 'alice', {
      updatedAt: Date.UTC(2026, 11, 3, 12, 20, 0),
      dirty: true
    });
    const aliceWins = resolveSqlInitialState({
      challenge: alfa02,
      userId: 'alice',
      serverSubmission: {
        challengeId: alfa02.id,
        status: 'DRAFT',
        score: 0,
        draftSql: 'SELECT 1;',
        draftUpdatedAt: '2026-12-03 12:05:00',
        updatedAt: '2026-12-03 12:05:00'
      }
    });
    assert.strictEqual(aliceWins.editorSql, 'SELECT AVG(age) FROM clients;');
    assert.strictEqual(aliceWins.needsCloudSync, true);

    const bobIsolated = resolveSqlInitialState({ challenge: alfa02, userId: 'bob' });
    assert.strictEqual(bobIsolated.editorSql, alfa02.initialEditorSql);

    const draftBadgeIds = computeSqlDraftIds(new Map(), 'alice');
    assert.strictEqual(draftBadgeIds.has(alfa02.id), true);
    removeTenantDraft('sql', alfa02.id, 'alice');

    // 8e. initialChallengeId selection must target exact task rather than falling back to visibleChallenges[0]
    const targetPick = resolveTargetSqlChallenge({
      allChallenges: alfaChallenges,
      visibleChallenges: alfaChallenges,
      initialChallengeId: alfa02.id
    });
    assert.strictEqual(targetPick.target?.id, alfa02.id);

    // 8f. Offline /progress (serverKnown: false) preserves clean local draft instead of wiping
    saveSqlLocalDraft(alfa02, 'SELECT 777;', 'alice', { dirty: false, updatedAt: 1000 });
    const offlineSql = resolveSqlInitialState({
      challenge: alfa02,
      serverSubmission: undefined,
      serverKnown: false,
      userId: 'alice'
    });
    assert.strictEqual(offlineSql.editorSql, 'SELECT 777;');
    removeTenantDraft('sql', alfa02.id, 'alice');

    // 8g. SqlWorkbenchPanel renders "Вернуть принятый SQL" ONLY when editor diverges from passedSql
    const withRestoreBtn = renderToStaticMarkup(
      React.createElement(SqlWorkbenchPanel, {
        editorSql: 'SELECT * FROM wip;',
        onEditorSqlChange: () => {},
        onRun: () => {},
        onReset: () => {},
        onRestorePassedSql: () => {},
        passedSql: alfa01.expectedQuery,
        isExecuting: false
      })
    );
    assert.ok(withRestoreBtn.includes('Вернуть принятый SQL'));
    const withoutRestoreBtn = renderToStaticMarkup(
      React.createElement(SqlWorkbenchPanel, {
        editorSql: alfa01.expectedQuery,
        onEditorSqlChange: () => {},
        onRun: () => {},
        onReset: () => {},
        onRestorePassedSql: () => {},
        passedSql: alfa01.expectedQuery,
        isExecuting: false
      })
    );
    assert.strictEqual(withoutRestoreBtn.includes('Вернуть принятый SQL'), false);
    console.log('  ✅ Spec 64 T2 SQL draft restoration, passedSql fallback, and tenant isolation verified');

    // 9. Cross-task switch isolation (sql-alfa-05 -> sql-alfa-06): zero schema, instruction, or table bleed
    const alfa05 = catalog.find((c) => c.id === 'sql-alfa-05');
    const alfa06 = catalog.find((c) => c.id === 'sql-alfa-06');
    if (alfa05 && alfa06) {
      const tables05 = await inspectSqlDatabase(alfa05.schemaSql, alfa05.seedSql, 10);
      const tables06 = await inspectSqlDatabase(alfa06.schemaSql, alfa06.seedSql, 10);
      const cfg: InterviewConfig = {
        strategy: 'socratic_tutoring',
        voice: 'Kore',
        maxProbes: 3,
        userGender: 'female',
        turnMode: 'auto',
        announceStallRecovery: false
      };
      const ctx05 = buildSqlTutorContext({
        activeChallenge: alfa05,
        editorSql: alfa05.initialEditorSql || 'SELECT 1;',
        executionResult: null,
        companyId: 'alfa_digital',
        sqlTables: tables05
      });
      const ctx06 = buildSqlTutorContext({
        activeChallenge: alfa06,
        editorSql: alfa06.initialEditorSql || 'SELECT 1;',
        executionResult: null,
        companyId: 'alfa_digital',
        sqlTables: tables06
      });
      const p05 = buildSqlSessionParams({ activeContext: ctx05, interviewConfig: cfg });
      const p06 = buildSqlSessionParams({ activeContext: ctx06, interviewConfig: cfg });
      assert.strictEqual(p05.questionId, 'sql-alfa-05');
      assert.strictEqual(p06.questionId, 'sql-alfa-06');
      assert.notStrictEqual(p05.sessionId, p06.sessionId, 'Task switch must mint distinct sessionId');
      assert.strictEqual(p06.announceStallRecovery, false);
      assert.ok(p06.questionText !== p05.questionText && p06.referenceAnswer !== p05.referenceAnswer);
      console.log('  ✅ Cross-task switch isolation (sql-alfa-05 -> sql-alfa-06) verified');
    }
  }

  console.log('\n🎉 ALL SPEC 63 T4 + SPEC 64 T2 SQL WORKBENCH TESTS PASSED!');
}

runSqlArenaWorkbenchTests().catch((err) => {
  console.error('❌ sqlArenaWorkbench.test.ts failed:', err);
  process.exit(1);
});
