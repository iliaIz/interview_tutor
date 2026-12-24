# Wave 20 — Testing & Mutation Arena Research Intake

Research-only intake for expanding the Testing & Mutation Arena with ~30 Senior katas. **No source, runner, Docker, JSON catalog, or UI changes have been made.** All documents were produced by read-only repository inspection plus distillation of 7 Deep Research reports (`docs/roadmap/wave_20_testing_arena_research_intake/reports_prose/`, original ZIP extracts in `tmp/reports_extracted/`).

## Reading Order

1. **[`01_baseline_capability_audit.md`](01_baseline_capability_audit.md)** — Code-verified As-Is state at HEAD `fcdc269`: 42-kata catalog, exact sandbox limits (`384 MB` container, `-Xmx128m` prod heap, `512` PIDs, no network, `2500 ms` test timeout), stub fidelity gaps, registry-vs-code drift, hardcoded verification debt.
2. **[`02_research_synthesis.md`](02_research_synthesis.md)** — Critical verdict on the "JUnit 5 / AssertJ / Mockito golden standard" premise, per-report synthesis, empirical anchors, cross-report contradictions and resolutions, open evidence gaps.
3. **[`03_runtime_fidelity_adr.md`](03_runtime_fidelity_adr.md)** — Proposed runtime ADR: hybrid two-tier strategy (pure JDK + generic stub enhancements now; real-classpath JAR bundles only after measured remote-CI spikes). Includes capability decision matrix, spike plan S1–S4, acceptance thresholds, and migration rules.
4. **[`04_portfolio_map_30_katas.md`](04_portfolio_map_30_katas.md)** — Proposed 30-kata portfolio across 7 capability planes (21 Wave A + 9 conditional Wave B), dedup disposition against existing 42 katas, platform enablers P1–P8, and staged delivery gates.
5. **[`05_research_to_delivery_pipeline.md`](05_research_to_delivery_pipeline.md)** — Why the naive "meta-prompt → N prompts → tasks" chain fails, evidence-gated Gate A–E pipeline, corrected fallback meta-prompt, anti-debt guardrails.
6. **[`06_wave_a_execution_playbook.md`](06_wave_a_execution_playbook.md)** - Owner-approved operational plan and working rules for delivering the remaining Wave A katas (`TST-44..TST-63`, T29–T39): streams, ownership, ports, risk-first spikes, verification tiers, CI batching, DoD, context protocol, metrics. Process SSOT; the contract stays in Spec 78 and the GitHub issues.
7. **[`delivery_log.md`](delivery_log.md)** - Append-only delivery history with commit SHAs, remote CI run IDs, closed issues and deviations. Current mutable state remains GitHub issues + Actions.
8. **[`07_adding_katas_guide.md`](07_adding_katas_guide.md)** - Пошаговая инструкция по добавлению новых задач (kata): контракт/metadata, design 5 мутантов и оракулов, authoring fixture, локальные гейты, коммиты/CI и закрытие issue.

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
- **Spec 76 remote-CI spike evidence completed (T40–T42):**
  - **S1 PASS:** [`spikes/s1_0a68b4c.json`](spikes/s1_0a68b4c.json) / `.md` — commit `0a68b4c`, run `51202057549`, 100/100 soak, all threshold checks green.
  - **S2a PASS (non-gating):** [`spikes/s2a_e362993.json`](spikes/s2a_e362993.json) / `.md` — commit `e362993`, run `51270198279`, 100/100 soak, 30/30 checks; opens nothing (Wave A Proxy-stub parity only). Historical [`spikes/s2a_edcf646.json`](spikes/s2a_edcf646.json) FAIL remains immutable evidence.
  - **S2b FAIL (honest):** [`spikes/s2b_74fa210.json`](spikes/s2b_74fa210.json) / `.md` — commit `74fa210`, run `51269049682`, aborted at 62/1000 (`metaspaceDeltaMb=5.13` > ±5 MB; `failedGroups: ["soak","stability"]`), all controls/cleanup/semantic checks pass.
  - **S3 PASS:** [`spikes/s3_0bece79.json`](spikes/s3_0bece79.json) / `.md` — commit `0bece79`, run `51126641477`, 100/100 soak, 33/33 checks.
  - **Spec 76 optional S4 (ArchUnit `1.5.1`) - skipped by recorded decision:** S4 was gated on proving the Spec 75 4.6 in-memory constant-pool/`Code` bytecode classifier insufficient for Plane 1 #3 fidelity. That classifier is not yet implemented (T21/T22) and Spec 75 explicitly forbids loading an external ArchUnit JAR, so insufficiency has never been demonstrated; S4 is also non-gating decision input only. The S3 report markdown repeats this decision, and no `s4_*` job/report exists.
