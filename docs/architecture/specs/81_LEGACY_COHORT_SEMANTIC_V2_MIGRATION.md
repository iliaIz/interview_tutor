# Spec 81: Legacy Migration Cohort Semantic v2 Migration & Transition Policy

> **Governing Glossary:** `Legacy Percentage Grading`, `Legacy Migration Cohort`, `Semantic v2 Migration`, `Migration Transition Allowlist`, `Migration Verifier`, `Zero-Legacy Completion Gate`, `Grading Contract`, `Explicit Assertion Kill`, `Crash-Only Kill`, `Oracle Diversity`, `Stillborn Mutant` ([GLOSSARY.md](../../../GLOSSARY.md))  
> **Governing ADR:** [ADR 0010](../../adr/0010-legacy-cohort-semantic-v2-migration-gate-and-transition-policy.md) (amends ADR-0007; ADR-0008/0009 unchanged)  
> **Companion Specs:** [Spec 72](72_EVALUATION_CORE_V2.md), [Spec 73](73_CATALOG_CONTRACT_V2.md), [Spec 74](74_STARTER_TEST_AUTHORING_MODE.md), [Spec 77](77_COMPACT_MUTANT_REPRESENTATION_V2.md), [Spec 78](78_SEMANTIC_V2_CANDIDATE_CONTRACT_AND_WAVE_A_KATAS.md), [Spec 79](79_WAVE_B_KATAS_AND_IN_PLACE_UPGRADES.md)  
> **Domain Classification:** `Shared-Multi-Tenant` — `Internal` — catalog manifests, prompts, authoring fixtures, CI verifiers — `<= 350L` new files

---

## 1. Intent & Workload Envelope

Migrate the entire **legacy migration cohort** (40 katas: 37 across shards `01`–`07`, 3 inside shard `08`) from `legacy_percentage` to `semantic_v2` under ADR-0010, using **evidence-gated minimum with targeted strengthening** per kata, preserving the learner-visible core of every existing kata. Execution is a **pilot + shard-ordered batches** sequence; closure is the **Zero-Legacy Completion Gate**, the only point at which ADR-0007 becomes `verification: verified` and `#302` closes.

Verified cohort facts (2026-12-25, 71 katas / 15 shards: 31 `semantic_v2` + 40 legacy):

- 152 legacy mutants in total, **min 1 / max 5**: 23 katas have exactly 5; 17 have fewer (6×1, 6×2, 1×3, 4×4). None carries `mutatorType` / `riprStage` / `faultClass` / `expectedKillMode`.
- `kata_prim_01_scalar_assertions` has 2 mutants and is the only legacy kata with an existing authoring fixture; `verify_all_mutation_challenges.js` explicitly asserts its mutant count of 2.
- Legacy scoring is `killedCount / validMutants * 100`; semantic scoring is `70*weightedKillRate + 15*oracleDiversity + 15*(1 - 0.2*warnings)` with explicit kills = 1.0, crash-only = 0.5, timeout/abort = 0, plus hard gates. Golden must still score exactly `100` with `0` crash kills, `0` stillborn, `scannerVerdict === 'VALID'`, and `warnings === 0`; starter must pass baseline and score `< requiredMutationScore`.
- Both baseline snapshots have 71 rows and no contract field; `capture_mutation_baselines.js` regenerates them via the real golden gate. Authoring fixtures exist for 31 semantic katas + `kata_prim_01` + 8 negatives. Legacy prompts carry no P8 rubric anchors.

**Migration unit = one kata** (proof per kata, atomic in a batch commit). **Execution unit = one batch** (one transition allowlist, one intentional partial snapshot update, one green remote `ai-verify.yml` run). **Closure unit = full catalog** (Zero-Legacy Completion Gate + green `deploy.yml`).

### Operating Envelope

