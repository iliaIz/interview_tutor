# Spec 70: Differential Whiteboard Spoiler Shield, Voice Regeneration & Per-Task Persistent Boards

> **Governing Glossary:** `LiveSessionAggregate`, `Dual-Sided Handshake`, `Tactile Barge-In`, `ChallengeSubmissionRepository`, `Unified Arena IDE Shell` ([GLOSSARY.md](../../../GLOSSARY.md))  
> **Governing ADRs:** [ADR 0003](../../adr/0003-omnipresent-ai-copilot-and-company-track-enrichment.md), [ADR 0004](../../adr/0004-voice-dialogue-fast-handoff-and-cross-arena-copilot.md), [ADR 0006](../../adr/0006-evaluation-memory-cascade-and-json-catalogs.md)  
> **Companion Specs:** [Spec 36](36_GEMINI_LIVE_PRACTICE_PAIR_RESILIENCE.md), [Spec 56](56_LIVE_TOOL_EXECUTOR_AND_WORKSPACE_STORE.md), [Spec 64](64_DURABLE_MULTI_TENANT_DRAFT_AUTOSAVE.md), [Spec 69](69_TESTING_MUTATION_AI_GROUND_TRUTH_AND_TELEMETRY_PARITY.md)  
> **Domain Classification:** `Isolated-Multi-Tenant` (`getAuthUserId` / tenant-scoped storage) · `Internal` · In-Memory Differential AST Guard (`<= 5ms`) + Zero-Latency Progressive Disclosure

---

## 1. Intent & Workload Envelope

Remediate the empirically verified `REV-06: ArchUnit Package Slices Guard` failure mode (and systemic cross-arena equivalents across `practice_pair`, `sql_pair`, `bug_hunt`, and Text SSE `/api/practice-tutor/*`), replacing hard silent board censorship with a two-contour pedagogical architecture:

1. **Contour 1 — Isomorphic Analogy Prompting (Prevention):**
   - Instruct Live Voice & Text models (`livePairPrompts.ts`, `liveSqlPairPrompt.ts`, `practiceTutorPrompts.ts`) to teach library APIs via **unrelated domain analogies** (e.g., `com.example.shop.orders` instead of `com.curriculum.modular.billing`) rather than copying active task symbols, and forbid past-tense board-update claims before tool confirmation.
2. **Contour 2 — Differential Anti-Spoiler Detector + Progressive Blur Shield (Recovery & Agency):**
   - Fix `TreeEditDistanceGuard` false positives where starter boilerplate (`workspaceFiles`) shares >40–65% of tokens with `referenceSolutionFiles` (causing even empty `// TODO:` skeletons in `REV-06` to be blocked) and where full identifier erasure (`$ID`/`$LIT`) flags unrelated analogy domains as ~90% spoilers.
   - Instead of silently dropping `whiteboard_update` (or overwriting with a fake stub in Text SSE), deliver flagged artifacts behind a **default-blurred Spoiler Shield** showing detected spoiler percentage, per-revision **"Открыть"** reveal, and voice-native **"Переделать без спойлера"** regeneration.
3. **Server-Authoritative Tool Feedback (`WHEN_IDLE` on Flagged/Rejected Calls):**
   - Enforce that `LiveToolExecutor` NEVER forces `scheduling: 'SILENT'` when `update_whiteboard` triggers `spoilerShield` or errors, eliminating hallucinated voice confirmations.
4. **Voice Tab Auto-Focus & Per-Task Persistent Boards (7-Day TTL):**
   - Auto-switch `rightDockTab` to `'whiteboard'` in voice mode when not typing in chat, and replace destructive `clearCodeRevisions()` on task transitions with tenant-scoped per-task whiteboard persistence and automatic 7-day TTL eviction (`lastOpenedAt`).

- **Operating Envelope:** Guard evaluation p99 `<= 5ms` in-memory; `0` dropped valid `TODO` skeletons across all 42 `testing_mutation` katas; `0` silent `SILENT`-masked tool failures; `localStorage` per-task eviction bounded to `7d` TTL and `<= 50` task entries per tenant.

---

## 2. Explicit Non-Goals (Blast-Radius Protection)

The implementation phase is **strictly forbidden** from modifying:
1. `WhiteboardPanelContent` / `CodeArtifactTimeline` action buttons (`Дифф`, `Копировать`, `Вставить`, `В IntelliJ` — explicitly deferred by user).
2. Text chat prose code-fence redaction in `practiceTutorStreaming.ts` (Spec 69 fence-buffered Socratic redaction stays unchanged).
3. `AudioWorklet` DSP, Silero VAD, `LiveDeadAirGuard`, `AudioPlayoutManager`, or `LiteLLM_Proxy/` routing.
4. `CompilerService.java`, `JvmMutationEngine.ts`, `TestQualityScanner.ts`, `json/mutation_challenges/*.json`, or `json/sql_challenges.json`.
5. `AGENTS.md` Rule 0 (no local `tsc`/`npm run build`/`docker build`/full-disk scans) and Rule 8 (`<= 350L` new, `<= 400L` modified).

---

## 3. Pre-Agreed Verification Seams