- **Spec 79 gate analysis (T43, 2026-12-23, `npm --prefix backend run verify:spike-gates`):**
  - No Wave B/U1/U2 manifests are delivered in this ticket. The committed catalog currently contains only legacy manifests (42 katas / 8 shards, contiguous `TST-01..TST-42`; Spec 78 Wave A T28–T39 are still pending) and all 42 keep `legacy_percentage`; U1/U2 baseline entries are untouched. No `real_classpath_spike` manifest exists. A separate `/to-tickets` pass is required after this decision to create implementation tickets for PASS-eligible bundles only; FAIL/deferred bundles receive no tickets, surrogate stubs, or catalog entries.
  - Gate reads committed reports only: latest valid report per required bundle selected by highest numeric `runId`; any malformed matching report fails closed. S2a/S4 never satisfy a gate.

| Item | Target | Bundle gate | Evidence | Decision | Reason / date |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `#12` | `kata_test_sealed_mocked_construction` | S2b | [`spikes/s2b_74fa210.json`](spikes/s2b_74fa210.json) | **DEFERRED (S2b FAIL)** | Aborted at 62/1000; `failedGroups: ["soak","stability"]`; `metaspaceDeltaMb=5.13` > ±5 MB; no `MockedConstruction` surrogate — 2026-12-23 |
| `#23` | `kata_test_cron_rule_expression` | S1 | [`spikes/s1_0a68b4c.json`](spikes/s1_0a68b4c.json) | **ELIGIBLE (S1 PASS, `spikes/s1_0a68b4c.json`)** | S1 PASS (run `51202057549`); planning only, requires separate `/to-tickets` pass — 2026-12-23 |
| `#24` | `kata_test_segment_archiver_tempdir` | S1 | [`spikes/s1_0a68b4c.json`](spikes/s1_0a68b4c.json) | **ELIGIBLE (S1 PASS, `spikes/s1_0a68b4c.json`)** | S1 PASS (run `51202057549`); planning only, requires separate `/to-tickets` pass — 2026-12-23 |
| `#25` | `kata_test_freight_tariff_paramclass` | S1 | [`spikes/s1_0a68b4c.json`](spikes/s1_0a68b4c.json) | **ELIGIBLE (S1 PASS, `spikes/s1_0a68b4c.json`)** | S1 PASS (run `51202057549`); planning only, requires separate `/to-tickets` pass — 2026-12-23 |
| `#26` | `kata_test_compliance_dynamic_pipeline` | S1 | [`spikes/s1_0a68b4c.json`](spikes/s1_0a68b4c.json) | **ELIGIBLE (S1 PASS, `spikes/s1_0a68b4c.json`)** | S1 PASS (run `51202057549`); planning only, requires separate `/to-tickets` pass — 2026-12-23 |
| `#27` | `kata_test_clearing_ledger_generative` | S1 | [`spikes/s1_0a68b4c.json`](spikes/s1_0a68b4c.json) | **ELIGIBLE (S1 PASS, `spikes/s1_0a68b4c.json`)** | S1 PASS (run `51202057549`); planning only, requires separate `/to-tickets` pass — 2026-12-23 |
| `#28` | `kata_test_validation_groups_el_safety` | S3 | [`spikes/s3_0bece79.json`](spikes/s3_0bece79.json) | **ELIGIBLE (S3 PASS, `spikes/s3_0bece79.json`)** | S3 PASS (run `51126641477`); planning only, requires separate `/to-tickets` pass — 2026-12-23 |
| `#29` | `kata_test_jackson_polymorphic_money` | S3 | [`spikes/s3_0bece79.json`](spikes/s3_0bece79.json) | **ELIGIBLE (S3 PASS, `spikes/s3_0bece79.json`)** | S3 PASS (run `51126641477`); planning only, requires separate `/to-tickets` pass — 2026-12-23 |
| `#30` | `kata_test_schema_evolution_contract` | S3 | [`spikes/s3_0bece79.json`](spikes/s3_0bece79.json) | **ELIGIBLE (S3 PASS, `spikes/s3_0bece79.json`)** | S3 PASS (run `51126641477`); planning only, requires separate `/to-tickets` pass — 2026-12-23 |
| `U1` | in-place upgrade `kata_test_spring_webmvc_problem_detail` | S3 | [`spikes/s3_0bece79.json`](spikes/s3_0bece79.json) | **ELIGIBLE (S3 PASS, `spikes/s3_0bece79.json`)** | S3 PASS (run `51126641477`); manifest untouched here; requires separate `/to-tickets` pass — 2026-12-23 |
| `U2` | in-place upgrade `kata_test_jackson_financial_pan_masking` | S3 | [`spikes/s3_0bece79.json`](spikes/s3_0bece79.json) | **ELIGIBLE (S3 PASS, `spikes/s3_0bece79.json`)** | S3 PASS (run `51126641477`); manifest untouched here; requires separate `/to-tickets` pass — 2026-12-23 |

