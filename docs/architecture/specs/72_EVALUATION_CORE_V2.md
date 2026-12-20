# Spec 72: Evaluation Core v2 — Compiler-Grade Test Analysis, Semantic Grading & Source-Hack Removal

> **Governing Glossary:** `Evaluation Core v2`, `Grading Contract`, `Explicit Assertion Kill`, `Crash-Only Kill`, `Oracle Diversity`, `Test Quality Finding`, `Static Seam`, `Analysis Unavailable`, `Stillborn Mutant` ([GLOSSARY.md](../../../GLOSSARY.md))  
> **Governing ADR:** [ADR 0007](../../adr/0007-hybrid-runtime-and-evaluation-core-v2.md)  
> **Companion Specs:** [Spec 02](02_TESTING_AND_MUTATION_ARENA.md) (partially superseded), [Spec 43](43_PRACTICE_EVALUATION_DEEPENING.md), [Spec 69](69_TESTING_MUTATION_AI_GROUND_TRUTH_AND_TELEMETRY_PARITY.md)  
> **Domain Classification:** `Shared-Multi-Tenant` · `Internal` · resident JVM sandbox · `<= 350L` new files

---

## 1. Intent & Workload Envelope

Replace the three highest-risk evaluation-core gaps before the Wave 20 kata expansion:

- **P4:** remove kata-specific source rewriting from the mutation path and replace it with one explicit compiler-AST static-seam transform applied identically to baseline and mutants.
- **P1:** replace production lexical test-quality scanning with compiler-grade `jdk.compiler` analysis, with fail-closed `ANALYSIS_UNAVAILABLE` behavior.
- **P2:** add a server-authoritative `semantic_v2` grading contract that separates explicit assertion kills, crash-only kills, timeouts, aborts, skipped tests, and stillborn mutants, while keeping the existing 42 katas on `legacy_percentage`.

This spec supersedes Spec 02's Pitest engine description, raw-kill formula, 2,000 ms timeout statement, and scanner-only assertion enforcement. Spec 02 remains historical context for the rest of the arena. The functional registry's historical rationale is appended to, never rewritten.

### Operating Envelope

| Dimension | Contract |
| :--- | :--- |
| Per-test latency | p50 `<= 300 ms` observed target; p95 `<= 1,000 ms`; p99/hard cap `<= 2,500 ms` |
| Cold test start | `<= 2,000 ms` |
| Evaluation E2E | p95 `<= 120 s` including Gate 4 AI judging; Gate 3 mutation is bounded by the per-test cap and daemon timeout |
| Projected QPS | `<= 2 submissions/s` burst, `<= 8` concurrent evaluation sessions; resident daemon pool is 16 workers |
| Tenancy | `shared-multi-tenant`; every submission is keyed by `userId` in `coding_submissions`; catalog manifests are shared read-only |
| Data classification | `Internal`; candidate source/tests only; no PCI data is intentionally accepted; PII must not be introduced by fixtures |
| Runtime envelope | `384 MB` container, `-Xmx128m` production heap, `512` PIDs, `32 MB` `/tmp` tmpfs, no egress |
| Persistence | Existing `coding_submissions.evaluation_json`; `schemaVersion: 2`; additive fields only |

---

## 2. Explicit Non-Goals (Blast-Radius Protection)

The implementation agent is physically forbidden from modifying or delivering the following in this spec:

- **P3 starter/repair mode:** no pre-populated starter-test authoring mode, baseline assertion-execution probe, or Refactor-Resilience Probe.
- **P5 stub parity:** no new Mockito/JUnit/AssertJ/Awaitility/ArchUnit behavior, no `@InjectMocks` expansion, no real-library JARs, no ByteBuddy agents, no JVM `-javaagent`.
- **P6 catalog de-hardcoding:** no changes to `backend/tests/verify_all_mutation_challenges.js`, `verify_mutation_golden_gate.js`, `verify_starter_workspaces_integrity.js`, `frontend/src/components/practice/PracticeCatalogConstants.ts`, or count/filter projections. That is Spec 73.
- **Wave B:** no real-classpath spike harness, parent-loader changes, JUnit 6/AssertJ/Mockito/Spring/Jackson/Validator bundles, or `[REAL-CLASSPATH-SPIKE]` katas.
- **Runtime flags:** no edits to `sandbox/Dockerfile`, `docker-compose.prod.yml`, `-Xmx`, GC, PIDs, tmpfs, or network policy.
- **AI judging:** no changes to `codeEvaluator.ts`, `testingEvaluatorRubric.ts`, prompts, whiteboard, telemetry UI, or anti-spoiler behavior.
- **Catalog content:** no new kata IDs or shards. Only the two P4 debt sites are authorized: `kata_test_spy_partial_mocking_var` (kata 25) and `kata_test_deterministic_time_mockstatic_uuid` (kata 27) inside `json/mutation_challenges/05_l3_mockito_verification.json`.
- **Mutation engine:** no Pitest, bytecode mutation, generic bytecode emulation, dynamic slicing, or a second mutation runner.
- **History:** no deletion or silent rewrite of `docs/architecture/functional_registry/11_testing_and_mutation_arena.md`; append decisions and evidence only.
- **Authority:** no client-supplied mutants, threshold, or grading contract may override a resolved server manifest.
- **Build discipline:** no local builds, tests, typechecks, Docker builds, or full-disk scans.

