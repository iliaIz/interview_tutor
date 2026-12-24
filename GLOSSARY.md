# Platform Domain Glossary (Ubiquitous Language)

> Authoritative definitions for InterviewPrep AI fullstack technical assessment platform.

---

### Voice & Multimodal Audio
- **Dual-Sided Handshake:** A deterministic concurrency barrier between AI speech playout drain and Gemini Live WebSocket `turnComplete: true`. The candidate microphone is unblocked by whichever event completes last.
- **Tactile Barge-In:** An explicit user interaction (click on central HUD button or press of hotkey) that instantly aborts active audio playback with a 5ms de-click ramp and shifts the voice engine into recording mode.
- **Acoustic Barge-In:** Cloud server-side voice activity detection by Gemini Live that automatically endpoints candidate speech without client-side heuristics.
- **Anti-Lapping Ring Buffer:** A power-of-two circular audio buffer with strict occupancy head/tail tracking (`size - occupancy - 1`) used inside the AudioWorklet to prevent audio frame overruns during high-speed synthesis bursts.
- **Non-Speech Token Sanitization:** Filtering out raw acoustic prompt leakages (`<no speech>`, `<pause>`, `[no speech]`) from UI subtitles and transcripts.

### Assessment & Code Sandboxing
- **Evaluation Gate:** A sequential, deterministic verification stage that candidate code must pass before grading (JVM Unit Tests -> AST Invariants -> Mutation Gate -> AI Judge).
- **Mutation Testing Gate:** A deterministic evaluation stage that runs the candidate test suite against curated semantic mutants of the frozen production sources. A mutant counts as killed only when the candidate suite exposes the behavioral difference through an observable oracle, not merely because the process crashed.
- **Time Virtualization Invariant:** Prohibition of `System.currentTimeMillis()`, `Instant.now()`, or `LocalDate.now()` in business logic, mandating constructor injection of `java.time.Clock`.
- **Financial Precision Invariant:** Strict mandate of `java.math.BigDecimal` with explicit scale and `HALF_EVEN` rounding in financial domains, blocking `double` and `float`.

### Evaluation Core v2
The versioned evaluation contract for the Testing & Mutation Arena that combines compiler-grade test-quality analysis, semantic mutant scoring, and explicit legacy compatibility for unmigrated katas.

- **Avoid**: Pitest clone, regex quality gate, kill-percentage-only grading
- **Durable Owner**: `sandbox-evaluation` (evaluation session and resident JVM runner)
- **Invariants**: A submission is graded under exactly one declared grading contract; semantic mode never counts skipped, aborted, stillborn, or incidental-crash outcomes as full kills; legacy katas remain behaviorally unchanged until explicitly migrated.

### Grading Contract
The declared rule set that determines how a submission's mutation outcome is converted into a score and a pass or fail verdict.

- **Avoid**: Implicit scoring, client-supplied threshold, one-size-fits-all kill percentage
- **Durable Owner**: `sandbox-evaluation` (manifest-driven evaluation)
- **Invariants**: The contract is resolved server-side from the challenge manifest; an absent declaration means legacy percentage grading; the evaluation response echoes the effective contract.

### Explicit Assertion Kill
A mutant kill attributed to a candidate assertion or verification failure, including an assertion error, an aggregated soft-assertion failure, or a mock verification failure.

- **Avoid**: Incidental kill, crash kill, green run
- **Durable Owner**: `sandbox-evaluation` (mutant attribution)
- **Invariants**: Earns full kill weight; must be attributable to a named test method and a named mutant; is never inferred from a generic process failure.

### Crash-Only Kill
A mutant kill caused by an uncaught runtime failure that is not an assertion or verification failure.

- **Avoid**: Implicit kill, accidental kill, full-credit crash
- **Durable Owner**: `sandbox-evaluation` (mutant attribution)
- **Invariants**: Earns partial kill weight only; never satisfies an explicit-oracle requirement by itself; remains visible in the kill matrix and quality findings.

### Oracle Diversity
The fraction of applicable observable-contract dimensions that the candidate suite actually exercises.

- **Avoid**: Assertion count, line coverage, mutation score
- **Durable Owner**: `sandbox-evaluation` (contract-dimension analysis)
- **Invariants**: Applicable dimensions are derived deterministically from the production code and test syntax tree; only exercised dimensions count; the measure stays within the unit interval and cannot be inflated by redundant assertions.