| Dimension | Contract |
| :--- | :--- |
| Catalog | `71` katas / `15` shards unchanged; legacy cohort `40 -> 0`; `#12` stays `DEFERRED`/absent |
| Contract | every migrated kata declares `gradingContract: 'semantic_v2'`; `legacy_percentage` runtime stays supported |
| Thresholds | `requiredMutationScore` frozen per kata; no recalibration; historical verdicts not rewritten |
| Per-test latency | unchanged Spec 72/76 envelope; p95 target `<= 1,000 ms`, hard cap `< 2,500 ms` |
| Tenancy / data | `Internal`; synthetic kata sources; no PII; no reference solution or mutant diff in prompts |
| Persistence | no SQL DDL; `coding_challenges.manifest_json` reseeds via existing seeder; snapshots updated intentionally per batch |
| Runtime | no new JARs, classes, capability profiles, heap/GC/PID/tmpfs/network changes |

---

## 2. Explicit Non-Goals (Blast-Radius Protection)

The implementation agent is physically forbidden from:

- **Deferred item `#12`:** no shard, manifest, ID, or task code for `kata_test_sealed_mocked_construction`; it stays DEFERRED.
- **Already-migrated content:** no changes to U1/U2 (`kata_test_spring_webmvc_problem_detail`, `kata_test_jackson_financial_pan_masking`), shards `09`–`15` (31 semantic katas), their existing authoring fixtures, or the 8 negative fixtures under `backend/tests/fixtures/kata_authoring_gates/negative/`.
- **Frozen learner-visible core of every existing legacy kata:** `workspaceFiles`, `referenceSolutionFiles`, `requiredMutationScore`, existing mutant `id`s, `taskCode`, `curriculumOrder`, `catalogTier`, `archetype`, `capabilityTier`, `timeLimitMinutes`, scenario/instructions prose other than the additive P8 rubric block. Any defect that cannot be resolved without editing production sources, starter test, golden test, or threshold is a **separate content ticket** with its own proof, never folded into migration.
- **Scoring & evaluation runtime:** no edits to `SemanticGrading.ts`, `JvmMutationEngine.ts`, `MutationPipelineRunner.java`, `OracleDiversityAnalyzer.java`, scanner rules, `golden_gate_rules.js`, `legacy_percentage` behavior, or the `70/15/15` formula/warning penalty/hard gates.
- **Schema weakening or unrelated schema changes:** no removal of conditional requirements, no change to `starterTestMode: 'review_repair'` union rules, no change to Spec 77 representation union, no new fields beyond semantic classification enforcement.
- **Platform / runtime / DB:** no edits to `sandbox/Dockerfile`, `docker-compose.prod.yml`, JVM flags, `.github/workflows/*` beyond wiring the migration verifier, SQL DDL, seeders, backend API contracts, or frontend arena components.
- **Gate weakening:** no deletion or relaxation of witness/subsumption/arid-node/negative-control rules in `verify_kata_authoring_gates.js`, no bypass of golden/starter/scanner/baseline gates, no permanent migration exceptions or allowlist entries, no hardcoded kata IDs/counts in scripts or frontend (membership derives from manifests).
- **Parallel implementations:** no second scoring/grading path, no duplicate baseline-guard logic outside `golden_gate_baseline.js` / `mutation_catalog_baseline.js`, no second migration script alongside the single verifier.

---

## 3. Pre-Agreed Verification Seams

### Primary Seam

`backend/tests/verify_legacy_migration.js` — the single **Migration Verifier** (`npm --prefix backend run test:practice:legacy-migration`). It derives cohort membership from loaded manifests (`gradingContract !== 'semantic_v2'`), reads the transition allowlist, enforces per-kata proof conjunctions, and **delegates** every obligation to existing seams instead of reimplementing them.

### Delegated Real-Wire Seams

