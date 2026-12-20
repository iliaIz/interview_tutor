# Spec 73: Catalog Contract v2 — Manifest-Driven Counts, Filters & Mutant Metadata

> **Governing Glossary:** `Manifest-Driven Catalog Contract`, `Catalog Capability Tier`, `Stillborn Mutant` ([GLOSSARY.md](../../../GLOSSARY.md))  
> **Governing ADR:** [ADR 0007](../../adr/0007-hybrid-runtime-and-evaluation-core-v2.md)  
> **Companion Specs:** [Spec 57](57_DATABASE_BOOTSTRAP_AND_JSON_CATALOG_SEEDER.md), [Spec 67](67_TESTING_MUTATION_CURRICULUM_AND_GOLD_STANDARD.md), [Spec 72](72_EVALUATION_CORE_V2.md)  
> **Domain Classification:** `Shared-Multi-Tenant` · `Internal` · catalog read model + presentation · `<= 350L` new files

---

## 1. Intent & Workload Envelope

Remove the hardcoded Testing & Mutation catalog assumptions before any Wave 20 kata or shard is added (**P6**):

- verification scripts currently hardcode `8` shards, `42` total katas, `6` L0, `6` L1, `30` L3, and `5` katas per archetype (`verify_all_mutation_challenges.js`, `verify_mutation_golden_gate.js`, `verify_starter_workspaces_integrity.js`, `test_practice_task_codes.js`);
- the frontend hardcodes `'42 Katas (L0–L3)'`, `'Все (42 каты)'`, `'(6)'` / `'(5)'` archetype labels, and ID-substring `match` arrays in `PracticeCatalogConstants.ts`;
- there is no committed golden baseline of the current 42-kata catalog, and no manifest metadata for curriculum tier, archetype, or runtime capability tier;
- adding a shard or kata currently forces edits to unrelated verification constants and UI labels.

This spec makes the validated manifests the single source for counts, membership, and labels, keeps the existing 42 katas behaviorally unchanged, and defers any compact-mutant format cutover until measured.

### Operating Envelope

| Dimension | Contract |
| :--- | :--- |
| Catalog read latency | p50 `<= 50 ms`, p95 `<= 150 ms`, p99 `<= 300 ms` for `GET /api/practice/challenges` (SQLite indexed read + JSON projection) |
| QPS | `<= 20` catalog reads/s burst; catalog is read-heavy and cacheable; no evaluation hot-path change |
| Catalog size | `42` katas / `8` shards at baseline; designed for `>= 72` katas across future shards without script or UI count edits |
| Tenancy | `shared-multi-tenant`; catalog manifests are shared read-only; submission status remains `userId`-scoped |
| Data classification | `Internal`; no PII introduced by catalog metadata; baseline snapshot contains IDs, codes, counts, and thresholds only |
| Runtime envelope | unchanged: `384 MB` container, `-Xmx128m`, `512` PIDs, `2,500 ms` per-test timeout, no egress |
| Persistence | no SQL DDL; existing `coding_challenges.manifest_json` and `coding_submissions` unchanged |

---

## 2. Explicit Non-Goals (Blast-Radius Protection)

The implementation agent is physically forbidden from delivering the following in this spec:

- **New content:** no new kata IDs, no new shards, no Wave A/Wave B kata manifests, no mutant edits except optional additive metadata on existing katas.
- **Evaluation core:** no changes to `ChallengeEvaluationSession`, `JvmMutationEngine`, `MutationPipelineRunner`, `TestQualityScanner`, `JavaStaticAnalysisEngine`, `CompilerService.java`, `ResidentSandboxDaemon.java`, scoring, or Grading Contract behavior. That is Spec 72.
- **Stub parity / spikes:** no JUnit/AssertJ/Mockito/Spring/Jackson/Validator JARs, no ByteBuddy agent, no `-javaagent`, no spike harness, no Wave B work.
- **Runtime flags:** no edits to `sandbox/Dockerfile`, `docker-compose.prod.yml`, heap, GC, PIDs, tmpfs, or network policy.
- **Database schema:** no `ALTER TABLE`, no new table, no column rename, no destructive backfill, no manual data rewrite.
- **Other catalogs:** no de-hardcoding of Refactoring, Design Patterns, Alfa, Raiffeisen, LLD, or SQL catalog counts beyond the TST count assertions in `test_practice_task_codes.js`.
- **Mutant format cutover:** no migration from full `mutatedContent` to a compact patch format in this spec; only the measurement/decision contract is defined.
- **Frontend redesign:** no layout, styling, routing, or navigation changes; only count/archetype derivation and the additive projected fields.
- **History:** no deletion or silent rewrite of `docs/architecture/functional_registry/11_testing_and_mutation_arena.md`; append evidence only.
- **Build discipline:** no local builds, tests, typechecks, Docker builds, or full-disk scans.