- **Decision gates (confirmed by owner 2026-12-23; recorded in T43 #335, no silent changes):**
  1. **Post-spike ADR gate (confirmed):** production parent-loader integration, heap/JVM flag changes, and timeout reconciliation require a separate approved post-spike ADR. Until then production stays `-Xmx128m` and `2500 ms`, and Spec 72 timeout authority is unchanged; a PASS report authorizes planning only and never edits production files. A `CONDITIONAL_FAIL` remains deferred until such an ADR approves the production flag diff.
  2. **Refactor-Resilience scoring gate (confirmed):** remains observe-only/telemetry-only under Spec 78; no scoring formula/threshold change (`70/15/15`) or activation.
  3. **Wave B deferral/eligibility gate (confirmed, per bundle as decided above):** `#12` deferred on S2b FAIL with no surrogate stub/manifest/shard; `#23-#27` eligible after S1 PASS; `#28-#30`, U1, U2 eligible after S3 PASS; S2a/S4 never open content. A separate `/to-tickets` pass is required to create implementation tickets for eligible bundles only.
  4. **Legacy-42 `semantic_v2` migration gate (confirmed):** deferred to a separate final phase after all Spec 74-79 work, with its own grilling/ADR/spec; all 42 legacy katas stay `legacy_percentage` (only U1/U2 are authorized in-place upgrades once ticketed).
- **Developer infrastructure decisions (owner-approved 2026-12-23):** [Spec 80](../../architecture/specs/80_SANDBOX_BUILD_FRESHNESS_DAEMON_LIFECYCLE_AND_LOCAL_VERIFICATION.md) ([#336](https://github.com/iliaIz/interview_tutor/issues/336)) records deterministic sandbox build freshness + local daemon lifecycle (T44, [#337](https://github.com/iliaIz/interview_tutor/issues/337)) and the cross-platform local verifier (T45, [#338](https://github.com/iliaIz/interview_tutor/issues/338)); tracked as separate infrastructure tickets so T23 non-goals (no Docker/heap/runtime changes) remain intact. Host-aware execution policy is recorded in `AGENTS.md` §0; remote `ai-verify.yml` remains the mandatory final gate with per-ticket commits and batched CI dispatches for locally green ticket groups.
- **Wave A delivered (T39, 2026-12-24):** Spec 78 P8 + Wave A katas `TST-43..TST-63` are delivered on `feat/wave-20-specs-74-79` (21 katas in shards `09`-`13`; derived catalog `63 katas / 13 shards`, contiguous `curriculumOrder 43..63` / `TST-43..TST-63`). Legacy 42 remain `legacy_percentage` and untouched; baseline snapshots are intentionally updated with the 21 verified Wave A additions only. P8 docs/rubrics/metadata are closed: all 21 Wave A prompts carry the `### 🧭 Рубрика ревью (P8)` block (runtime tier, RIPR, test-double discipline, maintainability & determinism, AI-audit), enforced by `verify_all_mutation_challenges.js`; ADR-0007 P8 items are recorded as verified evidence while frontmatter stays `verification: pending` until the full evidence list (Wave B / post-spike ADR) is satisfied. Functional registry appended through `2.78`; Spec 77 post-Wave-A growth validation is recorded there and in the delivery log.
- **Wave B S1 plane approved via post-spike ADR (T46, 2026-12-24):** [`ADR-0008`](../../adr/0008-s1-real-classpath-capability-profile-and-parent-loader.md) (`status: accepted`, `verification: pending`) amends ADR-0007 for the S1 bundle only and approves a capability-scoped `s1` real-classpath profile (pinned offline JUnit 6.1.3 + AssertJ 3.27.7 jars, resident platform-parent loader, disposable child loader per variant, unchanged `-Xmx128m` / 2,500 ms / 384 MB / 512 PIDs / 32 MB tmpfs / offline envelope). Only `#23-#27` (`capabilityTier: real_classpath_spike`, `junit_platform_suites`) route to it; all legacy/Wave A stub requests stay byte-identical and fail closed on unknown profile or missing jars. Implementation tickets published under Spec 79 `#302`: T46 `#339`, T47 `#340`, T48 `#341`, T49 `#342`, T50 `#343`, T51 `#344`. `#12` (S2b FAIL) stays DEFERRED; S3 (`#28-#30`, U1/U2) requires its own `/to-tickets` pass and post-spike ADR; legacy-42 migration remains pending.
- **Pending:**
  - S1 `#23-#27` implementation (T47-T51, issues `#340-#344`); S3 `#28-#30` and U1/U2 still need a separate `/to-tickets` pass and S3 post-spike ADR; `#12` remains deferred on S2b FAIL.
  - Legacy-42 `semantic_v2` migration remains an open decision gate (separate grilling/ADR/spec; not started in Wave A).
  - Separate infrastructure tickets: T44 ([#337](https://github.com/iliaIz/interview_tutor/issues/337)) and T45 ([#338](https://github.com/iliaIz/interview_tutor/issues/338)) under Spec 80 ([#336](https://github.com/iliaIz/interview_tutor/issues/336)).