| Obligation | Existing seam (invoked/delegated, not duplicated) |
| :--- | :--- |
| Manifest schema, P8 anchors, review-repair rules | `backend/tests/verify_all_mutation_challenges.js` (+ `@interview-prep/shared` `CodingChallengeSchema`) |
| Authoring witness/subsumption/arid-node/negative controls | `backend/tests/verify_kata_authoring_gates.js` |
| Golden & starter execution (real daemon/JVM) | `backend/tests/verify_mutation_golden_gate.js` + `golden_gate_rules.js` |
| Snapshot equivalence & transition guard | `golden_gate_baseline.js`, `mutation_catalog_baseline.js`, `verify_mutation_baselines.js` |
| Snapshot regeneration | `backend/tests/capture_mutation_baselines.js` (after `npm --prefix backend run build`) |
| Starter workspace integrity | `backend/tests/verify_starter_workspaces_integrity.js` |
| Test-quality scanner | `npm --prefix backend run test:practice:scanner` |
| Prompt text assertions | `npm --prefix backend run test:prompts` (`verifyPromptTextAssertions.ts`) |
| Schema load-boundary tests | `backend/tests/test_starter_test_mode_manifest.js` + new conditional-semantic cases |

### Real-Wire Dependencies

Real JSON shards under `json/mutation_challenges/`, `ChallengeCatalogLoader.loadMutationChallenges()`, real `ResidentSandboxDaemon` / `CompilerService` / `JvmMutationEngine.execute(...)`, real scanner, real prompt builders, real committed snapshots and sidecar fixtures. Zero internal mocks at the primary seam.

### Verification Commands (Remote CI Only on VPS; local allowed on workstation)

```bash
npm --prefix backend run test:practice:legacy-migration
npm --prefix backend run test:practice:mutation-challenges
npm --prefix backend run test:practice:mutation-golden
npm --prefix backend run test:practice:authoring-gates
npm --prefix backend run test:practice:mutation-baselines
npm --prefix backend run test:practice:scanner
npm --prefix backend run test:practice:starter-integrity
npm --prefix backend run test:prompts
```

Wiring: `backend/package.json` (`test:practice:legacy-migration`), `backend/src/services/verification/LocalVerifyProfiles.js`, `.github/workflows/ai-verify.yml`, `.github/workflows/deploy.yml` (quality-gate parity). `--mode=batch` is the default CI run; `--mode=closure` is required by the closure ticket.

---

## 4. Formal Wire & Messaging Contracts

### 4.1 Conditional Manifest Schema Contract (`shared/src/schemas/codingChallenge.ts`, TypeBox)

```ts
// Existing union stays; semantic branch adds conditional requirements.
// Applies ONLY when gradingContract === 'semantic_v2':
type SemanticMutantClassification = {
  mutatorType: string;      // non-empty; existing convention e.g. "RoundingModeMutator"
  riprStage: string;        // non-empty; existing convention e.g. "RIPR_2" / "RIPR_3"
  faultClass: string;       // non-empty; existing convention e.g. "BOUNDARY"
  expectedKillMode: string; // non-empty; existing convention e.g. "ASSERTION_ONLY"
};
// Legacy branch: gradingContract absent or 'legacy_percentage' => fields stay optional, unchanged.
```

- Every mutant of a `semantic_v2` manifest MUST satisfy `SemanticMutantClassification`; a missing/empty field fails schema validation at the load boundary with `kataId`, mutant `id`, and field name — no silent default.
- Spec 77 representation union is unchanged: exactly one of full `mutatedContent` (`formatVersion: 1`/absent) or `patch` (`formatVersion: 2`/absent).
- Schema minimum remains `mutants.length >= 1`. The evidence-gated count rule is enforced by the Migration Verifier: existing count `k in [1,5]` is kept only when every runtime gate passes; otherwise the kata is strengthened to exactly `5` semantic mutants on the same production sources with authoring proof.
- Existing legacy manifests without `gradingContract` remain schema-valid byte-for-byte in behavior.

### 4.2 Review-Rubric (P8) Prompt Contract

Every `semantic_v2` prompt MUST contain these exact anchors (already enforced by `verify_all_mutation_challenges.js`):

- `Runtime tier: <capabilityTier>`
- `RIPR:`
- `Test-double discipline:`
- `Maintainability & determinism:`
- `AI-audit:`

Migration adds the P8 block only; it never leaks mutant diffs, mutant IDs, or reference-solution test bodies.

### 4.3 Authoring Fixture Contract

Positive sidecar `backend/tests/fixtures/kata_authoring_gates/<kata_id>.json` per migrated kata:

- Required keys (validated by existing schema/runner): `schemaVersion`, `kataId`, `witnessProof`, `subsumptionSuites`, `aridNodeReview`.
- Parity keys where applicable: `fixtureId`, `description`, `aiBaselineCalibration`, `dedupNote` (matching existing semantic fixtures).
- Coverage rule (enforced by Migration Verifier): every `semantic_v2` kata (at closure: all 71) has at least one positive fixture whose `kataId` equals the manifest `id`; existing negatives stay untouched and mandatory negative codes remain present.

### 4.4 Transition Allowlist Contract

Committed file `backend/tests/fixtures/legacy_migration_allowlist.json`, consumed by `golden_gate_baseline.js` and `mutation_catalog_baseline.js`:

```json
{
  "schemaVersion": 1,
  "phase": "legacy_cohort_semantic_v2_migration",
  "batch": "B0-pilot-kata_prim_01",
  "allowedKataIds": ["kata_prim_01_scalar_assertions"],
  "allowedSnapshotChanges": { "catalog": [], "evaluation": ["kata_prim_01_scalar_assertions"] },
  "expiresWhenPhaseCloses": true
}
```

- **Fail-closed:** a changed evaluation row whose `id` is not in `allowedKataIds` → existing baseline failure; allowlist entry naming an unknown/non-cohort ID → `MIGRATION_ALLOWLIST_UNKNOWN_ID`; malformed/missing-when-required allowlist → `MIGRATION_ALLOWLIST_MISSING`; any catalog-row change for a cohort kata → failure (thresholds/identity are frozen, so `allowedSnapshotChanges.catalog` MUST stay empty).
- **Permitted evaluation-row transition** for an allowlisted id: `requiredMutationScore` unchanged, `status === 'PASS'`, `goldenScore === 100`, `goldenKilled === mutants.length`, `goldenStillborn === 0`, `starterStillborn === 0`, `scannerVerdict === 'VALID'`, `starterScore < requiredMutationScore`.
- **Closure:** at closure the allowlist file MUST be absent (guards treat absence as zero exceptions). The existing Spec 79 U1/U2 handling is untouched; no cohort ID is ever added to `ALLOWED_S3_LEGACY_UPGRADE_IDS`.

### 4.5 Migration Verifier CLI & JSON Output Contract

```json
{
  "schemaVersion": 1,
  "phase": "legacy_cohort_semantic_v2_migration",
  "mode": "batch",
  "legacyRemaining": { "count": 39, "kataIds": ["..."] },
  "allowlist": { "present": true, "batch": "B0-pilot-kata_prim_01", "allowedKataIds": ["kata_prim_01_scalar_assertions"] },
  "checks": [
    { "seam": "verify_all_mutation_challenges", "status": "PASS", "detail": "" },
    { "seam": "authoring_fixture_coverage", "status": "PASS", "detail": "" },
    { "seam": "verify_mutation_golden_gate", "status": "PASS", "detail": "" },
    { "seam": "verify_mutation_baselines", "status": "PASS", "detail": "" },
    { "seam": "verify_starter_workspaces_integrity", "status": "PASS", "detail": "" }
  ]
}
```

- Exit `0`: all required delegated checks PASS **and** (`--mode=batch`: allowlisted batch katas are fully migrated with no legacy left inside the allowlist; `--mode=closure`: `legacyRemaining.count === 0`, allowlist absent, authoring coverage over all katas).
- Exit `1`: any delegated check FAIL or invariant violation (printed with kata/row/field detail); Exit `2`: malformed allowlist/unexpected CLI arguments.
- `--json` prints the object above to stdout; human table goes to stderr/log only. The script is deterministic, offline except real-wire execution via delegated seams, and never fabricates PASS on missing fixtures/tools.

---

## 5. Storage & Zero-Downtime Migration Contract

### Rollout Strategy (`Expand -> Migrate -> Contract`, no SQL DDL)

