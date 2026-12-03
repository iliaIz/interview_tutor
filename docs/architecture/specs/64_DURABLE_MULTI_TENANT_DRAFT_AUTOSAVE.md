# Spec 64: Durable Multi-Tenant Draft Autosave & SQL Progress Persistence

> **Governing Glossary:** `PGlite WASM SQL Sandbox`, `Company Readiness Index (CRI)`, `ChallengeSubmissionRepository`, `Unified Arena IDE Shell` ([GLOSSARY.md](../../../GLOSSARY.md))  
> **Governing ADRs:** [ADR 0002](../../adr/0002-pglite-wasm-sql-sandbox-and-curated-company-tracks.md), [ADR 0006](../../adr/0006-evaluation-memory-cascade-and-json-catalogs.md)  
> **Domain Classification:** `Isolated-Multi-Tenant` (`getAuthUserId`) · `Internal` · `Local-First + Ordered Cloud Sync` (`<= 400ms` local debounce, `<= 2000ms` idle sync, `<= 20s` `maxWait`, `p95 < 45ms` REST)

---

## 1. Intent & Workload Envelope

Remediate systemic draft loss, broken SQL submission persistence, and latent autosave defects across `SqlArena`, `PracticeArenaWorkspace` (including `testing_mutation`), and `TransactionLabArena`:

1. **Fix Broken SQL Submit Contract (`useSqlArena.ts` <-> `sqlChallenges.ts`):**
   - `useSqlArena.handleRun` currently sends `{ status, score, executionTimeMs }` while `POST /api/sql-challenges/:id/submit` requires `{ sqlQuery, passed }`, causing silent HTTP 400 failures on every run and wiping SQL progress on exit.
2. **Decoupled SQL Draft & Verified Solution Persistence (`sql_submissions`):**
   - Separate mutable `draft_sql` / `draft_updated_at` from verified `passed_sql` and monotonic `status` (`'DRAFT' | 'FAILED' | 'PASSED'`) so unfinished work restores automatically, accepted solutions never get overwritten by subsequent experiments or CRI counts inflated by drafts, and candidates can restore their accepted query in one click (`Вернуть принятый SQL`).
3. **Reusable Bug-Free Multi-Tier Autosave Engine (`useDraftAutosave` + `tenantDraftStorage`):**
   - Eliminate 6 verified defects in existing Practice/Testing & Transaction Lab autosave before unifying:
     1. Length+32-prefix collision in `computeWorkspaceHash` -> full content comparison / FNV-1a fingerprint.
     2. Missing flush on SPA component unmount & in-arena task switching (`handleSelectChallenge`) in addition to `visibilitychange` + `pagehide` (`keepalive: true`, guarded `<= 64 KiB`).
     3. Missing `userId` namespace in `localStorage` draft keys (preventing cross-tenant draft bleed).
     4. SQLite `CURRENT_TIMESTAMP` parsed as local time instead of UTC (`Z`) + comparing against `coding_challenges.updated_at` (which resets on every server boot in `CatalogSeeder`).
     5. Unordered concurrent `save` vs `reset` HTTP requests (single-flight queue + sequence barrier / `AbortController`).
     6. Split-brain Practice draft restore (`PracticeCatalog.tsx` vs `practiceSlice.ts`) and `saveTransactionLabDraft` writing into `coding_submissions` (FK violation when `PRAGMA foreign_keys = ON`).

---

## 2. Explicit Non-Goals (Blast-Radius Protection)

The implementation agent is **strictly forbidden from modifying**:
1. AudioWorklet DSP, ring buffers, Silero VAD, `LiveDeadAirGuard`, `AudioPlayoutManager`, or `NativeLiveVoiceEngine`.
2. Local IntelliJ Companion loopback bridges (`:41789` `useIdeBridge.ts`, `:41790` `useWhiteboardIdeBridge.ts`).
3. `pgliteExecutionEngine.ts` SQL execution/introspection semantics and `tableDiffEvaluator.ts` multiset diff logic.
4. `json/sql_challenges.json`, `json/company_profiles.json`, `coding_challenges`, `bug_challenges`, or `questions` catalog data.
5. `CompanyReadinessRepository.calculateReadiness` CRI weight formula or `(status = 'PASSED' OR score >= 80)` readiness rule.
6. `AGENTS.md` CI/CD invariants and Rule 8 file hygiene limits (`<= 350L` new, `<= 400L` modified).

