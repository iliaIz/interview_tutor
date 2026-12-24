---
status: accepted
verification: pending
date: 2026-12-25
---

# 0010. Legacy Migration Cohort Semantic v2 Migration Gate & Transition Policy

Amends ADR-0007 for the final Wave 20 migration phase only. ADR-0008 (S1 profile) and ADR-0009 (S3 profile) remain verified and are not modified. ADR-0007 frontmatter stays `verification: pending` until this ADR's zero-legacy completion gate is satisfied. Grilling decisions recorded 2026-12-25; no spec or tickets exist yet (`/to-spec` is the next routing step).

## Context & Problem Statement

ADR-0007 introduced `semantic_v2` alongside the original `legacy_percentage` contract and explicitly deferred migration of the original 42 katas to a separate final phase with its own grilling, ADR, and spec. U1/U2 (`kata_test_spring_webmvc_problem_detail`, `kata_test_jackson_financial_pan_masking`) were migrated in place under ADR-0009, leaving a **legacy migration cohort of 40 katas** (37 across shards `01`–`07`, 3 inside shard `08`) in a 71-kata / 15-shard catalog. Issue `#302` (Spec 79 umbrella) and ADR-0007 verification are the only remaining open Wave 20 gates; `#12` stays DEFERRED on S2b FAIL and is not part of this phase.

Repository facts verified 2026-12-25:

- The cohort has **152 mutants total, min 1 / max 5**: 23 katas have exactly 5 mutants; 17 have fewer (6×1, 6×2, 1×3, 4×4).
- None of the 152 legacy mutants carries semantic classification metadata (`mutatorType`, `riprStage`, `faultClass`, `expectedKillMode`); they carry only identity, name, description, location, and patch/full content.
- The manifest schema currently marks classification fields optional and requires at least one mutant; "exactly 5" is a Spec 78/guide convention, not a schema constraint. `starterTestMode: 'review_repair'` requires `semantic_v2` + `L3`; the catalog verifier additionally enforces review-rubric (P8) anchors for `semantic_v2` katas.
- Legacy scoring is `killedCount / validMutants * 100`; semantic scoring is `70*weightedKillRate + 15*oracleDiversity + 15*(1 - 0.2*warnings)` with explicit kills weighted 1.0, crash-only 0.5, timeout/abort 0, plus hard gates. Golden suites must still score exactly 100 with zero crash kills, zero stillborn mutants, and zero ERROR findings.
- Both baseline snapshots contain 71 rows (catalog fields; evaluation fields) and no contract field. Regeneration uses the real golden gate. The golden-gate baseline guard currently allows transition exceptions only for U1/U2.
- Authoring fixtures exist for all 31 existing `semantic_v2` katas plus one legacy kata (`kata_prim_01`) and 8 negative fixtures. Legacy prompts carry no review-rubric (P8) block.

A naive flag flip would silently break semantic proofs (missing classification, fewer than 5 mutants, old prompts/fixtures, baseline diffs), so the phase needs explicit invariants and a reversible transition policy.

## Decision

Adopt decision-gated migration of the legacy cohort under these settled rules:

1. **Definition of done per kata (evidence-gated minimum with targeted strengthening):** mandatory semantic grading declaration and semantic classification of every mutant; existing mutant count, identities, starter, and behavior preserved when the kata passes golden 100 (full explicit kills, zero crash, zero stillborn) and starter below threshold; otherwise that kata is strengthened to the full five-mutant semantic format with authoring proof.
2. **Snapshot transition allowlist:** a temporary, explicitly enumerated per-batch allowlist consumed by the baseline guard; only the current batch's rows may change, all other rows remain byte-identical; absent entry fails closed; the allowlist is removed when the phase closes.
3. **Schema enforcement at the load boundary:** semantic classification fields become conditionally required in the manifest schema when semantic grading is declared, in addition to existing catalog-verifier conventions. Legacy manifests without a semantic declaration are unaffected.
4. **Content freedom is bounded:** production sources, starter test, golden test, declared threshold, and existing mutant identities are frozen for learner-visible parity. Permitted during migration: semantic grading declaration, mutant classification metadata, additional mutants on the same production sources only where rule 1 requires strengthening, review-rubric (P8) prompt block, and authoring fixture. Any defect requiring changes to production sources/starter/golden/threshold is handled as a separate content ticket with its own proof, never folded into migration.
5. **Thresholds and legacy runtime preserved:** each kata keeps its declared required score; no recalibration, no historical verdict rewrite, and `legacy_percentage` remains supported indefinitely for manifests without a semantic declaration until a separate contract-retirement decision.
6. **Batch sequencing:** pilot kata `kata_prim_01` (the only legacy kata with an existing authoring fixture) first, then batches in catalog order by shard: remainder of shard `01`, `02`–`03`, `04`–`05`, `06`–`07`, then the three legacy katas of shard `08`. Each batch gets its own allowlist entry, intentional snapshot row updates for that batch only, and a green remote verification run.
7. **Authoring and prompt parity required:** each migrated kata receives a positive authoring fixture with witness/subsumption/arid-node/review-proof evidence and the review-rubric prompt anchors, matching existing semantic katas.
8. **Single migration verifier over existing seams:** one deterministic CI script reports remaining legacy membership and delegates checks to existing catalog, authoring, golden, starter-integrity, scanner, and baseline seams; it does not duplicate them and is wired into the standard backend gates.
9. **No permanent exceptions and phase kill criterion:** the phase is not complete while any legacy kata remains; if a kata cannot pass full parity after bounded content work, it is not left legacy and the blocker is resolved as a content defect.
10. **Zero-legacy completion gate:** closure requires empty legacy membership, authoring fixtures for the whole cohort, zero scanner errors, golden and starter evidence for all 71 katas, and green remote verification plus production deployment. Only then does ADR-0007 move to `verification: verified` and `#302` close; until then `#302` stays open.
11. **Routing:** multi-session `/to-spec` then `/to-tickets` with per-batch tickets and `/implement` per batch; no big-bang single-session implementation.

