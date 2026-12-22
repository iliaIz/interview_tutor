# Wave 20 — Testing & Mutation Arena Research Intake

Research-only intake for expanding the Testing & Mutation Arena with ~30 Senior katas. **No source, runner, Docker, JSON catalog, or UI changes have been made.** All documents were produced by read-only repository inspection plus distillation of 7 Deep Research reports (`docs/roadmap/wave_20_testing_arena_research_intake/reports_prose/`, original ZIP extracts in `tmp/reports_extracted/`).

## Reading Order

1. **[`01_baseline_capability_audit.md`](01_baseline_capability_audit.md)** — Code-verified As-Is state at HEAD `fcdc269`: 42-kata catalog, exact sandbox limits (`384 MB` container, `-Xmx128m` prod heap, `512` PIDs, no network, `2500 ms` test timeout), stub fidelity gaps, registry-vs-code drift, hardcoded verification debt.
2. **[`02_research_synthesis.md`](02_research_synthesis.md)** — Critical verdict on the "JUnit 5 / AssertJ / Mockito golden standard" premise, per-report synthesis, empirical anchors, cross-report contradictions and resolutions, open evidence gaps.
3. **[`03_runtime_fidelity_adr.md`](03_runtime_fidelity_adr.md)** — Proposed runtime ADR: hybrid two-tier strategy (pure JDK + generic stub enhancements now; real-classpath JAR bundles only after measured remote-CI spikes). Includes capability decision matrix, spike plan S1–S4, acceptance thresholds, and migration rules.
4. **[`04_portfolio_map_30_katas.md`](04_portfolio_map_30_katas.md)** — Proposed 30-kata portfolio across 7 capability planes (21 Wave A + 9 conditional Wave B), dedup disposition against existing 42 katas, platform enablers P1–P8, and staged delivery gates.
5. **[`05_research_to_delivery_pipeline.md`](05_research_to_delivery_pipeline.md)** — Why the naive "meta-prompt → N prompts → tasks" chain fails, evidence-gated Gate A–E pipeline, corrected fallback meta-prompt, anti-debt guardrails.

## Research Digests (`digests/`)

Each digest preserves the source report's core thesis, numeric/empirical facts with primary-source identifiers, exact feasibility tags (`[IN-SANDBOX-NOW]`, `[GENERIC-STUB-ENHANCEMENT]`, `[REAL-CLASSPATH-SPIKE]`, `[OUT-OF-SCOPE-INFRA]`), five L3 blueprints, failure catalog, contradictions, and repo-reuse mapping.

| Report | Digest | Theme |
|---|---|---|
| 01 | [`digests/01_concurrency_loom.md`](digests/01_concurrency_loom.md) | Concurrency, Java 21 virtual threads, JFR/ThreadMXBean, executable architecture fitness |
| 02 | [`digests/02_time_random_async.md`](digests/02_time_random_async.md) | Deterministic time/DST, RFC 9562 UUIDv7, virtual time, retry/outbox/idempotency |
| 03 | [`digests/03_boundary_slices.md`](digests/03_boundary_slices.md) | In-process boundary slices: HTTP/RFC 9457, Jakarta Validation, Jackson, offline schema contracts |
| 04 | [`digests/04_junit_platform.md`](digests/04_junit_platform.md) | JUnit 5/6 platform architecture, extension/lifecycle traps, parameterized/dynamic/generative suites |
| 05 | [`digests/05_test_adequacy.md`](digests/05_test_adequacy.md) | Test adequacy, RIPR semantic mutants, `jdk.compiler` AST test-smell detection, AI-age review rubrics |
| 06 | [`digests/06_mockito5.md`](digests/06_mockito5.md) | Mockito 5 interaction engineering, command/query boundary, Proxy-stub vs inline ByteBuddy evolution |
| 07 | [`digests/07_sociable_review.md`](digests/07_sociable_review.md) | Sociable unit testing, transactional in-memory fakes, contract tests, builders, refactoring-resilient seams |

## Headline Conclusions

