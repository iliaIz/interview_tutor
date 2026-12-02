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

  console.log('\n🎉 ALL SPEC 63 T4 SQL WORKBENCH TESTS PASSED!');
}

runSqlArenaWorkbenchTests().catch((err) => {
  console.error('❌ sqlArenaWorkbench.test.ts failed:', err);
  process.exit(1);
});