### Test Quality Finding
A structured, rule-identified defect in a candidate test suite carrying rule identity, location, severity, and an explanatory message.

- **Avoid**: Lint warning, scanner error, style nit
- **Durable Owner**: `sandbox-evaluation` (compiler-grade analyzer)
- **Invariants**: Error-severity findings block the semantic grading gate; warning-severity findings may reduce the score; every finding is deterministic and location-addressable; analysis unavailability is never reported as a clean suite.

### Static Seam
A source-level boundary whose behavioral contract is verified by compiler-grade static analysis rather than by runtime execution or textual pattern matching.

- **Avoid**: Regex check, mock boundary, private-method probe
- **Durable Owner**: `sandbox-evaluation` (static analysis)
- **Invariants**: Resolution uses compiler types and symbols, not string matching; approved idioms produce zero false positives; an unresolvable seam fails explicitly rather than silently passing.

### Analysis Unavailable
The explicit evaluation outcome produced when compiler-grade test-quality analysis cannot be completed after both the resident analyzer and its fallback have failed.

- **Avoid**: Skipped analysis, clean-by-default, silent fallback
- **Durable Owner**: `sandbox-evaluation` (static-quality gate)
- **Invariants**: Blocks the static-quality gate with a structured failure; never awards a pass or silently substitutes lexical results; retry and fallback attempts are recorded.

### Stillborn Mutant
A configured mutant that cannot be compiled or loaded and therefore never executes against the candidate suite.

- **Avoid**: Survived mutant, invalid mutant, skipped mutant
- **Durable Owner**: `sandbox-evaluation` (mutant execution)
- **Invariants**: Never counts as killed or survived; any stillborn mutant blocks semantic grading; catalog authors must repair or remove it before release.

### Manifest-Driven Catalog Contract
The rule that challenge counts, thresholds, grading modes, capability tiers, and filter metadata are derived from validated challenge manifests rather than duplicated as constants in code, scripts, or presentation.

- **Avoid**: Hardcoded kata count, shard-count assertion, duplicated frontend catalog
- **Durable Owner**: `practice-catalog` (catalog loading, projection, and presentation)
- **Invariants**: One validated manifest source feeds loader, API, verification, and presentation; adding a kata requires zero count edits outside the manifest; historical golden baselines remain comparable.

### Catalog Capability Tier
The declared runtime-fidelity tier of a kata, distinguishing capabilities executable on the current JDK from those gated on measured real-classpath spikes.

- **Avoid**: Difficulty tier, grade, wave number
- **Durable Owner**: `practice-catalog` (manifest metadata)
- **Invariants**: Every new kata declares exactly one tier; a spike-gated kata cannot be published as available before its gate passes; tier metadata never changes runtime behavior by itself.

### Legacy Percentage Grading
The original grading contract still applied to unmigrated catalog katas, scoring a submission solely by the share of valid mutants killed after the baseline suite passes.

- **Avoid**: Default semantic grading, ambiguous "legacy mode", old scoring
- **Durable Owner**: `sandbox-evaluation` (manifest-driven evaluation)
- **Invariants**: Applies only when a manifest declares no semantic grading contract; its thresholds and historical verdicts are never rewritten; it remains supported until a separate contract-retirement decision.

### Legacy Migration Cohort
The catalog katas still graded under the legacy percentage contract and targeted by the final semantic-v2 migration phase.

- **Avoid**: "legacy-42", old katas, wave backlog
- **Durable Owner**: `practice-catalog` (catalog manifests)
- **Invariants**: Membership is derived from the absence of a semantic grading declaration, never hardcoded as a list; a kata leaves the cohort only after its migration proof passes; no kata remains legacy when the phase closes.

### Semantic v2 Migration
The evidence-gated transition of a single legacy kata to semantic grading, preserving its learner-visible core.

- **Avoid**: Bulk rewrite, contract flag flip
- **Durable Owner**: `sandbox-evaluation` and `practice-catalog` (manifest-driven evaluation)
- **Invariants**: Golden proof with full explicit kills and zero crash or stillborn outcomes; starter passes baseline and stays below threshold; semantic classification of every mutant; authoring witness proof and review-rubric anchors present; production sources, starter test, golden test, threshold, and existing mutant identities remain unchanged; content defects found during migration are fixed under a separate content ticket, never silently folded into migration.

### Migration Transition Allowlist
A temporary, explicitly enumerated set of kata identities permitted to differ from baseline snapshots during the current migration batch.

