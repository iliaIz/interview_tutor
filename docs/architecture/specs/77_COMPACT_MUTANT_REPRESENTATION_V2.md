# Spec 77: Compact Mutant Representation v2 — Dual Decoder, Break-Even & Cutover (T10)

> **Governing Glossary:** `Evaluation Core v2`, `Stillborn Mutant`, `Analysis Unavailable` ([GLOSSARY.md](../../../GLOSSARY.md))  
> **Governing ADR:** [ADR 0007](../../adr/0007-hybrid-runtime-and-evaluation-core-v2.md) · [Spec 73 §4.8](73_CATALOG_CONTRACT_V2.md)  
> **Decision Source:** [Catalog Representation Measurement & Decision Report](../../roadmap/wave_20_testing_arena_research_intake/catalog_representation_report.md) — **ADOPT** (line-hunk v1)  
> **Companion Specs:** [Spec 72](72_EVALUATION_CORE_V2.md), [Spec 73](73_CATALOG_CONTRACT_V2.md), [Spec 78](78_SEMANTIC_V2_CANDIDATE_CONTRACT_AND_WAVE_A_KATAS.md)  
> **Domain Classification:** `Shared-Multi-Tenant` · `Internal` · catalog JSON + resident JVM sandbox mutation decoder · `<= 350L` new files

---

## 1. Intent & Workload Envelope

Execute the T10 ADOPT cutover for mutant representation on the real evaluation path:

- accept a **discriminated union** `mutatedContent` (legacy full class) **or** `patch` (line-hunk v1: `start`, `removed`, `added`, `baseSha`), with optional `formatVersion`;
- implement identical, fail-closed patch reconstruction in the resident Java runner (`SandboxJsonCodec.parseMutantsFromJson` / `MutationPipelineRunner`) and TypeScript (`normalizeMutants` in `JvmMutationEngine.ts`, currently a module-level private function at line 86 that must be exported or extracted to a pure shared module reused by `JvmMutationEngine` — no second implementation);
- map every `PATCH_*` failure to a structured `STILLBORN` mutant reason, never a crash;
- bind patches to manifest `workspaceFiles[file].content` authority; drifted/candidate-edited bases fail closed;
- apply the **break-even rule** (use `patch` only when serialized mutant JSON is smaller; otherwise keep full `mutatedContent`; `02_l1_reverse.json` remains full);
- gate catalog rewrite on a lossless byte-identical reconstruction proof **162/162**, negative controls, scanner/AST/golden equivalence, and post-Wave-A growth validation;
- keep legacy full `mutatedContent` accepted indefinitely (`Expand -> Migrate -> Contract`, no Contract execution).

Measured baseline (report, run `50619903224`, 8 shards / 42 katas / 162 mutants): byte-identical `162/162`, drifted base rejected `162/162`, corrupted `baseSha` rejected `162/162`, tampered context rejected `149/149`, shard bytes `729,203 B -> 536,647 B` (`-26.41%`), engine payload `1,043,838 B -> 594,682 B` (`-43.03%`), reconstruction `0.3563 ms` per full 162-mutant sweep.

> **Amendment (2026-12-24, owner-approved during Spec 78 T38/T39 growth gate):** The T10 absolute `0.5 ms` decoder-cost bound was calibrated on the 162-mutant baseline (`0.5 ms / 162 = 3.086 µs/mutant`). Because the prepared sweep cost scales linearly with mutant count, the absolute bound cannot hold at 63 katas / 267 mutants even at the T10 rate (`0.3563 ms × 267/162 ≈ 0.587 ms`), and GitHub-hosted runner variance (`1.81–2.99 µs/mutant` observed on identical 257–267 mutant catalogs; three consecutive CI attempts measured `0.7982 ms`, `0.5783 ms`, `0.6564 ms`) made the absolute gate structurally flaky while every structural proof stayed green. The budget is therefore normalized to the calibrated per-mutant rate: `targetMs = 0.5 ms × mutantCount / 162` (`0.5 ms` at 162 mutants, `0.825 ms` at 267 mutants). No decoder, measurement method (hash/split once per distinct base file per kata per sweep), or other gate changed; per-mutant cost is held to the original T10 calibration.

### Operating Envelope