---

## 3. Pre-Agreed Verification Seams

| Seam | Target Interface / Module | Real-Wire Verification Suite |
| :--- | :--- | :--- |
| **S1: Shared UTC, Tenant Storage & `useDraftAutosave` Core** | `shared/src/utils/utcTimestamp.ts`, `shared/src/schemas/sqlChallenge.ts`, `frontend/src/services/tenantDraftStorage.ts`, `frontend/src/hooks/useDraftAutosave.ts`, `frontend/src/services/practiceDraftResolver.ts` | `frontend/tests/draftAutosaveEngine.test.ts` (in-memory `localStorage` shim, real timer/promise race barriers, collision/LWW/unmount tests; zero domain mocks) |
| **S2: SQL Durable Drafts, Progress & Workbench UX** | `DatabaseBootstrap`/`dbIndexes`, `SqlSubmissionRepository`, `routes/sqlChallenges.ts`, `useSqlArena.ts`, `SqlArena.tsx`, `SqlWorkbenchPanel.tsx`, `SqlArenaHeader.tsx` | `backend/tests/test_sql_submissions_routes.js` (`:memory:` SQLite + real Express HTTP), `test_company_readiness_repo.js`, `frontend/tests/sqlArenaWorkbench.test.ts` (real PGlite + draft/restore state) |
| **S3: Practice/Testing & Transaction Lab Remediation** | `PracticeChallengeCatalog.ts`, `routes/practice.ts`, `useWorkspaceAutosave.ts`, `useWorkspaceRunner.ts`, `practiceDraftStorage.ts`, `PracticeCatalog.tsx`, `practiceSlice.ts`, `transactionLabDraftStorage.ts`, `TransactionLabArena.tsx` | `backend/tests/test_practice_draft_resilience.js` (`:memory:` SQLite with `PRAGMA foreign_keys = ON` + real Express HTTP), `test_practice_evaluation_session.js`, `frontend/tests/workspaceAutosave.test.ts` |

---

## 4. Formal Wire & Messaging Contracts

### 4.1. SQL Draft & Progress Endpoints (`/api/sql-challenges`, `requireAuth` + `getAuthUserId`)
```typescript
// Shared UTC helper: normalizeSqlTimestampToIso(raw?: string | null): string | undefined
// Appends 'T' and 'Z' to SQLite 'YYYY-MM-DD HH:MM:SS' so Date.parse() is strictly UTC.

// GET /api/sql-challenges/progress -> 200 SqlProgressResponse
export interface SqlSubmissionRecord {
  challengeId: string;
  status: 'PASSED' | 'FAILED' | 'DRAFT';
  score: number;
  executionTimeMs?: number;
  passedSql?: string;       // Last verified passing SQL (when present)
  draftSql?: string;        // Unfinished/in-progress SQL draft (when present)
  draftUpdatedAt?: string;  // Strict ISO-8601 UTC ('...Z')
  updatedAt: string;        // Strict ISO-8601 UTC ('...Z')
}

// POST /api/sql-challenges/:id/submit
// Request:  { sqlQuery: string; passed: boolean; executionTimeMs?: number }
// Response: { challengeId, status: 'PASSED' | 'FAILED', score: number, solvedIds: string[], passedSql?: string, draftSql: string | null, savedAt: string }
// Errors:   404 unknown challenge | 400 blank/invalid sqlQuery

// PUT /api/sql-challenges/:id/draft
// Request:  { sqlQuery: string } (0 <= length <= 100_000)
// Response: { challengeId: string, draftSql: string, savedAt: string }
// Errors:   404 unknown challenge | 400 non-string or >100_000 chars

// DELETE /api/sql-challenges/:id/draft
// Response: { challengeId: string, cleared: true }
```