- **Avoid**: Baseline regeneration, snapshot waiver, blanket transition exception
- **Durable Owner**: `sandbox-evaluation` (baseline guard)
- **Invariants**: Scoped to the current batch only; every other snapshot row stays byte-identical; absent entry fails closed; removed when the migration phase closes.

### Migration Verifier
A single deterministic CI check that reports migration progress and delegates proof obligations to the existing catalog, authoring, golden, starter, scanner, and baseline seams.

- **Avoid**: One-off script, manual checklist, parallel gate implementation
- **Durable Owner**: `sandbox-evaluation` (CI gates)
- **Invariants**: Makes remaining legacy membership explicit; fails closed on any missing proof or residual unmigrated kata; reuses existing seams rather than duplicating them.

### Zero-Legacy Completion Gate
The closure criterion requiring every catalog kata to declare semantic grading with all migration proofs green under remote verification and deployment.

- **Avoid**: "Migration done", flag-flip complete
- **Durable Owner**: `practice-catalog` and `sandbox-evaluation` (catalog and evaluation gates)
- **Invariants**: Requires empty legacy membership, cohort-wide authoring fixtures, zero scanner errors, golden and starter evidence for every kata, green remote verification and deployment; only then may the deferring umbrella issue and pending verification state be closed.

### Software Design & Pattern Architecture

### Design Pattern Kata
A structured programming exercise focused on eliminating an architectural code smell or anti-pattern by applying an idiomatic design pattern (GoF classic or modern language-native replacement).
- **Avoid**: Toy kata, theoretical quiz, boilerplate challenge
- **Durable Owner**: `practice-service` (persisted in challenges catalog)
- **Invariants**: Must start with a compiling baseline containing verified architectural smells; public behavioral contracts verified by unit tests must remain green across refactoring; must specify deterministic structural AST verification constraints.

### Anti-Pattern Refactoring Seam
A bounded coupling point in existing codebase logic (such as procedural branch cascades, tight vendor SDK coupling, or mutable global state) targeted for polymorphic decoupling without breaking public contracts.
- **Avoid**: Greenfield rewrite, patch, quick fix
- **Durable Owner**: `practice-service` (persisted in kata manifest)
- **Invariants**: Must preserve external method signatures and return types; must eliminate targeted smell without introducing cascading contract breaks.

### Structural AST Invariant
A deterministic compile-time syntax rule asserting that candidate code adheres to a specific architectural shape (such as delegation over inheritance, sealed type matching, or port-adapter boundary) rather than mimicking behavior via procedural shortcuts.
- **Avoid**: Heuristic lint, regex check, manual code inspection
- **Durable Owner**: `sandbox-execution-service` (evaluated in Gate 2)
- **Invariants**: Pure in-memory AST verification (<5ms execution); zero network calls; failure halts evaluation before LLM judging.

### Overengineering Sentinel
An evaluation check and Socratic AI prompt penalizing unnecessary pattern complexity where simpler language features provide superior readability and performance.
- **Avoid**: Dogmatic pattern enforcement, pattern zealotry
- **Durable Owner**: `ai-tutor-service` (prompt directives and rubric scorecards)
- **Invariants**: Must reward language-native primitives (lambdas, records, pattern matching) over multi-class GoF hierarchies when functional requirements do not justify polymorphism.

### Live Session & Transport
- **Fast-Handoff VAD:** A hybrid speech boundary signaling mechanism (`{ realtimeInput: { audioStreamEnd: true } }`) dispatched upon candidate speech cessation to eliminate Gemini Live silence accumulation stalls without corrupting WebSocket frames.
- **LiveSessionAggregate:** An encapsulated domain entity managing the lifecycle of a real-time multimodal session (watchdog timers, upstream transport port, downstream client socket, state machine, turn custody).
- **SessionTurnState:** Package-private mutable turn-custody collaborator hidden inside `LiveVoiceSession` so internal streaming mechanics never leak as a public data bag.
- **LiveSessionBlueprint:** An immutable pre-flight session artifact containing resolved configuration, system directives, tool schemas, upstream setup builder, and Turn 0 greeting builder assembled before upstream connection opens.
- **ChallengeSubmissionRepository:** Persistence owner for coding challenge manifests, canonical challenge identity resolution, and versioned evaluation verdict storage.
- **Anemic Data Bag:** An anti-pattern where an object exposes dozens of mutable public fields without encapsulation or invariant protection (banned in public interfaces).
- **Turn 0 Lockdown:** Architectural invariant preventing AI evaluators from submitting grading verdicts before the candidate has spoken during the greeting phase.
- **LlmGatewayClient:** Single backend outbound AI inference port unifying chat text and structured completions, pre-first-token tutor streaming, speech audio synthesis, and text embeddings over an injectable outbound transport adapter.
  - *Avoid*: Ad-hoc network client wrappers, per-route retry loops, duplicated host fallback helpers
  - *Durable Owner*: `backend-ai-gateway` (stateless outbound inference relay delegating key rotation to the proxy gateway)
  - *Invariants*: All inference traffic traverses one port with caller cancellation propagation and local container failover; transient throttling retries on streams run strictly before emitting the first token byte; non-critical embedding lookups use zero retries and fall back deterministically.