---

## 3. Pre-Agreed Verification Seams

### Primary Seam

`backend/src/services/sandbox/ChallengeEvaluationSession.ts` — the `ChallengeEvaluationSession.evaluate(...)` / `runGates(...)` domain facade. This is the single primary seam for the evaluation lifecycle.

### Real-Wire Dependencies

- real `ResidentSandboxDaemon` and `CompilerService` over the framed TCP protocol;
- real `JvmMutationEngine` and `MutationPipelineRunner` (not a mock mutation engine);
- real `JavaStaticAnalysisEngine` with the daemon `analyzeTestQuality` operation;
- real SQLite `ChallengeSubmissionRepository` (temporary test database is permitted);
- real JSON manifests from `json/mutation_challenges/`;
- zero internal mocks at the primary seam. Analyzer rule fixtures may use source strings and real javac parsing, not mocked compiler verdicts.

### Verification Commands (Remote CI Only)

```bash
npm --prefix backend run test:practice:mutation-golden
npm --prefix backend run test:practice:mutation-challenges
npm --prefix backend run test:practice:task-codes
npm --prefix backend run test:mutation:stubs
npm --prefix backend run test:practice:ast-verifier
npm --prefix backend run test:practice:scanner
npm --prefix backend run test:practice:resilience
```

`test:practice:scanner` is extended by this spec to host the new analyzer fixture suite (positive and negative cases, including the zero-FP exemptions). All commands run in GitHub Actions on a feature branch via `remote-verify`; no local execution.

A golden baseline snapshot of the existing 42 katas must be captured before changing the scanner, runner, or kata JSON; path `backend/tests/fixtures/mutation_evaluation_baseline.json` records per kata: `id`, `starterScore`, `goldenScore`, `starterKilled`, `starterStillborn`, `goldenKilled`, `goldenStillborn`, `scannerVerdict`, `requiredMutationScore`.

---

## 4. Formal Wire & Messaging Contracts

### 4.1 Contract and Finding Types

```ts
export type GradingContract = 'legacy_percentage' | 'semantic_v2';
export type OracleDimension = 'VALUE_STATE_EQUALITY' | 'TYPED_NEGATIVE_EXCEPTION'
  | 'BOUNDARY_PARAMETERIZED_INPUT' | 'SELECTIVE_NON_STUBBED_INTERACTION';
export type TestQualityRule =
  | 'TAUTOLOGICAL_SELF_ASSERTION' | 'CONSTANT_TAUTOLOGY' | 'RAW_JAVA_ASSERT'
  | 'UNGUARDED_TRY_CATCH' | 'ASSERTION_FAILURE_IGNORED' | 'DO_NOT_MOCK_VALUE_OR_COLLECTION'
  | 'MOCKING_CUT' | 'THREAD_SLEEP' | 'UNKNOWN_TEST' | 'DISABLED_TEST'
  | 'OVERBROAD_EXCEPTION_ORACLE' | 'ASSERT_THROWS_MULTIPLE_STATEMENTS'
  | 'CONDITIONAL_OR_LOOP_GATED_ASSERTION' | 'SENSITIVE_EQUALITY' | 'ASSERTION_ROULETTE';
export interface TestQualityFinding {
  rule: TestQualityRule; file: string; lineNumber: number; column?: number; endLine?: number;
  snippet: string; message: string; severity: 'ERROR' | 'WARNING';
}
```

Rule classification is fixed:

- ERROR (hard gate): `TAUTOLOGICAL_SELF_ASSERTION`, `CONSTANT_TAUTOLOGY`, `RAW_JAVA_ASSERT`, `UNGUARDED_TRY_CATCH`, `ASSERTION_FAILURE_IGNORED`, `DO_NOT_MOCK_VALUE_OR_COLLECTION`, `MOCKING_CUT`, `THREAD_SLEEP`, `UNKNOWN_TEST`, `DISABLED_TEST`.
- WARNING with `0.20` penalty each: `OVERBROAD_EXCEPTION_ORACLE`, `ASSERT_THROWS_MULTIPLE_STATEMENTS`, `CONDITIONAL_OR_LOOP_GATED_ASSERTION`, `SENSITIVE_EQUALITY`.
- Advisory WARNING with zero penalty: `ASSERTION_ROULETTE`.

