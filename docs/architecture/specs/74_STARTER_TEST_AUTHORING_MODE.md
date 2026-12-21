# Spec 74: Starter Test Authoring Mode, Probes & Offline Authoring Gates (P3)

> **Governing Glossary:** `Evaluation Core v2`, `Grading Contract`, `Explicit Assertion Kill`, `Test Quality Finding`, `Analysis Unavailable`, `Stillborn Mutant` ([GLOSSARY.md](../../../GLOSSARY.md))  
> **Governing ADR:** [ADR 0007](../../adr/0007-hybrid-runtime-and-evaluation-core-v2.md)  
> **Companion Specs:** [Spec 72](72_EVALUATION_CORE_V2.md), [Spec 73](73_CATALOG_CONTRACT_V2.md), [Spec 78](78_SEMANTIC_V2_CANDIDATE_CONTRACT_AND_WAVE_A_KATAS.md)  
> **Domain Classification:** `Shared-Multi-Tenant` · `Internal` · resident JVM sandbox + offline authoring gates · `<= 350L` new files

---

## 1. Intent & Workload Envelope

Deliver **P3 — Authoring & Starter-Test Mode** for review/repair katas (Plane 5) and probe-driven katas (#8, #11) without weakening final-submission integrity:

- support a pre-populated, intentionally weak/bad starter `*Test.java` suite (`starterTestMode: 'review_repair'`) whose starter pass is expected to fail `requiredMutationScore` and may intentionally contain ERROR `TestQualityFinding`s;
- add a baseline-only **Assertion-Execution Probe** that detects assertion sites that never execute even when the suite is green;
- add an optional **Refactor-Resilience Probe** whose result is recorded in payload/telemetry and must pass on the golden solution;
- add an offline **Authoring Gates** script that validates witness proof, dynamic subsumption kill-matrix, arid-node review, AI-baseline calibration, and negative fixtures on sidecar fixtures before JSON merge.

**Non-negotiable:** final submissions and golden solutions still require zero ERROR findings, baseline pass, zero skipped/aborted tests, zero stillborn mutants, and `semantic_v2` scoring per Spec 72. Starter-mode exemptions apply **only** to the starter pass in the golden gate.

### Operating Envelope

| Dimension | Contract |
| :--- | :--- |
| Scope of exemption | Starter pass only when `starterTestMode === 'review_repair'`; final candidate submission and golden pass are never exempt |
| Probe execution | Assertion probe runs on baseline only, in-memory, no candidate source rewrite, no extra JVM process |
| Refactor-Resilience Probe | Observe-only telemetry in this spec; no score formula change |
| Authoring gates | Offline only (real daemon execution in CI); never runs on the candidate grading hot path |
| Tenancy / data | `Internal`; no PII; fixtures contain source/tests and calibration metadata only |
| Runtime envelope | unchanged: `384 MB`, `-Xmx128m`, `512` PIDs, `2,500 ms` timeout, no egress |
| Persistence | no SQL DDL; additive optional fields in `evaluation_json` (`schemaVersion: 2`) and manifest-optional fields |

---

## 2. Explicit Non-Goals (Blast-Radius Protection)

The implementation agent is physically forbidden from modifying or delivering:

- **P5 stub parity:** no new Mockito/JUnit/AssertJ/Awaitility/ArchUnit behavior, no JARs, no ByteBuddy/agent.
- **P7 spikes / Wave B:** no spike harness, parent loader, real-classpath bundles, or conditional katas.
- **Compact mutant format:** no patch decoder/cutover; that is Spec 77.
- **P8 prompts/UI/rubric:** no `testingEvaluatorRubric.ts`, `codeEvaluator.ts`, `useEvaluationPipeline.ts`, or `MutationRadarWidget.tsx` edits; that is Spec 78.
- **Catalog content:** no new kata IDs/shards; #18–#22 manifests are delivered by Spec 78.
- **Legacy 42 migration:** no kata changes `gradingContract` to `semantic_v2`; all 42 stay `legacy_percentage`. Migration to `semantic_v2` is a separate final phase only after every remaining Wave 20 work item (Specs 74–79) is complete, requires its own grilling/ADR/spec, and is never auto-started by this spec.
- **Scoring formula:** no change to `70/15/15`, oracle diversity, warning penalty, or threshold; Refactor-Resilience Probe scoring impact is an open decision gate (see §4.5).
- **Runner hacks / runner flags:** no kata-specific source rewrites, no Docker/JVM flag edits, no second mutation engine.

---

## 3. Pre-Agreed Verification Seams

### Primary Seam

`backend/src/services/sandbox/ChallengeEvaluationSession.ts` — `ChallengeEvaluationSession.runGates(...)` (final-submission behavior) plus the golden-gate starter assertion in `backend/tests/verify_mutation_golden_gate.js` and the daemon baseline path it calls. This is the single primary seam for P3 behavior.

### Real-Wire Dependencies

- real `ResidentSandboxDaemon` / `CompilerService` baseline execution;
- real `JvmMutationEngine.execute(...)` via `JvmExecutionService`;
- real `TestQualityAnalyzerClient` daemon analysis;
- real SQLite `ChallengeSubmissionRepository` (temporary test DB permitted);
- real sidecar fixtures in `backend/tests/fixtures/kata_authoring_gates/`;
- zero internal mocks at the primary seam; probe unit tests may stub only the LLM judge and repository ports already injectable through `EvaluationSessionPorts`.

### Verification Commands (Remote CI Only)

```bash
npm --prefix backend run test:practice:mutation-golden
npm --prefix backend run test:practice:authoring-gates
npm --prefix backend run test:practice:resilience
npm --prefix backend run test:mutation:stubs
```

`test:practice:authoring-gates` is added by this spec as `node tests/verify_kata_authoring_gates.js`. Existing `test:practice:resilience` hosts the P3 wiring tests (`test_practice_evaluation_session.js` extensions and a dedicated starter/probe test script). All verification runs in GitHub Actions on a feature branch via `remote-verify`; no local builds, tests, or typechecks.

---

## 4. Formal Wire & Messaging Contracts

### 4.1 Manifest Additions (Additive, Optional)

`CodingChallengeSchema` adds:

```ts
starterTestMode?: 'review_repair';
assertionProbeRequired?: boolean;
refactorResilienceProbe?: boolean;
```

Rules:

- absent/false preserves existing behavior for all 42 legacy katas;
- `assertionProbeRequired: true` makes the baseline assertion probe a hard gate (§4.3);
- `refactorResilienceProbe: true` requires a sidecar fixture section (§4.5) and runs observe-only;
- `starterTestMode: 'review_repair'` is valid only for katas that also declare `gradingContract: 'semantic_v2'` and `catalogTier: 'L3'`; validation rejects other combinations.

### 4.2 Golden Gate Starter Pass vs Final/Golden Pass

| Pass | Zero ERROR findings required | Baseline pass required | Stillborn = 0 required | Score rule |
| :--- | :--- | :--- | :--- | :--- |
| Starter (`workspaceFiles`) | **No** when `starterTestMode === 'review_repair'`; **Yes** otherwise | Yes | Yes | `mutationScore < requiredMutationScore` |
| Golden (`workspaceFiles` + reference overlay) | **Yes** always | Yes | Yes | `mutationScore === 100` |
| Candidate final submission via `runGates` | **Yes** always | Yes | Yes | `semantic_v2` hard gates + `>= requiredScore` |

Concretely, `verify_mutation_golden_gate.js` currently enforces `TestQualityScanner.scan(files).isValid` on both passes; for a `review_repair` manifest the starter pass exempts only that starter-only `scan.isValid` failure while still logging the scanner's ERROR findings explicitly as expected starter defects (they must not be suppressed from the report). The existing `baselinePassed`, `stillbornCount === 0`, and starter `mutationScore < requiredMutationScore` checks remain unchanged for all katas. The golden pass always enforces `TestQualityScanner.scan(files).isValid` plus zero engine ERROR findings, baseline pass, zero stillborn, and `mutationScore === 100`; a golden pass with any ERROR finding, baseline failure, stillborn, or score `< 100` remains a failure.

### 4.3 Baseline Assertion-Execution Probe

The daemon baseline execution returns optional probe data:

```ts
export interface AssertionSiteProbe {
  file: string;
  line: number;           // 1-based
  column?: number;
  executedInBaseline: boolean;
}
export interface BaselineAssertionProbe {
  status: 'OK' | 'FAILED';
  sites: AssertionSiteProbe[];
  unexecutedSites?: AssertionSiteProbe[];
  code?: 'ASSERTION_SITES_UNEXECUTED' | 'ASSERTION_PROBE_UNAVAILABLE';
}
```

`SandboxExecutionResponse` and the daemon baseline JSON add optional `assertionProbe?: BaselineAssertionProbe`.

Rules:

- probe covers assertion API call sites (`Assertions.*`, `AssertJ assertThat` terminals, `assertAll` children, thrown-exception assertions) in test files only;
- baseline only: mutant runs do not emit or consume the probe;
- `@ParameterizedTest` and repeated-invocation sites use a **union exemption**: a site is `executedInBaseline: true` if at least one invocation executes it; the probe never marks a parameterized site unexecuted because another invocation took a different branch;
- counters are in-memory; no instrumentation file or source rewrite is written to the candidate workspace;
- when `assertionProbeRequired === true`:
  - probe unavailable/instrumentation failure → baseline gate fails closed with `ASSERTION_PROBE_UNAVAILABLE`;
  - any site with `executedInBaseline === false` → baseline gate fails closed with `ASSERTION_SITES_UNEXECUTED`;
  - failure is surfaced as a Gate 1 / baseline failure and never as `PASSED` with empty data;
- when `assertionProbeRequired` is absent/false, the probe may still run as advisory telemetry and never changes the verdict.

### 4.4 Probe Payload & Persistence

`EvaluationMutationScorePayload` / `CanonicalPersistedEvaluation` (`schemaVersion: 2`) add optional fields only:

```ts
assertionProbe?: BaselineAssertionProbe;
refactorResilienceProbe?: RefactorResilienceProbeResult;
```

```ts
export interface RefactorResilienceProbeResult {
  fixtureId: string;
  status: 'PASSED' | 'FAILED' | 'SKIPPED';
  mode: 'observe_only';
  baselinePassed: boolean;
  mutationScore?: number;
  stillbornCount?: number;
  error?: string;
}
```

### 4.5 Refactor-Resilience Probe (Observe-Only)

A fixture for a kata with `refactorResilienceProbe: true` declares, in
`backend/tests/fixtures/kata_authoring_gates/<kataId>.json`:

```ts
export interface RefactorResilienceFixture {
  fixtureId: string;
  description: string;
  refactoredWorkspaceFiles: Array<{ path: string; content: string }>;
}
```

Semantics:

- the probe runs the golden reference tests against a semantics-preserving refactored production workspace (manifest `workspaceFiles` overlaid with `referenceSolutionFiles`, with production source paths replaced by `refactoredWorkspaceFiles`);
- golden requirement: the probe must reach `baselinePassed === true`, `stillbornCount === 0`, and `mutationScore >= requiredMutationScore` on the golden solution; failing golden probe fails the authoring gates script;
- for a candidate submission, the probe result is recorded in payload/telemetry as `PASSED | FAILED` with `mode: 'observe_only'`; it must not change `mutationScore`, `passedThreshold`, or pass/fail in this spec;
- **Open decision gate:** whether a future ADR makes probe failure deduct score or block passing is undecided. Do not change `70/15/15` without that ADR.

### 4.6 Offline Authoring Gates Script

Fixture path: `backend/tests/fixtures/kata_authoring_gates/<kataId>.json`:

```ts
export interface KataAuthoringGatesFixture {
  schemaVersion: 1;
  kataId: string;
  witnessProof: {
    sourceFiles: Array<{ path: string; content: string }>;
    expectedFailureKind: 'AssertionError';
    targetMutantIds: string[];
  };
  subsumptionSuites: Array<{
    id: string;
    kind: 'golden' | 'weak' | 'ai_baseline';
    files: Array<{ path: string; content: string }>;
  }>;
  aridNodeReview: {
    reviewer: string;
    reviewedAt: string;      // ISO date
    acknowledgedNodes: Array<{ file: string; line: number; reason: string }>;
  };
  aiBaselineCalibration?: {
    files: Array<{ path: string; content: string }>;
    branchCoveragePercent: number;   // >= 90
    evidence: string;
  };
}
```

`aiBaselineCalibration` is mandatory for review/repair katas (`starterTestMode: 'review_repair'`, Wave A #18–#22); for other planes it may be omitted or included, and when present it is enforced identically.

`verify_kata_authoring_gates.js` executes real `JvmMutationEngine.execute` / baseline execution and enforces for every fixture:

1. **Witness proof:** the witness source compiles and fails on each target mutant **only** via `AssertionError` (not compile error, crash, timeout, or aborted).
2. **Dynamic subsumption kill-matrix:** compute `K(m)` = set of declared suites killing mutant `m` with the declared contract. Fail if two mutants have identical `K(m)` or one is a strict subset/superset of another (dominance); every mutant must be explicitly killed or explicitly survived by the golden suite as the fixture declares, with no stillborn mutants.
3. **Arid-node review:** every mutant injection line/node must not be listed as an unacknowledged arid node; `acknowledgedNodes` must carry reviewer, ISO date, and reason; missing review metadata fails.
4. **AI-baseline calibration (where present, mandatory for review/repair):** `branchCoveragePercent >= 90` with recorded evidence and the zero-shot baseline suite kills at most 2 of the kata's 5 mutants (target `<= 1`; hard failure `> 2`). The suite must pass baseline and produce zero ERROR findings unless it represents the review-mode starter (which is calibrated in the fixture, not as final). A missing calibration block fails the gate for review/repair katas.
5. **Negative fixtures:** mandatory controls under `backend/tests/fixtures/kata_authoring_gates/negative/` must fail with the expected specific reason: non-`AssertionError` witness failure, duplicate/dominating kill vector, unacknowledged arid node, missing calibration for review/repair, calibration with `< 90%` coverage or `> 2` kills, and stale/invalid fixture schema.
6. **Sidecar purity:** every fixture `kataId` resolves to a real manifest; fixture source files are used only in the offline gate and are never copied into candidate workspaces or persisted evaluation payloads.

Exit code is non-zero on any failure; output prints one summary line per kata and aggregated failures. The script must not fabricate pass results when the daemon is unavailable.

---

## 5. Storage & Zero-Downtime Migration Contract

### Rollout Strategy

`Expand -> Migrate -> Contract` with no database DDL and an indefinite legacy tail.

1. **Expand:** add optional manifest fields and optional persisted probe fields; baseline execution emits `assertionProbe`; golden gate learns the starter exemption only for manifests declaring `review_repair`.
2. **Migrate:** add probe execution to the baseline path and `runGates` wiring; add authoring gates fixtures and `test:practice:authoring-gates`; verify existing 42 katas keep identical golden results and `legacy_percentage` behavior.
3. **Contract:** not executed here. Starter mode and probes remain optional forever; legacy katas without fields behave exactly as before.

### Schema and Storage Diff

- **SQL DDL:** none.
- **Manifests:** additive optional fields only; no existing JSON changed by this spec.
- **`coding_submissions.evaluation_json`:** `schemaVersion` stays `2`; new optional `assertionProbe` and `refactorResilienceProbe` fields; historical rows remain valid and readable.
- **Authoring fixtures:** versioned sidecar files, not served to candidates and not written to the database.

### Lock Safety and Compatibility

- No table rewrite, column rename, or backfill.
- Existing upsert and canonical row identity unchanged.
- Probe fields never contain candidate secrets or reference-solution source in persisted rows beyond existing evaluation fields; `refactoredWorkspaceFiles` stays in fixtures only.
- Rollback is a code/schema-optional revert; `review_repair` manifests created later must not be published before the golden gate supports them.
- Legacy 42 `semantic_v2` migration is explicitly deferred to a separate final phase after all Specs 74–79 work; nothing in this rollout alters their contract.

---

## 6. Hoare-Logic Behavioral Contracts ({P} C {Q})

### 6.1 Starter-Mode Golden Gate

**{P}** A manifest is loaded; `starterTestMode === 'review_repair'` implies `gradingContract === 'semantic_v2'`; starter and golden workspaces resolve by path.

**C** Run starter and golden passes through real `JvmMutationEngine.execute`; for the starter pass allow expected ERROR findings, while enforcing baseline pass, zero stillborn, and `starterScore < requiredMutationScore`; for the golden pass enforce zero ERROR findings, baseline pass, zero stillborn, and `goldenScore === 100`.

**{Q}** Review-mode starters with intentional ERROR findings are reported as expected defects rather than gate crashes; any golden violation or any non-review starter ERROR finding fails the gate; the golden gate never marks a broken golden solution as passing.

**Orthogonal invariants:** Exemption is keyed strictly by the manifest flag; final candidate submissions are never exempt; starter findings are visible in logs, not hidden.

### 6.2 Baseline Assertion-Execution Probe

**{P}** A baseline run is requested; test files parse and compile; `assertionProbeRequired` is known from the manifest.

**C** Instrument assertion call sites in-memory; execute baseline; mark each site executed when reached, unioning across `@ParameterizedTest` invocations; return `BaselineAssertionProbe`; if required and probe unavailable or any site unexecuted, fail the baseline gate closed.

**{Q}** Every assertion site in test files is present in `sites`; parameterized sites reached by any invocation are never flagged; a required probe failure yields `ASSERTION_PROBE_UNAVAILABLE` or `ASSERTION_SITES_UNEXECUTED` and prevents passing; an optional probe never changes the verdict.

**Orthogonal invariants:** Probe is baseline-only and deterministic; no source files in the candidate workspace are rewritten; mutant outcome attribution is untouched; probe failure is never reported as an empty clean probe.

### 6.3 Refactor-Resilience Probe

**{P}** Manifest declares `refactorResilienceProbe: true`; the kata fixture declares `refactoredWorkspaceFiles`; golden reference tests exist.

**C** Run baseline/mutation against the refactored production workspace for the golden solution and, when available, the candidate workspace; record a `RefactorResilienceProbeResult` with `mode: 'observe_only'`.

**{Q}** Golden probe passes only with baseline pass, zero stillborn, and score `>= requiredMutationScore`; candidate probe outcome is persisted/telemetered when present; candidate `mutationScore` and `passedThreshold` are unchanged by the probe.

**Orthogonal invariants:** Probe is optional per kata; fixture source is never persisted; changing probe outcome cannot silently alter score formula or threshold.

### 6.4 Offline Authoring Gates

**{P}** Fixture directory exists; each fixture declares `schemaVersion: 1`; the real daemon and mutation engine are available.

**C** Validate fixture schema; run witness, subsumption suites, and AI-baseline suites through the real engine; check arid-node review records; execute negative controls.

**{Q}** Each valid fixture passes only when witness failure is `AssertionError` only, no kill-matrix dominance/duplication exists, arid nodes are reviewed, calibration (when present or required for review/repair) meets `>= 90%` coverage and `<= 2` kills, and all negative controls fail with their expected reason; any daemon failure exits non-zero without a fabricated pass.

**Orthogonal invariants:** Script is offline and deterministic for identical sources; sidecar fixtures cannot affect runtime grading; failures identify the exact kata, rule, and offending mutant.

### 6.5 Persistence and Compatibility

**{P}** A terminal evaluation exists; manifest fields may be absent; persisted evaluation is `schemaVersion: 2`.

**C** Serialize optional probe results alongside existing evaluation fields; leave historical rows and legacy manifests untouched.

**{Q}** Existing rows without probe fields remain readable; manifests without P3 fields keep previous behavior; no SQL migration or backfill is required; probe results are attributable to the evaluation that produced them.

**Orthogonal invariants:** Persistence failure never yields a passing verdict; retry is idempotent by canonical submission identity; no fixture/reference source leaks into persisted payloads.