- **UpstreamLiveChannel:** Single stateful owner of the backend live audio upstream socket satisfying the upstream transport port and encapsulating proactive rotation handoffs, silence clamping, non-speech recovery, and turn telemetry sealing.
  - *Avoid*: Public socket mutations on shared session bags, circular router and handoff collaborators
  - *Durable Owner*: `LiveVoiceSession` (per-session live audio channel custody)
  - *Invariants*: All upstream frame writes pass strictly through the upstream transport port; raw upstream connections never escape the channel; rotation swaps standby connections atomically without dropping active turns or replaying speech.
- **Slim Live Handshake Barrier:** Deterministic two-phase live session startup invariant where the connection request carries compact routing and calibration scalars while rich scenario, compliance, and whiteboard context arrive once in the opening initialization control frame behind a bounded readiness wait.
  - *Avoid*: Oversized multi-kilobyte connection requests, duplicated request and frame fields, blind startup queue races
  - *Durable Owner*: `LiveVoiceSession` and client live transport supervision
  - *Invariants*: Connection requests remain compact below header overflow bounds; session startup awaits the opening initialization control frame deterministically when flagged before assembling the upstream model configuration.
- **AudioBackendPort:** Minimal hardware abstraction seam isolating client real-time audio playout queue, gain safety, and physical buffer drain lifecycle from concrete browser audio worklets and mobile single-sink speakers.
  - *Avoid*: White-box internal worklet inspection in tests, dead speaker-mute or ducking shims
  - *Durable Owner*: `frontend-audio-playout`
  - *Invariants*: Dual-sided playout completion fires once per drained turn; tactile barge-in flushes worklet ring buffers while keeping nominal playout gain intact; microphone muting stays independent of AI voice playout.
- **TopologySimulationKernel:** Pure in-memory System Design queueing simulation and topology linting engine exposing continuous tick metrics, discrete-event scenario evaluation, and structural fault analysis behind a side-effect-free interface shared by thin background hosts.
  - *Avoid*: Duplicated queueing math across worker scripts, parallel standalone graph analyzers
  - *Durable Owner*: `frontend-system-design-kernel`
  - *Invariants*: Cache miss propagation always honors the evaluated cache hit ratio; background hosts hold zero domain math and act strictly as message relays; both simulation modes and topology linting run deterministically without worker mocks.
- **QuestionEvaluationService:** Deep conceptual Q&A grading and outcome persistence coordinator decoupling `LlmGatewayClient` text judging from atomic `QuestionEvaluationRepository` persistence, FSRS-5 scheduling, deficit decay, and error-gap recording under normalized multi-tenant `userId`.
  - *Avoid*: Duplicated 3-step memory cascades across HTTP routes and voice tools, `'anonymous'` vs `'default_user'` tenant mismatches
  - *Durable Owner*: `backend-evaluation-pipeline`
  - *Invariants*: Evaluation persistence, FSRS update, deficit decay, and gap creation always share one canonical `userId`; voice tool handlers invoke persistence without pulling in HTTP text-judging prompts.
- **LivePromptComposer:** Pure declarative live voice system-prompt builder taking pre-resolved session configuration and optional `PreResolvedHrContext`, eliminating synchronous disk I/O at composition time.
  - *Avoid*: 50-field untyped parameter bags, single-caller prompt pass-throughs, silent tool-directive omissions in mock branches
  - *Durable Owner*: `LiveSessionBlueprintBuilder`
  - *Invariants*: All mock-interview branches (including `socratic_tutoring` and `customPromptOverride`) emit both Turn 0 Lockdown and `LIVE_TOOL_CAPABILITY_DIRECTIVES`; composer runs zero filesystem reads.
