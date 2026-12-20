# Research-to-Delivery Pipeline & Corrected Meta-Prompt

> Purpose: replace the naive "meta-prompt -> N research prompts -> implementation tasks" chain with an evidence-gated pipeline that cannot silently scale simulator quirks, duplicate existing katas, or promise libraries that do not fit the sandbox.

## 1. Why the naive chain fails (root causes)

1. **It starts from a solution-shaped prompt.** "Generate 30 Senior JUnit 5/AssertJ/Mockito katas" pre-commits to one capability plane and to the current simulator. Research then rationalizes the premise instead of challenging it.
2. **It has no baseline fidelity gate.** A prompt written before auditing the 42 existing katas and the sandbox cannot know that:
   - Mockito is a custom JDK Proxy subset, not Mockito 5;
   - JUnit/AssertJ/ArchUnit/Awaitility/MockMvc/Jackson are hand-written partial stubs;
   - `MutantTargetResolver` still contains kata-specific source rewrites;
   - `TestQualityScanner` has no type information;
   - 384 MB RSS / 128 MB heap / 512 PIDs / no network / 2500 ms per test are hard limits.
3. **It requests tasks before research is adjudicated.** Deep Research reports are plausible hypotheses, not implementation orders. Unadjudicated blueprints create duplicate katas, impossible runtime assumptions, and debt.
4. **It generates N prompts in one shot from a meta-prompt.** Prompts produced by a single authoring pass tend to overlap conceptually, reuse the same vocabulary, and embed leading assumptions. Orthogonal prompts must be authored against verified gaps and tested for overlap.
5. **No kill criteria / no feedback loop.** A blueprint that fails a memory spike, cannot be graded semantically, or breaks existing 42 katas must be rejected or deferred, not patched with hardcoded runner exceptions.

## 2. Evidence-Gated Pipeline

```
[Phase 0] Baseline & Fidelity Audit (DONE: docs/.../01_baseline_capability_audit.md)
    |
    v  Gate A: gap matrix is empirical, code-referenced, deduped against 42 katas
[Phase 1] Runtime ADR + minimal spikes in remote CI (never local VPS)
    |
    v  Gate B: measured RSS/Metaspace/p95 latency/stillborn claims; classify every capability
[Phase 2] Author 7 orthogonal research prompts directly from verified gaps
    |
    v  Gate C: no overlap, no leading answers, canonical 6 sections, protocol fences
[Phase 3] Independent Deep Research -> adjudication matrix (inputs, not orders)
    |
    v  Gate D: accept/reject/defer each blueprint; lock capability-first portfolio + platform enablers
[Phase 4] Capability-first delivery in vertical planes (platform enablers first)
    |
    v  Gate E: per-plane two-sided golden gate + budget telemetry + regression on existing 42
[Phase 5] Feedback: candidate telemetry, mutant survivor triage, prompt/report refresh only on evidence
```

### Phase 0 — Baseline & Fidelity Audit (already completed)
Output: `01_baseline_capability_audit.md`.
Exit criteria:
- exact catalog inventory and feature coverage;
- code-verified runtime constraints and simulator gaps;
- known registry-vs-code drift listed;
- no new kata prompt may be written before this gate passes.

### Phase 1 — Runtime ADR & Minimal Spikes
Every capability candidate receives exactly one tag:
- `[IN-SANDBOX-NOW]` — runs on current JDK 21 + existing stubs without semantic lies.
- `[GENERIC-STUB-ENHANCEMENT]` — a library-agnostic extension to existing stubs with fidelity tests; no kata-specific branches.
- `[REAL-CLASSPATH-SPIKE]` — an offline, shared-parent classpath candidate that MUST be measured in remote CI first (RSS peak, Metaspace, cold start, p95 per-test, `pids_limit` headroom, classloader cleanup, 1,000-run soak for inline agents).
- `[OUT-OF-SCOPE-INFRA]` — violates hard platform constraints (Docker/Testcontainers, network daemons, full Spring context per mutant, >2500 ms startup, etc.); do not schedule as a kata.

Spike discipline: build in a feature branch, run `remote-verify`; never compile or download/build on the VPS. A spike that cannot prove a comfortable margin under 384 MB / 2500 ms is demoted to `[GENERIC-STUB-ENHANCEMENT]` (if semantics stay honest) or rejected.

