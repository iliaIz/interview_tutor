# Spec 63: Unified SQL Arena Workbench, Cross-Modality Whiteboard (`Text ≡ Live`), Alfa-Bank 7-Challenge SSOT & Live PGlite DB Explorer

> **Governing Glossary:** `PGlite WASM SQL Sandbox`, `Unified Arena IDE Shell`, `Adaptive Workbench Grid`, `Mode-Coupled Dock Memory`, `Stealth Co-Pilot Mode`, `TutorTransportPort`, `Company Readiness Index (CRI)` ([GLOSSARY.md](../../../GLOSSARY.md))  
> **Governing ADRs:** [ADR 0002](../../adr/0002-pglite-wasm-sql-sandbox-and-curated-company-tracks.md), [ADR 0003](../../adr/0003-omnipresent-ai-copilot-and-company-track-enrichment.md), [ADR 0004](../../adr/0004-voice-dialogue-fast-handoff-and-cross-arena-copilot.md), [ADR 0006](../../adr/0006-evaluation-memory-cascade-and-json-catalogs.md)  
> **Domain Classification:** `Isolated-Multi-Tenant` (`getAuthUserId`) · `Internal` · Browser PGlite WASM (`0 MB` VPS load, `< 50ms` cold start, `p95 < 45ms` REST)

---

## 1. Intent & Workload Envelope

Remediate five structural root causes in `SqlArena` and `CompanyPrepStudio` (`alfa_digital` / `raiffeisen_dgtl`):
1. **Company-Scoped SQL Catalog, Schema Integrity & Complete 7-Challenge Alfa Set:**
   - Repair `sql-alfa-01..05` in `json/sql_challenges.json` to conform strictly to `SqlChallengeSchema` (`companyContext` object, valid `category` & `difficulty`), fix `GET /api/sql-challenges?company=...` (`Value.Check` on load + alias resolution for `alfa_digital`/`alfa` and `raiffeisen_dgtl`/`raiffeisen`), and author `sql-alfa-06` and `sql-alfa-07` (aligning with `alfa_digital.readinessConfig.sql.total === 7` and `SQL-07` runbook entry).
   - Default `SqlArena` inside a company profile strictly to that company's challenges with explicit bank attribution badges (`🅰️ Альфа-Банк` / `🟡 Райффайзенбанк`) and an optional scope toggle (`Только <Компания> | Все банки`).
2. **Durable SQL Progress & Honest Company Readiness Index (CRI):**
   - Persist verified SQL solves in additive SQLite table `sql_submissions` (avoiding `coding_challenges` FK conflict) via `POST /api/sql-challenges/:id/submit` & `GET /api/sql-challenges/progress`, and wire `CompanyReadinessRepository.calculateReadiness` so `sql` readiness (`15%` CRI weight) reflects real persisted progress.
3. **Zero-Leak Copilot Context & Live Voice `sql_pair` Parity:**
   - Isolate context on `sql_arena` entry, challenge switch, and exit (aborting stale voice, `clearCodeRevisions()`, resetting chat context so `companies` / `practice` never bleed).
   - Route `arena === 'sql_arena'` (and `'companies'`) cleanly inside `PracticeVoiceContext` (`sqlSessionParamsBuilder.ts`), adding backend `sql_pair` prompt, greeting, `sql_challenges.json` lookup, and virtual SQL workspace (`schema.sql`, `seed.sql`, `query.sql`, `execution_result.md`) across `LivePromptComposer`, `liveTurn0GreetingResolver`, and `LiveWorkspaceStore`. Enable `'sql'` domain Hint Tiers (`HintTiersDropdown`) and SQL-aware `TreeEditDistanceGuard`.