The old lexical IDs `FLAKY_SLEEP`, `NO_ASSERTIONS`, `OVER_MOCKING`, `IGNORED_TEST`, and `TAUTOLOGY_ASSERTION` are retired from production.

### 4.2 Resident Daemon Operation

Request:

```ts
export interface AnalyzeTestQualityRequest {
  operation: 'analyzeTestQuality';
  files: Array<{ path: string; content: string }>;
  challengeMode?: 'machine_coding' | 'write_the_tests';
}
export interface AnalyzeTestQualityResponse {
  ok: boolean; findings: TestQualityFinding[];
  parseErrors?: Array<{ file: string; lineNumber: number; message: string }>;
  error?: string;
}
```

The daemon dispatches on `operation`; the existing compile/mutation payloads remain unchanged when `operation` is absent. The analyzer uses `JavacTask.parse()` + `analyze()` with `Trees`/`TreePathScanner`. It resolves symbols and types; it does not match raw source text.

`JavaStaticAnalysisEngine.verify` becomes asynchronous and returns:

```ts
export interface StaticAnalysisVerdict {
  passed: boolean;
  violations: Array<{
    category: 'SECURITY' | 'AST_INVARIANT' | 'TEST_QUALITY';
    rule: string; file: string; line: number; message: string; severity: 'ERROR' | 'WARNING';
  }>;
  analysisStatus: 'OK' | 'ANALYSIS_UNAVAILABLE';
  blockingFailure?: {
    gate: 'JVM_UNIT_TESTS' | 'AST_INVARIANTS' | 'MUTATION_TESTS';
    score: number; error: string; code?: 'ANALYSIS_UNAVAILABLE';
    attempts?: Array<{ channel: 'daemon' | 'cli'; error: string }>;
  };
}
```

If the daemon operation fails, the backend performs one bounded retry, then invokes the same Java analyzer through the CLI fallback. If both fail or parsing cannot complete, Gate 2 emits `AST_INVARIANTS` `FAILED` with `ANALYSIS_UNAVAILABLE`; it never emits `PASSED` and never skips the gate. The lexical scanner is shadow-only and cannot satisfy the production gate.

### 4.3 Baseline Execution Counters

`SandboxExecutionResponse` and the daemon baseline JSON add:

```ts
export interface SandboxExecutionResponse {
  // existing fields unchanged
  executedTestCount?: number; skippedCount?: number; abortedCount?: number;
}
export interface TestCaseResult {
  testName: string; status: 'PASSED' | 'FAILED' | 'ERROR' | 'ABORTED';
  durationMs: number; failureReason?: string;
}
```

`executedTestCount` counts test methods that actually ran. `skippedCount` counts disabled/assumption-skipped methods. `abortedCount` counts assumption-aborted methods. A baseline with `executedTestCount === 0`, `skippedCount > 0`, or `abortedCount > 0` is invalid for semantic grading.

### 4.4 Mutation Request and Response

```ts
export interface MutationExecutionRequest {
  challengeId?: string;
  files: Array<{ path: string; content: string }>;
  mutants: MutantDefinition[];          // resolved server-side when challengeId resolves
  requiredScore?: number;               // resolved server-side when challengeId resolves
  gradingContract?: GradingContract;    // resolved server-side when challengeId resolves
  timeoutMs?: number;
  skipPreScan?: boolean;
}
export interface MutationExecutionResponse {
  isMutationRun: true; baselinePassed: boolean; totalMutants: number; validMutants?: number;
  killedCount: number;                  // explicit + crash kills
  survivedCount: number; stillbornCount: number;
  mutationScore: number;                // effective contract score
  passedThreshold: boolean; requiredScore: number; gradingContract: GradingContract;
  rawKillPercentage: number; explicitKills: number; crashKills: number;
  timedOutCount: number; abortedCount: number; oracleDiversity: number; warningPenalty: number;
  killMatrix: Record<string, string[]>; qualityFindings: TestQualityFinding[];
  executionTimeMs: number; mutantResults: MutantResult[]; error?: string;
}
```

`killMatrix` maps a test method identifier to the mutant IDs it killed. `qualityFindings` carries Gate 2 findings into the Gate 3 response so the frontend and AI telemetry can explain the verdict. `MutantResult.status` remains `KILLED | SURVIVED | STILLBORN`; `timedOutCount` is derived from mutant outcomes, not a fourth public status.