---

## 3. Pre-Agreed Verification Seams

### Primary Seam

`backend/src/services/db/ChallengeCatalogLoader.ts` — `ChallengeCatalogLoader.loadMutationChallenges()` and the derived `loadMutationCatalogSummary()`. This is the single manifest read model for verification, API seeding, and summary derivation.

### Real-Wire Dependencies

- real JSON shard files under `json/mutation_challenges/`;
- real `@interview-prep/shared` TypeBox `CodingChallengeSchema` validation;
- real `CatalogSeeder` + SQLite `coding_challenges` rows (temporary test DB permitted);
- real `PracticeChallengeCatalog.listChallenges` and `GET /api/practice/challenges`;
- real frontend catalog consumer over the API response shape (no hand-written catalog mock);
- zero internal mocks at the primary seam.

### Verification Commands (Remote CI Only)

```bash
npm --prefix backend run test:practice:mutation-challenges
npm --prefix backend run test:practice:task-codes
npm --prefix backend run test:practice:starter-integrity
npm --prefix backend run test:practice:mutation-golden
npm --prefix backend run test:catalog-paths
npm --prefix frontend run test:catalog-contract
```

`frontend` adds `test:catalog-contract` for the derived badge/filter contract. All commands run in GitHub Actions on a feature branch via `remote-verify`; no local execution.

Before modifying any script or JSON, capture the golden baseline snapshot described in §4.6 from the untouched `main @ fcdc269` catalog and commit it first. The snapshot is the non-tautological guard that replacing fixed totals does not hide an accidental kata loss.

---

## 4. Formal Wire & Messaging Contracts

### 4.1 Manifest Metadata Additions (Additive, Optional)

`CodingChallengeSchema` adds:

```ts
catalogTier?: 'L0' | 'L1' | 'L2' | 'L3';
archetype?: string;                 // stable filter identifier, e.g. 'legacy_seams'
capabilityTier?:
  | 'in_sandbox_now'
  | 'generic_stub_enhancement'
  | 'real_classpath_spike';
```

Rules:

- All three fields are optional for existing manifests. No existing kata JSON is required to be edited by this spec.
- Every **new** mutation kata added after this contract MUST declare all three fields.
- `capabilityTier` reflects runtime fidelity (ADR 0007 tiers), not difficulty or delivery order; a `real_classpath_spike` kata cannot be published as available before its spike gate passes.
- `ChallengeMutantSchema` keeps the additive optional `riprStage`, `faultClass`, `expectedKillMode` metadata from Spec 72; `expectedKillMode: 'unified'` remains accepted as the legacy sentinel. These fields never affect kill attribution or scoring.

### 4.2 Derived Catalog Summary Contract

`ChallengeCatalogLoader` exposes a pure derivation over validated manifests:

```ts
export interface MutationCatalogSummary {
  totalChallenges: number;
  shardCount: number;
  tiers: Record<string, number>;                 // resolved catalogTier -> count
  archetypes: Array<{ id: string; count: number }>;
  capabilityTiers: Record<string, number>;
  taskCode: { prefix: 'TST'; first: string; last: string; contiguous: boolean };
  curriculumOrder: { first: number; last: number; contiguous: boolean };
}
```

`summary.totalChallenges === challenges.length`; `summary.shardCount` equals the number of parsed shard files; `contiguous` is computed from the loaded set, never from a literal.

### 4.3 Single Legacy Resolver (Shared SSOT)

One shared resolver in `shared/` (consumed by backend and frontend; no parallel copy) maps a manifest to its effective catalog metadata:

```ts
export interface EffectiveCatalogMeta {
  catalogTier: 'L0' | 'L1' | 'L2' | 'L3';
  archetype: string;
  capabilityTier: 'in_sandbox_now' | 'generic_stub_enhancement' | 'real_classpath_spike';
}

export function resolveCatalogMeta(challenge: {
  id: string;
  archetype?: string;
  catalogTier?: string;
  capabilityTier?: string;
}): EffectiveCatalogMeta;
```

- Declared fields always win.
- Legacy fallback for the 42 baseline katas: `kata_prim_* -> L0 / l0_primitives`; `kata_rev_* -> L1 / l1_reverse`; `kata_test_* -> L3` with the existing six-archetype membership moved into this single resolver. Legacy katas default to `capabilityTier: 'in_sandbox_now'`.
- Unknown IDs that declare no metadata fail validation for new katas rather than guessing silently.

### 4.4 API Projection

`PracticeChallengeItem` adds optional projected fields read from `manifest_json`:

```ts
catalogTier?: string;
archetype?: string;
capabilityTier?: string;
```