4. **48px Unified SQL Workbench & Bidirectional `Доска ИИ` (`Text SSE ≡ Live Voice`):**
   - Adopt `Unified Arena IDE Shell` (`48px` `SqlArenaHeader`, `h-dvh`, suppressing `StudioHeader`, `CompanyBrandBanner`, and `pb-24`) and 2-column `Adaptive Workbench Grid` (`computeTwoColumnWorkbenchTracks` + `WorkbenchDragSplitter` + `PracticeCopilotDock` with `Напарник | Доска ИИ`, `Широкая доска`, `Stealth Mode`, capability-gated `canInsertToEditor` without Java/IntelliJ controls).
   - Enable OpenAI-compatible `update_whiteboard` streaming tool-calling in `LlmGatewayClient` + `POST /api/practice-tutor/chat` SSE (`{ whiteboard }` event -> `useAppStore.setWhiteboardState`), and add lazy strict-sandbox `mermaid` diagram rendering to `CodeViewer`.
5. **Live PGlite DB Explorer, Multiset Diff Repair & Exploratory Scratch/EXPLAIN:**
   - Add `inspectSqlDatabase` (`information_schema.columns`, `pg_constraint`, `COUNT(*)`, `SELECT * LIMIT 50`) and `runSqlScratchOrExplain` (isolated `BEGIN ... ROLLBACK` / `EXPLAIN (FORMAT JSON, ANALYZE)`) in `pgliteExecutionEngine.ts`.
   - Replace raw `<pre>` DDL/INSERT blocks with interactive `SqlDatabaseExplorer` (always accessible alongside execution output), ISO `Date` formatting in `SqlDataGrid`, true multiset diff on row-count mismatch in `tableDiffEvaluator.ts` + tabular `SqlDiffViewer`, `ReactMarkdown` + spoiler-gated hints in `SqlChallengeDetailCard`, and PostgreSQL CodeMirror schema autocomplete.

---

## 2. Explicit Non-Goals (Blast-Radius Protection)

The implementation agent is **strictly forbidden from modifying**:
1. AudioWorklet DSP, ring buffers, Silero VAD, `LiveDeadAirGuard`, `AudioPlayoutManager`, or `NativeLiveVoiceEngine` frame/VAD state machines.
2. Local IntelliJ Companion bridges (`:41789` `useIdeBridge.ts`, `:41790` `useWhiteboardIdeBridge.ts`).
3. `PracticeArenaWorkspace`, `BugHuntArena`, `TransactionLabArena`, `HrScreeningArena`, and `SystemDesignArena` core workflows (shared components such as `PracticeCopilotDock` and `WhiteboardPanelContent` must preserve default behavior via backward-compatible optional callbacks/capabilities).
4. Existing `coding_challenges`, `bug_challenges`, or `questions` DDL/data (all SQLite additions strictly additive).
5. `AGENTS.md` CI/CD invariants (no VPS local builds; new source files `<= 350L`, modified `<= 400L`).

---

## 3. Pre-Agreed Verification Seams

| Seam | Target Interface / Module | Verification Suite |
| :--- | :--- | :--- |
| **S1: SQL Catalog Schema & Context Normalizer** | `SqlChallengeSchema`, `sqlChallenges.ts` loader/filter, `normalizeSqlArenaContext`, `tableDiffEvaluator.ts`, `TreeEditDistanceGuard` | `backend/tests/test_sql_challenges_catalog.js`, `test_company_profile_schema.js`, `test_polymorphic_tutor_normalizers.js` |
| **S2: SQL Submissions Persistence & CRI** | `SqlSubmissionRepository`, `/api/sql-challenges/progress` & `/:id/submit`, `CompanyReadinessRepository` | `backend/tests/test_sql_submissions_routes.js`, `test_company_readiness_repo.js` (`:memory:` SQLite) |
| **S3: Multimodal Text SSE Whiteboard & Live `sql_pair`** | `LlmGatewayClient.streamChatWithTools`, `practiceTutor.ts`, `LivePromptComposer.ts`, `LiveSessionBlueprintBuilder.ts` | `backend/tests/test_practice_tutor_routes.js`, `test_polymorphic_prompt_builder.js`, `verifyPrompts.ts` |
| **S4: Real PGlite Engine, DB Explorer & SQL Workbench** | `pgliteExecutionEngine` (live WASM), `sqlContextBuilder`, `sqlSessionParamsBuilder`, `usePracticeTutorStore`, `workbenchLayoutKernel` | `frontend/tests/sqlArenaWorkbench.test.ts` (real `@electric-sql/pglite`), `npm --prefix frontend run test:audio-contracts`, `verify-hygiene`, `frontend` production build |