### Phase 2 — Orthogonal Research Prompt Suite
Prompts are authored from verified gaps, one per orthogonal capability plane, and each follows `deep-research-prompt-crafting`:
- canonical six sections;
- zero anchoring (no "Option A vs Option B", no assumed libraries or versions);
- explicit physical/protocol fences (Java 21 LTS, memory/CPU/no-network/2.5s, offline classpath);
- primary-source obligations and explicit epistemic caveats;
- feasibility tags and contradiction reporting;
- bounded blueprints (typically 5 per report) with mutants and runtime risks.

Gate C overlap check: for every pair of prompts, compare unit of behavior, protocol/runtime boundary, observation oracle, and primary evidence domain. If two prompts share more than one of these dimensions, merge or split until orthogonal.

### Phase 3 — Adjudication (Reports Are Inputs, Not Orders)
Adjudicate each blueprint against:
1. **Dedup vs 42 existing katas** (behavioral unit + mutant family, not title).
2. **Fidelity:** would the test still be correct and valuable if run against real JUnit/AssertJ/Mockito/Spring? If it only passes on simulator quirks, reject.
3. **Feasibility tag & measured budget** (Gate B).
4. **Root-cause educational value:** does it teach a transferable competency or API trivia?
5. **Grading capability:** can the platform grade it without regex/structural hacks? If not, add a platform enabler first.
6. **Contradiction resolution:** keep explicit trade-offs in the ADR; do not silently flatten disagreements.

### Phase 4 — Capability-First Delivery
Two workstreams, sequenced so content never outruns platform truth:

**Workstream P (Platform enablers, before or alongside first new planes — canonical numbering ratified 2026-12-19, see ADR 0007):**
- P1: Replace `TestQualityScanner` regex/lexical rules with `jdk.compiler` AST + type resolution (zero new JARs), fail-closed on analysis unavailability.
- P2: Upgrade grading from raw kill count to semantic oracle scoring (explicit assertion kills, crash-only kill detection, oracle diversity, warning penalties) with backward compatibility for existing 42.
- P3: Authoring and starter-test repair mode (pre-populated starter tests, baseline assertion-execution probe, authoring quality gates).
- P4: Remove kata-specific source rewriting from `MutantTargetResolver`; replace with one explicit compiler-AST allowlisted seam applied identically to baseline and mutants.
- P5: Stub parity where needed (`STRICT_STUBS`, `doAnswer`, `doNothing`, `assertArg`, recursive interface proxy spy, `@InjectMocks`, generic `@Captor`); each with fidelity tests against real-library behavior.
- P6: Replace hardcoded 42/30/8 shard/archetype assertions and frontend arrays with schema/catalog-driven constants; keep a golden-gate baseline snapshot for regression.
- P7: Optional real-classpath pre-warm spike (`JUnit Platform 6.1.3` + `AssertJ 3.27.7` + `Mockito 5.25.0` subset) after measured budget plan; never enable without soak.
- P8: Docs, rubrics, and per-kata runtime-tier metadata.

**Workstream K (Kata planes, 5 katas each once portfolio accepted):**
- each plane = production-faithful Java 21 sources + 4–5 real semantic mutants + starter/golden tests + review rubric + cross-plane dedup note.
- starter must fail threshold (or 0% where intended), golden must be 100%, zero stillborn, scanner valid, measured budget OK, existing 42 unchanged.

**Gate E per plane:**
- two-sided golden gate green in remote CI;
- scanner AST clean on golden; targeted rule fixtures pass;
- measured per-test p95 and peak memory within budget;
- no new hardcoded task counts or kata-specific runner patches;
- docs/functional registry updated with rationale, hypotheses, failure modes.

## 3. Corrected Meta-Prompt (inline fallback)

Use this only if direct authoring of the 7 orthogonal prompts is not possible. It forbids premise-capture, demands baseline evidence, and returns a prompt program, not tasks.