### 4.5 HTTP Endpoint Contract

`POST /api/sandbox/execute-mutation`

- Request body: `MutationExecutionRequest` plus optional `gradingContract`.
- If `challengeId` resolves to a manifest, the server uses the manifest's `mutants`, `requiredMutationScore`, and `gradingContract`. Client-supplied values that differ are rejected with HTTP `400` and `{ isMutationRun: true, baselinePassed: false, error: 'CLIENT_CONTRACT_OVERRIDE_REJECTED' }`; identical values are accepted.
- If `challengeId` is supplied but does not resolve, respond HTTP `404` with the same envelope and `error: 'CHALLENGE_NOT_FOUND'`.
- If `files` is missing/empty, respond HTTP `400` with `error: 'MUTATION_FILES_REQUIRED'`.
- The successful response is `MutationExecutionResponse` and always echoes `gradingContract`.
- Gate 2 analysis unavailability is a failed evaluation, not an HTTP success with an empty findings list.

### 4.6 Manifest Additions

`CodingChallengeSchema` adds optional fields only:

```ts
gradingContract?: 'semantic_v2';       // absent means legacy_percentage
oracleDimensions?: OracleDimension[];  // optional override, validated against the AST
```

`ChallengeMutantSchema` adds optional authoring metadata:

```ts
riprStage?: string;
faultClass?: string;
expectedKillMode?: string;             // accepts the legacy 'unified' sentinel
```

These metadata fields are authoring aids. They do not override kill attribution, hard gates, or the effective scoring contract.

### 4.7 P4 Static-Seam Transform

The runner owns one reviewed allowlist of declared JDK static seams:

```ts
export interface StaticSeamRule {
  owner: string;        // fully qualified declaring type, e.g. java.time.Instant
  method: string;       // method name, e.g. now
  descriptor: string;   // JVM descriptor, e.g. ()Ljava/time/Instant;
  target: string;       // fully qualified replacement type
  targetMethod: string; // replacement method name
}
```

The transform is a `jdk.compiler` AST rewrite keyed by `(owner, method, descriptor)`, not a string replacement. It is applied uniformly to the baseline source map and every mutant source map before compilation. Undeclared calls are left untouched. An unresolvable or ambiguous match produces `STILLBORN` with a structured reason (`STATIC_SEAM_UNRESOLVED` / `STATIC_SEAM_AMBIGUOUS`). `MutantTargetResolver` must not contain `UUID.randomUUID()` or `Instant.now()` substring replacements, and no `RiskValuationEngine` branch may exist.

Kata 25 is refactored to an interface/port spy. Kata 27's reference tests use honest `mockStatic` public-API semantics; the runner must not fake static mocking through source rewriting.

---

## 5. Storage & Zero-Downtime Migration Contract

### Rollout Strategy

`Expand-Migrate-Contract` for the evaluation payload, with an indefinite legacy tail.

1. **Expand:** add optional fields to TypeScript types, daemon JSON, manifest schema, and persisted evaluation. No DDL. Existing rows and clients remain valid.
2. **Migrate:** validate the analyzer in shadow mode against all 42 golden suites; switch Gate 2 to the async analyzer; migrate individual katas to `semantic_v2` only after their golden and starter evidence passes.
3. **Contract:** not executed in this spec. `legacy_percentage` remains supported until a separate contract removes it. No historical evaluation row is rewritten.

### Schema Diff

There is **no SQL DDL** in this spec. The existing `coding_submissions` table and `evaluation_json` column are reused.

`CanonicalPersistedEvaluation` remains `schemaVersion: 2` and adds optional fields only:

```ts
export interface EvaluationMutationScorePayload {
  killedMutants: number;
  totalMutants: number;
  percentage: number;                 // effective contract score
  gradingContract?: GradingContract;
  rawKillPercentage?: number;
  explicitKills?: number;
  crashKills?: number;
  timedOutCount?: number;
  abortedCount?: number;
  oracleDiversity?: number;
  warningPenalty?: number;
  killMatrix?: Record<string, string[]>;
  qualityFindings?: TestQualityFinding[];
}

export interface CanonicalPersistedEvaluation {
  schemaVersion: 2;
  // existing fields unchanged
  mutationScore?: EvaluationMutationScorePayload;
  qualityFindings?: TestQualityFinding[];
}
```

### Lock Safety and Compatibility