| Seam | Target Modules | Ephemeral / Real-Wire Verification Suite |
| :--- | :--- | :--- |
| **S1: Differential Anti-Spoiler & 42-Kata Matrix** | `TreeEditDistanceGuard.ts`, `ChallengeGroundTruthService.ts` | `backend/tests/test_challenge_ground_truth_service.js` (`:memory:` SQLite + real all-42 `json/mutation_challenges/*.json` manifests: asserts starter `false`, `TODO` skeleton `false`, unrelated domain analogy `false`, `referenceSolutionFiles` `true`) |
| **S2: Live Tool Feedback & Text/Arena Parity** | `LiveToolExecutor.ts`, `liveWorkspaceHandlers.ts`, `practiceTutorWhiteboardLoop.ts`, `practiceTutor.ts`, prompts | `backend/tests/test_live_tool_silence_isolation.js`, `test_live_ground_truth_and_telemetry.js`, `test_practice_tutor_routes.js` (`:memory:` SQLite + mock `UpstreamTransportPort` / Express HTTP: asserts `WHEN_IDLE` even with `>= 24000` audio bytes on `DELIVERED_BEHIND_SPOILER_SHIELD` and `spoilerShield` payload delivery across `practice_pair`, `sql_pair`, `bug_hunt`, and Text SSE) |
| **S3: Frontend Spoiler Shield, Voice Regen & 7d Task Boards** | `whiteboardSlice.ts`, `taskWhiteboardStorage.ts`, `WhiteboardPanelContent.tsx`, `PracticeCopilotDock.tsx`, `PracticeVoiceContext.tsx`, `useLiveVoiceSession.ts`, `PracticeArena.tsx`, `BugHuntArena.tsx`, `useSqlCopilotSync.ts` | `frontend/tests/whiteboardSpoilerAndStorage.test.ts` (in-memory `localStorage` shim + Zustand store + mock `NativeLiveVoiceEngine`: asserts per-revision reveal, `barge_in` + `sendTextMessage` regen, voice auto-tab switch, single `setWhiteboardState` owner, cross-tenant isolation, and 7d TTL eviction) |

---

## 4. Formal Wire, Guard & UI Contracts

### 4.1. Differential Anti-Spoiler Engine (`TreeEditDistanceGuard`)
```typescript
export interface DifferentialGuardOptions {
  leakThreshold?: number;        // Default: 0.40 over solution-delta tokens
  isSocraticEnforced?: boolean;
  starterSources?: string[];     // Active workspaceFiles / buggy starter snippets
}

export interface RawSnippetGuardResult {
  leakDetected: boolean;
  maxSimilarity: number;         // Normalized [0..1] similarity over solution delta
  similarityPercent: number;     // Integer [0..100] surfaced to UI Spoiler Shield
  domainBoundMatch: boolean;     // True when snippet shares task-specific domain symbols/literals
}
```
- **Baseline Subtraction:** Subtract multiset / LCS baseline tokens present in `starterSources` (`package`, `imports`, class header, pre-existing fields/annotations) from both `rawSnippet` and `targetSolution` before computing overlap.
- **Skeleton Safety:** If remaining non-comment solution tokens in `rawSnippet` are `< 8` (e.g., empty `@Test` with `// TODO:`) or contain no assertion/oracle/rule chains, `leakDetected = false`.
- **Domain-Binding Awareness:** Extract task-unique domain symbols/strings (`targetSolution` minus Java/SQL/testing keywords and minus `starterSources` boilerplate, or package/class/method identifiers). If `rawSnippet` uses an unrelated analogy domain (zero novel task-domain identifier/string overlap, distinct package/class context), suppress false-positive flagging unless verbatim solution-unique logic is reproduced.

### 4.2. Whiteboard Wire Payload & Gemini `toolResponse` Contract
```typescript
export interface WhiteboardSpoilerShieldMeta {
  flagged: boolean;
  similarityPercent: number;     // 0..100
  reason?: string;
  revealedByUser?: boolean;      // Client-side per-revision flag; never inherited by next revision
}

// Emitted in both WS `whiteboard_update.payload` and Text SSE `whiteboard` event:
export interface WhiteboardPayload {
  action: 'write' | 'patch' | 'highlight' | 'clear';
  title?: string;
  language?: string;
  code?: string;
  explanation?: string;
  highlightLines?: number[];
  updatedAt?: number;
  spoilerShield?: WhiteboardSpoilerShieldMeta;
}
```
- **Server Bypass:** If `challengeStatus === 'PASSED'` or session/turn `allowFullDisclosure === true`, `spoilerShield` is omitted (`flagged: false`).
- **Live Voice `LiveToolExecutor` Scheduling Invariant:**
  - `resolveWhiteboardScheduling(action, currentTurnAudioBytes)` returns `'SILENT'` **strictly** when `outcome.result?.status === 'SUCCESS'` and `!outcome.error` and `outcome.clientEvent`.
  - When `spoilerShield?.flagged === true`, `handleUpdateWhiteboard` returns `result.status = 'DELIVERED_BEHIND_SPOILER_SHIELD'`, `result.similarityPercent`, `clientEvent` (with `spoilerShield` attached), and `scheduling: 'WHEN_IDLE'`. `LiveToolExecutor` MUST preserve `scheduling: 'WHEN_IDLE'` and `result.directive` regardless of `currentTurnAudioBytes >= 24000`, and MUST NOT cache shielded results in `toolDedupCache`.
