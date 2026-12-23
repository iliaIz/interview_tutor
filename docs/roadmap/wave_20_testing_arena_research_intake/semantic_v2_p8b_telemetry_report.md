# Spec 78 P8b / T27 (#319) - Persisted Payload Fields & Frontend Semantic Telemetry Parity Report

> **Spec:** [Spec 78 4.2](../../architecture/specs/78_SEMANTIC_V2_CANDIDATE_CONTRACT_AND_WAVE_A_KATAS.md)
> **Ticket:** #319 (T27, Tracer-Bullet)
> **Commit:** `6a24b0d8f4e864160804f5d099efac99994bc2b2` (`6a24b0d`)
> **CI evidence:** GitHub Actions `ai-verify.yml` run [`51324462868`](https://github.com/iliaIz/interview_tutor/actions/runs/51324462868), job `Quality Gate & Invariant Tests` (`158555692823`), conclusion `success`
> **Scope:** Backend Gate 3 payload mapping, frontend telemetry forwarding/rendering parity, and presentation-only Wave A catalog constants. No scoring formula, threshold, catalog, or rubric changes.

---

## 1. Implementation Summary

| Acceptance item (Spec 78 4.2) | Implementation | Evidence |
| :--- | :--- | :--- |
| Additive backend payload fields | `EvaluationMutationScorePayload` in `evaluationPipelineTypes.ts` adds optional `passedThreshold?`, `requiredScore?`, `stillbornCount?`; `gate3MutationPayload.ts` maps them from `mutResult` with explicit `!== undefined` checks (preserving `false`/`0`) and omits absent fields. | `backend/tests/test_practice_evaluation_session.js` Spec 78 T27 mapping assertions |
| Gate 3 payload parity without formula changes | `ChallengeEvaluationSession.ts` Gate 3 payload construction uses the helper; scoring formulas, `schemaVersion: 2`, and all existing fields (`gradingContract`, `rawKillPercentage`, `explicitKills`, `crashKills`, `timedOutCount`, `abortedCount`, `oracleDiversity`, `warningPenalty`, `killMatrix`, `qualityFindings`) remain intact; legacy rows omit new fields. | Real probe scenario `legacy` persists exactly `killedMutants,totalMutants,percentage,passedThreshold,requiredScore` |
| Frontend types cover all Spec 78 4.2 fields | `frontend/src/types/mutationTelemetry.ts` defines semantic telemetry/probe/quality types and is re-exported from `practice.ts`; `MutationExecutionResponse` and evaluation payload types expose all optional fields. | `frontend/tests/practiceSemanticTelemetryContract.test.ts` typechecked via `typecheck:tests` |
| Forwarding without drop/recompute | `evaluationReportBuilder.ts` `forwardMutationTelemetry` merges payload/evaluation/gate `mutationScore` sources by first defined key, attaches `assertionProbe`/`refactorResilienceProbe` verbatim, and never rewrites values; `useEvaluationPipeline.ts` forwards all optional fields. | Forwarded report equality assertions against real SSE payloads |
| Server-authoritative verdict | `mutationRadarView.ts` resolves verdict from server `passedThreshold` (boolean wins) and server `requiredScore` (fallback only when server field absent); `MutationRadarWidget.tsx` uses this verdict instead of a client formula. | Hard-gate probe keeps `passedThreshold=false` despite `percentage=100` and client override `10` |
| Semantic diagnostics UI | `MutationSemanticDiagnostics.tsx` renders contract badge, explicit/crash split, `oracleDiversity`, `warningPenalty`, `stillbornCount`, timed-out/aborted counts, quality-finding summary, and observe-only probe labels; returns `null` for legacy-minimal payloads. | SSR `renderToStaticMarkup` assertions: verbatim values, observe-only labels, empty legacy render |
| Probe telemetry observe-only | Assertion and refactor-resilience probes render as observe-only labels and never alter the displayed Gate 3 score. | Probe view assertions (`observeOnly=true`, score unchanged) |
| Wave A presentation-only constants | `PracticeCatalogConstants.ts` adds labels/icons/badges for Wave A archetypes (`concurrency_vthreads`, `time_identity_determinism`, `interaction_mockito`, `sociable_fakes_fixtures`, `test_adequacy_review`) and capability tiers (`in_sandbox_now`, `generic_stub_enhancement`, `real_classpath_spike`), with no numeric count or membership literals. | Structural source assertions on the capability presentation section |
| Real-wire contract test | `backend/tests/evaluation_payload_probe.js` runs real `ChallengeEvaluationSession.runGates` + real SQLite `ChallengeSubmissionRepository` for semantic pass, semantic hard-gate fail, and legacy scenarios; `practiceSemanticTelemetryContract.test.ts` consumes its emitted `__EVAL_PROBE__` payload. | `npm --prefix frontend run test:catalog-contract` |
| CI wiring | Backend suites `test:practice:resilience` and `test:practice:mutation-challenges` exercise the extended session test; frontend `test:catalog-contract` runs both catalog and semantic telemetry contract tests; frontend build/typecheck unchanged. | Local green checks + remote CI run |

## 2. Real-Wire Probe Observations

- **`semanticPass`:** persisted status `PASSED`, `schemaVersion: 2`, `percentage: 80`, `gradingContract: semantic_v2`, `rawKillPercentage: 90`, `explicitKills: 4`, `crashKills: 1`, `oracleDiversity: 0.75`, `warningPenalty: 15`, `passedThreshold: true`, `requiredScore: 80`, `stillbornCount: 0`, `qualityFindings` 1 WARNING (`OVERBROAD_EXCEPTION_ORACLE`), `assertionProbe.status: OK`, `refactorResilienceProbe` `fixture_probe_semantic_refactor`/`PASSED`/`observe_only`.
- **`semanticHardFail`:** persisted status `FAILED`, `percentage: 100` but server `passedThreshold: false`, `requiredScore: 80`, `abortedCount: 1`, `oracleDiversity: 0.5`, 2 quality findings (`ERROR` + `WARNING`), `assertionProbe` `FAILED`/`ASSERTION_SITES_UNEXECUTED`. Verdict stays failed regardless of client threshold override.
- **`legacy`:** persisted status `PASSED`, mutation score keys exactly `killedMutants`, `totalMutants`, `percentage`, `passedThreshold`, `requiredScore`; no semantic fields or probes; diagnostics render empty.

## 3. Verification & CI Provenance

- **Local workstation (supplementary):**
  - `npm --prefix backend run build` - exit 0.
  - `node backend/tests/test_practice_evaluation_session.js` - exit 0, includes Spec 78 T27 Gate 3 payload mapping (present/legacy).
  - `npm --prefix frontend run test:catalog-contract` - `practiceCatalogContract: OK (shards=8, total=42, archetypes=8)` and `practiceSemanticTelemetryContract: OK (schema=2, hardPassedThreshold=false, legacyKeys=5)`.
  - `npm --prefix frontend run typecheck:tests` - exit 0.
  - `npm --prefix frontend run build` - exit 0.
- **Remote gate:** `ai-verify.yml` run `51324462868` on branch `feat/wave-20-specs-74-79`, commit `6a24b0d8f4e864160804f5d099efac99994bc2b2`, job `Quality Gate & Invariant Tests` (`158555692823`): **GREEN** (completed `2026-12-23T11:58:02Z`).
- **Line bounds:** new files `<= 350` (`gate3MutationPayload.ts` 41, `evaluation_payload_probe.js` 350, `mutationTelemetry.ts` 86, `mutationRadarView.ts` 190, `MutationSemanticDiagnostics.tsx` 125, `practiceSemanticTelemetryContract.test.ts` 325); modified files `<= 400` (`ChallengeEvaluationSession.ts` 390, `evaluationPipelineTypes.ts` 172, `test_practice_evaluation_session.js` 328, `practice.ts` 382, `evaluationReportBuilder.ts` 286, `useEvaluationPipeline.ts` 385, `MutationRadarWidget.tsx` 316, `PracticeCatalogConstants.ts` 272).

## 4. Non-Goals Preserved

- No scoring formula, threshold, or `schemaVersion` changes.
- No backend rubric/prompt changes in T27 (T26 handled separately).
- No Wave A kata JSON/shards or catalog counts/membership literals in presentation constants.
- No legacy-42 `semantic_v2` migration, analyzer rules, stub/compact-format/runtime flags/Docker/heap changes, or Wave B/U1/U2 UI/content.