| Dimension | Contract |
| :--- | :--- |
| Decoder cost | in-memory patch apply target `<= 0.5 ms × mutantCount / 162` per full catalog sweep, i.e. `<= 3.086 µs/mutant` at the T10 calibration (measured `0.3563 ms` / 162 mutants; `<= 0.8241 ms` at 63 katas / 267 mutants) |
| Runtime path | patch decode occurs before static-seam transform and compilation; no extra process/JVM |
| Catalog | `42` katas / `162` mutants baseline; designed to scale to Wave A without full-class duplication |
| Tenancy / data | `Internal`; source code only; no PII; persisted evaluation payload unchanged |
| Runtime envelope | unchanged: `384 MB`, `-Xmx128m`, `512` PIDs, `2,500 ms`, no egress |
| Persistence | no SQL DDL; `coding_submissions.evaluation_json` unchanged |

---

## 2. Explicit Non-Goals (Blast-Radius Protection)

The implementation agent is physically forbidden from:

- **New content:** no Wave A/B kata JSON or shard additions; Wave A shards are authored under Spec 78 using this representation contract.
- **Scoring/analyzer/rubric/UI:** no changes to `SemanticGrading`, `TestQualityAnalyzerClient`, `testingEvaluatorRubric.ts`, `codeEvaluator.ts`, or frontend widgets.
- **Stubs/P5 or spikes/P7:** no runner stub parity changes, no JARs, no parent-loader or spike harness.
- **Removal of legacy format:** full `mutatedContent` remains accepted and executable forever in this rollout; no Contract/removal step.
- **Blind replacement:** no anchor search, fuzzy matching, regex rewriting, or substring replacement; only deterministic line-index splice after hash/context verification.
- **Candidate authority:** candidates cannot supply patches or bases; only server-resolved manifests and server/daemon reconstruction are authoritative.
- **Legacy 42 contract migration:** all 42 stay `legacy_percentage`; migrating them to `semantic_v2` is a separate final phase only after all remaining Wave 20 work (Specs 74–79), with its own grilling/ADR/spec.
- **Runtime flags / Docker:** no edits to `sandbox/Dockerfile`, `docker-compose.prod.yml`, heap, GC, PIDs, tmpfs, or network.

---

## 3. Pre-Agreed Verification Seams

### Primary Seam

The resident daemon mutant-input boundary: `SandboxJsonCodec.parseMutantsFromJson` -> `MutationPipelineRunner` applying a parsed mutant onto the execution source map before compilation. The TypeScript half of the same pure contract is `normalizeMutants` (module-level in `backend/src/services/sandbox/JvmMutationEngine.ts`, to be exported/extracted without duplicating it) and must use identical fixtures/outcomes.

### Real-Wire Dependencies

- real `ResidentSandboxDaemon` / `CompilerService` / `MutationPipelineRunner` over the framed daemon protocol;
- real `JvmMutationEngine.execute(...)` and `JvmExecutionService.execute(...)`;
- real JSON shards under `json/mutation_challenges/` and real `ChallengeCatalogLoader`;
- real `TestQualityScanner` / compiler-grade analyzer and `AstSecurityScanner` on reconstructed sources;
- real `verify_mutation_golden_gate.js` (42 starter + 42 golden) and `measure_mutation_representation.js`;
- zero internal mocks at the primary seam.

### Verification Commands (Remote CI Only)

```bash
npm --prefix backend run test:practice:mutation-challenges
npm --prefix backend run test:practice:mutation-representation
npm --prefix backend run test:practice:mutation-baselines
npm --prefix backend run test:practice:mutation-golden
npm --prefix backend run test:practice:scanner
npm --prefix backend run test:mutation:stubs
```

`test:practice:mutation-representation` is extended from measurement to the cutover proof gate (dual-format decode, break-even lint, 162/162 reconstruction, negative controls, golden equivalence). `test:mutation:stubs` includes Java decoder fixture tests. All commands run in GitHub Actions on a feature branch via `remote-verify`; no local builds/tests/typechecks.

---

## 4. Formal Wire & Messaging Contracts

### 4.1 Manifest Union & Versioning

`ChallengeMutantSchema` in `shared/src/schemas/codingChallenge.ts` accepts exactly one representation per mutant:

```ts
export interface MutantPatchV1 {
  start: number;          // 0-based line index in base
  removed: string[];      // exact base lines replaced/deleted
  added: string[];        // exact mutant lines inserted
  baseSha: string;        // /^[0-9a-f]{16}$/ = SHA-256(UTF-8(base)) first 16 hex
}

export interface ChallengeMutant {
  // existing id/name/description?/mutatorType?/file/line/riprStage?/faultClass?/expectedKillMode?
  formatVersion?: 1 | 2;  // optional; 1 => full, 2 => patch; absent infers from shape
  mutatedContent?: string;
  patch?: MutantPatchV1;
}
```

