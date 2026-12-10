# 06. Practice Evaluation Pipeline & Live Review Monitoring

> **Location:** `docs/architecture/functional_registry/06_practice_evaluation_and_sandbox_pipeline.md`  
> **Subsystem (Level 1):** Practice Evaluation Pipeline & Live Review Monitoring  
> **Primary Files:** [`backend/src/routes/practice.ts`](file:///home/djelu/projects/interview_tutor/backend/src/routes/practice.ts), [`backend/src/services/sandbox/ChallengeEvaluationPipeline.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/sandbox/ChallengeEvaluationPipeline.ts), [`backend/src/services/codeEvaluator.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/codeEvaluator.ts), [`frontend/src/components/practice/useEvaluationPipeline.ts`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/useEvaluationPipeline.ts), [`frontend/src/components/practice/ReviewProgressConsole.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/ReviewProgressConsole.tsx)

---

## 1. Subsystem Scope
Handles candidate Java 21 workspace submission evaluation, orchestrating the In-Memory JVM Sandbox, static AST / Project Loom carrier-pinning analysis, LLM architecture scoring (`gemini-smart` via LiteLLM Proxy), and live Server-Sent Events (SSE) streaming with interactive UI status monitoring.

---

## 2. Touch List & Function Hierarchy (Level 2)

### 2.1 `handleEvaluationStream()` & `ChallengeEvaluationPipeline` (SSE Streaming Adapter & Pipeline)
- **Location:** [`backend/src/routes/practice.ts`](file:///home/djelu/projects/interview_tutor/backend/src/routes/practice.ts), [`backend/src/services/sandbox/ChallengeEvaluationPipeline.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/sandbox/ChallengeEvaluationPipeline.ts)
- **What Was Done:**
  - Safely purged legacy monolithic `challengeSubmissionService.ts` to uphold Ports & Adapters architecture.
  - Rewired `routes/practice.ts` (POST `/challenges/:id/evaluate` and `/evaluate`) as a clean HTTP SSE transport adapter streaming domain events from `ChallengeEvaluationPipeline.evaluate()`.
  - Configured SSE streaming response headers (`text/event-stream; charset=utf-8`, `no-cache, no-transform`, `keep-alive`, `X-Accel-Buffering: no`) with early header flushing.
  - Bound client disconnect to `AbortController` via `res.on('close')`.
- **Hypotheses & Intermediate Conclusions:**
  - *Observation:* Coupling Express `res` directly into domain logic in `challengeSubmissionService.ts` broke separation of concerns and prevented transport-agnostic pipeline reuse across WebSockets or background jobs.
  - *Intermediate Conclusion:* Pure async generator `AsyncIterable<EvaluationPipelineEvent>` decoupled from Express allows the route to act strictly as a streaming transport adapter.
- **Rationale & "Why":** Clean Architecture / Ports & Adapters separation and compliance with SPEC-004.
- **Invariants:** Domain evaluation pipeline must have zero Express imports; SSE transport adapter must cleanly `res.end()` on completion or failure.

---

### 2.2 `evaluateChallengeSubmission()` (LiteLLM Caller)
- **Location:** [`backend/src/services/codeEvaluator.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/codeEvaluator.ts)
- **What Was Done:**
  - Calibrated attempt timeout from 60s to 40s with maxRetries = 1 (total backend ceiling $\approx 81.5$s), fitting safely below the client's 120s safety ceiling.
  - Added multi-field content extraction: checks `message.content`, `message.reasoning_content`, and `choice.text` before throwing empty response errors.
- **Rationale & "Why":** Strict timeout budgeting prevents client starvation and cascade deadlocks.
- **Invariants:** Client timeout (120s) $>$ Backend timeout (85s) $>$ Gateway attempt timeout (40s).

---

### 2.3 `useEvaluationPipeline()` & `ReviewProgressConsole` (Frontend SOTA Monitoring)
- **Location:** [`frontend/src/components/practice/useEvaluationPipeline.ts`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/useEvaluationPipeline.ts), [`frontend/src/components/practice/ReviewProgressConsole.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/ReviewProgressConsole.tsx)
- **What Was Done:**
  - Fixed critical SSE parser defect where `event.event` and `event.data` were parsed from within `data:`, dropping all stage events. Implemented standard dual-line SSE state machine.
  - Decomposed evaluation orchestration out of [`useWorkspaceRunner.ts`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/useWorkspaceRunner.ts), reducing its line count from 298 to 176 lines (Rule 8 compliance).
  - Built interactive 4-stage visual Stepper (`JVM 21 Sandbox` $\rightarrow$ `AST Loom` $\rightarrow$ `Senior AI Architect` $\rightarrow$ `Report`) with live auto-scrolling terminal log stream and 1-click retry recovery card.
- **Rationale & "Why":** Provides complete visibility into technical assessment stages, eliminating user uncertainty during deep LLM reasoning.
- **Invariants:** All newly created UI components must stay $\le 350$ lines with decoupled state hooks.

---

### 2.4 SSE Content Negotiation & Reverse-Proxy Flush Contract
- **Location:** [`backend/src/routes/practice.ts`](file:///home/djelu/projects/interview_tutor/backend/src/routes/practice.ts), [`backend/src/services/challengeSubmissionService.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/challengeSubmissionService.ts), [`frontend/src/components/practice/useEvaluationPipeline.ts`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/useEvaluationPipeline.ts)
- **What Was Done:**
  - Standardized SSE content negotiation: backend defaults `isSse = true` unless client explicitly requests `application/json` without `?stream=true`.
  - Frontend explicitly passes `Accept: text/event-stream` and `?stream=true`.
  - Added explicit `res.flush()` invocation in `sendSse()` to bypass Node compression middleware buffer lag.
  - Implemented client defensive fallback: if proxy strips SSE and delivers direct `application/json` payload, or returns un-prefixed JSON chunks, client parses it directly and transitions Stepper to final report instead of stalling.
- **Hypotheses & Intermediate Conclusions:**
  - *Observation:* Browser `fetch('/api/practice/evaluate')` without explicit `Accept` defaults to `*/*`. Backend evaluated `isSse` as `false`, completed JVM + Gemini evaluation in 8s, and returned `res.json(...)`. Frontend SSE reader ignored lines without `data:` prefix, leaving the UI permanently stuck on Step 1 ("Песочница JVM 21").
  - *Intermediate Conclusion:* End-to-end stream contract must be symmetrical and defense-in-depth: explicit request headers, unbuffered proxy routing (`flush_interval -1`), immediate server socket flushes, and resilient multi-mode client parsers.
- **Invariants:** Review pipeline must stream progress by default and cleanly resolve both streaming SSE frames and direct JSON payloads without client deadlocks.

### 2.5 Concurrency Finding Normalization & Safe Modal Rendering
- **Location:** [`backend/src/services/codeEvaluator.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/codeEvaluator.ts), [`backend/src/services/codeEvaluatorSchema.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/codeEvaluatorSchema.ts), [`frontend/src/components/practice/PracticeEvaluationModal.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/PracticeEvaluationModal.tsx)
- **What Was Done:**
  - Strengthened system prompt contract in `codeEvaluator.ts` to explicitly define the `findings` schema as an array of objects `{ category, location, description, remediation }`, and mandated that `findings` MUST be empty `[]` when code is thread-safe without placing praises/compliments in findings.
  - Implemented `normalizeConcurrencyFindings()` in `codeEvaluatorSchema.ts` to normalize both structured objects and plain string arrays from LLMs or legacy records, mapping categories to valid enums and filtering out false-positive praises when no concurrency race conditions exist.
  - Added resilient client-side normalization in `PracticeEvaluationModal.tsx`, preventing empty category brackets `[]` or blank `💡 Рекомендация:` boxes from ever rendering if optional fields are missing or if raw text was returned.
- **Hypotheses & Intermediate Conclusions:**
  - *Observation:* Candidate review modal displayed empty `[]` and `💡 Рекомендация: ` with blank text because the LLM generated an array of strings (e.g. `["AtomicReference used correctly..."]`) rather than objects, which the frontend rendered by accessing non-existent object properties `f.category` and `f.remediation`.
  - *Intermediate Conclusion:* LLMs must receive concrete few-shot JSON structures in output format prompts, and the backend/frontend must enforce symmetrical normalization contracts to tolerate schema drift and gracefully support legacy database submissions.
- **Invariants:** Every finding rendered in `PracticeEvaluationModal` is guaranteed to contain non-empty text, and praise comments are never presented under the red concurrency defect banner.

### 2.6 Voice-First Review Discussion & 100% Russian Language Lock
- **Location:** [`backend/src/services/codeEvaluator.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/codeEvaluator.ts), [`backend/src/services/live/LiveGreetingReplay.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/live/LiveGreetingReplay.ts), [`backend/src/prompts/live/livePairPrompts.ts`](file:///home/djelu/projects/interview_tutor/backend/src/prompts/live/livePairPrompts.ts), [`frontend/src/store/useAppStore.ts`](file:///home/djelu/projects/interview_tutor/frontend/src/store/useAppStore.ts), [`frontend/src/components/practice/PracticeEvaluationModal.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/PracticeEvaluationModal.tsx), [`frontend/src/components/practice/PracticeArena.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/PracticeArena.tsx)
- **What Was Done:**
  - Locked `codeEvaluator.ts` system prompt to 100% Russian via `LANGUAGE_LOCK_INVARIANT`, preserving code tokens and Java terms in Latin.
  - Extended WebSocket `session_init` frame and backend `ProxySession` with `seniorReview` payload (`overallScore`, `summaryReview`, `findings`, `focusedFinding`).
  - Added Section 3.1 in `livePairPrompts.ts` to ground Gemini Live pair programming with the exact defects and scores from the code review.
  - Enhanced `LiveGreetingReplay.ts` on Turn 0 to verbalize the review results, score, and specific defect directly into the candidate's headphones.
  - Added `isPracticeReportModalOpen` to `useAppStore.ts` ensuring that closing or docking the modal retains `activePracticeReport`.
  - Upgraded `PracticeEvaluationModal.tsx` with 🎙️ «Разобрать замечание голосом» on defect cards and 🎙️ «Обсудить отчет голосом» in the footer, with «К коду (свернуть)» for non-destructive docking.
  - Integrated `PracticeArena.tsx` with file auto-focus in Monaco editor and docked `🏆 85/100` badge to reopen the review modal at any time.
- **Hypotheses & Intermediate Conclusions:**
  - *Observation:* Review reports were previously written in English because the system prompt was in English without the language lock invariant. In addition, users who prefer voice had no way to transition from reading defects to discussing them with the AI in real time.
  - *Intermediate Conclusion:* Seamless modal-to-voice handoff preserves the candidate's working memory, auto-focuses the relevant file in the editor, and starts an interactive verbal pairing session without cognitive friction.
- **Rationale & "Why":** SOTA 2026 Voice-First platform paradigm: voice is the primary modality for interactive review, reflection, and live refactoring.
### 2.7 Transactions Lab Unification, Ambient Voice Pairing, Submission Persistence & Focus Mode Fix
- **Location:** [`frontend/src/components/practice/PracticeArena.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/PracticeArena.tsx), [`frontend/src/components/practice/TransactionLabArena.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/TransactionLabArena.tsx), [`frontend/src/components/practice/TransactionLabHeader.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/TransactionLabHeader.tsx), [`frontend/src/components/practice/TransactionServiceEditor.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/TransactionServiceEditor.tsx), [`backend/src/services/practiceTxCatalogService.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/practiceTxCatalogService.ts), [`backend/src/services/live/liveWsChallengeResolver.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/live/liveWsChallengeResolver.ts), [`backend/src/routes/practice.ts`](file:///home/djelu/projects/interview_tutor/backend/src/routes/practice.ts)
- **What Was Done:**
  - **Focus Mode CSS Specificity Resolution:** Fixed specificity collision in `PracticeArena.tsx` where `mobileTab === 'spec'` caused `md:flex` to override `hidden` when `isFocusMode === true`. De-duplicated conditional class strings so `hidden` is unconditionally applied during Focus Mode, allowing the code editor to occupy 100% width.
  - **Transactions Lab Soft Luxury Pastel UI & 100dvh:** Replaced legacy dark slate background with platform canonical soft luxury pastel palette (`#FFF0F5`, `bg-pastel-bg text-pastel-text`, `h-[calc(100dvh-4rem)]`), matching Refactoring and Machine Coding arenas.
  - **Ambient Voice AI-Напарник:** Wired `usePracticeVoice()` and `AmbientVoicePill` into `TransactionLabArena`, allowing users to summon the voice AI partner during Spring Transaction puzzle solving and oral defense.
  - **Catalog Unification & SQLite Persistence:** Created `practiceTxCatalogService.ts` to surface 16 Spring Transaction scenarios under `/api/practice/challenges` (catalog total: 137 challenges), with full support for search queries and completion status filtering ("Все", "Решенные", "В процессе"). Enabled automatic submission recording to `/api/roadmaps/transactions/submissions` upon passing verification.
  - **Gemini Live Challenge Resolution Decomposition:** Extracted `liveWsChallengeResolver.ts` from `liveWsSessionParams.ts` (keeping both $\le 300$ lines, Rule 8 compliant) to resolve `spring_transaction_challenges` with `domain: 'transactions'` instead of falling back to `'lld'`.
  - **Cognitive Bounding Modularization:** Decomposed `TransactionLabArena.tsx` (436 lines down to 306 lines) into `TransactionLabHeader.tsx` (119 lines) and `TransactionServiceEditor.tsx` (91 lines).
- **Hypotheses & Intermediate Conclusions:**
  - *Observation:* Focus Mode was squeezing or hiding the code editor rather than the specification because Tailwind's responsive media query classes (`md:flex`) evaluate after non-responsive base classes (`hidden`), overriding visibility.
  - *Intermediate Conclusion:* In responsive layouts, hide/show states must be conditionally constructed in JSX/template strings to prevent CSS cascade specificity leaks.
- **Invariants:**
  - In Focus Mode, specification panels MUST have `hidden` and editors MUST expand to 100% available container width.
  - All source files must strictly respect Rule 8 cognitive limits ($\le 350$ lines for new files, $\le 400$ lines for modified files).
  - Passing Spring Transaction scenarios MUST persist verification status into SQLite database.

### 2.8 Mutation Testing Engine, Zero-Stillborn Invariant & Diagnostic Taxonomy Separation
- **Location:** [`backend/src/services/sandbox/runner/CompilerService.java`](file:///home/djelu/projects/interview_tutor/backend/src/services/sandbox/runner/CompilerService.java), [`backend/src/services/sandbox/JvmMutationEngine.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/sandbox/JvmMutationEngine.ts), [`backend/src/services/mutationChallenges/`](file:///home/djelu/projects/interview_tutor/backend/src/services/mutationChallenges/), [`frontend/src/components/practice/MutantDiffInspector.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/MutantDiffInspector.tsx), [`frontend/src/components/practice/MutationRadarWidget.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/MutationRadarWidget.tsx), [`backend/tests/verify_all_mutation_challenges.js`](file:///home/djelu/projects/interview_tutor/backend/tests/verify_all_mutation_challenges.js)
- **What Was Done:**
  - **Elimination of Stillborn Mutants in Catalogs:** Updated all 12 katas in L0 (Primitives `PRIM-01`..`06`) and L1 (Reverse Testing `REV-01`..`06`) to define `mutatedContent` as complete, self-contained, compilable Java source units matching SOTA late 2026 Gregor/PIT mutation testing standards.
  - **Modular Catalog Decomposition (Rule 8):** Decomposed `primitivesChallenges.ts` (1170 lines) into modular subcomponents: `l0PrimitivesPart1.ts` (303 lines), `l0PrimitivesPart2.ts` (310 lines), `l1ReversePart1.ts` (265 lines), `l1ReversePart2.ts` (237 lines), and re-exported clean aggregated entrypoints `primitivesChallenges.ts` (16 lines) and `reverseTestingChallenges.ts` (11 lines), ensuring all files stay strictly below the 350-line cognitive threshold.
  - **Defense-in-Depth Resilient Line Patching:** In `CompilerService.java` (lines 705–738), added runtime AST unit detection (`isFullUnit`). When a mutant provides a localized snippet without class declarations, the in-runner engine automatically patches the exact target line in the original source instead of overwriting the whole compilation unit. Additionally, compiler diagnostics (`mutantRun.compilerOutput`) are appended to `failureReason` for instant diagnostic transparency.
  - **Pre-Flight Normalization in Node Engine:** Enhanced `JvmMutationEngine.ts` to expand snippet mutants against in-memory source files before dispatching payload JSON across the daemon TCP socket.
  - **Diagnostic Taxonomy & Honest UI Feedback:** Fixed critical UI bug in `MutantDiffInspector.tsx` and `MutationRadarWidget.tsx` where checking `!isKilled` conflated `STILLBORN` with `SURVIVED`. Replaced false accusations of "Брешь в тестах: Ваши тесты проходят даже тогда, когда логика сломана" on compilation failures with dedicated amber `STILLBORN` compiler diagnostic alerts. Displayed `stillbornCount` in metrics grid when $> 0$.
  - **Automated CI/CD Quality Gate:** Implemented `verify_all_mutation_challenges.js` and wired it into `deploy.yml` to assert zero stillborn mutants and 100% structural integrity across all 42 platform mutation challenges.
- **Hypotheses & Intermediate Conclusions:**
  - *Observation:* When submitting `tmp/DiscountCalculatorTest.java` for `PRIM-01: Scalar Assertions & AAA Pattern`, the UI reported `STILLBORN MathMutator (+ instead of -) (строка 13) Брешь в тестах`. The test asserted `90.00` while `+` resulted in `110.00`, so the mutant should have been killed.
  - *Root Cause:* `primitivesChallenges.ts` defined `mutatedContent` as a single line snippet (`return originalPrice.add(discount)...`). `CompilerService.java` placed this snippet directly into `mutatedSources.put(targetKey, mutContent)`, replacing the entire Java class file with one return line, resulting in javac compiler syntax failure (`class, interface, enum, or record expected`). The UI then conflated `STILLBORN` with `SURVIVED`.
  - *Intermediate Conclusion:* Mutation engines must treat code replacements as complete source units or provide deterministic line-splicing fallbacks. UI presentation layers must strictly separate user test deficiencies (uncaught semantic mutations) from infrastructure compiler errors.
- **Invariants:**
  - Every mutant in all 42 platform katas must either compile as a complete unit or patch safely into the target source file without creating Stillborn mutants.
  - The UI MUST never display "Брешь в тестах" when a mutant fails due to compiler errors (`STILLBORN`).

---

### 2.9 `Wave 5: Practice Challenge Catalog Domain Seam, Bug Challenge Studio & CodeViewer Decomposition (Spec 30)`
- **Location:** [`backend/src/services/practice/PracticeChallengeCatalog.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/practice/PracticeChallengeCatalog.ts), [`backend/src/routes/practice.ts`](file:///home/djelu/projects/interview_tutor/backend/src/routes/practice.ts), [`frontend/src/hooks/useBugChallengeInspection.ts`](file:///home/djelu/projects/interview_tutor/frontend/src/hooks/useBugChallengeInspection.ts), [`frontend/src/components/BugChallengeCard.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/BugChallengeCard.tsx), [`frontend/src/components/CodeViewer.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/CodeViewer.tsx)
- **What Was Done:**
  1. **Practice Challenge Catalog Seam:** Extracted `PracticeChallengeCatalog.ts` (283 lines) encapsulating all SQLite `coding_challenges` and `coding_submissions` queries, user status mapping, transaction catalog federation, file limit validation, and Maven ZIP packaging. Reduced `backend/src/routes/practice.ts` from 331 to 147 lines of lean HTTP routing.
  2. **Bug Challenge Studio Slicing:** Extracted pure in-process `diff.ts` (47 lines) and `useBugChallengeInspection.ts` (124 lines). Sliced the 609-line `BugChallengeCard.tsx` down to 188 lines into `BugChallengeHeader.tsx` (108 lines), `BugIncidentAccordion.tsx` (90 lines), and `BugSolutionPanel.tsx` (206 lines).
  3. **CodeViewer SRE Grammars & Themes:** Extracted `velvetObsidianTheme.ts` (80 lines), `prismLogGrammar.ts` (59 lines), and `useCodeViewerModel.ts` (143 lines). Reduced `CodeViewer.tsx` from 445 lines down to 232 lines.
- **Invariants:**
  - Zero raw SQL queries leaked into Express route handlers.
  - All files strictly <= 350 lines (Rule 8 compliant).
  - Pure diff generation and AST rule evaluations are headless and testable in 0ms without mounting React DOM.

---

### 2.10 `Wave 6: Guided Roadmap Progression Engine, System Design Gateway & Catalog Studio (Spec 31)`
- **Location:** [`backend/src/services/RoadmapProgressionEngine.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/RoadmapProgressionEngine.ts), [`backend/src/routes/roadmaps.ts`](file:///home/djelu/projects/interview_tutor/backend/src/routes/roadmaps.ts), [`backend/src/services/SystemDesignCatalog.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/SystemDesignCatalog.ts), [`backend/src/services/SystemDesignProbeGateway.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/SystemDesignProbeGateway.ts), [`backend/src/routes/systemDesign.ts`](file:///home/djelu/projects/interview_tutor/backend/src/routes/systemDesign.ts), [`frontend/src/components/system_design/SystemDesignCatalog.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/system_design/SystemDesignCatalog.tsx)
- **What Was Done:**
  1. **Roadmap Progression Engine:** Extracted `RoadmapProgressionEngine.ts` (292 lines) encapsulating reactive step progress, monotonic advancement invariant, cognitive interleaving recommender, and 4-pillar Senior Readiness Radar calculations. Reduced `backend/src/routes/roadmaps.ts` from 339 to 111 lines.
  2. **System Design Catalog & Gateway Decoupling:** Extracted `SystemDesignCatalog.ts` (162 lines) for SQLite manifest DAO queries and `SystemDesignProbeGateway.ts` (110 lines) encapsulating LiteLLM proxy connections, Docker host fallback heuristics, and probe prompt directives. Reduced `backend/src/routes/systemDesign.ts` from 333 to 109 lines.
  3. **System Design Catalog Studio Slicing:** Extracted `scenarioLevel.ts` (49 lines), `useScenarioCatalogFilters.ts` (183 lines), `SystemDesignCatalogHeader.tsx` (178 lines), `SystemDesignScenarioCard.tsx` (84 lines), and `SystemDesignScenarioDetail.tsx` (151 lines). Reduced monolithic `SystemDesignCatalog.tsx` from 707 lines down to 230 lines.
- **Invariants:**
  - Rule 1 Gateway isolation: AI probe connections route strictly through LiteLLM proxy with fallback handling in the dedicated gateway adapter.
  - All files strictly <= 350 lines (Rule 8 compliant).
  - Monotonic current_step progression invariant enforced.

---

### 2.11 `Wave 8: Practice Catalog Search & Filter Engine Extraction (Spec 33)`
- **Location:** [`frontend/src/components/practice/hooks/usePracticeCatalogFilter.ts`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/hooks/usePracticeCatalogFilter.ts), [`frontend/src/components/practice/PracticeCatalog.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/PracticeCatalog.tsx)
- **What Was Done:**
  - Extracted `usePracticeCatalogFilter.ts` (178 lines) encapsulating multi-axis category, archetype, status, and text search filter memoization, grade accordion collapse state, and active challenge selection synchronization.
  - Reduced `PracticeCatalog.tsx` from 364 to 268 lines.
- **Invariants:**
  - Filtering logic is purely functional, eliminating re-render thrashing and enabling zero-JSX unit testing.
  - All files strictly <= 350 lines (Rule 8 compliant).

---

### 2.12 `Wave 9: Practice Arena Header & Workspace Decoupling, Finding Bridge Extraction (Spec 34)`
- **Location:** [`frontend/src/components/practice/arena/PracticeArenaHeader.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/arena/PracticeArenaHeader.tsx), [`frontend/src/components/practice/arena/usePracticeFindingBridge.ts`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/arena/usePracticeFindingBridge.ts), [`frontend/src/components/practice/arena/PracticeArenaWorkspace.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/arena/PracticeArenaWorkspace.tsx), [`frontend/src/components/practice/PracticeArena.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/PracticeArena.tsx)
- **What Was Done:**
  1. **Practice Arena Header Extraction:** Extracted `PracticeArenaHeader.tsx` (173 lines) encapsulating the Academy breadcrumbs, mobile spec/editor tab switcher, AI Whiteboard drawer trigger, AI-Tutor copilot trigger, and desktop Focus Mode toggle.
  2. **Finding Bridge Hook:** Extracted `usePracticeFindingBridge.ts` (34 lines) isolating the regex parser for finding locations (`Class.java`) and Monaco editor file index synchronization.
  3. **Workspace Split-Pane Component:** Extracted `PracticeArenaWorkspace.tsx` (113 lines) coordinating the split view between `ChallengeSpecPanel` and `WorkspaceEditor`, plus review evaluation modal and whiteboard drawer.
  4. **Pure Router Transformation:** Shrunk `PracticeArena.tsx` from 343 to 103 lines as a lean, readable router between `TransactionLabArena`, `PracticeCatalog`, and `PracticeArenaWorkspace`.
- **Invariants:**
  - All files strictly <= 350 lines (Rule 8 compliant).
  - Backward compatibility: voice defense gate, transactions lab arena routing, and challenge initialization preserved identically.

---

### 2.13 `Spec 43 Prefactor (#166): ChallengeSubmissionRepository, validateWorkspaceFiles, EvaluationSessionPorts & skipPreScan`
- **Location:** [`backend/src/services/sandbox/ChallengeSubmissionRepository.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/sandbox/ChallengeSubmissionRepository.ts), [`backend/src/services/sandbox/evaluationPipelineTypes.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/sandbox/evaluationPipelineTypes.ts), [`backend/src/services/sandbox/ChallengeEvaluationSession.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/sandbox/ChallengeEvaluationSession.ts), [`backend/src/services/sandbox/JvmExecutionService.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/sandbox/JvmExecutionService.ts), [`backend/src/services/sandbox/JvmMutationEngine.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/sandbox/JvmMutationEngine.ts)
- **What Was Done:**
  1. Extracted `ChallengeSubmissionRepository` (`<= 140` lines) with `WeakMap<Database, RepoStatements>` per-database prepared statement caching, `loadManifest`, `resolveCanonicalChallengeId`, and `persistSubmission` writing canonical `CanonicalPersistedEvaluation` (`schemaVersion: 2`) envelopes.
  2. Extracted shared `validateWorkspaceFiles(files, options)` throwing structured `WorkspaceValidationError` (`statusCode = 400`) for invalid/empty arrays, `> maxFiles` (default `15`), or `content.length > maxFileBytes` (default `200_000`).
  3. Added `EvaluationSessionPorts` and `ChallengeEvaluationSession.evaluate(input, ports?)` while keeping `loadManifest`, `resolveCanonicalChallengeId`, and `persistRecord` as thin delegators for backwards compatibility until `#167`.
  4. Added optional `skipPreScan?: boolean` to `SandboxExecutionRequest` and `MutationExecutionRequest` to allow skipping duplicate AST security / test-quality scans once static verification runs upfront.
- **Invariants:**
  - Prepared statements are isolated per `better-sqlite3` `Database` instance via `WeakMap`, preventing cross-DB leakage in tests.
  - Zero behavior regression when `ports` and `skipPreScan` are omitted.

---

### 2.14 `Spec 43 Completion (#167): Single-Owner Practice SSE & Mutation Step Parity`
- **Location:** [`practiceSseAdapter.ts`](file:///home/djelu/projects/interview_tutor/backend/src/routes/practiceSseAdapter.ts), [`PracticeChallengeCatalog.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/practice/PracticeChallengeCatalog.ts), [`ChallengeEvaluationSession.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/sandbox/ChallengeEvaluationSession.ts), [`useEvaluationPipeline.ts`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/useEvaluationPipeline.ts), [`test_practice_evaluation_session.js`](file:///home/djelu/projects/interview_tutor/backend/tests/test_practice_evaluation_session.js)
- **What Was Done:**
  1. Deleted dead pass-through wrappers `ChallengeEvaluationPipeline.ts` and `evaluationPipelinePersistence.ts`; rewired `practiceSseAdapter.ts` directly to `validateWorkspaceFiles` and `ChallengeEvaluationSession` and `PracticeChallengeCatalog` to `ChallengeSubmissionRepository`.
  2. Emitted Gate 3 `MUTATION_TESTS` `complete` event on clean/partial kills, forwarded `skipPreScan: true` to Gate 3 `mutationRunner`, forwarded `userId` to `evaluateChallengeSubmission` -> `recordNewErrorGap`, and returned HTTP 503 with `canRetryAiOnly: true` on non-SSE retry exhaustion.
  3. Synchronized frontend `useEvaluationPipeline.ts` (`practiceElapsedSeconds`, `MUTATION_TESTS` stepper/activeError, JSON 503 fallback) and added `test_practice_evaluation_session.js` + Scenario 4 fault injection tests.
- **Invariants:** Single persistence envelope (`ChallengeSubmissionRepository`), zero duplicate Gate 3 pre-scan AST work, and strict tenant isolation on gap recording.

---

### 2.18 `Spec 62 (#224–#229): Bug Hunt Ground-Truth Guard, /verify-diagnosis & Truth-in-Telemetry AST`
- **Location:** [`bugDiagnosisVerifier.ts`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/routes/bugDiagnosisVerifier.ts), [`practiceTutor.ts`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/routes/practiceTutor.ts), [`BugChallengeCard.tsx`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/components/BugChallengeCard.tsx), [`bugHuntWorkspaceState.test.ts`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/tests/bugHuntWorkspaceState.test.ts)
- **What Was Done:**
  1. Connected `/api/practice-tutor/*` (`arena === 'incidents'`) to SQLite `bug_challenges` ground-truth hydration (`bug_explanation` + `TreeEditDistanceGuard` over `fixed_code` when unsolved).
  2. Added `POST /api/practice-tutor/verify-diagnosis` grading root-cause explanations via LiteLLM (`solved | partial | incorrect`), redacting leaked fixes on non-solved verdicts, and persisting solves/FSRS through `createDefaultToolPersistencePort().updateBugSolved`.
  3. Replaced misleading green `clean` badge rendering in `BugChallengeCard.tsx` with `filterActiveAstViolations(evaluateAstRules(...))`.
- **Invariants:** `POST /api/practice-tutor/verify-diagnosis` never marks `solved` on empty or unparsed responses and synchronizes both HTTP text and Live Voice (`mark_bug_solved`) via `bugHuntSolvedSignal`.

---

### 2.15 `LlmGatewayClient(HttpTransportPort) & TopologySimulationKernel (Spec 49 & 52 / #183, #184, #185, #189)`
- **Location:** [`LlmGatewayClient.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/LlmGatewayClient.ts), [`SystemDesignProbeGateway.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/SystemDesignProbeGateway.ts), [`systemDesignEvaluator.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/systemDesignEvaluator.ts), [`dynamicTaskGenerator.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/dynamicTaskGenerator.ts), [`practiceTutor.ts`](file:///home/djelu/projects/interview_tutor/backend/src/routes/practiceTutor.ts), [`triage.ts`](file:///home/djelu/projects/interview_tutor/backend/src/routes/triage.ts), [`TopologySimulationKernel.ts`](file:///home/djelu/projects/interview_tutor/frontend/src/components/system_design/simulation/TopologySimulationKernel.ts), [`topologySpofLinter.ts`](file:///home/djelu/projects/interview_tutor/frontend/src/components/system_design/simulation/linter/topologySpofLinter.ts), [`desScenarioRunner.ts`](file:///home/djelu/projects/interview_tutor/frontend/src/workers/des/desScenarioRunner.ts)
- **What Was Done:**
  1. **Unified AI Gateway Client (`#183`–`#185`):** Created instantiable `LlmGatewayClient(HttpTransportPort)` (`<= 325L`) handling `completeText`, `completeJson`, `streamChat` (pre-first-byte Full-Jitter retry & `host.docker.internal -> localhost` failover), `synthesizeSpeech`, and `embed`. Migrated all backend evaluators, tutors, podcast TTS, cascaded voice, and vector embeddings (`maxRetries: 0, timeoutMs: 4000` with deterministic hash fallback); bound Express request `close` `AbortSignal` across `/api/practice-tutor/*` (`/chat`, `/hint`, `/rule-grounding`) and `/api/triage/*`; deleted `LlmExecutionEngine.ts`, `httpRetry.ts`, and `callLiteLlm` while preserving `LlmGatewayUnavailableError` re-export in `dynamicTaskGenerator.ts`.
  2. **Pure Topology Simulation Kernel (`#189`):** Unified continuous tick physics (`LoadSimulationWorker`), discrete-event simulation (`desSimulator.worker` + `desScenarioRunner`), and Tarjan/DFS SPOF linting (`topologySpofLinter`, deleting `spofAnalyzer.ts`) in-process; fixed `engineEval.cacheHitRatio` override omission during DES scenario runs; added `test_llm_gateway_client.js` (`InMemoryTransportAdapter`) and `topologySimulationKernel.test.ts` to CI suites.
- **Invariants:** Zero production callers bypass `LlmGatewayClient`; `streamChat` never retries or replays deltas after first SSE byte is yielded; Web Workers act solely as thin postMessage hosts over `TopologySimulationKernel`.

---

### 2.16 `QuestionEvaluationService, CatalogSeeder & Injectable TutorTransportPort (Specs 54, 57, 58 / #200, #202, #205, #207, #208)`
- **Location:** [`QuestionEvaluationService.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/evaluation/QuestionEvaluationService.ts), [`QuestionEvaluationRepository.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/evaluation/QuestionEvaluationRepository.ts), [`DatabaseBootstrap.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/db/DatabaseBootstrap.ts), [`ChallengeCatalogLoader.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/db/ChallengeCatalogLoader.ts), [`CatalogSeeder.ts`](file:///home/djelu/projects/interview_tutor/backend/src/services/db/CatalogSeeder.ts), [`practiceTutor.ts`](file:///home/djelu/projects/interview_tutor/backend/src/routes/practiceTutor.ts), [`tutorTransport.ts`](file:///home/djelu/projects/interview_tutor/frontend/src/store/tutorTransport.ts), [`usePracticeTutorStore.ts`](file:///home/djelu/projects/interview_tutor/frontend/src/store/usePracticeTutorStore.ts)
- **What Was Done:**
  1. **Evaluation & Memory Ownership (`#200`):** Extracted `QuestionEvaluationService` + `QuestionEvaluationRepository`, slimmed `geminiText.ts` & `progressService.ts` to shims, enforced tenant `userId` isolation, propagated HTTP 429/503, and wired Express `res.on('close')` aborts on `/api/eval`.
  2. **Atomic JSON Catalog Seeding (`#202`, `#207`):** Migrated 12,157L static TS challenge seeds into TypeBox `CodingChallengeSchema`-validated root `json/` catalogs loaded by `ChallengeCatalogLoader` / `CatalogSeeder`, moved hidden auth cleanups out of `dbIndexes.ts` into `cleanupInactiveInvites()`, eliminated `DP-01..07 -> LLD` clobbering, updated CI/non-CI verifier scripts, and deleted legacy TS seed files.
  3. **Injectable Tutor Transport & Unified ActiveContext (`#205`, `#208`):** Introduced `normalizePracticeContext` & `TutorTransportPort` (`FakeTutorTransportPort` verified in `tutorTransportStore.test.ts`), removed `isPolymorphic` & `'middle_scaffold', 2` hardcodes, fixed `arena: 'practice'`, 429/503 propagation, compass rule IDs (`STAMPED_LOCK_OPTIMISTIC`, `DISRUPTOR_LOCK_FREE`, `REPLACE_CONDITIONAL_WITH_POLYMORPHISM`, `SMELL_REMEDIATION`), `TreeEditDistanceGuard` on hints, and `abortGeneration()` across hints/grounding.
- **Invariants:** All 142 challenges pass `CodingChallengeSchema`; `PracticeChallengeCatalog` & CI verifiers read `json/` SSOT; `PracticeTutorContextPayload` is purged.

---

### 2.17 `Spec 60 (#210–#217): Unified Practice IDE Shell, Stealth Co-Pilot Dock, CompassDialogShell & Truth-in-Telemetry`
- **Location:** [`App.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/App.tsx), [`PracticeArenaHeader.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/arena/PracticeArenaHeader.tsx), [`PracticeArenaWorkspace.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/arena/PracticeArenaWorkspace.tsx), [`PracticeCopilotDock.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/tutor/PracticeCopilotDock.tsx), [`CompassDialogShell.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/compass/CompassDialogShell.tsx), [`NativeModalDialog.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/shared/NativeModalDialog.tsx), [`PracticeEvaluationModal.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/PracticeEvaluationModal.tsx), [`ReviewProgressConsole.tsx`](file:///home/djelu/projects/interview_tutor/frontend/src/components/practice/ReviewProgressConsole.tsx), [`practiceWorkspaceState.test.ts`](file:///home/djelu/projects/interview_tutor/frontend/tests/practiceWorkspaceState.test.ts)
- **What Was Done:**
  1. **Unified 48px IDE Shell (`#212`):** Suppressed global `StudioHeader` and root `pb-24` when `isPracticeIdeActive === true`, reset `window.scrollTo(0, 0)`, added mobile `StudioHeader` flex-wrap containment, separated `WorkspaceHeaderBar` file tabs (`.mask-fade-end` + explicit `Файлы (N) ▾` popover + `Read-Only` indicator), hydrated Phase 2 files via `mergePhaseFiles`, resolved initial focus via `resolveInitialWorkspaceFileIndex`, and normalized `ChallengeSpecPanel` weights (`100%`) and headings (`h1 -> h2 -> h3`).
  2. **Docked Co-Pilot Rail & Stealth Mode (`#211`, `#215`):** Extracted `WhiteboardPanelContent`, merged `AI-Напарник` + `Доска ИИ` into docked `<aside>` (`>= lg`) / `<dialog>` (`< lg`) `PracticeCopilotDock`, preserved `draftInput`/messages/voice stream across non-destructive `enterStealthMode()`/`exitStealthMode()`, suppressed `AmbientVoicePill` in Practice IDE, and moved `HintTiersDropdown` into top-layer `popover="auto"`.
  3. **Truth-in-Telemetry & Native `<dialog>` (`#213`, `#214`, `#216`, `#217`):** Hoisted hooks above guard returns in `PracticeEvaluationModal`, enforced `resolveEvaluationPassStatus` (`isCompilable && failCount === 0 && !pinning && !race && score >= 70`), added the 5th `mutation` gate card to `ReviewProgressConsole`, filtered clean AST sentinels via `filterActiveAstViolations`, wired live store telemetry into `TestingCompassRadar` and `GoldenMasterDiffViewer`, repaired all 61 `smellsChecklist` items & Devanagari glitch in `json/refactoring_challenges.json`, consolidated 5 Compass sheets onto `CompassDialogShell` + centralized `Ctrl+/` + `NativeModalDialog`, converted clickable `<div>`s to `<button type="button">`, labeled `.cm-content`, and enforced `44×44px` coarse touch targets.
- **Invariants:** Zero local `tsc`/builds; all new files `<= 350L` and modified files `<= 400L`; `PracticeVoiceProvider` remains mounted during Stealth Mode; `test:audio-contracts` + `verify-hygiene` + production build pass on CI.

---

### 2.18 `Spec 60 Post-Deploy UX Remediation: Unblocked Co-Pilot Dock, Non-Clipped StudioHeader & Stealth Restore`
- **Location:** [`PracticeCopilotDock.tsx`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/components/practice/tutor/PracticeCopilotDock.tsx), [`PracticeArenaWorkspace.tsx`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/components/practice/arena/PracticeArenaWorkspace.tsx), [`StudioHeader.tsx`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/components/StudioHeader.tsx), [`ArenaMegaMenu.tsx`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/components/header/ArenaMegaMenu.tsx), [`UserProfileMenu.tsx`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/components/header/UserProfileMenu.tsx), [`GlobalAudioControlPill.tsx`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/components/voice/GlobalAudioControlPill.tsx), [`PracticeCatalogHeader.tsx`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/components/practice/PracticeCatalogHeader.tsx), [`PracticeTutorDrawer.tsx`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/components/practice/tutor/PracticeTutorDrawer.tsx), [`HintTiersDropdown.tsx`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/components/practice/tutor/HintTiersDropdown.tsx), [`WorkspaceFooterBar.tsx`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/components/practice/WorkspaceFooterBar.tsx)
- **What Was Done:**
  1. **Desktop Co-Pilot Inert Click-Lock Elimination:** Replaced dual CSS `.lg:hidden` + `<aside>` rendering in `PracticeCopilotDock.tsx` with reactive `useIsDesktopLg()` (`matchMedia('(min-width: 1024px)')`), ensuring `<NativeModalDialog>` (`dialog.showModal()`) mounts **exclusively** on `< 1024px` viewports and never marks the desktop document inert or mounts duplicate `PracticeTutorPanelContent`/`HintTiersDropdown` trees.
  2. **Unclipped `StudioHeader` & `ArenaMegaMenu` Redesign:** Moved owner tools (`VAD Lab`, `Инвайты`) into the interactive `UserProfileMenu` popover, compacted `GlobalAudioControlPill`, consolidated duplicate `Компании` tab under `ArenaMegaMenu` (`3` primary tabs: `Академия`, `База знаний`, `Инженерные Арены`), removed `overflow-x-auto` + `md:justify-center` from `<nav>` (which previously clipped tabs symmetrically off both edges at `1024–1440px` and trapped `ArenaMegaMenu` inside a `56px` scroll box), and fixed `bg-white/98` (invalid Tailwind v3 opacity) to opaque `bg-white`.
  3. **Text-Mode Stealth Lockout & Visual Wrapping:** Fixed `PracticeArenaWorkspace.tsx` (`showStealthRestorePill = isCopilotStealth`, `handleSelectDockTab` calling `exitStealthMode(tab)`), switched `PracticeArenaHeader` Co-Pilot labels to `hidden lg:inline` (`Напарник` | `Доска`), replaced clipped `overflow-x-auto` chip bars in `PracticeTutorDrawer.tsx` & `PracticeCatalogHeader.tsx` with `flex-wrap`, refined `HintTiersDropdown` popover classes (`[&:popover-open]:flex`), and balanced editor/dock/footer widths across `1024px–1440px`.
- **Hypotheses & Intermediate Conclusions:**
  - *Observation:* In headless Chromium (`agent-browser`), opening `AI-Напарник` at `1440×900` left every `<aside>` button failing `elementFromPoint` (returning `<HTML>`) because CSS `.lg:hidden` hid the `<dialog>` visually while `useEffect` still ran `dialog.showModal()`.
  - *Observation:* Even at `1440px`, `StudioHeader <nav>` measured `340px` wide vs `484px` `scrollWidth` (`Академия` at `x = -62px`), and `overflow-x: auto` forced `overflow-y: auto`, making `ArenaMegaMenu` invisible.
- **Invariants:**
  - Never wrap `<NativeModalDialog>` in CSS `display: none` responsive wrappers while `isOpen` can become `true`; gate modal mounting in JS via viewport media query.
  - Primary navigation containers hosting dropdown menus MUST stay `overflow-visible` and fit `navScrollW === navW` cleanly across `390px`, `1024px`, `1280px`, and `1440px`.

---

### 2.19 `Spec 61 (#219–#223): Adaptive Workbench Grid, Spatial Spec Rail & Mode-Coupled Expandable Whiteboard`
- **Location:** [`workbenchLayoutKernel.ts`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/components/practice/arena/workbenchLayoutKernel.ts), [`WorkbenchDragSplitter.tsx`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/components/practice/arena/WorkbenchDragSplitter.tsx), [`useWorkbenchViewport.ts`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/components/practice/arena/useWorkbenchViewport.ts), [`workbenchDockSlice.ts`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/store/slices/workbenchDockSlice.ts), [`PracticeArenaWorkspace.tsx`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/components/practice/arena/PracticeArenaWorkspace.tsx), [`ChallengeSpecPanel.tsx`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/components/practice/ChallengeSpecPanel.tsx), [`PracticeCopilotDock.tsx`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/components/practice/tutor/PracticeCopilotDock.tsx), [`WhiteboardPanelContent.tsx`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/components/WhiteboardPanelContent.tsx)
- **What Was Done:**
  1. Replaced static flex percentages in `PracticeArenaWorkspace` with a pure CSS Grid layout kernel (`computeWorkbenchGridTracks`) parameterized by `--spec-w` and `--copilot-w`, preserving `minmax(360px, 1fr)` for CodeMirror across all desktop viewports (`1024px–1440px+`).
  2. Added `Mode-Coupled Dock Memory` in `workbenchDockSlice.ts` (`tutorWidthPx` `380px` vs `whiteboardWidthPx` `520px`, plus instant `Maximize2`/`Minimize2` `"Широкая доска"` expand toggle up to ~54% viewport capped at `0.65`) and de-chromed `mode="dock"` headers/footers while leaving `mode="drawer"` unchanged.
  3. Unified header `Спец.` toggle, Left Spec `PanelLeftClose` button, `32px` vertical `Spatial Spec Rail`, and `Ctrl+B`/`Cmd+B` onto a single `isSpecCollapsed` SSOT with bidirectional Spec re-expand dock trimming (`resolveWidthsForExplicitSpecExpand`).
  4. Implemented `rAF`-throttled accessible WAI-ARIA `WorkbenchDragSplitter` (`role="separator"`, keyboard arrow stepping, double-click reset, single `pointerup` store persist) and corrupted `localStorage` sanitization.
- **Invariants:** Total panels never push CodeMirror below `HARD_MIN_EDITOR_WIDTH_PX (360)`; dragging never triggers per-pixel Zustand/localStorage writes; clicking `Spatial Spec Rail` always re-opens Spec by trimming wide docks first.

---

### 2.20 `Spec 64 (#237–#241): Shared Durable Autosave Engine, Practice/TxLab Remediation & Multi-Tenant Hardening`
- **Location:** [`tenantDraftStorage.ts`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/services/tenantDraftStorage.ts), [`draftArbitration.ts`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/services/draftArbitration.ts), [`draftAutosaveCoordinator.ts`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/services/draftAutosaveCoordinator.ts), [`useDraftAutosave.ts`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/hooks/useDraftAutosave.ts), [`practiceDraftResolver.ts`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/services/practiceDraftResolver.ts), [`transactionLabDraftStorage.ts`](file:///D:/projects/synced_with_vps/interview_tutor/frontend/src/services/transactionLabDraftStorage.ts), [`PracticeChallengeCatalog.ts`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/practice/PracticeChallengeCatalog.ts), [`practiceTxCatalogService.ts`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/practiceTxCatalogService.ts), [`RoadmapProgressionEngine.ts`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/RoadmapProgressionEngine.ts), [`ChallengeSubmissionRepository.ts`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/sandbox/ChallengeSubmissionRepository.ts)
- **What Was Done & Rationale:**
  1. Replaced hash-colliding `computeWorkspaceHash` & split-brain Practice/TxLab logic with shared `DraftAutosaveCoordinator` (`maxWait` local flush, `inFlightSeq`/generation reset barriers, `keepalive <= 56 KiB` lifecycle flush) + per-entity callback pinning in `useDraftAutosave` + fail-closed `tenantDraftStorage` & `useAuthStore` logout/user-switch reset (`registerTenantResetListener`).
  2. Added `DELETE /api/practice/draft/:challengeId` (`clearPracticeDraft`) so Ctrl+Z undo/editor reset never deletes `PASSED` submissions; fixed `null < 70` `DRAFT`->`FAILED` misclassification, monotonic `time_spent_seconds`, Phase 2 `addedFiles`/`activePhase` restoration in `resolvePracticeDraft`, and Zip-Slip/FK guards (`WorkspaceValidationError` 400 / `UnknownChallengeError` 404).
  3. Migrated Transaction Lab drafts onto `spring_transaction_submissions` (`draft_configs_json`, `draft_threads`, `draft_updated_at`, without polluting `user_configs_json`), added atomic `(user_id, scenario_id)` dedupe + `ON CONFLICT(user_id, scenario_id)` in `RoadmapProgressionEngine.recordTransactionSubmission`, and guarded `TransactionLabArena` against offline wipes & cross-scenario eval/POST storms.
- **Invariants & Verified Contracts:** `DatabaseBootstrap.initSchema` executes `runSchemaMigrations` before `COMPOSITE_INDEXES_SQL`; migrations wrap in `db.transaction` with UTC `datetime(...)` ordering; catalog re-seed `updated_at` resets never wipe valid drafts (`draftUpdatedAt` vs `updatedAt`, `serverKnown` flag).

---

### 2.21 `Spec 66 T2 (#246): Fail-Closed Gate 3, Testing Compass Rubric, Anti-Spoiler DTO & Curriculum Ordering`
- **Location:** [`JvmMutationEngine.ts`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/sandbox/JvmMutationEngine.ts), [`ChallengeEvaluationSession.ts`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/sandbox/ChallengeEvaluationSession.ts), [`codeEvaluator.ts`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/codeEvaluator.ts), [`CatalogSeeder.ts`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/db/CatalogSeeder.ts), [`practice.ts`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/routes/practice.ts), [`PracticeChallengeCatalog.ts`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/practice/PracticeChallengeCatalog.ts), [`publicChallengeView.ts`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/practice/publicChallengeView.ts), [`testSpec66EvaluationGates.ts`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/scripts/testSpec66EvaluationGates.ts)
- **What Was Done:**
  1. Exported `DEFAULT_REQUIRED_MUTATION_SCORE = 85` from `JvmMutationEngine.ts` and consumed it uniformly (`request.requiredScore ?? DEFAULT`) in the engine and in `ChallengeEvaluationSession.runGates`.
  2. Rewrote Gate 3 fail-closed: runner rejection, runner-returned `error`, or zero valid mutants now emit `MUTATION_TESTS FAILED`, persist a FAILED submission, set the terminal verdict, and abort Gates 4-5 (previously swallowed by `console.warn`).
  3. Added `TESTING_COMPASS_RUBRIC` (assertion precision, boundaries, Mockito hygiene, zero over-mocking, determinism) selected for `track === 'testing_mutation' || challengeMode === 'write_the_tests'`.
  4. `CatalogSeeder.assignDisjointTaskCodes` orders TST rows by `curriculumOrder → difficulty_rank → id`; public `GET /api/practice/challenges*` redact `referenceSolutionFiles` recursively at the HTTP boundary while the tutor/CI keep raw manifest access; list DTO exposes non-spoiler `requiredMutationScore`/`mutantCount`.
- **Hypotheses & Intermediate Conclusions:**
  - *Observation:* Gate 3 caught mutation exceptions with only `console.warn`, so a dead mutation daemon could yield a PASSED verdict from Gates 4-5.
  - *Observation:* `ChallengeEvaluationSession` defaulted to `75` while the engine used `85` (split-brain threshold on the same kata).
  - *Observation:* the Inspector receives list DTOs without mutant metadata, so replacing hardcoded text alone would always render `0 / 85%`.
- **Rationale & "Why":** A missing trustworthy mutation report is evidence of failure, not success; one exported constant removes the 75-vs-85 divergence; the testing rubric must grade the tests the candidate writes, not production-code idioms; redaction closes an answer leak without removing server-side access.
- **Failure Modes & Invariants:** Gate 3 MUST never reach Gate 4 after a rejection/error/zero-valid-mutant report, and MUST persist FAILED first. `DEFAULT_REQUIRED_MUTATION_SCORE` is the only backend default. Public challenge payloads MUST NOT contain `referenceSolutionFiles` at any depth, and redaction MUST NOT mutate server-side manifests.

---

### 2.22 `Spec 66 T4 (#248): Mockito Rule 8 Decomposition, Thread-Scoped JVM Stubs & Honest Static Mocking`
- **Location:** [`Mockito.java`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/sandbox/runner/stubs/org/mockito/Mockito.java), [`MockitoExecutionContext.java`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/sandbox/runner/stubs/org/mockito/MockitoExecutionContext.java), [`MockitoVerificationEngine.java`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/sandbox/runner/stubs/org/mockito/MockitoVerificationEngine.java), [`ClassFileImporter.java`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/sandbox/runner/stubs/com/tngtech/archunit/core/importer/ClassFileImporter.java), [`SlicesRuleDefinition.java`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/sandbox/runner/stubs/com/tngtech/archunit/library/dependencies/SlicesRuleDefinition.java), [`Architectures.java`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/sandbox/runner/stubs/com/tngtech/archunit/library/Architectures.java), [`PackageMatcher.java`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/sandbox/runner/stubs/com/tngtech/archunit/base/PackageMatcher.java), [`JacksonTester.java`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/sandbox/runner/stubs/org/springframework/boot/test/json/JacksonTester.java), [`JsonContent.java`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/sandbox/runner/stubs/org/springframework/boot/test/json/JsonContent.java), [`MockMvc.java`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/sandbox/runner/stubs/org/springframework/test/web/servlet/MockMvc.java), [`CompilerService.java`](file:///D:/projects/synced_with_vps/interview_tutor/backend/src/services/sandbox/runner/CompilerService.java), [`mutation_stub_fidelity.js`](file:///D:/projects/synced_with_vps/interview_tutor/backend/tests/mutation_stub_fidelity.js)
- **What Was Done:**
  1. Decomposed `Mockito.java` (467L) into `MockitoExecutionContext` (156L, ThreadLocal state + DSL value objects), `MockitoVerificationEngine` (121L, verify/in-order/verifyNoMoreInteractions), and a thin `Mockito` facade (230L). `MOCK_STATES`, `GLOBAL_ORDERED_INVOCATIONS`, `STATIC_OVERRIDES` and matcher/captor/stub contexts are per-thread; `reset()` clears only the calling thread.
  2. Implemented verified-invocation bookkeeping for real `verifyNoMoreInteractions`, generic interface `spy(realInstance)` partial delegation, and honest `mockStatic`: un-stubbed static methods return null unless `CALLS_REAL_METHODS`; `MockableInstant`/`MockableUUID` consult the active answer.
  3. `ClassFileImporter.REGISTERED_CLASSES` is now an `InheritableThreadLocal` (see hypotheses); `SlicesRuleDefinition` parses arbitrary `(*)`/`(..)` patterns via `PackageMatcher` and detects cycles with Tarjan SCC (hardcoded `com.enterprise.order.` removed); `Architectures` stores `.layer().definedBy(...)` and enforces `.whereLayer().mayOnlyBeAccessedByLayers()/mayNotBeAccessedByAnyLayer()` dynamically.
  4. `JacksonTester` emits raw JSON numbers/booleans (BigDecimal/double/int unquoted) and `JsonContent` gained `extractingJsonPathNumberValue`; `MockMvc` advice routing now catches `Throwable` and only accepts renderable advice results, falling back to exception-derived status on null/unsupported returns.
  5. Removed the temporary `MockableInstant`/`MockableUUID`/`RiskValuationEngine` source injects from `CompilerService.parseSourcesFromJson`; extended `backend/tests/test_mutation_runner.js` with an 8-scenario stub-fidelity suite (`mutation_stub_fidelity.js`).
- **Hypotheses & Intermediate Conclusions:**
  - *Observation:* plain `ThreadLocal` is invisible to `@Test` methods because `CompilerService` executes them on virtual threads; a Java 21 probe confirmed virtual threads inherit `InheritableThreadLocal` (copied on creation) but not `ThreadLocal`. `InheritableThreadLocal` preserves run isolation while restoring visibility.
  - *Observation:* a resident `ResidentSandboxDaemon` process holds old stub classes in memory and locks `backend/bin`, so source edits silently never reach the sandbox; verification requires stopping the daemon and deleting `bin` first.
  - *Observation:* `InheritableThreadLocal` without `initialValue()` returns null on the root thread; the resulting NPE was swallowed by `catch (Throwable ignored)` and produced empty registries.
- **Rationale & "Why":** Rule 8 decomposition keeps each stub responsibility testable; per-thread state is the only way concurrent mutant evaluations can share one JVM without cross-contamination; honest static mocking restores the JDK 21 `CALLS_REAL_METHODS` trap instead of hiding it behind source rewriting.
- **Failure Modes & Invariants:** `Mockito.reset()` in one thread MUST NOT clear sibling threads' mocks/stubs/static overrides. No stub may rely on global mutable registries. Un-stubbed statics return null unless `CALLS_REAL_METHODS`. ArchUnit slice/architecture checks MUST honor the caller's package patterns, not hardcoded package names. `MockMvc` MUST never return an unset/200 response when a mutated advice throws or returns null.


