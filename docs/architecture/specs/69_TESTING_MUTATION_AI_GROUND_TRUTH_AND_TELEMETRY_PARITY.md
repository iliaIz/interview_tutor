# Spec 69: Testing & Mutation AI Ground-Truth Tool, Gate Telemetry Parity & Intent-Aware Anti-Spoiler

> **Governing Glossary:** `Evaluation Gate`, `Mutation Testing Gate (PITest)`, `ChallengeSubmissionRepository`, `LiveSessionAggregate`, `LlmGatewayClient` ([GLOSSARY.md](../../../GLOSSARY.md))  
> **Governing ADRs:** [ADR 0003](../../adr/0003-omnipresent-ai-copilot-and-company-track-enrichment.md), [ADR 0004](../../adr/0004-voice-dialogue-fast-handoff-and-cross-arena-copilot.md), [ADR 0006](../../adr/0006-evaluation-memory-cascade-and-json-catalogs.md)  
> **Companion Specs:** [Spec 02](02_TESTING_AND_MUTATION_ARENA.md), [Spec 56](56_LIVE_TOOL_EXECUTOR_AND_WORKSPACE_STORE.md), [Spec 58](58_TUTOR_ACTIVE_CONTEXT_AND_TRANSPORT_PORT.md), [Spec 66](66_JVM_SANDBOX_MUTATION_RUNNER_AND_EVALUATION_GATES.md), [Spec 67](67_TESTING_MUTATION_42_KATAS_CURRICULUM_AND_GOLD_STANDARD_CONTRACT.md)  
> **Domain Classification:** `Isolated-Multi-Tenant` (`getAuthUserId`) · `Internal` · On-Demand Server-Side Ground-Truth Retrieval (`<= 10ms` SQLite read, zero Turn 0 prompt bloat)

---

## 1. Intent & Workload Envelope

Eliminate AI pair-programmer deadlocks across **both** Text SSE (`/api/practice-tutor/*`) and Live Voice (`ws/live` `practice_pair`) in the `testing_mutation` curriculum (data-driven across all `testing_mutation` manifests, targeting L1+ katas `REV-01..06` and `TST-13..42` where custom sandbox stubs and multi-gate rules cause ungrounded hints):

1. **Zero Ground-Truth Access (`referenceSolutionFiles` Blindness):**
   - `practiceTutor.ts` (`getChallengeCanonicalSolutions`) currently feeds `referenceSolutionFiles` solely to `TreeEditDistanceGuard`, never exposing it to the LLM; `LiveWorkspaceStore.resolve` ignores `referenceSolutionFiles` and `mutants` completely (`referenceAnswer` holds only `instructions_markdown`).
   - Provide a shared, on-demand server-side read-only tool (`inspect_challenge_ground_truth`) for both Text SSE and Live Voice so the AI Partner can verify sandbox stub compatibility, hidden edge cases, and canonical oracles **without** eager Turn 0 prompt stuffing (avoiding KV-cache bloat and solution fixation).
2. **Gate & Mutant Telemetry Blindness ("Valid Code Rejected" Deadlock):**
   - `practiceContextBuilder.ts` sends the entire static `activePracticeChallenge.mutants` array under `survivingMutants` regardless of `latestMutationResult`, and omits `activePracticeReport` (Gate 2 `astViolations` from `TestQualityScanner` and Gate 4 `scoreBreakdown.summaryReview`).
   - `usePracticeVoiceTelemetrySync.ts` has `0` callers (`PracticeVoiceContext` never mounts it), and `session.latestSandboxSummary` / `session.latestMutationSummary` in `LiveWorkspaceStore` are write-only (never forwarded to Gemini Live).
3. **Broken & Rigid Anti-Spoiler Guard (`TreeEditDistanceGuard`):**
   - `extractSolutionsFromManifest` (`practiceTutor.ts`) mixes starter `*Test.java` files from `workspaceFiles` into `targetSolutions`.
   - `streamTutorSse` (`practiceTutorStreaming.ts`) streams raw `delta` chunks before `TreeEditDistanceGuard.guardResponse` runs at `done`, failing to block leaks in streaming mode; `handleUpdateWhiteboard` (`liveWorkspaceHandlers.ts`) enforces `TreeEditDistanceGuard` only for `sql_pair`, skipping `practice_pair`.
   - Strict Socratic redaction silently overwrites responses even when the user **explicitly asks** for the reference solution or has already `PASSED` the kata.

---

## 2. Explicit Non-Goals (Blast-Radius Protection)