---

## 4. Formal Wire, Storage & Behavioral Contracts

### 4.1. SQL Progress & Readiness Endpoints (`/api/sql-challenges`)
```typescript
// GET /api/sql-challenges?company=alfa_digital|raiffeisen_dgtl|alfa|raiffeisen
// -> 200 SqlChallenge[] (validated against SqlChallengeSchema at boot)

// GET /api/sql-challenges/progress
// -> 200 { solvedIds: string[], submissions: Array<{ challengeId: string; status: 'PASSED' | 'FAILED'; score: number; updatedAt: string }> }

// POST /api/sql-challenges/:id/submit
// Request: { sqlQuery: string; executionTimeMs?: number; passed: boolean }
// Response 200: { challengeId: string; status: 'PASSED' | 'FAILED'; score: number; solvedIds: string[] }
```
- Uses `getAuthUserId(req)` strictly (never trusts client `userId`).

### 4.2. Additive SQLite DDL (`dbTablesSql.ts` & `dbIndexes.ts`)
```sql
CREATE TABLE IF NOT EXISTS sql_submissions (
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
CREATE INDEX IF NOT EXISTS idx_sql_submissions_user_challenge
  ON sql_submissions(user_id, challenge_id, status);
```
- `CompanyReadinessRepository` computes `sql` readiness from `SELECT count(DISTINCT challenge_id) ... FROM sql_submissions WHERE user_id = ? AND status = 'PASSED'` unioned with legacy `coding_submissions` matches.

### 4.3. SSE Whiteboard Streaming Event (`/api/practice-tutor/chat`)
- `streamTutorSse` emits existing `{ delta }` / `{ done, leakDetected, maxSimilarity }` plus additive `{ whiteboard: WhiteboardState }` frames when `LlmGatewayClient` resolves `update_whiteboard` tool calls.
- Any `update_whiteboard` snippet targeting `sql_arena` is inspected by `TreeEditDistanceGuard` (with SQL keyword tokenization) when Socratic anti-spoiler mode is active.

### 4.4. Hoare-Logic Behavioral Contracts (`{P} C {Q}`)
1. **Company-Scoped Default & Attribution:**  
   `{ P: CompanyPrepStudio profileId ∈ {'alfa_digital','raiffeisen_dgtl'} ∧ subTab === 'sql_arena' }`  
   `C: Mount SqlArena (with optional initialChallengeId)`  
   `{ Q: challenges default to activeCompany; invalid/missing ID resolves to company's first task (never cross-bank leakage); every item displays explicit company badge }`
2. **Modality Context & Whiteboard Parity:**  
   `{ P: activeSqlChallenge ≠ null ∧ (modality === 'text' ∨ modality === 'voice') }`  
   `C: Send chat message (triggering update_whiteboard) ∨ launch Voice session ∨ toggle Доска ИИ`  
   `{ Q: text SSE emits { whiteboard } -> setWhiteboardState; voice uses tutorMode='sql_pair' (zero Java/Solution.java leak); Доска ИИ renders SQL/Mermaid in PracticeCopilotDock }`
3. **Real PGlite DB Inspection & Scratch Isolation:**  
   `{ P: valid schemaSql ∧ seedSql }`  
   `C: inspectSqlDatabase(...) ∨ runSqlScratchOrExplain(...)`  
   `{ Q: returns exact column types, PK/FK constraints, rowCounts, <=50 sample rows per table; Scratch DML executes inside ROLLBACK without mutating grading state }`
4. **Durable CRI Persistence:**  
   `{ P: authenticated userId ∧ executeSqlChallenge.success === true }`  
   `C: POST /api/sql-challenges/:id/submit`  
   `{ Q: sql_submissions records status='PASSED' ∧ CompanyReadinessRepository.calculateReadiness.sql increments monotonically }`