### 4.2. Practice & Transaction Lab Draft Contract Fixes (`/api/practice`)
- `GET /api/practice/challenges/:id` returns `draftUpdatedAt?: string` (ISO-8601 UTC of `coding_submissions.updated_at` / `spring_transaction_submissions.draft_updated_at`) separately from manifest `updatedAt` (`coding_challenges.updated_at`).
- `POST /api/practice/draft` returns `{ success: true, savedAt: string }` (strict ISO-8601 UTC `'...Z'`).
- `POST /api/practice/transaction-lab/draft` & `GET /api/practice/transaction-lab/draft/:scenarioId` & `DELETE /api/practice/transaction-lab/draft/:scenarioId` persist into `spring_transaction_submissions` (`draft_configs_json`, `draft_threads`, `draft_updated_at`), preserving monotonic `passed` / `score` / `user_configs_json`.

---

## 5. Storage & Zero-Downtime Migration Contract (`Additive-Only`)

In [`dbTablesSql.ts`](../../../backend/src/services/db/dbTablesSql.ts) and [`dbIndexes.ts`](../../../backend/src/services/dbIndexes.ts) (`runSchemaMigrations`):
1. **`sql_submissions` additive columns:**
   - `draft_sql TEXT`, `draft_updated_at TEXT`, `passed_sql TEXT`, `submitted_at TEXT`.
   - Backfill: `UPDATE sql_submissions SET passed_sql = sql_query WHERE (status = 'PASSED' OR score >= 80) AND passed_sql IS NULL AND TRIM(COALESCE(sql_query, '')) != ''`.
   - Deduplicate any legacy `(user_id, challenge_id)` duplicates (retaining highest `status='PASSED'`, highest `score`, latest `updated_at`), then create `CREATE UNIQUE INDEX IF NOT EXISTS idx_sql_sub_unique_user_chall ON sql_submissions(user_id, challenge_id)`.
2. **`spring_transaction_submissions` additive columns:**
   - `draft_configs_json TEXT`, `draft_threads INTEGER DEFAULT 1`, `draft_updated_at TEXT`.
   - Deduplicate `(user_id, scenario_id)` if needed, then create `CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_sub_unique_user_scen ON spring_transaction_submissions(user_id, scenario_id)`.

---

## 6. Hoare-Logic Behavioral Contracts (`{P} C {Q}`)

1. **Exact Dirty Detection & Multi-Trigger Durability:**  
   `{ P: currentPayload ≠ baselinePayload ∧ currentPayload ≠ starterPayload }`  
   `C: keystroke | 2000ms idle | 20000ms maxWait | visibilitychange(hidden) | pagehide(keepalive<=64KiB) | SPA unmount | challenge switch | Ctrl+S`  
   `{ Q: tenant-scoped localStorage updated within 400ms (or immediately on exit) ∧ ordered cloud sync persists server draft ∧ status='DRAFT' never inflates CRI }`
2. **Last-Write-Wins UTC Arbitration (No Timezone Drift):**  
   `{ P: localDraft(userId, id) and/or serverDraft(userId, id) }`  
   `C: resolveDraftWinner(localDraft, serverDraft, starter, starterPathCheck)`  
   `{ Q: comparison uses strict UTC epoch ms (normalized ISO '...Z'); if localDraft.dirty && localDraft.updatedAt >= serverEpoch => local wins; if !localDraft.dirty && serverEpoch > localDraft.syncedServerEpoch => server wins; manifest updated_at from server restarts NEVER wipes valid local drafts }`
3. **Passed-vs-Draft Separation & Accepted SQL Restoration:**  
   `{ P: status === 'PASSED' ∧ passedSql ≠ null }`  
   `C: edit query -> exit -> re-enter -> click 'Вернуть принятый SQL'`  
   `{ Q: re-entry restores unfinished draftSql with 'Вернуть принятый SQL' button; clicking restores passedSql, deletes server/local draft, and preserves status='PASSED' & CRI === monotonic }`
4. **Single-Flight & Reset Barrier:**  
   `{ P: in-flight PUT /draft (seq=k) }`  
   `C: user triggers Reset (DELETE /draft, seq=k+1) or switches challenge`  
   `{ Q: pending timers cancelled, stale response ignored, prior challenge flushed under its own ID before state swaps, reset state cannot be resurrected by stale seq=k }`
5. **Transaction Lab FK Integrity:**  
   `{ P: SQLite PRAGMA foreign_keys = ON ∧ scenarioId ∈ spring_transaction_challenges }`  
   `C: POST /api/practice/transaction-lab/draft`  
   `{ Q: persists to spring_transaction_submissions with HTTP 200 (zero coding_submissions FK violation) }`