Validation rules:

- exactly one of `mutatedContent` or `patch` is present; both or neither fails manifest validation;
- `formatVersion: 1` is valid only with `mutatedContent`; `formatVersion: 2` is valid only with `patch`; absent is accepted for both during transition;
- `patch.start` is an integer `>= 0`; `removed`/`added` are arrays of strings; `baseSha` matches 16 lowercase hex chars;
- `mutatedContent` remains the full compilation unit (existing normalization guard unchanged);
- `MutantDefinition` in TypeScript gains optional `formatVersion?: 1 | 2` and `patch?: MutantPatchV1`; no existing field changes meaning.

### 4.2 Base Authority & Deterministic Reconstruction

- `base` = the `workspaceFiles` entry content whose `path === mutant.file` in the same server-resolved manifest. Candidate-supplied files are never the patch base authority.
- `baseSha` = first 16 hex chars of `SHA-256(UTF-8(base))`.
- Reconstruction (`applyMutantPatch(base, patch)`) is identical in TypeScript and Java:
  1. verify `sha256(base)[:16] === baseSha`, else fail `PATCH_BASE_SHA_MISMATCH`;
  2. verify `start` is an integer, `start >= 0`, `start + removed.length <= baseLines.length`, else fail `PATCH_RANGE_OUT_OF_BOUNDS`;
  3. verify every `removed[i]` strictly equals `baseLines[start + i]`, else fail `PATCH_CONTEXT_MISMATCH`;
  4. return `baseLines.slice(0, start).concat(added, baseLines.slice(start + removed.length)).join('\n')` using `split('\n')`/`join('\n')` (lossless).
- Before execution, the daemon checks that the target file content in the execution workspace hashes to `baseSha`; if the candidate edited the production file so the hash differs, the patch fails `PATCH_BASE_SHA_MISMATCH` and becomes `STILLBORN`.
- The reconstructed full mutant source is then processed by the Spec 72 P4 static-seam transform exactly like the baseline; reconstruction precedes the transform.
- Baseline execution is unchanged: it uses the manifest workspace files, never a patch.

### 4.3 Fail-Closed Errors & STILLBORN Mapping

Patch errors are structured, never thrown as an uncaught crash:

| Code | Trigger | Runtime outcome |
| :--- | :--- | :--- |
| `PATCH_FORMAT_INVALID` | malformed patch/union at manifest or payload validation | manifest rejected at load; daemon payload returns structured error, mutant never compiled |
| `PATCH_BASE_SHA_MISMATCH` | base hash mismatch / drifted or candidate-edited base | mutant `STILLBORN` with reason `PATCH_BASE_SHA_MISMATCH` |
| `PATCH_RANGE_OUT_OF_BOUNDS` | invalid `start` or range exceeds base lines | mutant `STILLBORN` with reason `PATCH_RANGE_OUT_OF_BOUNDS` |
| `PATCH_CONTEXT_MISMATCH` | `removed` line does not equal base line | mutant `STILLBORN` with reason `PATCH_CONTEXT_MISMATCH` |

Runtime `PATCH_*` failures increment `stillbornCount`, record the structured reason on the mutant result (`stillbornReason`/`failureReason` in the runner/engine response), never count as killed/survived, and cause the existing `STILLBORN_MUTANTS_PRESENT` semantic hard gate to fail. Golden gate requires `stillbornCount === 0`.

### 4.4 Dual Decoder Contract

- **Java runner:** `SandboxJsonCodec.parseMutantsFromJson` parses either `mutatedContent` or `patch` objects; `MutationPipelineRunner` resolves patches against the target execution base map with the §4.2 algorithm and §4.3 error mapping. Both baseline and all mutants receive uniform seam-transform/compilation treatment.
- **TypeScript:** the exported/extracted `normalizeMutants` in `backend/src/services/sandbox/JvmMutationEngine.ts` validates the union, rejects malformed manifests, and executes the same pure reconstruction algorithm for authoring/validation/previews; for daemon execution it preserves the declared representation (or emits equivalent full content when needed by an existing operation) without changing semantics. The normalized payload remains deterministic.
- Shared fixture vectors (valid, drifted, corrupt hash, out-of-range, tampered context) are executed against **both** implementations and must yield identical outputs/error codes.
- `MutationExecutionRequest`/daemon JSON stay backward-compatible: payloads containing only legacy `mutatedContent` are byte-semantically unchanged.