- No table rewrite, no column rename, no backfill update, and no `ALTER TABLE`.
- Existing upsert behavior in `ChallengeSubmissionRepository.persistSubmission` is retained.
- Historical rows with only `killedMutants`, `totalMutants`, and `percentage` remain readable; consumers must not require the new fields.
- `mutationScore.percentage` keeps the same meaning (effective score) for both contracts, so dashboards do not need a parallel column.
- JSON manifests are additive; no shard is renamed and no existing kata is removed.
- The golden baseline snapshot is captured before any change and retained as CI evidence.

---

## 6. Hoare-Logic Behavioral Contracts ({P} C {Q})

### 6.1 Gate 2 Compiler-Grade Analysis

**{P}** Candidate files are non-empty, the manifest is resolved when `challengeId` is present, and the daemon is reachable or the CLI fallback is available.

**C** Dispatch `operation: 'analyzeTestQuality'`; on failure retry once, then invoke the same Java analyzer through the CLI; collect findings and parse errors; do not substitute lexical results for production.

**{Q}** Either `analysisStatus === 'OK'` with a complete finding set and `passed` determined solely by ERROR findings, or `AST_INVARIANTS` fails with `ANALYSIS_UNAVAILABLE` and recorded attempts. No path returns `PASSED` without completed analysis.

**Orthogonal invariants:** Analysis is deterministic for identical sources and compiler options; findings are location-addressable; `ANALYSIS_UNAVAILABLE` is distinguishable from a clean suite in telemetry; the lexical scanner never satisfies the production gate.

### 6.2 Gate 3 Semantic Scoring

**{P}** Baseline compiled and passed; `executedTestCount > 0`; `skippedCount === 0`; `abortedCount === 0`; `stillbornCount === 0`; zero ERROR findings; the effective contract and required score are resolved server-side.

**C** Execute the resolved mutants; classify each outcome as explicit assertion kill (`1.0`), crash-only kill (`0.5`), survive (`0.0`), timeout (`0.0`), or aborted (`0.0`); compute `70 * sum(w_kill) / N_valid + 15 * OracleDiversity + 15 * max(0, 1 - 0.20 * W_warning)`; compare with `requiredScore`.

**{Q}** `mutationScore` is the effective score; `passedThreshold` is true only when all hard gates hold and `mutationScore >= requiredScore`; `explicitKills + crashKills` equals the killed count; `timedOutCount` and `abortedCount` are reported separately; `killMatrix` and `qualityFindings` are persisted.

**Orthogonal invariants:** A mutant is counted at most once; a stillborn mutant is never killed or survived; `ABORTED` never contributes to `sum(w_kill)`; a timeout never becomes a kill; legacy katas use the legacy formula and retain their previous pass/fail behavior.

### 6.3 `/api/sandbox/execute-mutation` Authority

**{P}** `files` is a non-empty array; `challengeId` may resolve to a server manifest; the caller is authenticated under the normal sandbox route policy.

**C** Load the manifest; resolve mutants, required score, and contract server-side; reject conflicting client overrides; invoke `JvmMutationEngine`; persist/return the verdict.

**{Q}** The response echoes the server-resolved `gradingContract` and `requiredScore`; a client cannot lower the threshold, replace mutants, or force a legacy contract when the manifest declares `semantic_v2`; unresolved challenges return an explicit 404 envelope.

**Orthogonal invariants:** No client override is silently applied; no error response is shaped as a successful mutation run; the same manifest resolution is used by the evaluation pipeline and the direct endpoint.

### 6.4 P4 Static-Seam Transform

**{P}** The allowlist is reviewed and immutable for a run; the baseline and every mutant source are parseable; the declared seam exists in the source map.

**C** Parse each source with `jdk.compiler`; rewrite matching static invocations through `Trees`; compile baseline and mutants from the transformed maps.

**{Q}** Baseline and every mutant receive the identical transform; no substring replacement occurs; an unresolved or ambiguous seam yields `STILLBORN` with a structured reason; a successfully transformed source compiles or fails for a real compilation reason, not because of an implicit patch.

**Orthogonal invariants:** The transform is deterministic and independent of mutant ordering; no kata-specific branch exists; removing the transform changes behavior only for sources that actually contain a declared seam.

### 6.5 Persistence and Historical Compatibility

**{P}** A terminal verdict exists; the repository is available; the evaluation payload is `schemaVersion: 2`.

**C** Upsert the submission with the existing canonical row identity; serialize the additive evaluation fields; leave historical rows untouched.

**{Q}** The new row contains the effective contract, score, kill matrix, and findings when available; historical rows remain readable without the new fields; no schema migration or backfill is required.

**Orthogonal invariants:** A persistence failure never yields a passing verdict; a retry is idempotent by canonical submission identity; no PII or reference solution is added to the persisted payload.
