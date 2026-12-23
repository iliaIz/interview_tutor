# Spec 78 P8a / T26 (#318) - Gate 4 `semantic_v2` Rubric & Prompt Contract Report

> **Spec:** [Spec 78 §4.1](../../architecture/specs/78_SEMANTIC_V2_CANDIDATE_CONTRACT_AND_WAVE_A_KATAS.md)
> **Ticket:** #318 (T26, Tracer-Bullet)
> **Commit:** `1cded0e4a460e94c3b017ef74fdf3f7dc82c36c6` (`1cded0e`)
> **CI evidence:** GitHub Actions `ai-verify.yml` run [`51320921675`](https://github.com/iliaIz/interview_tutor/actions/runs/51320921675), job `Quality Gate & Invariant Tests` (`158543658460`), conclusion `success`
> **Scope:** Gate 4 evaluator prompt/rubric assembly only; no scoring formula, analyzer rule, catalog, or UI changes.

---

## 1. Implementation Summary

| Acceptance item (Spec 78 §4.1) | Implementation | Evidence |
| :--- | :--- | :--- |
| Resolve challenge context from manifest metadata | `buildCodeEvaluatorSystemInstruction` accepts `track`, `challengeMode`, `gradingContract`, `starterTestMode`, `requiredMutationScore`, `oracleDimensions`; `isChallengeContext` accepts `dpContext` fallback only when one of those keys exists. | `backend/src/services/codeEvaluator.ts` (319 lines) |
| `legacy_percentage` / absent byte compatibility | Testing context without `gradingContract: 'semantic_v2'` returns exact `TESTING_COMPASS_RUBRIC`; `legacy_percentage` with extra metadata resolves to the same string. | `verifyPromptTextAssertions.ts` assertions `legacyContractInstruction === TESTING_COMPASS_RUBRIC`, no `semantic_v2` marker |
| `semantic_v2` rubric variant | `buildSemanticV2TestingRubric` appends the contract section to the untouched legacy `TESTING_COMPASS_RUBRIC`; threshold defaults via `DEFAULT_REQUIRED_MUTATION_SCORE` (80). | `backend/src/prompts/core/testingEvaluatorRubric.ts` (144 lines) |
| Gate 3 score meaning | Rubric states 70 kills (`1.0` explicit assertion kill, `0.5` crash-only, `0.0` survive/timeout/abort), Oracle Diversity `15` over boundary/value/typed-negative/selective-interaction, Warning penalty `15` with `0.20` per scoring warning and `max(0, 1 - 0.20 * W_warning)`. | Deterministic assertions in `verifyPromptTextAssertions.ts` |
| Hard gates | Rubric states deterministic baseline compile/pass, `executedTestCount > 0`, `skippedCount === 0`, `abortedCount === 0`, `stillbornCount === 0`, zero ERROR `TestQualityFinding`, and `ANALYSIS_UNAVAILABLE` / `STILLBORN_MUTANTS_PRESENT` / `SEMANTIC_HARD_GATE_FAILED` as non-negotiable failures. | Deterministic assertions |
| Server authority for Gate 3 | Rubric requires server `mutationScore >= requiredMutationScore` and forbids the judge from recomputing/overriding Gate 3 score, threshold, or kill attribution. | Deterministic assertions |
| Oracle / warning guidance | Explicit kills preferred over crash-only; oracle diversity rewarded across the four required dimensions; scoring warnings flagged (`OVERBROAD_EXCEPTION_ORACLE`, `ASSERT_THROWS_MULTIPLE_STATEMENTS`, `CONDITIONAL_OR_LOOP_GATED_ASSERTION`, `SENSITIVE_EQUALITY`). | Deterministic assertions |
| `review_repair` guidance | Rubric resolves `starterTestMode: review_repair`, requires removing all ERROR findings, replacing rotten-green/tautological assertions, avoiding mocking values/records/collections, and preserving determinism. | Deterministic assertions |
| No Sealed Interfaces / Project Loom penalties | Rubric explicitly states `semantic_v2` adds no Sealed Interfaces or Project Loom penalty for test classes. | Deterministic assertions |
| Zero leakage of mutant diffs / reference tests | Builder accepts only metadata fields; sentinel payloads (`mutants`, `referenceSolutionFiles`) passed as `any` are absent from the rendered prompt. | Deterministic sentinel leak assertions |

## 2. Prompt Contract Resolution Rules

1. Testing-track selection is unchanged: `track === 'testing_mutation' || challengeMode === 'write_the_tests'`.
2. Within the testing track, `gradingContract === 'semantic_v2'` selects the semantic rubric variant; any other value (or absence) returns the byte-identical legacy `TESTING_COMPASS_RUBRIC`.
3. The semantic variant is a pure append over `TESTING_COMPASS_RUBRIC`, so legacy rubric assertions remain valid and the legacy byte contract is never rewritten.
4. `requiredMutationScore` is resolved from manifest metadata; when absent it falls back to `DEFAULT_REQUIRED_MUTATION_SCORE` (80), never to a candidate-supplied value.
5. The builder signature and runtime resolution only read metadata keys; mutant diffs, reference tests, and hidden fixtures are never part of the accepted contract.

## 3. Verification & CI Provenance

- **Local workstation (supplementary):**
  - `npm --prefix backend run test:prompts` - all prompt/anti-sycophancy/sandboxing assertions passed, including the new `semantic_v2` contract checks (exit 0).
  - Backend build and targeted resilience suites passed.
- **Remote gate:** `ai-verify.yml` run `51320921675` on branch `feat/wave-20-specs-74-79`, commit `1cded0e4a460e94c3b017ef74fdf3f7dc82c36c6`, job `Quality Gate & Invariant Tests` (`158543658460`): **GREEN** (completed `2026-12-23T11:36:59Z`).
- **Line bounds:** modified `codeEvaluator.ts` 319, `testingEvaluatorRubric.ts` 144, `verifyPromptTextAssertions.ts` 254 (all `<= 400`); no new source files.

## 4. Non-Goals Preserved

- No scoring formula or threshold changes.
- No Wave A kata JSON/shards or manifest migrations.
- No legacy-42 `semantic_v2` migration.
- No new analyzer rules, stub/compact-format/runtime flags/Docker/heap changes, or Wave B/U1/U2 UI/content.
- Legacy `TESTING_COMPASS_RUBRIC` string remains untouched and byte-identical for legacy/absent contracts.
