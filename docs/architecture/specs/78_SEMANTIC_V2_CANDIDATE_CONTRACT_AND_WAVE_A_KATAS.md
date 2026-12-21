# Spec 78: Semantic v2 Candidate Contract & Wave A Katas (P8 + 21 Katas)

> **Governing Glossary:** `Evaluation Core v2`, `Grading Contract`, `Explicit Assertion Kill`, `Crash-Only Kill`, `Oracle Diversity`, `Test Quality Finding`, `Manifest-Driven Catalog Contract`, `Catalog Capability Tier`, `Stillborn Mutant` ([GLOSSARY.md](../../../GLOSSARY.md))  
> **Governing ADR:** [ADR 0007](../../adr/0007-hybrid-runtime-and-evaluation-core-v2.md)  
> **Companion Specs:** [Spec 72](72_EVALUATION_CORE_V2.md), [Spec 73](73_CATALOG_CONTRACT_V2.md), [Spec 74](74_STARTER_TEST_AUTHORING_MODE.md), [Spec 75](75_WAVE_A_STUB_PARITY.md), [Spec 77](77_COMPACT_MUTANT_REPRESENTATION_V2.md)  
> **Portfolio Source:** [30-Kata Portfolio Map](../../roadmap/wave_20_testing_arena_research_intake/04_portfolio_map_30_katas.md)  
> **Domain Classification:** `Shared-Multi-Tenant` · `Internal` · evaluation prompts/telemetry + 5 new shards / 21 katas · `<= 350L` new files

---

## 1. Intent & Workload Envelope