- **Text SSE (`practiceTutorWhiteboardLoop.ts`) Parity:** Never overwrite `code` with `// 💡 [Socratic Guard]` and return `SUCCESS` when `update_whiteboard` triggers; emit `whiteboard` event with `spoilerShield` and return `DELIVERED_BEHIND_SPOILER_SHIELD` to the LLM.

### 4.3. Voice-Native Regeneration & Dock UX
- **Per-Revision Reveal:** `revealWhiteboardRevision(revisionId)` sets `spoilerShield.revealedByUser = true` strictly on that revision ID.
- **Voice Regeneration (`"Переделать без спойлера"`):**
  - If `PracticeVoiceContext.isConnected`: if `isAiSpeaking || isPauseHolding`, dispatch `BARGE_IN` (`handleInteraction` / interrupt playout) before calling `sendTextMessage` on the **same active WebSocket** with a non-deictic user turn asking for an unrelated-domain analogy or `TODO` skeleton.
  - Else: dispatch `usePracticeTutorStore.sendMessage` in the active text context.
- **Auto-Tab & Single Store Owner:** Keep `setWhiteboardState` owned in one path (post-update callback in `PracticeVoiceContext` handles UI side-effect without duplicate state writes). On non-`clear` `whiteboard_update` while `modality === 'voice'` and `draftInput.trim().length === 0`, auto-switch `rightDockTab` to `'whiteboard'` (and show unread badge on `Доска ИИ` tab when not active).

---

## 5. Storage & Zero-Downtime Migration Contract (`Client Tenant Storage`)

- **Backend SQLite:** Zero DDL changes.
- **Frontend Per-Task Whiteboard Persistence (`taskWhiteboardStorage.ts`):**
  - Storage key: `interview_tutor.task_whiteboard.v1:${userId}` (`JSON` map keyed by `entityKey`, e.g., `practice:${id}`, `practice_tx:${id}`, `incidents:${id}`, `sql_arena:${id}`).
  - Entry schema: `{ entityKey, lastOpenedAt: number, codeRevisions: CodeArtifactRevision[], activeRevisionId: string | null, activeWhiteboardState: WhiteboardState | null }`.
  - **7-Day TTL Eviction:** `TTL_MS = 7 * 24 * 60 * 60 * 1000`. Every read/write prunes entries where `now - entry.lastOpenedAt > TTL_MS` and caps stored tasks at `50` (LRU by `lastOpenedAt`).
  - **Tenant Hygiene:** Bound to `useAuthStore` `userId` and registered via `registerTenantResetListener` (`'anonymous'`/`'default_user'` isolated per tenant). Replaces destructive `clearCodeRevisions()` in `PracticeArena.tsx`, `BugHuntArena.tsx`, and `useSqlCopilotSync.ts`.

---

## 6. Hoare-Logic Behavioral Contracts (`{P} C {Q}`)

1. **Zero Boilerplate False Positives:**  
   `{ P: challenge ∈ 42 testing_mutation katas ∧ candidateSnippet ∈ {starterFile, todoSkeleton, unrelatedDomainAnalogy} }`  
   `C: TreeEditDistanceGuard.guardRawSnippet(candidateSnippet, referenceSolutions, { starterSources })`  
   `{ Q: leakDetected === false ∧ board renders unblurred }`
2. **Progressive Spoiler Shield & Honest Voice Recovery:**  
   `{ P: !allowFullDisclosure ∧ solutionDeltaSimilarity >= threshold ∧ currentTurnAudioBytes >= 24000 }`  
   `C: LiveToolExecutor executes update_whiteboard`  
   `{ Q: client receives whiteboard_update with spoilerShield.flagged === true ∧ upstream receives DELIVERED_BEHIND_SPOILER_SHIELD with scheduling === 'WHEN_IDLE' ∧ directive preserved }`
3. **Scoped Revision Reveal:**  
   `{ P: revision v_k has spoilerShield.flagged === true ∧ revealedByUser !== true }`  
   `C: user clicks "Открыть" on v_k, then AI emits v_{k+1} flagged as spoiler`  
   `{ Q: v_k becomes unblurred ∧ v_{k+1} renders blurred by default }`
4. **Voice-Native Regeneration Under Active Speech:**  
   `{ P: voice.isConnected === true ∧ (isAiSpeaking ∨ isPauseHolding) }`  
   `C: user clicks "Переделать без спойлера"`  
   `{ Q: audio playout interrupted via barge_in before clientContent user turn transmits over same WS ∧ AI regenerates board in voice session }`
5. **Per-Task Persistence & 7-Day TTL:**  
   `{ P: user switches A -> B -> A within 7d vs returns to C after >7d }`  
   `C: hydrateTaskWhiteboard(userId, entityKey, now)`  
   `{ Q: A restores its own revisions & lastOpenedAt refreshes ∧ C is evicted and starts empty }`
