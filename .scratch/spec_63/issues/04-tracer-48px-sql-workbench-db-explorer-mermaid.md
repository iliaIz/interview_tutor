# [Spec 63 T4][Tracer-Bullet] 48px Unified SQL Workbench, PGlite DB Explorer, Voice `sql_pair` & Mermaid Whiteboard

**Classification:** `Tracer-Bullet` (Frontend Workbench, PGlite Introspection, Voice/Dock Integration & Mermaid)  
**Parent Spec:** `docs/architecture/specs/63_SQL_ARENA_WORKBENCH_COPILOT_AND_DB_EXPLORER.md` (#231)  
**Blocked By:** `T1`, `T2`, `T3`  
**Blocks:** `T5`

## What to Build
1. **Real PGlite Introspection & Scratch/EXPLAIN Engine (`frontend/src/services/sql/pgliteExecutionEngine.ts`):**
   - Implement `inspectSqlDatabase(schemaSql, seedSql)` querying PostgreSQL `information_schema.columns`, `pg_constraint` (`PK`/`FK`), `COUNT(*)`, and `SELECT * FROM <table> LIMIT 50`.
   - Implement `runSqlScratchOrExplain(schemaSql, seedSql, query, mode: 'scratch' | 'explain')` executing safely inside `BEGIN; ... ROLLBACK;` or `EXPLAIN (FORMAT JSON, ANALYZE)` without corrupting task grading.
2. **Interactive Table Explorer, Tabular Diff, Markdown & PostgreSQL Editor (`frontend/src/components/sql/*`):**
   - Create `SqlDatabaseExplorer.tsx` (`<= 220L`): table selector pills (`customers (4)`, `cards (4)`, `transactions (3)`), column schema bar (`type`, `PK`, `FK`, `NULL`), live `SqlDataGrid` preview, click-to-insert identifier, quick `SELECT *` trigger.
   - Upgrade `SqlDataGrid.tsx` (ISO date formatting `YYYY-MM-DD HH:mm:ss`, column type hints), `SqlDiffViewer.tsx` (tabular missing/unexpected comparison), `SqlChallengeDetailCard.tsx` (`ReactMarkdown` + `remark-gfm`, company badge `🅰️ Альфа-Банк` / `🟡 Райффайзенбанк`, spoiler-gated trap & explanation toggle).
   - Upgrade `SqlWorkbenchPanel.tsx` (`PostgreSQL` dialect + dynamic `schema` autocomplete in CodeMirror, `useSelectionFocusStore` cursor/selection capture, `Scratch` & `EXPLAIN` buttons, safe `<NativeModalDialog>` reset confirmation).
3. **48px Unified SQL Workbench + `PracticeCopilotDock` + Voice `sql_pair` + Mermaid (`App.tsx`, `SqlArena.tsx`, `SqlArenaHeader.tsx`, `useSqlArena.ts`, `CompanyPrepStudio.tsx`, `useCompanyStudioSession.ts`, `PracticeVoiceContext.tsx`, `WhiteboardPanelContent.tsx`, `CodeViewer.tsx`):**
   - Suppress `StudioHeader`, `CompanyBrandBanner`, and `pb-24` when `isSqlIdeActive` (`currentStudioTab === 'companies' && activeCompanySubTab === 'sql_arena'`), rendering 48px `SqlArenaHeader` (with `ArenaSwitcherMenu`, company filter toggle `Только <Банк> | Все (12)`, task select with bank badges & `✓`, `Напарник | Доска` + Stealth Pill) + 2-column `Adaptive Workbench Grid` (`computeTwoColumnWorkbenchTracks` + `WorkbenchDragSplitter` + `PracticeCopilotDock`).
   - Connect `sqlContextBuilder.ts` & `sqlSessionParamsBuilder.ts` in `PracticeVoiceContext.tsx` (plus `company` voice fallback, never bleeding `activePracticeChallenge`), persist solves via `/api/sql-challenges/:id/submit` + `fetchReadiness()`, clear `codeRevisions` on switch/exit, pass `onInsertToEditor` & `showIdeBridge: false` to `PracticeCopilotDock`, and add lazy strict `mermaid` rendering in `CodeViewer.tsx`.

## Pre-Agreed Verification Seam & Command
- New `frontend/tests/sqlArenaWorkbench.test.ts` testing REAL `@electric-sql/pglite` across all 12 SQL challenges (`sql-raiff-01..05` + `sql-alfa-01..07`), `inspectSqlDatabase`, `runSqlScratchOrExplain`, `tableDiffEvaluator` multiset diff, `sqlContextBuilder`, and `sqlSessionParamsBuilder`.
- `npm --prefix frontend run test:audio-contracts`
- `npm --prefix frontend run verify-hygiene`
- `npm --prefix frontend run build`

## Explicit Non-Goals
- Do NOT alter Practice Java IDE or Bug Hunt workflows (`canInsertToEditor` and `showIdeBridge` stay default `true` for Practice).