Deliver **P8 (docs, rubrics & metadata)** and the **21 Wave A katas** (#1–#11, #13–#22) as one vertical-slice contract:

- Project `semantic_v2` truth (contract, `70/15/15` scoring meaning, explicit vs crash kills, oracle diversity, warning penalty, threshold, hard gates `ANALYSIS_UNAVAILABLE` / `STILLBORN_MUTANTS_PRESENT` / `SEMANTIC_HARD_GATE_FAILED`) into Gate 4 rubric/prompt assembly and frontend mutation telemetry;
- Add review/repair rubric guidance for `starterTestMode: 'review_repair'` and probe telemetry (`assertionProbe`, `refactorResilienceProbe`);
- Author 21 Wave A katas in five new shards using the Spec 73 catalog contract and Spec 77 mutant representation (break-even), each with 5 witness-verified semantic mutants, golden solution, starter workspace, prompt, rubric metadata, dedup note, and authoring-gate fixtures;
- Prove Wave A via golden gate, authoring gates, scanner, manifest invariants, and frontend contract tests without changing any legacy kata.

**Pilot rule:** one Wave A kata (suggested `kata_test_billing_cutoff_dst`, pure JDK, Plane 2) is delivered first as the tracer bullet; all P8 prompt/UI/contract plumbing and one shard's worth of gates pass on the pilot before the remaining 20 katas are authored.

### Operating Envelope

| Dimension | Contract |
| :--- | :--- |
| Catalog growth | `42 -> 63` katas, `8 -> 13` shards; legacy 42 untouched; Wave A 21 katas (`TST-43..TST-63`, `curriculumOrder 43..63`) |
| Wave A runtime tier | `in_sandbox_now` or `generic_stub_enhancement` only; no new JARs, no new JVM flags |
| Per-test latency | p95 target `<= 1,000 ms`; every golden/Wave A pass `< 2,500 ms` hard cap (measure and report) |
| Evaluation E2E | unchanged Spec 72 envelope; Gate 4 prompt size increase must not break `test:prompts` |
| Tenancy / data | `Internal`; kata sources are synthetic; no PII; no reference source leaks into prompts |
| Persistence | no SQL DDL; `coding_challenges.manifest_json` reseeds via existing seeder; baseline snapshots updated intentionally |

---

## 2. Explicit Non-Goals (Blast-Radius Protection)

The implementation agent is physically forbidden from:

- **Wave B / U1 / U2:** no #12, #23–#30, no upgrades of `kata_test_spring_webmvc_problem_detail` or `kata_test_jackson_financial_pan_masking`; that is Spec 79 gated by Spec 76 reports.
- **Legacy 42 migration:** no existing kata changes `gradingContract` to `semantic_v2`, `requiredMutationScore`, mutants, or starter workspace. The legacy-42 migration is a separate final phase only after all remaining Wave 20 work (Specs 74–79), requires its own grilling/ADR/spec, and is never started or auto-triggered here.
- **Platform implementation:** no starter-mode/probe engine changes (Spec 74), no stub additions (Spec 75), no spike harness (Spec 76), no compact-format decoder changes (Spec 77). Spec 78 consumes those contracts.
- **Scoring formula changes:** no change to `70/15/15`, oracle diversity, warning penalties, thresholds, or `legacy_percentage` behavior; no Refactor-Resilience Probe scoring effect.
- **Runtime flags / Docker:** no edits to `sandbox/Dockerfile`, `docker-compose.prod.yml`, heap, GC, PIDs, tmpfs, or network.
- **Catalog de-hardcoding regression:** no reintroduction of fixed shard/archetype/count literals in scripts or frontend; counts derive from manifests (Spec 73).
- **Parallel implementations:** no second mutation engine, no duplicate `semantic_v2` scoring implementation in frontend/prompts; read server truth.

---

## 3. Pre-Agreed Verification Seams

### Primary Seam

`backend/src/services/sandbox/ChallengeEvaluationSession.ts` — the `runGates(...)` evaluation contract for Wave A manifests, including its Gate 3 `MutationExecutionResponse` payload and Gate 4 prompt assembly (`buildCodeEvaluatorSystemInstruction`). Prompt/rubric text and frontend telemetry are projections of that same server-owned contract.

### Real-Wire Dependencies

- real JSON shards under `json/mutation_challenges/` and `ChallengeCatalogLoader.loadMutationChallenges()`;
- real `ResidentSandboxDaemon` / `CompilerService` and real `JvmMutationEngine.execute(...)` with `semantic_v2` grading;
- real `TestQualityAnalyzerClient` compiler-grade findings and static analysis;
- real prompt builders (`buildCodeEvaluatorSystemInstruction`, `TESTING_COMPASS_RUBRIC`) verified via `verifyPromptTextAssertions.ts`;
- real `verify_mutation_golden_gate.js`, `verify_kata_authoring_gates.js`, and baseline snapshot verifiers;
- real frontend contract test consuming the real backend response shape (no hand-built divergent type mock);
- zero internal mocks at the primary seam.

### Verification Commands (Remote CI Only)

```bash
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
npm --prefix backend run test:mutation:stubs
npm --prefix frontend run test:catalog-contract
npm --prefix frontend run build
```

All commands run in GitHub Actions on a feature branch via `remote-verify`; no local builds/tests/typechecks.

---

## 4. Formal Wire & Messaging Contracts

### 4.1 Gate 4 Rubric & Prompt Contract (P8)

`backend/src/services/codeEvaluator.ts` (rubric text in `backend/src/prompts/core/testingEvaluatorRubric.ts`):

- current signature `buildCodeEvaluatorSystemInstruction(dpContext?: any, challenge?: Pick<CodingChallenge, 'track' | 'challengeMode'>)` returns `TESTING_COMPASS_RUBRIC` when `track === 'testing_mutation' || challengeMode === 'write_the_tests'`; this spec extends the resolved challenge context with `gradingContract?: 'legacy_percentage' | 'semantic_v2'`, `starterTestMode?: 'review_repair'`, `requiredMutationScore?`, `oracleDimensions?` (resolved from manifest metadata, never hand-passed by the candidate);
- for `legacy_percentage` (default/absent), existing non-testing and `TESTING_COMPASS_RUBRIC` behavior remains unchanged;
- for `semantic_v2`, the testing rubric variant (`TESTING_COMPASS_RUBRIC` or a contract-specific section inside it) must explicitly state:
  - effective Gate 3 score formula meaning: mutant kills `70` (`1.0` explicit assertion kill, `0.5` crash-only kill, `0.0` survive/timeout/abort), Oracle Diversity `15`, Warning penalty `15` (`0.20` per scoring warning, `max(0, ...)`);
  - hard gates: baseline compiles/passes deterministically, `executedTestCount > 0`, `skippedCount === 0`, `abortedCount === 0`, `stillbornCount === 0`, zero ERROR `TestQualityFinding`s, and `ANALYSIS_UNAVAILABLE` / `STILLBORN_MUTANTS_PRESENT` / `SEMANTIC_HARD_GATE_FAILED` as non-negotiable failures;
  - pass requires server-computed `mutationScore >= requiredMutationScore`; the judge must not recompute or override Gate 3 score, threshold, or kill attribution (zero phantom deductions);
  - explicit assertion kills are preferred over crash-only kills; oracle diversity across boundary/value/typed-negative/selective-interaction dimensions is rewarded; scoring warnings (overbroad exception oracle, multiple statements in `assertThrows`, conditional/loop-gated assertion, sensitive equality) are flagged;
  - for `starterTestMode === 'review_repair'`: the final submission must remove all ERROR findings, replace rotten-green/tautological assertions, avoid mocking values/records/collections, and preserve determinism; starter defects are intentionally present in the starter workspace but never acceptable in the final answer;
  - absence of Sealed Interfaces/Project Loom penalties for unit-test katas remains (no regression).
- `backend/src/scripts/verifyPromptTextAssertions.ts` (invoked by `backend/src/scripts/verifyPrompts.ts`) adds deterministic assertions for: semantic_v2 rubric includes explicit/crash distinction, `70/15/15`, hard-gate names, server-authority/no-recompute rule, and review-repair guidance; legacy prompt output remains byte-compatible in its asserted invariants.

### 4.2 Frontend Telemetry Contract

`frontend/src/types/practice.ts` extends its mutation response/payload types with the Spec 72/74 optional fields:

```ts
gradingContract?: 'legacy_percentage' | 'semantic_v2';
rawKillPercentage?: number;
explicitKills?: number;
crashKills?: number;
timedOutCount?: number;
abortedCount?: number;
oracleDiversity?: number;
warningPenalty?: number;
killMatrix?: Record<string, string[]>;
passedThreshold?: boolean;
requiredScore?: number;
stillbornCount?: number;
qualityFindings?: TestQualityFinding[];
assertionProbe?: BaselineAssertionProbe;
refactorResilienceProbe?: RefactorResilienceProbeResult;
```

Current state vs required additions:

- `MutationExecutionResponse` already has `passedThreshold`, `requiredScore`, `stillbornCount`, and the semantic fields, but `frontend/src/types/practice.ts` currently declares only the minimal `MutationExecutionResponse` subset.
- persisted/SSE `EvaluationMutationScorePayload` (`backend/src/services/sandbox/evaluationPipelineTypes.ts`) already has `gradingContract`, `rawKillPercentage`, `explicitKills`, `crashKills`, `timedOutCount`, `abortedCount`, `oracleDiversity`, `warningPenalty`, `killMatrix`, `qualityFindings`, but **lacks** `passedThreshold`, `requiredScore`, and `stillbornCount`. This spec adds those three as optional additive fields to the interface and maps them from `mutResult` in `ChallengeEvaluationSession.ts` Gate 3 payload construction (`mutationScorePayload`), without changing scoring formulas or `schemaVersion: 2`; legacy rows omit them.
- `frontend/src/components/practice/useEvaluationPipeline.ts` currently reads only `payload.mutationScore.percentage/killedMutants/totalMutants` (lines 169–171) for stepper labels; it must forward every optional field from SSE/persisted payload without dropping or recomputing values (via `evaluationReportBuilder.ts` where payloads map into display reports).
- `MutationRadarWidget.tsx` (`frontend/src/components/practice/MutationRadarWidget.tsx`, fed `MutationExecutionResponse` from `SandboxTestConsole.tsx`) currently computes `isPassed = report.baselinePassed && report.mutationScore >= effectiveRequiredScore`; it must use server `passedThreshold`/`requiredScore` as authoritative (no client-side independent pass formula that contradicts server), show contract badge (`legacy_percentage` vs `semantic_v2`), explicit vs crash kill split when present, `oracleDiversity`, `warningPenalty`, `stillbornCount`, timed-out/aborted counts, and quality-finding summary; when fields are absent (legacy payload) it renders the existing minimal radar without fabricating zeros as diagnostics beyond existing defaults;
- probe telemetry renders as observe-only labels (e.g. assertion probe sites unexecuted, refactor-resilience PASSED/FAILED) and never alters displayed Gate 3 score;
- `frontend/src/components/practice/PracticeCatalogConstants.ts` adds presentation-only labels/icons/badges for the Wave A archetypes and capability tiers; no numeric counts or membership literals.

### 4.3 Wave A Catalog Content Contract (21 Katas)

New shards (sorted after existing 8): `09_l3_wave_a_concurrency.json`, `10_l3_wave_a_time_identity.json`, `11_l3_wave_a_interaction.json`, `12_l3_wave_a_sociable_fakes.json`, `13_l3_wave_a_test_adequacy.json`. Task codes `TST-43..TST-63` and `curriculumOrder 43..63` follow the listing order below; `requiredMutationScore` defaults to `80` unless an approved per-kata override is recorded in the authoring fixture.

| Task | ID | Plane / blueprint | Archetype | capabilityTier | P3 fields |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 43 | `kata_test_vthread_aggregator_bulkhead` | P1 / R01-B1 | `concurrency_vthreads` | `in_sandbox_now` | — |
| 44 | `kata_test_cas_quota_ledger_epoch` | P1 / R01-B2 | `concurrency_vthreads` | `in_sandbox_now` | — |
| 45 | `kata_test_hexagonal_bytecode_fitness` | P1 / R01-B4 | `concurrency_vthreads` | `generic_stub_enhancement` | — |
| 46 | `kata_test_vthread_worker_coordinator` | P1 / R01-B5 | `concurrency_vthreads` | `in_sandbox_now` | — |
| 47 | `kata_test_billing_cutoff_dst` | P2 / R02-B1 | `time_identity_determinism` | `in_sandbox_now` | — |
| 48 | `kata_test_monotonic_uuid_v7` | P2 / R02-B2 | `time_identity_determinism` | `in_sandbox_now` | — |
| 49 | `kata_test_idempotent_outbox_relay` | P2 / R02-B5 | `time_identity_determinism` | `in_sandbox_now` | — |
| 50 | `kata_test_idempotent_ledger_dispatcher` | P3 / R06-K1 | `interaction_mockito` | `in_sandbox_now` | `refactorResilienceProbe: true` |
| 51 | `kata_test_doanswer_batch_snapshot` | P3 / R06-K2 | `interaction_mockito` | `generic_stub_enhancement` | — |
| 52 | `kata_test_webhook_callback_chain` | P3 / R06-K3 | `interaction_mockito` | `generic_stub_enhancement` | — |
| 53 | `kata_test_strict_routing_policy` | P3 / R06-K4 | `interaction_mockito` | `generic_stub_enhancement` | `refactorResilienceProbe: true` |
| 54 | `kata_test_sociable_order_pricing` | P4 / R07-B1 | `sociable_fakes_fixtures` | `in_sandbox_now` | — |
| 55 | `kata_test_transactional_wallet_ledger` | P4 / R07-B2 | `sociable_fakes_fixtures` | `in_sandbox_now` | — |
| 56 | `kata_test_checkout_outbox_fake_gateway` | P4 / R07-B3 | `sociable_fakes_fixtures` | `in_sandbox_now` | — |
| 57 | `kata_test_underwriting_graph_builders` | P4 / R07-B4 | `sociable_fakes_fixtures` | `in_sandbox_now` | — |
| 58 | `kata_test_subscription_lifecycle_quota` | P4 / R07-B5 | `sociable_fakes_fixtures` | `in_sandbox_now` | — |
| 59 | `kata_test_audit_coverage_illusion` | P5 / R05-BP1 | `test_adequacy_review` | `generic_stub_enhancement` | `starterTestMode: 'review_repair'`, `assertionProbeRequired: true` |
| 60 | `kata_test_metamorphic_split_allocator` | P5 / R05-BP2 | `test_adequacy_review` | `generic_stub_enhancement` | `starterTestMode: 'review_repair'` |
| 61 | `kata_test_boundary_fx_converter` | P5 / R05-BP3 | `test_adequacy_review` | `generic_stub_enhancement` | `starterTestMode: 'review_repair'` |
| 62 | `kata_test_audit_overmocking_payout` | P5 / R05-BP4 | `test_adequacy_review` | `generic_stub_enhancement` | `starterTestMode: 'review_repair'` |
| 63 | `kata_test_rotten_green_order_fsm` | P5 / R05-BP5 | `test_adequacy_review` | `generic_stub_enhancement` | `starterTestMode: 'review_repair'`, `assertionProbeRequired: true` |

Every Wave A manifest MUST satisfy:

- `catalogTier: 'L3'`, declared `archetype` and `capabilityTier` from the table, `gradingContract: 'semantic_v2'`, valid contiguous `taskCode`/`curriculumOrder`;
- frozen production source(s) with constructor-injected seams, Java 21 LTS only, no preview flags; starter workspace (student files) plus reference solution overlay by path;
- **exactly 5 mutants** per kata, represented per Spec 77 break-even rule (full `mutatedContent` or line-hunk v1 `patch` bound to manifest workspace base), with `riprStage`, `faultClass`, `expectedKillMode` metadata; zero stillborn; all five killed explicitly (`explicitKills === 5`, `crashKills === 0`, `mutationScore === 100`) by the golden reference solution; golden zero ERROR findings;
- starter workspace baseline passes (`baselinePassed === true`), zero stillborn, and `starterScore < requiredMutationScore`; for #18–#22 (`review_repair`) the starter suite intentionally passes baseline with high coverage and documented weak/rotten oracle state (expected ERROR findings and/or scoring warnings are logged by the golden gate as expected starter defects; final/golden are always zero ERROR);
- prompt contains the observable production contract, RIPR/oracle guidance and review rubric appropriate to the plane, and never leaks mutant diffs, reference tests, or hidden fixture content; review/repair katas describe the audit/harden task and require removing all ERROR findings;
- dedup note recorded in authoring fixture for adjacent risks (#1 vs TST-28; #2 vs TST-26/TST-29; #7 vs #15; #13/#16/#17 vs existing pricing/FSM/state; #18/#20/#22 vs existing rate limiter/tax/order) and kill-matrix gate proves no mutation redundancy;
- authoring gates fixture exists for all 21: witness proof, subsumption kill-matrix, arid-node review mandatory; AI-baseline calibration mandatory for #18–#22 (`>= 90%` branch coverage, `<= 2` of 5 kills) and optional for other planes; negative fixture coverage retained;
- #8/#11 `refactorResilienceProbe: true` fixtures (read-only query `store.isExpired` addition for #8; seam refactor for #11) pass golden and remain observe-only; #18/#22 `assertionProbeRequired: true` golden baseline passes with zero unexecuted assertion sites; their review starter may legitimately fail the probe if the starter is intentionally deficient (documented in fixture/expected starter state);
- all P5-required stubs used by Wave A exist in Spec 75 (`MutableClock`/`VirtualScheduler`, `doAnswer`/`doNothing`/`Assertions`/`STRICT_STUBS`, bytecode ArchUnit scanner, AssertJ/JUnit subset); no Wave B library imports;
- `capabilityTier` honestly reflects runtime tier; `in_sandbox_now`/`generic_stub_enhancement` katas must pass without any new JAR/flag.

### 4.4 Documentation, Rubric & Registry Metadata (P8)

- Update `docs/architecture/specs/02_TESTING_AND_MUTATION_ARENA.md` pointing statements to Specs 72/74/75/77/78/79; do not delete historical rationale.
- Append to `docs/architecture/functional_registry/11_testing_and_mutation_arena.md`: P8 prompt/rubric contract, Wave A delivery evidence, decisions/hypotheses/failure modes, and the open legacy-42 migration decision gate.
- Update roadmap README/status and Spec 73 catalog baseline snapshot (`mutation_catalog_baseline.json`) and Spec 72 evaluation baseline snapshot (`mutation_evaluation_baseline.json`) intentionally in the same reviewed change: legacy 42 entries unchanged, Wave A entries marked as additions after their golden/authoring gates pass.
- Verify ADR-0007 P8 verification items: rubrics include RIPR/double-discipline/maintainability/AI-audit guidance, archetype/filter/runtime-tier metadata is declared, each kata documents its runtime tier.

---

## 5. Storage & Zero-Downtime Migration Contract

### Rollout Strategy

`Expand -> Migrate -> Contract` with pilot-first content rollout; no database DDL.

1. **Expand:** land P8 prompt/rubric/type/UI contracts behind additive optional fields; keep legacy rendering/prompt assertions unchanged; pilot one Wave A kata with its shard/helper scaffolding, fixtures, and authoring gates.
2. **Migrate:** after pilot green, add the remaining 20 Wave A katas across shards 09–13 using Spec 77 representation; regenerate catalog summaries via existing loader/seeder; intentionally update baseline snapshots with additions only.
3. **Contract:** not executed. Legacy `legacy_percentage` rubrics/UI remain supported indefinitely; legacy 42 stay unchanged until a separate final migration phase after Specs 74–79.

### Schema and Storage Diff

- **SQL DDL:** none; existing `coding_challenges.manifest_json` stores new optional metadata/fields after normal reseed/upsert.
- **Manifests:** five new shard files; existing eight shards and 42 manifests untouched by this spec.
- **Snapshots:** `mutation_catalog_baseline.json` adds Wave A entries while asserting all baseline entries unchanged; `mutation_evaluation_baseline.json` adds only verified Wave A results; both changes are reviewed, never generated silently.
- **`coding_submissions`:** unchanged schema/payload; optional probe/telemetry fields already accepted under `schemaVersion: 2`.

### Lock Safety and Compatibility

- No table rewrite/rename/backfill; `CatalogSeeder` idempotent upsert order unchanged.
- Frontend handles absent optional fields (legacy payloads) and present semantic fields without fallback fabrication.
- Rollback is revert of the new shards + snapshot/summary updates + additive prompt/UI code; no persisted data depends on Wave A IDs for existing users.
- Legacy 42 `semantic_v2` migration remains a separate final decision gate and is not enabled by adding Wave A content.

---

## 6. Hoare-Logic Behavioral Contracts ({P} C {Q})

### 6.1 Prompt/Rubric Contract Projection

**{P}** A testing challenge resolves with an effective `gradingContract` (`legacy_percentage` or `semantic_v2`) and optional `starterTestMode`; prompt builders are invoked.

**C** Select the rubric variant from the resolved contract; include semantic `70/15/15` meaning, hard gates, explicit/crash distinction, oracle-diversity/warning guidance, server-authority rule, and review-repair guidance when applicable; verify required invariant strings.

**{Q}** For `legacy_percentage` the existing judged invariants remain intact; for `semantic_v2` the prompt names the exact formula/gates and forbids recomputing Gate 3 score/threshold; review-mode prompts require removing ERROR findings/crash-only kills; no prompt leaks mutant diffs or reference solution.

**Orthogonal invariants:** Prompt selection is deterministic from server-resolved metadata; prompt tests fail on removal of any required invariant; no hidden scoring change occurs in Gate 4.

### 6.2 Frontend Semantic Telemetry Parity

**{P}** An evaluation payload arrives from backend SSE/persistence with optional semantic fields or legacy minimal fields.

**C** Add optional `passedThreshold`/`requiredScore`/`stillbornCount` to the persisted payload mapping in `ChallengeEvaluationSession.ts`/`evaluationPipelineTypes.ts`; forward optional fields through `useEvaluationPipeline.ts`; render contract badge, server threshold/verdict, explicit/crash split, oracle diversity, warnings, stillborn/timeouts/aborts, findings, and observe-only probe telemetry in `MutationRadarWidget.tsx`.

**{Q}** For every payload field present, the displayed value equals the server value; `passedThreshold`/`requiredScore` display matches server verdict; missing fields render legacy view without inventing semantic diagnostics; probe telemetry never changes displayed Gate 3 score.

**Orthogonal invariants:** No client-side score formula overrides server; component handles legacy and semantic payloads from the same type contract; catalog labels remain presentation-only.

### 6.3 Wave A Kata Content & Golden Gate

**{P}** Wave A manifests/shards validate under Spec 73 schema; Spec 77 decoder and Spec 75 stubs are available; pilot kata delivered first.

**C** Run catalog invariants, golden gate (starter + golden), authoring gates, scanner/AST checks, and per-kata timing for each Wave A kata.

**{Q}** Every Wave A kata: baseline passes, golden kills all 5 mutants explicitly (`explicitKills === 5`, `crashKills === 0`, `score === 100`), zero stillborn, zero ERROR on golden, starter score `< requiredMutationScore`, authoring gates pass, prompt/rubric present, no legacy regressions, p95 `< 2,500 ms`; `curriculumOrder`/`TST` codes contiguous through `63`; catalog summary derives counts `63 katas / 13 shards`.

**Orthogonal invariants:** Legacy 42 katas produce identical golden/baseline results; no aggregate test uses a hidden `kata_test_*` assumption for new archetypes; golden gate fails on any stillborn/starter-gate violation.

### 6.4 Review/Repair Starter & Probe Integration

**{P}** A review/repair manifest (`starterTestMode: 'review_repair'`) resolves; P3 probe fields and Spec 74 golden-gate exemption exist; #18/#22 set `assertionProbeRequired: true`; #8/#11 set `refactorResilienceProbe: true`.

**C** Run starter and golden passes; allow expected ERROR starter findings only for `review_repair`; require final/golden zero ERROR; enforce assertion probe fail-closed on golden; run observe-only Refactor-Resilience Probe on golden and candidate.

**{Q}** Review starter passes baseline, fails threshold, and reports expected ERROR findings without failing the golden starter check; golden/final passes zero-ERROR and full explicit kills; required assertion probe fails closed with the Spec 74 codes; refactor probe golden passes and candidate result is telemetry-only.

**Orthogonal invariants:** Exemption is never applied to final submissions; probe outcome never changes Gate 3 score; review/repair rubric matches the manifest mode.

### 6.5 Snapshot, Seeder & Legacy Isolation

**{P}** Updated shards validate; baseline snapshots from before Wave A exist; seeder/catalog loader runs idempotently.

**C** Seed/reseed the SQLite catalog; compare against baseline snapshots; derive summaries/frontend filters from loaded manifests.

**{Q}** All 42 baseline entries remain present with unchanged identity fields; Wave A entries appear as `ADDED` and then as intentional reviewed baseline additions; API/UI counts derive from manifests and match `63`/`13`; legacy tenant progress/submissions remain valid.

**Orthogonal invariants:** Snapshot update is explicit/reviewed, never generated from modified state in the same unverified run; no legacy kata contract changed; legacy-42 semantic migration remains deferred to the separate final phase.
