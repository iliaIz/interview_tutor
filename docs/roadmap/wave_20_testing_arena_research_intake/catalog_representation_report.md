# Catalog Mutant Representation Measurement & Decision Report (Spec 73 P6c / T10 #295)

> **Spec:** [Spec 73 §4.8](../architecture/specs/73_CATALOG_CONTRACT_V2.md) · [ADR 0007 §9](../adr/0007-hybrid-runtime-and-evaluation-core-v2.md)  
> **Ticket:** #295 (T10, Tracer-Bullet)  
> **Measured commit:** `16ce8db02430f188ea0122bb104a9cbcbb29b6d7` (`16ce8db`, based on integration tip `87c1359`)  
> **CI evidence:** GitHub Actions `ai-verify.yml` run [`50619903224`](https://github.com/iliaIz/interview_tutor/actions/runs/50619903224), branch `ticket/T10-mutant-representation`, conclusion `success` (golden gate + measurement steps green)  
> **Catalog measured:** 8 shards / 42 katas / 162 mutants (bytes untouched by this ticket)  
> **Decision:** **ADOPT** — the compact line-hunk representation is justified for a **follow-up ADR/spec** cutover; the existing full-`mutatedContent` format remains canonical and no runtime format change is made in this ticket.

---

## 1. Decision Summary

| Acceptance criterion (Spec 73 §4.8) | Measured evidence (run `50619903224`, commit `16ce8db`) | Verdict |
| :--- | :--- | :--- |
| No regression in golden correctness | Golden gate `42/42 katas PASSED, 0 failed/skipped`; every starter `< requiredMutationScore` (7 non-zero starter scores identical to T01 baseline captures), every golden `100%`, `0` stillborn; `test:practice:mutation-baselines` green with `0 ADDED` vs baseline | **PASS** |
| No regression in per-test latency | Golden gate `28,507 ms` internal / `28,678 ms` wall vs T01 baseline run `50617309888` `36.0 s`; slowest golden katas `2,993 / 2,534 / 1,955 ms` match T01 profile (`~3.0 / 2.5–2.6 / 1.8–1.9 s`); compact decode costs `0.3563 ms` per full 162-mutant sweep (`2.2 µs/mutant`, slowest kata `18.4 µs`) and is not in the runtime path | **PASS** |
| Measurable reduction in bytes / payload | Shard JSON `729,203 B → 536,647 B` (**−26.41%**, `−192,556 B`); `JvmMutationEngine` payloads `1,043,838 B → 594,682 B` (**−43.03%**, `−449,156 B`); mutants section `676,384 B → 227,228 B` (**−66.41%**); max payload `38,347 B → 16,405 B` (**−57.2%**) | **PASS** (one small-shard exception, see §4.1) |
| No new ambiguity in applying a mutant | `162/162` byte-for-byte reconstructions; `162/162` drifted bases rejected; `162/162` corrupted `baseSha` rejected; `149/149` tampered removed contexts rejected (`13` patches are pure insertions with empty `removed`); deterministic line index + SHA-256 base binding, fail-closed | **PASS** |
| Catalog bytes and production runtime unchanged | Only `backend/tests/measure_mutation_representation.js`, `backend/package.json` (script alias), `.github/workflows/ai-verify.yml` (measurement step + wall-time export), docs/report changed; `json/mutation_challenges/` untouched; no runtime code changed | **PASS** |

**Decision: ADOPT (recommendation only).** A compact representation yields a large, mechanically verified payload reduction where full-class duplication hurts most (mutant payload section −66.41%, worst-case payload −57.2%) at a negligible in-memory decode cost (`2.2 µs/mutant`). It is justified as the target of a follow-up ADR/spec; **this ticket does not adopt it at runtime** and leaves `mutatedContent` canonical. Open items are listed in §6.

---

## 2. Scope & Invariants

- Measurement only: the script never edits catalog shards, never changes runtime code, and never executes mutants. It reads the real catalog, builds the real engine payload strings in memory, and performs lossless in-memory reconstruction proofs plus timing probes.
- No catalog bytes modified (`json/mutation_challenges/*.json` identical before/after).
- No runtime mutant-format change, no new katas/shards, no scoring/analyzer/catalog schema/API/frontend changes, no JARs/agents/runtime flags/Docker changes.
- No local builds/tests/typechecks were run; all evidence comes from GitHub Actions on the pushed branch.

---

## 3. Methodology

### 3.1 Real seams

- **Catalog:** `ChallengeCatalogLoader.loadMutationChallenges()` (compiled `dist`, TypeBox-validated) for katas, plus the committed shard files located via `ChallengeCatalogLoader.resolveCatalogFile('mutation_challenges')` and sorted with the loader's codepoint order (loader output ids asserted equal to concatenated shard ids).
- **Payload:** `JvmMutationEngine.execute()` serializes `JSON.stringify({ files, mutants })` and `JvmDaemonClient.sendToDaemon()` frames it with a 4-byte big-endian length prefix (framing adds 4 bytes/payload to both formats, excluded from byte counts). The script reproduces that payload for every kata in two passes:
  - **starter:** `files = workspaceFiles`
  - **golden:** `files = workspaceFiles` overlaid by path with `referenceSolutionFiles` (replace existing, append missing — same overlay as `verify_mutation_golden_gate.js`)
  - 42 katas × 2 passes = **84 real payloads**.
- **Full-unit precondition:** every one of the 162 mutants satisfies the exact `JvmMutationEngine` normalization guard (`mutatedContent` contains `class `, `interface `, `record `, or `enum `), so the engine's normalization map is the identity transform and the measured payload string is byte-identical to what the engine sends. The script fails if any mutant violates this precondition.

### 3.2 Compact candidate: line-hunk v1

Each mutant keeps all metadata (`id`, `name`, `description?`, `mutatorType?`, `file`, `line`) and replaces the full `mutatedContent` string with a single deterministic hunk derived from the katas' own `workspaceFiles` base:

```json
{
  "id": "mutant_...", "name": "...", "file": "src/main/java/...", "line": 9,
  "patch": {
    "start": 17,
    "removed": ["<exact base line(s) replaced or deleted>"],
    "added": ["<exact mutant line(s) inserted>"],
    "baseSha": "0123456789abcdef"
  }
}
```

- `base` = content of the `workspaceFiles` entry whose `path === mutant.file` (same manifest).
- `baseSha` = first 16 hex chars (64 bits) of `SHA-256(UTF-8(base))`.
- `start` = 0-based line index = length of the longest common line prefix of `base` and `mutatedContent`; `removed` = base lines in the differing slice; `added` = mutant lines in the differing slice; the common suffix follows `removed` unchanged.
- **Reconstruction (in-memory apply):** split `base` on `\n`; verify `sha256(base)[:16] === baseSha`; verify `start` is an integer, `start >= 0`, `start + removed.length <= baseLines.length`; verify every `removed[i]` strictly equals `baseLines[start + i]`; return `baseLines.slice(0, start).concat(added, baseLines.slice(start + removed.length)).join('\n')`. `split('\n')` / `join('\n')` is lossless for any JavaScript string.
- **Fail-closed:** any mismatch throws (`PATCH_BASE_SHA_MISMATCH`, `PATCH_RANGE_OUT_OF_BOUNDS`, `PATCH_CONTEXT_MISMATCH`). There is no search for an anchor, no fuzzy matching, and no blind string replacement; under a cutover such a failure would map to `STILLBORN` with a structured reason.

### 3.3 Proof obligations and negative controls

The script exits non-zero unless all of the following hold for all 162 mutants:

1. every mutant is a full unit and its `file` exists in the kata's `workspaceFiles`;
2. `applyPatch(base, patch) === mutatedContent` byte-for-byte (string equality of UTF-8 JS strings);
3. applying a patch to a **drifted base** (`base + "\n// drifted"`) throws `PATCH_BASE_SHA_MISMATCH`;
4. **corrupted `baseSha`** (last hex digit flipped) throws `PATCH_BASE_SHA_MISMATCH`;
5. **tampered removed context** (first `removed` line suffixed with ` /*tampered*/`, when `removed.length > 0`) throws `PATCH_CONTEXT_MISMATCH`.

### 3.4 Metrics & timing methodology

- **Per-shard JSON bytes:** raw on-disk byte size of the committed shard (full) vs the shard re-serialized with `mutants[].mutatedContent` replaced by `patch` using the same `JSON.stringify(value, null, 2)` + trailing-newline format. `roundTripExact` confirms `JSON.stringify(JSON.parse(raw), null, 2) + '\n' === raw` for all 8 shards, so the delta is exact same-format serialization.
- **Parse time:** median of 3 warm-up + 15 timed `JSON.parse` calls per shard (`process.hrtime.bigint()`), reported per shard and summed. Also measured: real full loader path `ChallengeCatalogLoader.loadMutationChallenges()` (1 warm-up + 5 iterations) and `JSON.parse` over all 84 payload strings (1 warm-up + 10 iterations, full vs compact).
- **`JvmMutationEngine` payload size:** UTF-8 byte length of `JSON.stringify({ files, mutants })` for the 84 starter/golden payloads, plus the isolated mutants array bytes (`JSON.stringify(mutants)`).
- **Mutation apply time:** 100 iterations of reconstructing all 162 mutants across 42 katas (hash each distinct base file once per kata, then verify `baseSha` string + removed-line context + splice for every mutant), median per full sweep, per mutant, and worst kata. Full format needs no reconstruction; its direct-read baseline (`mutant.mutatedContent.length` over all 162 mutants) is measured for comparison.
- **Golden-gate wall time:** the CI golden-gate step wraps `npm run test:practice:mutation-golden` with `date +%s%3N`, writes `GOLDEN_GATE_WALL_MS` to `$GITHUB_ENV`, and the following measurement step records it. The gate itself also prints `Total gate runtime`.
- **Golden correctness / per-test latency:** taken from the same run's golden gate output (42 katas, two-sided real wire) and the baseline fixture verifier step.

### 3.5 CI wiring

- `backend/package.json`: `"test:practice:mutation-representation": "node tests/measure_mutation_representation.js"`.
- `.github/workflows/ai-verify.yml`: golden gate step wrapped to export `GOLDEN_GATE_WALL_MS`; new step **Measure Mutant Representation (Spec 73 P6c / T10)** immediately after the golden gate (which is after `build` + `build:sandbox`). Minimal change, no new job, no `deploy.yml` change.
- Output: human-readable tables plus a single line `REPRESENTATION_MEASUREMENT_JSON={...}` in the CI log.

---

## 4. Raw Measurements (commit `16ce8db`, run `50619903224`, Linux 2-core GitHub runner)

### 4.1 Per-shard JSON bytes and parse time

| Shard | Katas | Mutants | Full bytes | Compact bytes | Saved bytes | Saved % | Full parse ms | Compact parse ms |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `01_l0_primitives.json` | 6 | 12 | 40,927 | 37,910 | 3,017 | 7.37% | 0.049 | 0.046 |
| `02_l1_reverse.json` | 6 | 6 | 28,812 | 29,022 | **−210** | **−0.73%** | 0.021 | 0.023 |
| `03_l3_legacy_seams.json` | 5 | 22 | 110,524 | 61,997 | 48,527 | 43.90% | 0.066 | 0.069 |
| `04_l3_junit5_boundaries.json` | 5 | 25 | 110,085 | 79,492 | 30,593 | 27.79% | 0.105 | 0.055 |
| `05_l3_mockito_verification.json` | 5 | 24 | 85,284 | 67,189 | 18,095 | 21.22% | 0.053 | 0.071 |
| `06_l3_state_machines.json` | 5 | 23 | 137,965 | 71,776 | 66,189 | 47.98% | 0.123 | 0.075 |
| `07_l3_concurrency_loom.json` | 5 | 25 | 97,034 | 91,087 | 5,947 | 6.13% | 0.056 | 0.059 |
| `08_l3_archunit_webmvc_jackson.json` | 5 | 25 | 118,572 | 98,174 | 20,398 | 17.20% | 0.068 | 0.063 |
| **Total** | **42** | **162** | **729,203** | **536,647** | **192,556** | **26.41%** | **0.540** | **0.460** |

- `roundTripExact`: `true` for all 8 shards (CI LF checkout; script serializes with the same 2-space + trailing-newline format).
- Full loader path (`ChallengeCatalogLoader.loadMutationChallenges()`, TypeBox validation included): median **2.516 ms**.
- Honest exception: `02_l1_reverse.json` grows **+210 B (+0.73%)** because its 6 katas each carry a single tiny mutant, so the fixed patch metadata (`start`, `removed`, `added`, 16-hex `baseSha`, key names) outweighs the tiny full unit. All other 7 shards shrink (6.1%–48.0%).

### 4.2 `JvmMutationEngine` payload size (84 real payloads)

| Metric | Full `mutatedContent` | Compact line-hunk v1 | Delta |
| :--- | ---: | ---: | ---: |
| Starter payloads (42) | 498,700 B | 274,122 B | −224,578 B (−45.03%) |
| Golden payloads (42) | 545,138 B | 320,560 B | −224,578 B (−41.19%) |
| **Total (84)** | **1,043,838 B** | **594,682 B** | **−449,156 B (−43.03%)** |
| Average per payload | 12,426.6 B | 7,079.5 B | −5,347.1 B |
| Max payload | 38,347 B | 16,405 B | −21,942 B (−57.22%) |
| Mutants array section (all 84) | 676,384 B | 227,228 B | −449,156 B (−66.41%) |

- `JSON.parse` over all 84 payload strings (median): **1.087 ms → 1.077 ms** (−0.9%, within noise).

### 4.3 Apply / reconstruction time (100 iterations, median)

| Metric | Value |
| :--- | ---: |
| Full format apply (no reconstruction; direct-read baseline) | 0.0047 ms per 162-mutant sweep |
| Compact apply total (hash once per distinct base file + verify + splice, 162 mutants) | **0.3563 ms** per sweep |
| Compact apply per mutant | **2.2 µs** |
| Worst single kata compact apply | **18.4 µs** |

### 4.4 Lossless reconstruction and ambiguity proofs

| Proof / negative control | Result |
| :--- | ---: |
| Mutants scanned | 162 |
| Full-unit mutants (engine normalization identity) | 162 / 162 |
| Target files resolved in `workspaceFiles` | 162 / 162 |
| Byte-for-byte reconstruction (`applyPatch === mutatedContent`) | **162 / 162** |
| Drifted base rejected (`PATCH_BASE_SHA_MISMATCH`) | **162 / 162** |
| Corrupted `baseSha` rejected (`PATCH_BASE_SHA_MISMATCH`) | **162 / 162** |
| Tampered removed-line context rejected (`PATCH_CONTEXT_MISMATCH`) | **149 / 149** (13 patches are pure insertions with empty `removed`) |
| Script result | `ALL PROOFS PASSED`, exit 0 |

### 4.5 Golden gate wall time, correctness and per-kata latency (same run)

- **Golden-gate wall time (CI step wrapper):** **28,678 ms**; internal gate runtime `Total gate runtime: 28.5s (28507 ms)`.
- **Correctness:** `Result: 42/42 katas PASSED, 0 failed/skipped`; every golden score `100%`; 7 non-zero starter scores exactly `kata_prim_04_mock_void_command=50`, `kata_test_idempotent_account_service=25`, `kata_test_financial_tx_validator=20`, `kata_test_dynamic_rbac_matrix_testfactory=20`, `kata_test_resilience_circuit_breaker=20`, `kata_test_sliding_window_rate_limiter=20`, `kata_test_spring_webmvc_problem_detail=20` (matches T01 baselines). Baseline fixture verifier: green, `0 ADDED` vs baseline.
- **Per-kata pass latency (each pass = baseline + all mutants for that kata):**

| Series | Min | Median | Mean | Max | Total |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Starter passes (42) | 58 ms (`rev_06`) | 229.5 ms | 254.6 ms | 1,685 ms (`prim_01`, cold first kata) | 10,694 ms |
| Golden passes (42) | 77 ms (`rev_06`) | 244 ms | 423.4 ms | 2,993 ms (`deadlock_provocation`) | 17,784 ms |

- Slowest golden katas: `deadlock_provocation_ordered_locking` 2,993 ms, `awaitility_polling_stability` 2,534 ms, `virtual_thread_carrier_pinning` 1,955 ms, `rev_04_flaky_sleep_race` 1,108 ms, `race_condition_ledger_transfer` 603 ms.
- **Comparison with T01 baseline (registry §2.36, run `50617309888`, commit `8e6d303`, same runner class):** gate `36.0 s` → `28.5 s` (**−20.8%**, no regression); slowest katas profile unchanged (`~3.0 s / ~2.5–2.6 s / ~1.8–1.9 s` in T01 vs `2,993 / 2,534 / 1,955 ms` here). No runtime code or test suite changed in this ticket, so the profile reflects runner/cache variance only.

---

## 5. Acceptance Analysis

1. **Golden correctness — no regression.** All 42 katas pass both sides against the real daemon in the measured run; starter/golden kill evidence matches the committed T01 evaluation baseline, and the baseline fixture verifier reports zero drift. ✔
2. **Per-test latency — no regression.** The golden gate wall time is below the T01 baseline (`28.5 s` vs `36.0 s`) with the same heavy-kata profile, and per-kata medians are in the same range. The only new cost of the candidate format is in-memory reconstruction: `0.3563 ms` for a full 162-mutant catalog sweep (`2.2 µs/mutant`, worst kata `18.4 µs`), i.e. `~0.0015%` of one 2,500 ms per-test cap per mutant and below the full payload's ~1 ms JSON parse. No runtime path is changed, so production latency is unchanged by definition. ✔
3. **Measurable reduction in bytes/payload.** Manifest shard bytes −26.41%, engine payload bytes −43.03%, mutants section −66.41%, max payload −57.22%, payloads' mutant data shrinks from ~676 KB to ~227 KB across one full golden-gate run. The single per-shard exception (`02_l1_reverse.json`, +210 B / +0.73%) is small and explained by fixed patch metadata on tiny single-mutant katas; it does not offset the aggregate savings, but it should inform a cutover policy (§6). ✔
4. **No new ambiguity in applying a mutant.** The format is deterministic and self-verifying: explicit 0-based line index, exact removed-line echo, base SHA-256 prefix binding, and fail-closed errors. `162/162` reconstructions are byte-for-byte identical, and all negative controls (`162/162` drift, `162/162` corrupted hash, `149/149` tampered context) are rejected. There is no anchor search or blind replacement. ✔

---

## 6. Decision & Unresolved Items

**Decision: ADOPT (compact representation justified for a follow-up ADR/spec).**  
The line-hunk v1 candidate clears every Spec 73 §4.8 acceptance criterion on the real 8-shard / 42-kata / 162-mutant catalog and the real engine payload path. It removes roughly two-thirds of the mutant bytes in the daemon payload and a quarter of catalog shard bytes while adding microseconds of decode work. **The full-`mutatedContent` format remains canonical in this ticket; no runtime format change, schema change, or catalog rewrite is made here.** Any cutover requires a follow-up ADR/spec and implementation ticket.

What remains unresolved (to be settled by the follow-up ADR/spec):

1. **Schema & versioning:** how `ChallengeMutantSchema` accepts either full `mutatedContent` or `patch` (discriminated union / optional fields), whether a `formatVersion` is declared, and authoring/validation tooling that generates/checks patches. Coexistence keeps existing manifests valid; byte-identical reconstruction should remain a validation gate.
2. **Daemon-side decoder:** implement the patch decode in the runner (`SandboxJsonCodec.parseMutantsFromJson` / pipeline path), apply it uniformly to baseline and mutants (Spec 72 P4 invariant), and map any `PATCH_*` failure to a structured `STILLBORN` reason instead of a crash. Not implemented in T10.
3. **Base-source authority:** patches bind to `workspaceFiles[file].content` (manifest), not candidate-supplied files. A cutover must specify behavior if a mode ever allows candidates to edit production sources (hash gate would reject → `STILLBORN`).
4. **Small-mutant break-even:** decide between uniform compact serialization (accepting `+210 B` on `02_l1_reverse.json`) and a hybrid/lint rule (e.g. keep full `mutatedContent` when the patch JSON is not smaller). The measurement script records per-shard savings so the rule can be data-driven.
5. **Growth validation:** the measurement covers the baseline catalog only. Before Wave A shards merge under a compact format, re-run the measurement on the expanded catalog and verify payload growth scales as projected (full-class duplication avoided).
6. **Scanner / AST / security path equivalence:** confirm reconstructed sources feed `TestQualityScanner`, `AstSecurityScanner`, and static analysis identically; golden gate equivalence must be re-proven in the cutover ticket (no A/B runtime comparison was possible here because no runtime change was allowed).

---

## 7. Reproduction

- Script: `backend/tests/measure_mutation_representation.js` (347 lines, measurement-only).
- Command (remote CI only; requires prior `npm --prefix backend run build`): `npm --prefix backend run test:practice:mutation-representation`.
- CI: `.github/workflows/ai-verify.yml`, step **Measure Mutant Representation (Spec 73 P6c / T10)** after **Run Mutation Golden Gate**, consuming `GOLDEN_GATE_WALL_MS` exported by the wrapped golden-gate step.
- Latest verified run: `ai-verify.yml` run `50619903224` on commit `16ce8db02430f188ea0122bb104a9cbcbb29b6d7` (`success`); log line `REPRESENTATION_MEASUREMENT_JSON=...` holds the machine-readable summary used for the tables above.