1. **Expand (pilot `B0`):** land conditional schema rules + schema tests, allowlist reader in both baseline guards, Migration Verifier + `package.json`/workflow/LocalVerifyProfiles wiring, and migrate `kata_prim_01_scalar_assertions` (pilot, 2 existing mutants preserved, existing fixture extended/preserved, P8 prompt block added, evaluation snapshot row updated).
2. **Migrate (batches in catalog order):** each batch has one allowlist entry naming only its katas, migrates each kata to its proof, refreshes only its evaluation rows via `capture_mutation_baselines.js`, and lands on a green remote `ai-verify.yml`.

| Batch | Shards | Katas | Composition |
| :--- | :--- | ---: | :--- |
| `B0` (pilot) | `01` | 1 | `kata_prim_01_scalar_assertions` |
| `B1` | `01` remainder | 5 | `kata_prim_02_exception_handling` … `kata_prim_06_time_virtualization` |
| `B2` | `02`–`03` | 11 | 6 reverse katas + 5 legacy seam katas |
| `B3` | `04`–`05` | 10 | 5 JUnit5 boundary katas + 5 Mockito verification katas |
| `B4` | `06`–`07` | 10 | 5 state-machine katas + 5 concurrency/Loom katas |
| `B5` | `08` legacy | 3 | `kata_test_archunit_layer_isolation`, `kata_test_archunit_enterprise_api_governance`, `kata_test_archunit_transactional_integrity` |

3. **Contract (closure):** `0` legacy katas; authoring positive fixtures for all `71` `semantic_v2` katas; allowlist file removed; `--mode=closure` green; remote `ai-verify.yml` and `deploy.yml` green; then ADR-0007 `verification: verified`, ADR-0010 `verification: verified`, and `#302` closes (with evidence comment).

### Schema and Storage Diff

- **SQL DDL:** none; no table rewrite/rename/backfill; sqlite seed idempotent (`manifest_json` upsert).
- **Manifests:** per-batch shard JSON edits only for cohort katas: `gradingContract: 'semantic_v2'`, mutant classification fields, additive mutants only when strengthening (up to 5, same production sources), additive P8 prompt block. No new shard, no new ID/taskCode.
- **Snapshots:** `backend/tests/fixtures/mutation_catalog_baseline.json` rows stay byte-identical for the whole phase; `mutation_evaluation_baseline.json` rows change only for the current batch's allowlisted katas (nine fields: `id`, `starterScore`, `goldenScore`, `starterKilled`, `starterStillborn`, `goldenKilled`, `goldenStillborn`, `scannerVerdict`, `requiredMutationScore`).
- **New files:** `backend/tests/verify_legacy_migration.js` (+ focused tests), `backend/tests/fixtures/legacy_migration_allowlist.json` (temporary), positive authoring fixtures for cohort katas.

### Lock Safety and Compatibility

- No DDL/locks; catalog loader tolerates mixed `legacy_percentage` + `semantic_v2` manifests during batches; API/frontend already consume server `gradingContract`/`passedThreshold` (Spec 78) with no changes.
- Rollback per batch: revert that batch's commit (manifests, fixtures, allowlist entry, snapshot rows); no data migration; other batches and historical verdicts unaffected.
- `legacy_percentage` remains operational indefinitely until a separate contract-retirement decision; `#12` and U1/U2 are untouched.

---

## 6. Hoare-Logic Behavioral Contracts ({P} C {Q})

### 6.1 Per-Kata Semantic v2 Migration Proof

**{P}** Kata `k` is in the legacy cohort (`gradingContract !== 'semantic_v2'`); frozen core is recorded in the snapshots and shard manifest; `k` is listed in the current batch allowlist.

**C** Classify every existing mutant with `mutatorType`/`riprStage`/`faultClass`/`expectedKillMode`, flip `gradingContract: 'semantic_v2'`, add P8 anchors, add positive authoring fixture; run verifier/golden/authoring/scanner. If existing count `n in [1,5]` passes all runtime gates, keep `n`, IDs, and starter untouched. If not (golden not 100, crash/stillborn, scanner invalid, starter `>= required`, ERROR findings, missing authoring evidence), add mutants on the same frozen production sources until exactly `5` (existing IDs preserved, new IDs unique) with witness/subsumption proofs, then re-run.