```text
You are a Staff test-platform architect and research program designer.
Your job is NOT to write 30 katas, and NOT to assume that JUnit 5 + AssertJ + Mockito is the complete "golden standard" for Senior Java test engineering.

CONTEXT (verified, treat as hard constraints):
- Platform: InterviewPrep AI Testing & Mutation Arena, Java 21 LTS resident sandbox.
- Hard runtime envelope: 384 MB container memory, 128 MB JVM heap (-Xmx128m, SerialGC), 512 PIDs, no outbound network, no Docker, read-only filesystem with 32 MB /tmp tmpfs, 2500 ms per-test timeout.
- Existing catalog: 42 katas (6 L0 + 6 L1 + 30 L3 across 6 archetypes). Existing tests compile against hand-written source-level library stubs, not real JUnit/AssertJ/Mockito/Spring JARs.
- Baseline audit artifact: docs/roadmap/wave_20_testing_arena_research_intake/01_baseline_capability_audit.md (read it first if available; otherwise treat the constraints above as binding and state missing inputs).
- Candidate constraint: candidates edit only production-like *Test.java files against frozen production code; tests run in-process, repeatedly, in parallel worker threads.

TASK:
Design a decision-grade research program that could safely expand the arena by ~30 Senior-level katas. First challenge the premise and identify root-cause constraints. Then produce:
1. A capability-gap map: for each candidate capability plane, state the verified gap vs existing 42 katas, the transferable Senior competency, and why it is not merely more of the same Mockito/JUnit shape.
2. An orthogonality test proving the proposed research prompts do not overlap (dimension: unit of behavior, runtime/protocol boundary, observation oracle, primary evidence domain).
3. 5-7 self-contained Deep Research prompts, each independently runnable against frontier research capability. Every prompt MUST:
   - use the canonical 6-section structure from deep-research-prompt-crafting;
   - be zero-anchored: do not name preferred libraries/solutions, do not present pre-baked Option A/B comparisons, do not ask to validate a conclusion;
   - state physical/protocol fences (Java 21 LTS, memory/CPU/time/no-network, offline shared classpath, resident JVM, per-test 2500 ms);
   - demand primary sources, empirical measurements where available, explicit epistemic caveats, and contradictions;
   - classify every technique/blueprint with exactly one feasibility tag: [IN-SANDBOX-NOW], [GENERIC-STUB-ENHANCEMENT], [REAL-CLASSPATH-SPIKE], [OUT-OF-SCOPE-INFRA];
   - request a bounded set of production-like L3 blueprints with concrete semantic mutants, candidate-test strategy, runtime risks, and dedup notes against existing katas.
4. An adjudication rubric and delivery gates: baseline/fidelity audit -> runtime ADR + minimal remote-CI spikes -> prompt suite orthogonality review -> adjudicated blueprint acceptance -> capability-first vertical delivery -> two-sided golden gate.
5. For each proposed research area, include kill criteria and what would make us reject or defer it (including budget breach, simulator-quirk reliance, ungradable by AST/semantic oracle, or duplication).

FORBIDDEN:
- Do not output implementation tickets or code patches.
- Do not recommend Docker/Testcontainers/network daemons or full Spring context boot per mutant.
- Do not assume JUnit 5/AssertJ/Mockito are complete or that custom stubs are faithful.
- Do not hide uncertainty behind confident library names or version numbers.
- Do not produce overlapping prompts or generic "test best practices" prompts.

OUTPUT FORMAT:
A. Critical premise assessment (succinct).
B. Gap map table.
C. Orthogonality matrix.
D. Each research prompt in its own fenced block, with title, scope, non-goals, and required evidence.
E. Adjudication rubric + gates + kill criteria.
```

## 4. Direct Prompt Authoring Recommendation

Prefer authoring the 7 prompts directly from the baseline gaps + the 7 reports rather than running the meta-prompt through another stochastic hop. The meta-prompt above is a fallback/audit template; direct prompts eliminate meta-prompt anchoring, keep each plane independent, and make overlap review explicit. The prompt suite should be persisted alongside this document when authored.

## 5. Guardrails Against New Debt

- No kata-specific branches in the runner or mutation application (`RiskValuationEngine`, `Mockable*` string rewrites are debt to retire).
- No reliance on unmeasured `[REAL-CLASSPATH-SPIKE]` capabilities; measurements must come from remote CI, not analytical models.
- No source changes from Deep Research reports without adjudication and registry decision logging.
- No local builds/tests/typechecks; all verification goes through feature branch + `remote-verify`.
- Every new stub API gets a fidelity test against documented real-library behavior; every new grading rule gets positive and negative fixtures.
- Keep existing 42 katas green throughout platform changes; use a golden baseline snapshot before changing hardcoded catalog verification.