## Verification & Guardrail

- **Manifest schema seam:** conditional semantic-field requirements at load time (`shared/src/schemas/codingChallenge.ts`) rejected fail-closed for missing/invalid classification on semantic katas.
- **Content gate seam:** `backend/tests/verify_all_mutation_challenges.js` (classification, P8 anchors, review-repair rules) and `backend/tests/verify_kata_authoring_gates.js` (witness proof, subsumption, arid nodes, negative controls).
- **Golden/starter/baseline seams:** `verify_mutation_golden_gate.js`, `golden_gate_baseline.js`, `capture_mutation_baselines.js`, `mutation_catalog_baseline.js`, `verify_mutation_baselines.js`, `verify_starter_workspaces_integrity.js`.
- **Migration seam:** new `verify_legacy_migration.js` (migration verifier) reporting cohort membership and delegating to the seams above; wired into `backend/package.json` gates and both `.github/workflows/ai-verify.yml` and `.github/workflows/deploy.yml` (quality-gate parity).
- **Remote gate:** full `ai-verify.yml` and production `deploy.yml` runs green per batch and at closure; the allowlist must be absent at closure.

## Consequences

- **Positive:** removes the last legacy contract debt without rewriting 40 katas wholesale; preserves learner-visible content and historical verdicts; makes migration progress auditable in CI; avoids silent flag flips and permanent transition exceptions; gives a concrete closure path for ADR-0007 and `#302`.
- **Trade-offs / Negatives:** 40 prompts, 40 authoring fixtures, semantic classification of 152 mutants, and a migration verifier are substantial content work; some legacy katas will require strengthening to five mutants or separate content-defect tickets; several batches mean multiple remote verification cycles; threshold/oracle-diversity semantics may reveal latent content defects that were invisible under percentage grading.
- **Operational constraints:** each batch must keep the transition allowlist minimal and clean; CI duration grows with the new verifier only marginally because it delegates to existing gates; legacy runtime path stays supported until a future contract-retirement decision.

## Considered & Rejected Alternatives

- **Contract-only flag flip (Q1=A):** rejected because it would publish semantic katas lacking classification, five-mutant proof, P8 prompts, and authoring evidence, violating the semantic contract.
- **Full parity for all 40 without exceptions (Q1=B):** rejected as unnecessary churn for 23 katas already carrying five mutants; evidence-gated minimum with targeted strengthening keeps parity where required.
- **Big-bang single batch (Q2=A), batch by archetype (Q2=C), one kata per pass (Q11=C):** rejected because snapshot/CI diffs become hard to audit or verification overhead explodes; pilot plus shard-order batches balances signal and throughput.
- **Verifier-only enforcement (Q3=A):** rejected because invalid manifests would load and only fail later in CI; load-time schema enforcement fails closed earlier.
- **Authoring/P8 deferred as follow-up (Q4=B/C):** rejected because it would leave a two-tier semantic catalog and contradict the existing all-semantic evidence standard.
- **Recalibrate thresholds and retire legacy runtime now (Q5=B):** rejected because it rewrites historical grading semantics and mixes migration with a separate contract-retirement decision.
- **Force five mutants on all katas (Q6=B):** rejected because existing passing sets would be rewritten and new mutants would need fresh witness proofs without a correctness need.
- **Permanent transition exceptions or per-batch full snapshot regeneration without a guard (Q7=B/C):** rejected because they either leave hidden waivers forever or remove fail-closed protection for unrelated rows.
- **Allow permanent migration exclusions (Q8=B):** rejected because the phase's purpose is eliminating the legacy contract, not normalizing exceptions.
- **Unit-test-only seam (Q9=C) or separate parallel verifier (Q9=B without reuse):** rejected for weaker real-wire assurance or duplicated gate logic; a migration verifier delegating to existing seams is chosen.
- **Single-session implementation (Q10=B) and closing `#302` early (Q13=B):** rejected because scope exceeds one safe session and closing gates before empty legacy membership would record unverified completion.
- **Permit production/starter/golden edits during migration (Q12=B):** rejected because silent learner-visible content changes would invalidate parity; such fixes belong to separate content tickets.