`GET /api/practice/challenges` keeps its existing response envelope and status behavior; only these optional fields are added. `PracticeChallengeCatalog.listChallenges` selects them with `json_extract` when `manifest_json` is valid JSON, and the frontend type adds the same optional fields.

### 4.5 Frontend Presentation Contract

- `PracticeCatalogConstants.ts` retains presentation metadata only: archetype label, icon, and badge styling. It contains no numeric counts, no `'Все (42 каты)'`, no `'(5)'`/`'(6)'` literals, and no hardcoded ID-substring `match` arrays for testing archetypes.
- Category badge for `testing_mutation` is computed from the loaded challenges: `` `${count} Katas (L0–L3)` `` (or the existing localized template with `count` interpolated).
- Archetype options and counts are derived from `resolveCatalogMeta` over the loaded challenges; membership matches on `meta.archetype === archetypeId`.
- L0/L1 tier filters use `meta.catalogTier`, not `id.startsWith(...)`.
- When the catalog is empty or still loading, counts render `0` or the badge is hidden; no literal fallback count is displayed.

### 4.6 Golden Baseline Snapshot Contract

Path: `backend/tests/fixtures/mutation_catalog_baseline.json`.

```ts
export interface MutationCatalogBaseline {
  schemaVersion: 1;
  capturedFromCommit: string;
  shardCount: number;
  totalChallenges: number;
  katas: Array<{
    id: string;
    taskCode: string;
    curriculumOrder: number;
    catalogTier: 'L0' | 'L1' | 'L2' | 'L3';
    archetype: string;
    requiredMutationScore: number;
  }>;
}
```

- Captured from untouched `main @ fcdc269` before any catalog script, schema, or JSON change.
- Verification asserts every baseline kata still exists with the same `taskCode`, `curriculumOrder`, resolved `catalogTier`, resolved `archetype`, and `requiredMutationScore`.
- Additions are allowed and reported as `ADDED`; removals or identity changes fail until the snapshot is intentionally updated in the same reviewed change.
- The snapshot is not used to derive runtime behavior or UI counts.

### 4.7 Verification Script Contracts

- `verify_all_mutation_challenges.js`: removes literal `8`, `6`, `30`, `42`, and the `ARCHETYPE_EXPECTED_IDS` fixed lists. Asserts: at least one shard parsed; every shard is a JSON array; `CodingChallengeSchema` valid; unique `id` and `taskCode`; `curriculumOrder` contiguous `1..N`; `TST-01..TST-N` contiguous and aligned with `curriculumOrder`; every kata resolves a valid tier/archetype; every declared archetype has `>= 1` kata; `requiredMutationScore` in `(0, 100]`; non-empty `referenceSolutionFiles`; zero stillborn via existing full-unit mutant checks; baseline snapshot subset check.
- `verify_mutation_golden_gate.js`: `TOTAL_KATAS` and all summary strings derive from `ChallengeCatalogLoader.loadMutationChallenges().length`; the gate additionally fails if loaded count is below the baseline snapshot count. Per-kata starter/golden assertions and watchdog stay unchanged.
- `verify_starter_workspaces_integrity.js`: removes `shardFiles.length === 8` and `mutChallenges.length === 42`; validates every parsed shard and asserts `mutChallenges.length >= baseline.totalChallenges`.
- `test_practice_task_codes.js`: TST count and contiguity derive from the loaded mutation catalog; non-TST totals remain out of scope.
- Verification output prints the derived counts and any `ADDED` IDs so growth is visible, not silent.

### 4.8 Mutant Representation Decision Contract

Before any new shard or Wave A content is merged, measure the current full-`mutatedContent` format against a compact representation on the real catalog and real daemon payload path:

- metrics: total JSON bytes per shard, parse time, `JvmMutationEngine` payload size, mutation apply time, and golden-gate wall time;
- acceptance: no regression in golden correctness or per-test latency, measurable reduction in bytes/payload, and no new ambiguity in applying a mutant;
- the existing full-`mutatedContent` format remains canonical until a follow-up ADR/spec explicitly adopts a compact format;
- no mutation is applied by blind string replacement; mutant application remains the explicit contract owned by Spec 72.

---

## 5. Storage & Zero-Downtime Migration Contract

### Rollout Strategy

`Expand -> Migrate -> Contract` with no database DDL.

1. **Expand:** add optional `catalogTier`, `archetype`, `capabilityTier` to `CodingChallengeSchema`; add the shared resolver; capture and commit the baseline snapshot; add `loadMutationCatalogSummary`.
2. **Migrate:** update verification scripts and frontend constants/hooks to consume the summary and resolver; add optional API projection fields; existing 42 manifests stay untouched and resolve through the single legacy resolver.
3. **Contract:** remove hardcoded count/label literals from the touched scripts and frontend testing catalog. The legacy resolver remains until existing katas are optionally backfilled in a future content change; no forced JSON churn now.

