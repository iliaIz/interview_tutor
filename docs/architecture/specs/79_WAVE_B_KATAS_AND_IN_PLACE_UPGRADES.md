# Spec 79: Conditional Wave B Katas & In-Place Upgrades (#12, #23–#30, U1/U2)

> **Governing Glossary:** `Evaluation Core v2`, `Grading Contract`, `Explicit Assertion Kill`, `Crash-Only Kill`, `Oracle Diversity`, `Test Quality Finding`, `Manifest-Driven Catalog Contract`, `Catalog Capability Tier`, `Stillborn Mutant` ([GLOSSARY.md](../../../GLOSSARY.md))  
> **Governing ADR:** [ADR 0007](../../adr/0007-hybrid-runtime-and-evaluation-core-v2.md)  
> **Companion Specs:** [Spec 76](76_REAL_CLASSPATH_SPIKE_HARNESS.md) (gate reports), [Spec 73](73_CATALOG_CONTRACT_V2.md), [Spec 77](77_COMPACT_MUTANT_REPRESENTATION_V2.md), [Spec 78](78_SEMANTIC_V2_CANDIDATE_CONTRACT_AND_WAVE_A_KATAS.md)  
> **Portfolio Source:** [30-Kata Portfolio Map](../../roadmap/wave_20_testing_arena_research_intake/04_portfolio_map_30_katas.md)  
> **Domain Classification:** `Shared-Multi-Tenant` · `Internal` · conditional high-fidelity content + in-place upgrades · `<= 350L` new files

---

## 1. Intent & Workload Envelope

Deliver the **conditional** Wave B portfolio and two in-place upgrades **only after Spec 76 remote-CI spike reports pass their acceptance thresholds**:

- **S2b gate:** #12 `kata_test_sealed_mocked_construction` (Mockito 5.25.0 inline ByteBuddy + static `-javaagent`, 1,000-iteration soak);
- **S1 gate:** #23–#27 Plane 6 JUnit Platform suites/generative testing (JUnit 6.1.3 + AssertJ 3.27.7 parent-loader bundle);
- **S3 gate:** #28–#30 Plane 7 boundary slices + **U1** upgrade of `kata_test_spring_webmvc_problem_detail` + **U2** upgrade of `kata_test_jackson_financial_pan_masking` (Spring WebMvc standalone + single Jackson generation + Hibernate Validator 9.x `ParameterMessageInterpolator` + offline contract libs).

**Honest deferral:** if a required spike report is absent or not `PASS`, the mapped katas/upgrades are not authored, not stubbed with fake library semantics, not substituted with surrogate "similar" katas, and not added to the catalog. The gate is fail-closed: no report ⇒ not passed. S2a never opens Wave B; optional S4 never gates content.

### Operating Envelope

| Dimension | Contract |
| :--- | :--- |
| Entry precondition | Spec 76 report `docs/roadmap/wave_20_testing_arena_research_intake/spikes/<bundle>_<commit>.md/.json` with `verdict: 'PASS'` for the exact mapped bundle |
| Production runtime | bundles only run through the approved real-classpath parent-loader integration defined by the post-spike ADR/spec; no production flag change silently implied |
| Content counts | up to 9 new Wave B katas + 2 in-place upgrades; no count increase for deferred katas |
| Legacy 42 | all other legacy katas remain untouched (`legacy_percentage`); U1/U2 are the only authorized edits to their respective manifests/reference solutions |
| Per-test latency | matches spike-envelope guarantees: p95 `<= 1,000 ms`, hard cap `<= 2,500 ms`, cold start `<= 2,000 ms` |
| Tenancy / data | `Internal`; synthetic sources only; no PII; offline (no network/socket) |

---

## 2. Explicit Non-Goals (Blast-Radius Protection)

The implementation agent is physically forbidden from:

- **Starting before spike PASS:** no JSON shards, kata manifests, reference solutions, fixtures, or ticket implementation for a gated item before its bundle report is committed and PASS.
- **Surrogate stubs/replacements:** no fake `MockedConstruction`, fake Spring/Jackson/Validation semantics, or substitute kata when a spike fails; failure produces an honest defer record.
- **Spike/platform implementation:** no spike harness changes (Spec 76), no parent-loader production code unless separately approved by post-spike ADR/spec, no Wave A stub additions (Spec 75), no compact decoder changes (Spec 77).
- **Legacy 42 migration:** beyond U1/U2's authorized in-place upgrades, no legacy kata changes `gradingContract` to `semantic_v2`; full migration of the 42 legacy katas is a separate final phase only after all remaining Wave 20 work (Specs 74–79), with its own grilling/ADR/spec, never started here.
- **Runtime flags / Docker:** no edits to `sandbox/Dockerfile`, `docker-compose.prod.yml`, heap, GC, PIDs, tmpfs, or network inside this spec without the post-spike ADR decision gate.
- **Scoring/prompt formula drift:** no change to `70/15/15`, thresholds, or legacy scoring beyond Spec 78's already-defined `semantic_v2` contract.
- **Network/external services:** no WireMock/Pact brokers, Testcontainers, embedded DB, network sockets, or external schema registry service; fixtures use offline classpath resources.

---

## 3. Pre-Agreed Verification Seams

### Primary Seam

`backend/src/services/sandbox/ChallengeEvaluationSession.ts` — the `runGates(...)` evaluation path resolving the Wave B manifest and its real-classpath capability profile to the resident daemon execution boundary (`JvmExecutionService` / `JvmMutationEngine`) and back. Content/verification scripts consume that same resolution path.

### Real-Wire Dependencies

- real Spec 76 spike reports under `docs/roadmap/wave_20_testing_arena_research_intake/spikes/` (gate input);
- real catalog loader/manifests and Spec 73/77 validity;
- real daemon/runner with the approved bundle loader and `MutationPipelineRunner`;
- real `TestQualityAnalyzerClient` / static analysis;
- real `verify_mutation_golden_gate.js`, authoring gates, and baseline verifiers;
- real frontend catalog contract tests;
- zero internal mocks at the primary seam.

### Verification Commands (Remote CI Only)

```bash
# gate check (fail-closed if bundle report missing/not PASS)
npm --prefix backend run verify:spike-gates
npm --prefix backend run test:practice:mutation-challenges
npm --prefix backend run test:practice:mutation-golden
npm --prefix backend run test:practice:authoring-gates
npm --prefix backend run test:practice:mutation-baselines
npm --prefix backend run test:practice:mutation-representation
npm --prefix backend run test:practice:scanner
npm --prefix backend run test:practice:task-codes
npm --prefix backend run test:practice:starter-integrity
npm --prefix backend run test:catalog-paths
npm --prefix backend run test:prompts
npm --prefix backend run test:practice:resilience
npm --prefix frontend run test:catalog-contract
```

`verify:spike-gates` is added by this spec to parse the committed spike reports and fail closed when a bundle mapped to any delivered Wave B item is missing or not `PASS`. All commands run in GitHub Actions on a feature branch via `remote-verify`; no local builds/tests/typechecks.

---

## 4. Formal Wire & Messaging Contracts

### 4.1 Gate Mapping & Entry Predicate

| Item | ID | Bundle gate | Required report precondition |
| :--- | :--- | :--- | :--- |
| #12 | `kata_test_sealed_mocked_construction` | **S2b** | `spikes/s2b_<commit>.json` `verdict === 'PASS'` (1,000-iteration soak, inline agent controls, cleanup) |
| #23 | `kata_test_cron_rule_expression` | **S1** | `spikes/s1_<commit>.json` `verdict === 'PASS'` |
| #24 | `kata_test_segment_archiver_tempdir` | **S1** | same S1 PASS |
| #25 | `kata_test_freight_tariff_paramclass` | **S1** | same S1 PASS |
| #26 | `kata_test_compliance_dynamic_pipeline` | **S1** | same S1 PASS |
| #27 | `kata_test_clearing_ledger_generative` | **S1** | same S1 PASS (full `@Timeout`/suite mechanics) |
| #28 | `kata_test_validation_groups_el_safety` | **S3** | `spikes/s3_<commit>.json` `verdict === 'PASS'` |
| #29 | `kata_test_jackson_polymorphic_money` | **S3** | same S3 PASS |
| #30 | `kata_test_schema_evolution_contract` | **S3** | same S3 PASS |
| U1 | in-place upgrade of `kata_test_spring_webmvc_problem_detail` | **S3** | same S3 PASS |
| U2 | in-place upgrade of `kata_test_jackson_financial_pan_masking` | **S3** | same S3 PASS |

Additional gates:

- a `CONDITIONAL_FAIL` report (e.g. requires `-Xmx160m`) does **not** open content until a follow-up ADR approves the production flag change; until then items remain deferred;
- a bundle PASS must match the commit/bundle in the report and have all required metrics/cleanup proofs; malformed reports fail closed;
- S2a (interfaces-only Mockito) and optional S4 (ArchUnit JAR) never satisfy these gates.

### 4.2 Deferral Contract

When a bundle gate fails/missing, the repository records the decision without surrogate content:

- no shard/manifest/ID for deferred items is added; catalog counts remain those of Spec 78 (`63/13`, or fewer if an entire bundle is deferred and shards are not created);
- the roadmap README/spikes status table records `DEFERRED (<bundle> <verdict|missing>)` and the reason from the report;
- functional registry append documents the deferral as an explicit evidence-backed decision, not an omission;
- no `capabilityTier: 'real_classpath_spike'` manifest may be published as available before PASS; if a shard is authored only after PASS, it keeps the declared tier and runtime-tier documentation.

### 4.3 Wave B Manifest & Runtime Contract

For every delivered Wave B kata:

- `catalogTier: 'L3'`, declared `archetype` (Plane 6: `junit_platform_suites`; Plane 7: `boundary_slices`; #12: `interaction_mockito`), `capabilityTier: 'real_classpath_spike'`, `gradingContract: 'semantic_v2'`;
- deterministic shard allocation continues sorted order after Spec 78: `14_l3_wave_b_junit_platform.json` for #23–#27 (S1), `15_l3_wave_b_boundary_slices.json` for #28–#30 (S3), `16_l3_wave_b_mockito_inline.json` for #12 (S2b); U1 and U2 are in-place edits inside their existing shard `08_l3_archunit_webmvc_jackson.json`. A Wave B shard is created only when at least one mapped kata is delivered after PASS (e.g. S2b FAIL means `16_...json` is never created);
- task codes/curriculum order are assigned contiguously after the last loaded manifest via the Spec 73 loader contract (no hardcoded literals in scripts/frontend);
- frozen production sources + reference solution; **5 semantic mutants** per kata (for U1/U2 upgrades: 5 mutants total in the upgraded manifest) represented per Spec 77 break-even rule with `riprStage`/`faultClass`/`expectedKillMode`; witness-verified non-equivalence, subsumption kill-matrix, arid-node review, AI-baseline calibration where applicable (review/repair katas if any; U1/U2 follow upgrade rubric) via `test:practice:authoring-gates`;
- golden solution: baseline passes, kills all 5 explicitly (`explicitKills === 5`, `crashKills === 0`, `mutationScore === 100`), zero stillborn, zero ERROR findings, deterministic under the spike-approved classloading profile;
- prompt contains observable contract + RIPR/rubric guidance (including JUnit Platform extension/lifecycle traps for Plane 6 and boundary/validation/serialization contracts for Plane 7) and never leaks mutant diffs or reference tests;
- capability-specific fidelity requirements:
  - **#12:** real `MockedConstruction<LegacyComplianceClient>` try-with-resources semantics; `sealed interface` decisions + records never mocked; construction only in Approved/ManualReview branches; Declined constructs zero clients; constructor endpoint/timeout and `pushRecord` args validated; cleanup verified across variants;
  - **#23–#27:** real S1 JUnit 6.1.3/AssertJ 3.27.7 subset — #23 `@Nested` BDD + strict `@ParameterizedTest`/`@CsvSource`/`@FieldSource` + `TypedArgumentConverter`/`SimpleArgumentsAggregator` + fixed-seed round-trip invariants; #24 `@TempDir` cleanup/symlink-escape/FD-closure audit; #25 `@ParameterizedClass` tier×zone matrix + `IndicativeSentences`/`@SentenceFragment` + custom `AbstractAssert`/`AllOf` + `BigDecimal` scale-2 `HALF_EVEN`; #26 `@TestFactory` dynamic container tree + `@RegisterExtension` explicit ordering + `ExtensionContext.Store`/`AutoCloseable` cleanup + non-swallowing `TestExecutionExceptionHandler` + deep cause-chain assertions; #27 deterministic `SplittableRandom` generator/shrinker + grouped invariants + cooperative `@Timeout(SAME_THREAD)`; no jqwik, no preemptive timeout detaching `ThreadLocal`;
  - **#28–#30:** real S3 standalone slice; `MockMvcTester.of` + Hibernate Validator 9.x with `ParameterMessageInterpolator` (no EL evaluation of `${1+1}`/`$\A{1+1}`), `@GroupSequence` short-circuit, class-level cross-field property node, indexed `List<@Valid>` container paths sorted deterministically, query-param→422, malformed JSON→400 (#28); sealed entry hierarchy + `TypeReference` + discriminator preservation + `BigDecimal` scale/plain-text/precision + `OffsetDateTime` offset preservation + unknown-discriminator/spoofed-class/array/trailing-token rejection (#29); offline Draft 2020-12 schema registry with `formatAssertionsEnabled(true)`, v1/closed-v2 validation, tolerant reader for frozen v1 DTO, `Deprecation`/`Sunset`/`Link` headers, unsupported/missing version→400, `ApiVersionStrategy` or documented header-matched fallback (#30); `LocalValidatorFactoryBean`/mapper teardown `close()` per test, single Jackson generation, per-test `ObjectMapper`, no full Spring `ApplicationContext`, no network; deterministic error/property-node paths;
- raw runtime tier documented per manifest/prompt/roadmap entry per P8.

### 4.4 In-Place Upgrades U1/U2 Contract

- **U1 — `kata_test_spring_webmvc_problem_detail`** (`TST-41` per baseline snapshot; existing shard `08_l3_archunit_webmvc_jackson.json`, S3): extend the existing WebMvc slice kata with idempotency key handling, ETag/`If-Match`, weak-ETag `412`, scrubbed `500`, and strict media-type/status parity; use real standalone Spring WebMvc + offline validator/Jackson libs under the approved profile; keep one manifest ID/taskCode (no duplicate ID); upgrade mutants to 5 semantic mutants if not already 5, preserving/replacing only with authoring-gate proof (subsumption/no stillborn); starter below threshold; golden 5/5 explicit kills.
- **U2 — `kata_test_jackson_financial_pan_masking`** (`TST-42` per baseline snapshot; existing shard `08_l3_archunit_webmvc_jackson.json`, S3): evolve the panic-masking kata to real Jackson `BeanSerializerModifier`/`ValueSerializerModifier`, `@JsonView`, nested collections, `NON_EXTENSIBLE`, and raw-PII negative assertions; same ID/taskCode; 5 semantic mutants; single Jackson generation and per-test mapper/validator teardown; golden 5/5 explicit kills; raw PII must never appear in serialized output or persisted payloads.
- U1/U2 are the only existing manifests authorized to change in this spec; all other legacy katas remain behaviorally identical (`legacy_percentage`), with baseline snapshot proof that only U1/U2 entries changed as reviewed.

---

## 5. Storage & Zero-Downtime Migration Contract

### Rollout Strategy

`Expand -> Migrate -> Contract` gated per bundle; no database DDL.

1. **Expand:** land `verify:spike-gates`, commit PASS reports (Spec 76), update docs/rubric metadata only where a bundle passed; no manifests for failed bundles.
2. **Migrate:** for each PASS bundle, author its mapped katas/upgrades in new shards or the authorized existing manifests; wire them through the approved real-classpath capability profile; run golden/authoring/scanner/baseline gates; intentionally update catalog/evaluation baseline snapshots for additions and only the two authorized upgrade entries.
3. **Contract:** not executed. Deferred items remain out of catalog with recorded deferral; legacy `legacy_percentage` remains supported; Wave B profile remains capability-scoped and documented until a later ADR.

### Schema and Storage Diff

- **SQL DDL:** none; `coding_challenges.manifest_json` upsert via existing seeder; `coding_submissions` unchanged.
- **Manifests:** new Wave B shard files only after PASS; U1/U2 edit only their existing manifest/reference solution/mutants/prompt; no other existing shard changes.
- **Snapshots:** baseline snapshot entries for U1/U2 updated intentionally; new Wave B entries added only for delivered katas; deferred kata IDs absent.
- **Runtime/config files:** production bundle integration and any heap/flag/Docker change require the post-spike ADR/spec; this spec does not silently edit them.

### Lock Safety and Compatibility

- No table rewrite/rename/backfill; idempotent seeding; no lock impact.
- Catalog/API/frontend gracefully handle fewer than 9 Wave B katas (deferrals) because counts derive from manifests.
- Rollback per bundle: remove/disable that bundle's delivered katas or revert U1/U2 commit and snapshot update; no data migration required.
- Legacy 42 semantic migration remains separate and final; U1/U2 do not trigger migration of the remaining legacy katas.

---

## 6. Hoare-Logic Behavioral Contracts ({P} C {Q})

### 6.1 Fail-Closed Spike Gate

**{P}** A Wave B or U1/U2 change is proposed; Spec 76 report files for the mapped bundle are committed.

**C** `verify:spike-gates` parses the report, checks bundle identity, `verdict`, required soak/cleanup/semantic-gate fields, and maps it to requested items.

**{Q}** Implementation/merge proceeds only when the mapped bundle report is present, well-formed, and exactly `PASS`; missing/malformed/`FAIL`/`CONDITIONAL_FAIL` (without approved ADR) blocks the change with an explicit reason; no other bundle (S2a/S4) can satisfy the gate.

**Orthogonal invariants:** Gate check reads committed evidence, not environment variables or branch names; no JSON content is generated for blocked items; the check is deterministic and offline.

### 6.2 Content & Golden Quality for Conditional Katas

**{P}** Mapped bundle has `PASS`; Wave B manifest passes schema/catalog validation and uses Spec 77 representation; approved runtime profile is available.

**C** Run golden gate, authoring gates, scanner, and capability-specific fidelity checks for each delivered kata; run U1/U2 upgrade gates where applicable.

**{Q}** Every delivered Wave B kata/upgrade has 5 mutants, golden `100%` with 5 explicit kills and 0 crash kills, 0 stillborn, baseline pass, zero ERROR findings, starter `< requiredMutationScore`, authoring gates green, deterministic runs within per-test limits; U1/U2 preserve their catalog IDs and have only their authorized manifest changes.

**Orthogonal invariants:** No `real_classpath_spike` manifest exists without a PASS gate record; no surrogate fake-library semantics are used; Dormant/unmodified legacy katas keep identical results.

### 6.3 Deferral Integrity

**{P}** A mapped bundle report is missing, `FAIL`, or `CONDITIONAL_FAIL` without an approved flag ADR.

**C** Record deferral in roadmap/spikes status and functional registry; leave catalog/manifests unchanged for those items; keep gate check active.

**{Q}** No manifest, shard entry, task code, or surrogate kata is added for deferred items; catalog counts reflect only delivered katas; the deferral record names bundle, verdict, reason, and date; later reconsideration requires a new report/ADR.

**Orthogonal invariants:** Deferral is explicit evidence, not silent omission; no comments or hidden disabled manifests claim availability; Wave A/legacy catalogs remain unaffected.

### 6.4 In-Place Upgrade Isolation (U1/U2)

**{P}** S3 report passed; U1/U2 are the only authorized existing manifests; untouched baseline snapshot captures original entries.

**C** Apply targeted upgrades to U1/U2 manifests/reference solutions/mutants/prompt; re-run golden/authoring gates; compare snapshot entries.

**{Q}** U1/U2 retain their original ID/taskCode/curriculum order, pass all gates with 5 explicit kills and zero stillborn, and no other legacy kata's identity, contract, threshold, or score changes; snapshot diff contains only reviewed U1/U2 modifications plus Wave B additions.

**Orthogonal invariants:** No legacy-42 semantic migration occurs; no PII leaks in U2 outputs/payloads; rollback reverts only U1/U2 manifests without affecting other rows.

### 6.5 Runtime Profile & Envelope Non-Regression

**{P}** Bundle PASS report establishes metrics inside the canonical envelope; approved post-spike ADR (if any flag/loader change is needed) is recorded before production activation.

**C** Execute Wave B katas through the approved capability-scoped profile; compare measured latency/memory/cleanup telemetry; verify existing Wave A/legacy gates remain green.

**{Q}** Delivered Wave B katas run deterministically within spike-validated p95/hard-cap bounds with zero leaked classloaders/threads; production envelope/flags match the approved ADR; if no ADR approved raised limits, production remains `-Xmx128m`/`2,500 ms`; legacy and Wave A behavior remains unchanged.

**Orthogonal invariants:** Bundle isolation does not leak into Wave A/legacy runs; telemetry records the active capability profile; no unmeasured framework claim is added to catalog metadata.