- **CatalogSeeder & DatabaseBootstrap:** Explicit SQLite lifecycle initializer and single-transaction catalog seeder validating externalized JSON coding/mutation challenges against shared `CodingChallengeSchema` with disjoint `TST` / `DP` / `LLD` task-code partitioning.
  - *Avoid*: Import-time auth deletions inside index helpers, looping task-code updates that overwrite `DP-xx` with `LLD-xx`, huge inline TS seed blobs pinned in V8 heap
  - *Durable Owner*: `backend-catalog-persistence`
  - *Invariants*: Repeated catalog seeding preserves `DP-01..DP-N`, `TST-01..TST-N`, and contiguous `LLD-01..LLD-N` idempotently; `:memory:` test DBs initialize cleanly without disk side effects.
- **TutorTransportPort:** Injectable client-side AI Copilot transport abstraction unifying `streamChat`, `fetchHint`, and `groundRule` onto one canonical `TutorActiveContext` envelope with `AbortSignal` propagation and live persona forwarding.
  - *Avoid*: Dual legacy vs polymorphic request builders, hardcoded `'middle_scaffold', 2` hint parameters, uncancellable hint/grounding requests
  - *Durable Owner*: `usePracticeTutorStore`
  - *Invariants*: All 5 arenas emit and consume `TutorActiveContext`; all 5 compass rule catalogs resolve identically on frontend and backend with AST leak guarding.
- **useVoiceConfigStore:** Single consolidated Zustand store and versioned storage adapter unifying runtime voice config and persisted client preferences while eliminating `CustomEvent` buses and module-global caches.
  - *Avoid*: Render-phase `localStorage`/event side effects inside React `setState` updaters, 10 fragmented `localStorage` keys
  - *Durable Owner*: `frontend-voice-config`
  - *Invariants*: Legacy v1 keys migrate once deterministically on hydration; browser storage access stays guarded for headless Node contract tests.

### Company Preparation & Relational Data Engines
- **Arena Pre-Hydration Envelope:** A typed normalization layer in `arenaNavigator.ts` unwrapping backend manifest envelopes (`{ challenge, savedDraft }`) before passing them to arena stores, preventing blank workspaces.
- **Curated Company Practice Track:** A company-specific view in the Practice Catalog filtering challenges by hiring pipeline relevance (`raiffeisen_code_review`, `machine_coding`).
- **Omnipresent Arena Copilot Provider:** Root-level lifecycle encapsulation (`PracticeVoiceProvider` at application root) guaranteeing zero "Voice Temporarily Unavailable" crashes across all six pipeline stages.
- **Curated Company Pipeline:** A company-specific Directed Acyclic Graph (DAG) projection over canonical assessment entities (Questions, Katas, Bug Hunts, System Design, Voice Mock) mapping directly to the company's hiring pipeline stages.
- **PGlite WASM SQL Sandbox:** An in-browser WebAssembly instance of PostgreSQL 16 (`@electric-sql/pglite`) executing SQL challenges client-side with 0 MB server RAM overhead and 100% PostgreSQL SQL dialect fidelity.
- **Company Readiness Index (CRI):** A telemetry-backed weighted score ($CRI \in [0\%, 100\%]$) computing candidate readiness for a specific employer's technical bar across cultural fit, live coding, code review, SQL, and system design.
- **Product Engineer Archetype:** An engineering mindset valuing end-to-end ownership (from product problem definition, metrics like TTM and Pain Index, through shift-left automated testing, to production monitoring and incident response) rather than siloed backend code implementation.
- **Omnipresent AI Copilot:** A unified, cross-arena headless pair-programming engine (`useTutorStore`, `TutorDrawer`) that dynamically ingests active workspace context (code, SQL, compiler output, company DNA) without code duplication.
- **Take-Home Project Lab:** An interactive post-mortem simulator evaluating real candidate pull requests against enterprise production standards, identifying concurrency race conditions and atomic SQL anti-patterns.
- **Socratic Scaffold Ladder:** A pedagogical prompt progression (Tier 1 Nudge -> Tier 2 Architecture Scaffold -> Tier 3 Invariant Deep Dive) preventing premature solution leakage while maximizing candidate cognitive development.
- **Unified Arena IDE Shell:** Full-viewport (`100dvh`) workbench layout mode in Practice IDE and Bug Hunt Workbench (`isPracticeIdeActive` / `isBugHuntIdeActive`) that suppresses global multi-studio navigation (`StudioHeader`) and outer bottom padding (`pb-24`), consolidating workspace navigation (`ArenaSwitcherMenu`), timer, compass/radar, and co-pilot triggers into a single `48px` arena bar.
  - *Avoid*: Stacked multi-row headers, `overflow-x-hidden` ancestors breaking sticky headers, floating pills colliding with action footers
  - *Durable Owner*: `frontend-practice-arena`
  - *Invariants*: Entry scroll offset stays `0`; zero header/footer clipping across `1440px`, `1280px`, and `390px`; global bars stay `<= 12%` of viewport height.