### Schema and Storage Diff

- **SQL DDL:** none.
- **JSON manifests:** additive optional fields only; no shard rename; no existing ID, order, threshold, or mutant changes required.
- **`coding_challenges.manifest_json`:** stores the full manifest; new optional fields appear after the normal catalog reseed/upsert. No manual update or backfill is required; existing rows without new fields resolve via the shared legacy resolver.
- **`coding_submissions`:** untouched.

### Lock Safety and Compatibility

- No table rewrite, no column change, no destructive backfill, no long-running lock.
- `CatalogSeeder` idempotent upsert behavior is unchanged; startup order is unchanged.
- API consumers that ignore the new optional fields remain valid.
- The baseline snapshot and golden gate results stay comparable before and after the change.
- Rollback is a code revert: no stored data depends on the new optional fields.

---

## 6. Hoare-Logic Behavioral Contracts ({P} C {Q})

### 6.1 Manifest Load and Summary Derivation

**{P}** `json/mutation_challenges/` exists and contains at least one JSON shard; the TypeBox schema and shared resolver are loaded.

**C** Read shards in sorted order; validate every entry; derive `MutationCatalogSummary` and each kata's `EffectiveCatalogMeta` from validated manifests.

**{Q}** `totalChallenges` equals the validated entry count; `shardCount` equals the parsed shard count; `tiers`, `archetypes`, and `capabilityTiers` sum to `totalChallenges`; `contiguous` is true only when the loaded order/codes are contiguous; the summary contains no hardcoded totals.

**Orthogonal invariants:** Derivation is pure and deterministic; adding a valid shard/kata changes the summary without editing verification scripts or frontend labels; an invalid manifest fails loading rather than being counted.

### 6.2 Verification Scripts Without Hardcoded Totals

**{P}** The baseline snapshot exists and is valid; the current catalog loads and validates.

**C** Run structural checks, contiguity checks, schema checks, full-unit mutant checks, and the baseline subset comparison; print derived counts and `ADDED` IDs.

**{Q}** Every baseline kata is present with identical identity fields; every current kata is structurally valid; every declared archetype has at least one kata; the script exits non-zero on any removal, invalid manifest, stillborn mutant, or broken contiguity; no numeric total from the old fixed catalog remains in the script.

**Orthogonal invariants:** Adding a valid kata does not require editing the script; removing a baseline kata fails until the snapshot is intentionally updated; verification reads the same loader path as production.

### 6.3 API Projection and Frontend Filters

**{P}** A valid catalog is seeded in `coding_challenges`; the authenticated request reaches `GET /api/practice/challenges`; the frontend receives the response array.

**C** Project optional `catalogTier`, `archetype`, and `capabilityTier`; resolve effective metadata with the shared resolver; compute badge counts and archetype/tier options from the received challenges.

**{Q}** For every returned testing challenge, the frontend displays membership consistent with `resolveCatalogMeta`; badge counts equal the number of loaded challenges in that category; no numeric count or archetype membership literal from the old constants appears in rendered labels; unknown/absent optional fields fall back to the shared legacy resolver.

**Orthogonal invariants:** Counts are identical across API and UI for the same catalog; filtering does not mutate the catalog; adding a kata with declared metadata appears in the correct badge/archetype without a frontend code edit.

### 6.4 Baseline Snapshot Guard

**{P}** A baseline snapshot captured from `main @ fcdc269` exists before any catalog change.

**C** Compare the loaded catalog against every baseline entry by `id` and identity fields.

**{Q}** Missing or changed baseline entries are reported individually and fail verification; added entries are reported and pass; the snapshot itself is never generated from the modified catalog during the same verification run.

**Orthogonal invariants:** The snapshot contains no source code or secrets; regenerating it is an explicit reviewed action; runtime behavior never reads the snapshot.

### 6.5 Mutant Metadata and Representation Compatibility

**{P}** Existing manifests use full `mutatedContent`; optional `riprStage`/`faultClass`/`expectedKillMode` metadata may be present or absent; `expectedKillMode` may be the legacy `'unified'` sentinel.

**C** Validate manifests; run the existing full-unit mutant checks and the representation measurement on the real catalog/daemon payload path; leave runtime application unchanged.

**{Q}** Every existing manifest remains valid; the golden gate still loads and executes the same mutant set; measurement results are recorded; no compact format is applied at runtime until a follow-up decision.

**Orthogonal invariants:** Metadata never changes kill attribution or scoring; measurement does not alter catalog bytes; mutant application remains explicit and deterministic.
