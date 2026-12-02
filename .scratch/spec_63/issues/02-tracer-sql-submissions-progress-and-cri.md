# [Spec 63 T2][Tracer-Bullet] SQLite `sql_submissions`, Progress API & Honest Company Readiness Index

**Classification:** `Tracer-Bullet` (Storage + Repository + REST API + CRI Integration)  
**Parent Spec:** `docs/architecture/specs/63_SQL_ARENA_WORKBENCH_COPILOT_AND_DB_EXPLORER.md` (#231)  
**Blocked By:** `T1`  
**Blocks:** `T4`

## What to Build
1. **Additive SQLite Schema (`backend/src/services/db/dbTablesSql.ts`, `dbIndexes.ts`):**
   - Add `CREATE TABLE IF NOT EXISTS sql_submissions (...)` and composite index `(user_id, challenge_id, status)`.
2. **SQL Submission Persistence & Progress Routes (`backend/src/services/companies/SqlSubmissionRepository.ts`, `backend/src/routes/sqlChallenges.ts`):**
   - `GET /api/sql-challenges/progress` (mounted BEFORE `/:id` so `progress` never collides with `:id`!) returning `{ solvedIds, submissions }` scoped to `getAuthUserId(req)`.
   - `POST /api/sql-challenges/:id/submit` validating challenge existence (`404` if unknown) and non-empty `sqlQuery` (`400` if blank), recording `PASSED`/`FAILED` under `getAuthUserId(req)` and returning updated `solvedIds`.
3. **Honest CRI Computation (`backend/src/services/companies/CompanyReadinessRepository.ts`):**
   - Update `calculateReadiness` SQL dimension so it counts distinct `PASSED` challenge IDs across `sql_submissions` UNION `coding_submissions` matching `cfg.sql` prefixes (`sql-alfa-`, `sql-raiff-`).

## Pre-Agreed Verification Seam & Command
- Real-wire `:memory:` SQLite verification via `node backend/tests/test_company_readiness_repo.js` and new `node backend/tests/test_sql_submissions_routes.js` (testing auth isolation `getAuthUserId`, `400`/`404`, CRI increment from `0/7` -> `1/7`, and compatibility with `coding_submissions`).

## Explicit Non-Goals
- Do NOT alter `coding_submissions` foreign keys or drop any existing tables.
- Do NOT execute candidate SQL queries on the VPS backend (all SQL execution stays in browser PGlite WASM).