- **Stealth Co-Pilot Mode:** Workspace state where a configured and running `AI-Напарник` session (text or Gemini Live voice) stays connected while all drawer, HUD, and floating voice UI visuals are hidden, leaving only a single non-floating restore/status control inside the `48px` arena top bar.
  - *Avoid*: Un-dismissible floating pills (`AmbientVoicePill`) covering primary CTA buttons or disconnecting live voice WebSockets when hiding UI
  - *Durable Owner*: `usePracticeTutorStore` (`isCopilotStealth`) and `PracticeArenaHeader`
  - *Invariants*: Toggling stealth mode never terminates `PracticeVoiceProvider` audio or SSE streams; reopening restores full chat/voice state immediately.
- **Truth-in-Telemetry Invariant:** Frontend presentation contract forbidding static placeholder benchmarks (hardcoded radar scores or mirrored Golden Master diffs), celebratory passes on failed tests/gates, and non-violation sentinel items styled as warnings.
  - *Avoid*: Hardcoded `88%` radar fixtures, fake `100% match` diffs, `isPassed` ignoring `failCount > 0`, `110%` weight sums
  - *Durable Owner*: `frontend-practice-telemetry`
  - *Invariants*: Clean AST state renders zero warning icons; `PracticeEvaluationModal` fires pass/confetti strictly when compilation, tests, Loom safety, and score gates all pass; pre-run benchmarks explicitly display empty/not-run state.
- **Adaptive Workbench Grid:** Single `display: grid` shell in `PracticeArenaWorkspace` (3-column) and `BugHuntArena` (2-column `computeTwoColumnWorkbenchTracks`) driven by CSS custom properties (`--spec-w`, `--copilot-w`) and accessible `role="separator"` drag sashes that coordinate panes without per-frame React re-renders or width thrashing.
  - *Avoid*: Hardcoded competing `md:w-[%]` + `w-[px]` flex widths, `window.innerWidth` resize hacks without clamping, unkeyboardable drag dividers
  - *Durable Owner*: `workbenchLayoutKernel` (`frontend-practice-arena`)
  - *Invariants*: Central `WorkspaceEditor` track never shrinks below `MIN_EDITOR_WIDTH_PX` (`420px` when auto-collapse triggers, `380px` hard clamp on drag); drag motion commits live to CSS variables via `requestAnimationFrame` and persists state once on `pointerup`.
- **Mode-Coupled Dock Memory:** Independent width profiles inside `PracticeCopilotDock` for conversational prose (`Напарник`: `380px` default) versus wide code/diff/architecture canvases (`Доска ИИ`: `520px` default and `50%` expandable preset), preventing chat bubbles from stretching overly wide and diffs/diagrams from wrapping awkwardly.
  - *Avoid*: Single shared fixed `380px` rail for both text chat and wide Java diffs; full-screen whiteboard overlays that occlude the user's editor
  - *Durable Owner*: `usePracticeTutorStore` + `PracticeCopilotDock`
  - *Invariants*: Toggling `Напарник <-> Доска ИИ` smoothly restores each tab's stored/preset width; expanding `Доска ИИ` never covers the active `WorkspaceEditor`.
- **Spatial Spec Rail:** Unified single-source-of-truth collapse state (`isSpecCollapsed`) shared by the inline left-pane chevron trigger (`Ctrl+B`), left-edge `32px` vertical restore rail (`Спецификация`), and header `Focus Mode` toggle, with automatic collapse when expanding `Доска ИИ` would crush the center editor.
  - *Avoid*: Separate `isFocusMode` and `isSpecCollapsed` booleans that drift out of sync; adding redundant 4th collapse arrows to the right Co-Pilot rail
  - *Durable Owner*: `usePracticeTutorStore` + `PracticeArenaWorkspace`
  - *Invariants*: `Focus Mode` header active state strictly equals `isSpecCollapsed === true`; manual expand of Spec works in one click from the vertical left rail.