- **Premise verdict:** keep JUnit 5/AssertJ/Mockito as transversal baseline literacy, but do not clone existing Mockito/JUnit shapes; real Senior signal is oracle adequacy (RIPR), boundary/seam choice, determinism, sociable clusters/fakes, concurrency/architecture diagnostics, and deterministic review/repair of AI-greenwashed suites.
- **Runtime verdict:** hybrid. 21 Wave A katas fit on the existing JDK 21 JVM with generic stub enhancements + `jdk.compiler` AST grading. 9 Wave B katas require measured remote-CI spikes (JUnit 6.1.3 + AssertJ 3.27.7; Mockito 5.25.0 inline; Spring standalone + Jackson + Hibernate Validator + offline schemas) because all public memory/latency figures are analytical models, not container measurements, and production runs at `-Xmx128m`.
- **Blueprint disposition:** 35 report blueprints → 30 new katas + 2 in-place upgrades of existing katas (`TST-41`/`TST-42` after real-classpath spike) + 3 dropped duplicates of existing katas (TST-27, TST-17/23, TST-18).
- **Platform prerequisites (P1–P8):** AST scanner, weighted `70/15/15` semantic grading with explicit-vs-crash attribution, starter-test repair mode, removal of kata-specific runner source hacks, Wave A stub parity, catalog de-hardcoding, spike harness, docs/rubrics.
- **Verification constraint:** no local builds/tests/typechecks; any spike or implementation proceeds on a feature branch via GitHub Actions / `remote-verify` after user confirmation.

## Status

- **Completed:** read-only baseline audit, 7 digests, cross-report synthesis, runtime ADR proposal, 30-kata portfolio proposal, pipeline document.
- **Contract specs authored** in [`docs/architecture/specs/`](../../architecture/specs/README.md):
  - Spec 72 (`72_EVALUATION_CORE_V2.md`) and Spec 73 (`73_CATALOG_CONTRACT_V2.md`) — evaluation core and catalog contract v2; T01–T10 implemented and merged.
  - Spec 74 (`74_STARTER_TEST_AUTHORING_MODE.md`) — P3 starter/repair mode, assertion probe, refactor-resilience probe, offline authoring gates.
  - Spec 75 (`75_WAVE_A_STUB_PARITY.md`) — P5 Wave A stub parity.
  - Spec 76 (`76_REAL_CLASSPATH_SPIKE_HARNESS.md`) — P7 remote-CI spike harness and S1–S4 gates.
  - Spec 77 (`77_COMPACT_MUTANT_REPRESENTATION_V2.md`) — compact mutant representation v2 (additive, no Contract).
  - Spec 78 (`78_SEMANTIC_V2_CANDIDATE_CONTRACT_AND_WAVE_A_KATAS.md`) — P8 rubric/prompt/telemetry + 21 Wave A katas (`TST-43..TST-63`).
  - Spec 79 (`79_WAVE_B_KATAS_AND_IN_PLACE_UPGRADES.md`) — spike-gated Wave B katas + U1/U2 in-place upgrades.
- **Pending (no tickets/code/JSON yet):**
  - `/to-tickets` decomposition and remote-CI implementation of Specs 74–78.
  - Spec 76 spike runs on remote CI; PASS/FAIL evidence reports under `spikes/`.
  - **Spec 76 optional S4 (ArchUnit `1.5.1`) - skipped by recorded decision:** S4 was gated on proving the Spec 75 4.6 in-memory constant-pool/`Code` bytecode classifier insufficient for Plane 1 #3 fidelity. That classifier is not yet implemented (T21/T22) and Spec 75 explicitly forbids loading an external ArchUnit JAR, so insufficiency has never been demonstrated; S4 is also non-gating decision input only. The S3 report markdown repeats this decision, and no `s4_*` job/report exists.
  - Spec 79 only after spike PASS; honest defer on FAIL without surrogate stubs.
  - **Final phase, after all 74–79 work:** separate grilling/ADR/tickets to migrate the existing legacy 42 katas from `legacy_percentage` to `semantic_v2`. Not part of Specs 74–79 and not started automatically.
- **Open decision gates (not decided silently):** post-spike ADR for production timeout (`2500 ms`) and heap (`-Xmx128m`); Refactor-Resilience Probe scoring consequence (observe-only until a decision); Wave B deferral policy on FAIL.
