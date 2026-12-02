# [Spec 63 T1][Prefactor] SQL Catalog SSOT (7 Alfa Tasks), Schema Validation, SQL Guard & Diff/Context Contracts

**Classification:** `Prefactor` (Data SSOT, TypeBox Validation & Shared Contracts)  
**Parent Spec:** `docs/architecture/specs/63_SQL_ARENA_WORKBENCH_COPILOT_AND_DB_EXPLORER.md` (#231)  
**Blocked By:** None  
**Blocks:** `T2`, `T3`, `T4`

## What to Build
1. **7 Alfa Challenges & Schema Parity (`json/sql_challenges.json`, `shared/src/schemas/sqlChallenge.ts`):**
   - Repair `sql-alfa-01..05` (`companyContext` as `{ company: 'alfa', stage, importance, interviewTrapDescription }`, valid `category` and `difficulty`).
   - Add `sql-alfa-06` (PostgreSQL FinTech Gap-and-Islands / Anti-Join or Payment Reconciliation trap) and `sql-alfa-07` (`Read Committed Lost Update & SELECT FOR UPDATE` / atomic balance update diagnostic matching `company_profiles.json` `SQL-07`), bringing Alfa Bank to **7** real tasks and Raiffeisen to **5** tasks (12 total).
   - Add optional TypeBox schema annotations (`TutorSqlTableSummary`, `expectedColumns`, `actualColumns`, `columnMismatch`, `orderMismatch`, `unexpectedMismatchSample`, `resultColumns`, `resultSampleRows`, `sqlTables`) to `shared/src/schemas/tutorContext.ts` and update `normalizeSqlArenaContext` (`shared/src/schemas/tutorNormalizer.ts`) to propagate `companyId` (`alfa_digital` / `raiffeisen_dgtl`), column/order mismatch diagnostics, and table previews.
2. **TypeBox Catalog Gate & Safe Company Filter (`backend/src/routes/sqlChallenges.ts`):**
   - Validate `sql_challenges.json` with `Value.Check(SqlChallengeSchema, entry)` on load (fail-fast error logging/throw on invalid catalog).
   - Resolve `?company=` cleanly for `'alfa' | 'alfa_digital'` and `'raiffeisen' | 'raiffeisen_dgtl'`.
3. **SQL-Aware Anti-Spoiler Guard (`backend/src/services/sandbox/TreeEditDistanceGuard.ts`) & Multiset Diff Fix (`frontend/src/services/sql/tableDiffEvaluator.ts`):**
   - Extend `TreeEditDistanceGuard` regex (`sql`) and PostgreSQL SQL keyword set (`SELECT`, `FROM`, `JOIN`, `EXISTS`, `DENSE_RANK`, `ROW_NUMBER`, `PARTITION`, `OVER`, `FILTER`, `NULLIF`, `GROUP`, `HAVING`, `WITH`, `COALESCE`, `UPDATE`, `FOR`).
   - Fix `tableDiffEvaluator.ts` on row-count mismatch (`expectedRows.length !== actualRows.length`) to perform full multiset matching instead of naive `.slice()`.
   - Add `'sql'` domain to `TutorDomain.ts`, `HintTiersDropdown.tsx`, and `tutorWelcomeMessages.ts`.

## Pre-Agreed Verification Seam & Commands
- `npm --prefix shared run build`
- `npm --prefix backend run build`
- `npm --prefix backend run test:companies`
- `npm --prefix backend run test:tutor:normalizers`
- New `backend/tests/test_sql_challenges_catalog.js` validating all 12 tasks against `SqlChallengeSchema` and `?company=` routing.

## Explicit Non-Goals
- Do NOT modify `SqlArena.tsx` layout, `LlmGatewayClient.ts`, `LivePromptComposer.ts`, or `sql_submissions` DDL (handled in T2–T4).