**{Q}** `k` declares `semantic_v2`; all mutants classified and single-representation; golden `100` with `explicitKills === mutants.length`, `crashKills === 0`, `oracleDiversity === 1`, `warnings === 0`, `stillborn === 0`, `scannerVerdict === 'VALID'`; starter baseline passes and `starterScore < requiredMutationScore`; positive authoring fixture green; P8 anchors present; all frozen fields unchanged.

**Orthogonal invariants:** No partial migration inside a kata (all edits land in one batch commit); existing mutant IDs are never removed/renamed; strengthening never edits production sources/starter/golden/threshold; any such need stops migration and opens a content ticket instead.

### 6.2 Transition Allowlist Fail-Closed Guard

**{P}** Committed snapshots hold previous-batch rows; allowlist names only the current batch's cohort IDs.

**C** Baseline guards (`golden_gate_baseline.js`, `mutation_catalog_baseline.js`) compare every snapshot row; an allowlisted id is evaluated against the permitted-transition predicate (4.4) instead of byte-equality; non-allowlisted ids remain byte-equality checks; catalog rows must remain identical.

**{Q}** Any diff outside allowlisted evaluation rows fails with explicit detail; unknown/malformed allowlist fails closed; no U1/U2 or semantic-kata row can become allowlisted; the guard's behavior with no allowlist file equals pre-phase fail-closed behavior.

**Orthogonal invariants:** Guard enforcement is deterministic and independent of execution order; adding a batch never weakens checks for other rows; the allowlist carries no runtime/scoring behavior.

### 6.3 Batch Isolation & Rollback

**{P}** Batch `Bn` starts from a green `main`; snapshots reflect all prior batches; allowlist names `Bn` only.

**C** Migrate `Bn` katas, refresh only `Bn` evaluation rows, run Migration Verifier (`batch`), all content gates, scanner, prompts, starter integrity; land via feature branch and remote `ai-verify.yml`.

**{Q}** After `Bn`, exactly `Bn` katas changed contract from legacy to semantic; `mutation_catalog_baseline.json` diff is empty; other evaluation rows byte-identical; revert of `Bn` restores the prior cohort state with zero residual side effects.

**Orthogonal invariants:** Batch order follows §5 table; `Bn+1` cannot start before `Bn` is green remotely; docs/status updates never substitute for gate evidence.

### 6.4 Zero-Legacy Completion Gate

**{P}** `B0`–`B5` are green on `main`; Migration Verifier reports `legacyRemaining.count === 0`; allowlist file removed.

**C** Run `--mode=closure`, then remote `ai-verify.yml` and `deploy.yml`; verify authoring coverage for all `71` `semantic_v2` katas (positive fixtures, negatives intact), scanner `0` ERROR, golden `71/71` with `goldenScore=100`/`0` stillborn, starter evidence for all 71.

**{Q}** Phase closes only when every condition holds; then ADR-0007 and ADR-0010 frontmatter become `verification: verified` with the green run/commit pointers, and `#302` receives an evidence comment and closes. Before that, `#302` stays open and ADR-0007 stays `verification: pending`; no permanent exception list exists.

**Orthogonal invariants:** Closure is impossible with any remaining legacy kata, missing fixture, non-zero scanner ERROR, absent allowlist removal, or red remote workflow; historical verdicts/tests remain unchanged.

### 6.5 Legacy Runtime & Threshold Non-Regression

**{P}** Unmigrated cohort katas between batches, `#12` absent, and U1/U2/semantic katas exist in catalog.

**C** Run full contract tests, baseline verifier, and scoring unit tests across mixed-contract catalog after each batch.

**{Q}** Unmigrated legacy katas still grade by `killedCount / validMutants * 100` with unchanged thresholds; semantic formula/weighting/gates unchanged; catalog counts/tier/archetype unchanged (`71/15`); `requiredMutationScore` of every kata unchanged versus `mutation_catalog_baseline.json`; zero regressions outside the current batch.

**Orthogonal invariants:** Schema conditional requirement applies only to `semantic_v2` manifests; `legacy_percentage` behavior is never changed or deprecated by this phase; no changes leak into Wave A/Wave B runtime profiles.