The implementation agent is **strictly forbidden from modifying**:
1. `CompilerService.java`, `JvmMutationEngine.ts`, `TestQualityScanner.ts`, `ChallengeEvaluationSession.ts` gate pass/fail criteria, or `codeEvaluator.ts` Gate 4 scoring.
2. Public HTTP catalog responses (`PracticeChallengeCatalog.getChallengeManifest` MUST continue redacting `referenceSolutionFiles`).
3. `json/mutation_challenges/*.json` or open-ended LLD catalogs (`base_challenges.json`, `additional_lld_challenges.json`, `machine_coding_challenges.json`).
4. AudioWorklet DSP, Silero VAD, `LiveDeadAirGuard`, `AudioPlayoutManager`, or HR / SQL / Bug Hunt / System Design arenas.
5. `AGENTS.md` Rule 0 (no local builds/typechecks/full-disk scans) and Rule 8 (`<= 350L` new, `<= 400L` modified).

---

## 3. Pre-Agreed Verification Seams

| Seam | Target Modules | Real-Wire / Isolated Verification Suite |
| :--- | :--- | :--- |
| **S1: Ground-Truth Policy Service & Clean `targetSolutions`** | `backend/src/services/practice/ChallengeGroundTruthService.ts`, `TreeEditDistanceGuard.ts`, `practiceTutor.ts` | `backend/tests/test_challenge_ground_truth_service.js` (`:memory:` SQLite with `coding_challenges` + `coding_submissions`; verifies `getAuthUserId` isolation, `workspaceFiles` exclusion from `targetSolutions`, track gating, and policy derivation) |
| **S2: Text Multi-Tool Loop & Fence-Buffered SSE Guard** | `practiceTutorWhiteboardLoop.ts`, `practiceTutorStreaming.ts`, `practiceTutor.ts`, `practiceTutorPrompts.ts` | `backend/tests/test_practice_tutor_routes.js` (Express HTTP + fake `HttpTransportPort`; verifies `inspect_challenge_ground_truth` -> `update_whiteboard` multi-hop loop, pre-emit code-fence buffering on regular hints, and explicit-request / `PASSED` disclosure) |
| **S3: Live Voice Tool, `LiveWorkspaceStore` & Telemetry Sync** | `liveToolDeclarations.ts`, `LiveToolExecutor.ts`, `liveWorkspaceHandlers.ts`, `LiveWorkspaceStore.ts`, `LivePromptComposer.ts`, `UpstreamLiveChannel.ts`, `livePairPrompts.ts` | `backend/tests/test_live_tool_executor_workspace.js` & `test_live_ground_truth_and_telemetry.js` (`:memory:` SQLite + mock `UpstreamTransportPort`; verifies `inspect_challenge_ground_truth`, `update_whiteboard` anti-spoiler guard in `practice_pair`, and idle-safe telemetry injection) |
| **S4: Shared Schemas & Frontend Telemetry Parity** | `shared/src/schemas/tutorContext.ts`, `tutorPracticeNormalizer.ts`, `practiceContextBuilder.ts`, `practiceSessionParamsBuilder.ts`, `PracticeVoiceContext.tsx`, `usePracticeVoiceTelemetrySync.ts` | `frontend/tests/practiceTutorTelemetryParity.test.ts` (verifies `survivingMutants` filtering from `latestMutationResult`, `evaluationReport` propagation to Text & Voice, and `usePracticeVoiceTelemetrySync` wiring) |

---

## 4. Formal Wire, Tool & Behavioral Contracts

### 4.1. Unified Ground-Truth Service & `inspect_challenge_ground_truth` Tool

1. **Shared Tool Schema (Text OpenAI Tool & Live Gemini Tool Declaration):**
   ```typescript
   // Available in Text (`arena === 'practice'`) and Live (`practice_pair`)
   // Tool name: 'inspect_challenge_ground_truth'
   // Arguments:
   export interface InspectGroundTruthArgs {
     disclosureIntent:
       | 'internal_verification'                // Check sandbox API/stubs or hidden edge case silently
       | 'hint_pattern'                         // Formulate RIPR hint without printing full solution
       | 'user_explicitly_requested_solution'   // User directly asked to see the answer / reference test
       | 'post_solve_review';                   // Compare user's passing suite against reference idioms
     includeMutants?: boolean;                  // Default: true
   }
   ```