### 4.5 Break-Even Authoring Rule & Tooling

For each mutant, the authoring/validation tooling computes its JSON-serialized byte length in both forms:

- use `patch` **only if** the serialized compact mutant object is strictly smaller than the serialized full mutant object; otherwise keep full `mutatedContent`;
- the rule is deterministic per mutant and verified by CI; no per-shard special cases;
- as measured, `02_l1_reverse.json` stays full because all 6 tiny mutants are larger in patch form (`+210 B` shard deltas disappear);
- authoring tooling (extended `measure_mutation_representation.js` plus migration helper) converts an existing full mutant into the exact line-hunk v1 patch from the manifest base, computes break-even, and emits/validates the chosen representation; no manual line counting;
- migration is lossless because the full canonical source is reconstructible byte-for-byte from the manifest base + patch, and the untouched baseline catalog snapshot remains the reference for proof.

### 4.6 Cutover Proof Gates

Before and after catalog rewrite, CI must prove:

1. **Lossless reconstruction 162/162:** for every baseline mutant, patch reconstruction equals the canonical full `mutatedContent` byte-for-byte (full-format mutants satisfy identity), and all manifest files exist in `workspaceFiles`.
2. **Negative controls:** drifted base rejected (162/162), corrupted `baseSha` rejected (162/162), tampered `removed` context rejected for every patch with non-empty `removed` (149/149 at baseline), range/format invalids rejected; both Java and TypeScript decoders pass the shared vectors.
3. **Break-even lint:** no mutant uses a patch larger than its full representation; representation report confirms total mutant-section bytes are `<=` full-format equivalent for the migrated catalog.
4. **Scanner/AST equivalence:** reconstructed golden sources produce identical `TestQualityScanner`/compiler-grade findings and `AstSecurityScanner`/static-analysis verdicts compared with full-format runs (zero ERROR findings, same warnings/status).
5. **Golden gate equivalence:** `test:practice:mutation-golden` yields the same per-kata starter scores, golden `100%`, zero stillborn, and pass/fail set as the pre-cutover baseline snapshot for all 42 katas.
6. **Latency:** reconstruction stays within the per-mutant-scaled budget `0.5 ms × mutantCount / 162` (`<= 3.086 µs/mutant`, preserving the measured `0.3563 ms` / 162-mutant baseline rate; see the 2026-12-24 amendment) and does not regress per-test latency or the golden-gate wall-time profile.
7. **Growth validation (with Spec 78):** after Wave A shards merge, re-run representation measurement; every new mutant follows break-even and payload growth scales as projected (no full-class duplication), with all gates above still green.

---

## 5. Storage & Zero-Downtime Migration Contract

### Rollout Strategy

`Expand -> Migrate -> Contract` with an indefinite legacy tail.

1. **Expand:** add the manifest union, optional `formatVersion`, shared parser/validator, Java + TypeScript decoders, break-even/migration tooling, and proof gates. No catalog bytes change yet; legacy payloads keep working.
2. **Migrate:** deploy the dual decoder first; then rewrite eligible mutants in existing shards using the break-even rule in a dedicated reviewed change (with report + baseline snapshot proof); Wave A shards later use the same representation rule. Existing legacy full mutants remain untouched where break-even chooses full.
3. **Contract:** not executed. Legacy `mutatedContent` stays supported indefinitely; no removal of the full format and no forced migration of any manifest.

### Schema and Storage Diff

- **SQL DDL:** none.
- **Evaluation persistence:** `coding_submissions.evaluation_json` unchanged; persisted rows never store mutant source payloads or patches.
- **Manifest JSON:** accepted shape widens (optional `patch` / `formatVersion`); after migration, eligible baseline mutants switch from full `mutatedContent` to `patch`. No ID, order, threshold, scoring metadata, or shard name changes.
- **Snapshots:** `mutation_catalog_baseline.json` identity fields stay identical (representation change does not touch IDs/codes/orders/tiers/thresholds); `mutation_evaluation_baseline.json` scores remain unchanged.

### Lock Safety and Compatibility