2. **Server-Side Policy Resolution (`ChallengeGroundTruthService.inspect`):**
   - Queries `coding_challenges` (`track`, `manifest_json`) and `coding_submissions` (`status`, `score`, `evaluation_json`) keyed strictly by server-authenticated `userId` (`getAuthUserId` / authenticated WS user).
   - **Data-Driven Track Scope:** Returns `{ available: false, reason: 'NOT_TESTING_MUTATION' }` if `track !== 'testing_mutation'`, and `{ available: false, reason: 'NO_REFERENCE_SOLUTION' }` if `referenceSolutionFiles` is empty. (Applies uniformly to all `testing_mutation` manifests without brittle `curriculumOrder` hardcodes.)
   - **Derived Disclosure Policy:**
     - `challengeStatus`: `'PASSED' | 'FAILED' | 'IN_PROGRESS' | 'NOT_STARTED'`
     - `allowFullDisclosure = (challengeStatus === 'PASSED') || (disclosureIntent === 'user_explicitly_requested_solution')`
     - `disclosurePolicy = allowFullDisclosure ? 'ALLOW_FULL_DISCLOSURE' : 'INTERNAL_ONLY'`
   - **Response Payload (`available: true`):**
     - `challengeStatus`, `disclosurePolicy`, `requiredMutationScore`, `curriculumOrder`
     - `referenceSolutionFiles`: `Array<{ path: string; content: string }>`
     - `mutants` (when `includeMutants !== false`): `Array<{ id, name, description, file, line, mutatedContent }>`
     - `directive`: When `INTERNAL_ONLY`, instructs model to diagnose gaps/sandbox quirks or explain RIPR boundary conditions **without** copying `referenceSolutionFiles` verbatim; when `ALLOW_FULL_DISCLOSURE`, explicitly permits showing the relevant reference code or explaining it on `update_whiteboard`.
3. **Clean `targetSolutions` Extraction:**
   - `getChallengeCanonicalSolutions(challengeId)` MUST return **only** `manifest.referenceSolutionFiles[].content` (never `workspaceFiles` starter tests).

### 4.2. Intent-Aware Anti-Spoiler Guard (Text SSE + Live `update_whiteboard`)

1. **Pre-Emit Fence Buffering in `streamTutorSse` (`practiceTutorStreaming.ts`):**
   - When Socratic anti-spoiler enforcement is active (`!allowFullDisclosure`), `streamTutorSse` MUST buffer text inside Markdown code fences (```` ```...``` ````) until the closing fence arrives, evaluate `TreeEditDistanceGuard.guardResponse` on the completed block (`>= 3` lines), and emit either the safe block or the Socratic redaction **before** flushing bytes over SSE. Prose outside fences streams immediately.
2. **Turn-Scoped Bypass on Explicit Request or `PASSED`:**
   - In both Text (`streamTutorWithWhiteboardTools`) and Live Voice (`handleUpdateWhiteboard` / `LiveToolExecutor`), if `inspect_challenge_ground_truth` resolved `disclosurePolicy === 'ALLOW_FULL_DISCLOSURE'` in the current turn (or `challengeStatus === 'PASSED'` on server), `TreeEditDistanceGuard` skips redaction for that turn/session (`isSocraticEnforced: false`).
   - Otherwise, `handleUpdateWhiteboard` in `practice_pair` (`liveWorkspaceHandlers.ts`) MUST enforce `TreeEditDistanceGuard.guardRawSnippet(code, targetSolutions, { leakThreshold: 0.40, isSocraticEnforced: true })` identically to `sql_pair`, returning `BLOCKED_SPOILER` if violated.
3. **Prompt Alignment (`practiceTutorPersonaDirectives.ts`, `livePairPersonaInstructions.ts`):**
   - Preserve default Socratic/RIPR guidance, but replace unconditional `"КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО"` deadlocks with a clear two-tier rule: (a) never spoil proactively, (b) use `inspect_challenge_ground_truth` silently whenever uncertain about sandbox stubs or submission rejections, and (c) respect explicit user requests to reveal/walk through the reference solution.

### 4.3. Multi-Tool Text Loop (`practiceTutorWhiteboardLoop.ts`)

- Provide `[TEXT_WHITEBOARD_OPENAI_TOOL, TEXT_GROUND_TRUTH_OPENAI_TOOL]` to `llmGateway.streamChatEvents`.
- Execute a bounded tool loop (`MAX_TOOL_HOPS = 2`) accumulating tool results (`inspect_challenge_ground_truth` and/or `update_whiteboard`) in `messages` until the model produces final prose (or hits `MAX_TOOL_HOPS`, followed by a final tool-free prose pass).
- Track `turnAllowFullDisclosure` across tool hops within the request so `streamTutorSse` and `sanitizeWhiteboardToolCall` honor `ALLOW_FULL_DISCLOSURE` atomically.

### 4.4. Honest Mutant & Evaluation Gate Telemetry Parity (`shared` + Frontend + Live Voice)

1. **Additive `TutorActiveContext` Fields (`shared/src/schemas/tutorContext.ts` & `tutorPracticeNormalizer.ts`):**
   ```typescript
   export interface TutorEvaluationReportSummary {
     status?: 'PASSED' | 'FAILED';
     overallScore?: number;
     summaryReview?: string;
     astViolations?: Array<{ rule: string; line?: number; message: string }>;
   }
   export interface TutorMutationTelemetry {
     hasRun: boolean;
     baselinePassed?: boolean;
     mutationScore?: number;
     requiredScore?: number;
     killedCount?: number;
     survivedCount?: number;
     stillbornCount?: number;
     totalMutants?: number;
   }
   ```
2. **Accurate `survivingMutants` Filtering (`practiceContextBuilder.ts` & `practiceSessionParamsBuilder.ts`):**
   - If `latestMutationResult` exists:
     - Map `latestMutationResult.mutantResults` where `status !== 'KILLED'` (i.e., `'SURVIVED' | 'STILLBORN' | 'TIMED_OUT'`), enriching with catalog `mutatedContent`/`description`.
     - If `survivedCount === 0 && stillbornCount === 0 && baselinePassed`, `survivingMutants` MUST be `[]` (never re-emit killed catalog mutants).
   - If `latestMutationResult` is `null` (pre-run): populate `mutationTelemetry.hasRun = false` and label prompt section `ЦЕЛЕВЫЕ МУТАНТЫ КАТЫ (ЕЩЁ НЕ ЗАПУСКАЛИСЬ)` instead of `ВЫЖИВШИЕ МУТАНТЫ`.
   - Always include `evaluationReport` mapped from `activePracticeReport` (`astViolations`, `scoreBreakdown.overallScore`, `scoreBreakdown.summaryReview`, `concurrencyAnalysis.findings`).
3. **Live Voice Telemetry Wiring (`PracticeVoiceContext.tsx` + `usePracticeVoiceTelemetrySync.ts` + `LiveWorkspaceStore.ts`):**
   - Wire `usePracticeVoiceTelemetrySync(session)` inside `PracticeVoiceProvider` and emit `practice_report_update` when `activePracticeReport` updates (on top of `sandbox_result_update` / `mutation_result_update`).
   - Seed initial `mutationTelemetry`, `survivingMutants`, and `evaluationReport` in `buildPracticeSessionParams` -> `session_init` -> `LivePromptComposer` (`buildLivePairPrompt`).
   - On runtime `sandbox_result_update`, `mutation_result_update`, and `practice_report_update` frames in `LiveWorkspaceStore.applyClientFrame`, store normalized summaries on `session` AND dispatch a concise non-turn-completing context sync (`clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: false }`) via `UpstreamTransportPort` strictly when idle (outside Turn 0 and active AI audio synthesis).

---

## 5. Storage & Zero-Downtime Migration Contract

- **Zero SQL DDL changes.** Uses existing `coding_challenges(id, slug, track, manifest_json)` and `coding_submissions(challenge_id, user_id, status, score, evaluation_json, updated_at)`.

---

## 6. Hoare-Logic Behavioral Contracts (`{P} C {Q}`)

1. **On-Demand Ground Truth & Zero Turn-0 Bloat:**  
   `{ P: track === 'testing_mutation' ∧ Turn 0 setup }`  
   `C: composeLiveSystemPrompt(...) ∨ buildPracticeTutorSystemPrompt(...)`  
   `{ Q: referenceSolutionFiles is absent from initial system prompt ∧ inspect_challenge_ground_truth is declared in both Text and Live practice_pair }`
2. **Submission-Rejection Deadlock Elimination:**  
   `{ P: latestMutationResult.mutationScore === 100 ∧ activePracticeReport failed Gate 2 (astViolations) or Gate 4 (overallScore < 70) }`  
   `C: Candidate asks Text or Voice AI Partner "почему не принимается?"`  
   `{ Q: AI Partner receives survivingMutants=[] + evaluationReport(astViolations, summaryReview) and can inspect referenceSolutionFiles via tool, diagnosing the exact Gate blocker instead of falsely claiming "всё правильно" }`
3. **Intent-Aware Anti-Spoiler vs Explicit User Request:**  
   `{ P: challengeStatus !== 'PASSED' }`  
   `C: (a) regular hint request vs (b) explicit user request for reference answer`  
   `{ Q: (a) pre-flush SSE code-fence guard & Live handleUpdateWhiteboard block >=40% AST-similar snippets >=3 lines; (b) disclosureIntent='user_explicitly_requested_solution' yields disclosurePolicy='ALLOW_FULL_DISCLOSURE' and bypasses redaction cleanly }`
4. **Starter Non-Contamination:**  
   `{ P: workspaceFiles contains weak starter *Test.java }`  
   `C: ChallengeGroundTruthService.getTargetSolutions(challengeId)`  
   `{ Q: returned array contains strictly manifest.referenceSolutionFiles[].content, 0 starter workspaceFiles }`