- No table rewrite, column rename, backfill, or lock impact.
- Deployment ordering is mandatory: dual-format decoder must be live before any compact manifest is loaded; a runtime without the decoder cannot read patch manifests.
- Rollback: if migration must be undone, revert the catalog migration commit while keeping the dual decoder deployed (legacy full files load on both old and new runtime); if code rollback is required, revert catalog and decoder together.
- Candidate authority is unchanged: mutations and bases come only from server manifests; static-seam transform/scoring/analysis behavior is identical for both representations.
- Legacy 42 `semantic_v2` migration remains explicitly out of scope and deferred to a separate final phase after all remaining Wave 20 work.

---

## 6. Hoare-Logic Behavioral Contracts ({P} C {Q})

### 6.1 Manifest Union Validation

**{P}** A mutation manifest is loaded/validated; each mutant declares either `mutatedContent` or `patch`, optionally with `formatVersion`.

**C** Validate the union in the TypeBox `CodingChallengeSchema`/`ChallengeMutantSchema` path (`shared/src/schemas/codingChallenge.ts`, enforced by `ChallengeCatalogLoader.loadMutationChallenges()` and the shared validator exported for tests); infer/verify `formatVersion`; validate patch field types/ranges/`baseSha` shape; reject both/neither or inconsistent versioning.

**{Q}** Every valid legacy manifest still validates unchanged; every valid patch mutant validates; any malformed mutant fails validation with a specific schema error before execution; no manifest is silently coerced from one representation to the other at load time.

**Orthogonal invariants:** Validation is pure and deterministic; existing metadata fields are preserved; schema acceptance never reads candidate source.

### 6.2 Patch Reconstruction & Fail-Closed STILLBORN

**{P}** A validated patch mutant targets file `F`; the manifest base `workspaceFiles[F].content` is available; the execution workspace file exists.

**C** Reconstruct via §4.2 in the daemon/TS decoder; verify base hash, range, and exact `removed` context; on success produce the full mutant source and apply the P4 static-seam transform; on mismatch return the mapped `PATCH_*` error as structured `STILLBORN`.

**{Q}** Successful reconstruction is byte-identical to the canonical full mutant; any hash/range/context mismatch yields exactly one `STILLBORN` mutant with the specific reason and increments `stillbornCount`; no crash/exception escapes, no mutant is marked killed/survived, and no fuzzy/fallback search occurs.

**Orthogonal invariants:** Base authority is the manifest workspace file; candidate-edited base mismatches out the patch; reconstruction is independent of mutant order; baseline path never patch-decodes.

### 6.3 Uniform Pipeline & Scanner/Golden Equivalence

**{P}** Baseline and all mutants (mixed full/patch) are available; golden reference solutions and legacy baseline snapshot exist.

**C** Run baseline and every mutant through the same transform/compile/test pipeline; run scanner/AST analysis on reconstructed sources; compare results against the pre-cutover full-format baseline.

**Q** Every golden solution achieves `100%` with zero stillborn, same starter/golden scores, and identical pass/fail set as the baseline snapshot; scanner/AST findings on reconstructed golden sources match full-format findings; static-seam transform is applied identically to baseline and every mutant.

**Orthogonal invariants:** No mutant ordering effect; no representation-dependent branch in scoring/analysis; no legacy regression when representation is mixed.

### 6.4 Break-Even Authoring & Lossless Proof

**{P}** Authoring/migration tooling receives the untouched canonical catalog and manifest bases; the shared decoder vectors exist.

**C** Compute full vs patch serialized mutant sizes; generate patches for eligible mutants; apply break-even; run lossless reconstruction 162/162, negative controls, and dual-decoder fixture vectors; emit measurement/decision report.

**{Q}** The gate passes only when every reconstructed mutant is byte-identical, all negative controls fail with expected codes, both decoders agree, and no patch is larger than its full representation; `02_l1_reverse.json` remains full; tooling never edits a manifest without passing the proof gate.

**Orthogonal invariants:** Rule is mechanical and deterministic; baseline catalog snapshot is the proof reference; report is reproducible from the same commit/catalog.

### 6.5 Expand-Migrate Legacy Compatibility

**{P}** Decoder is deployed before the catalog migration commit; historical manifests and evaluation rows exist.

**C** Load and execute both representations; persist evaluations with existing fields only; leave legacy full format accepted.

**{Q}** Pre-migration manifests execute unchanged; post-migration manifests execute with equivalent verdicts; historical evaluation rows remain readable without any change; no SQL migration/backfill occurs and no `mutatedContent` support is removed.

**Orthogonal invariants:** Rollback never requires data backfill beyond catalog revert; deployment order prevents unreadable manifests; legacy 42 stay `legacy_percentage` until the separate final migration phase after Specs 74–79.
