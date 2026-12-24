---
status: accepted
verification: pending
date: 2026-12-19
---

# 0007. Hybrid Runtime Fidelity, Compiler-Grade Test Analysis & Semantic Grading for the Testing & Mutation Arena

## Context & Problem Statement

The Wave 20 read-only audit at `main @ fcdc269` established that the Testing & Mutation Arena is a real resident-JVM mutation platform, but its evaluation core is not yet trustworthy enough for a 30-kata Senior expansion:

1. The live runner executes curated source mutants against candidate tests in a 384 MB container, `-Xmx128m` production heap, 512 PIDs, no network, and a 2,500 ms per-test hard timeout. The seven Deep Research reports contain useful capability blueprints, but their real-JAR memory and latency claims are analytical models, not measurements in this envelope.
2. `TestQualityScanner.ts` is lexical (five rules) and cannot resolve compiler types. It misses conditional assertions, unguarded `try/catch`, assertion failures that are swallowed, value/collection mocking, CUT mocking, disabled/unknown tests, and sensitive domain equality.
3. Mutation grading treats any mutant failure as a full kill. Mutant timeouts are currently counted as kills, `ABORTED` tests are not distinguished, and skipped/executed counts are not surfaced. The pipeline can therefore inflate a suite that crashes rather than asserts.
4. `MutantTargetResolver.applyMutant` still performs blind string replacement of `UUID.randomUUID()` and `Instant.now()` and injects a `RiskValuationEngine` branch. These are kata-specific source hacks, not an explicit seam, and they are applied inconsistently between baseline and mutants.
5. Gate 2 is synchronous, drops `TEST_QUALITY` findings, and can fall back to a fabricated `PASSED` test path. Gate 3 trusts client-supplied mutants and `requiredScore` on `/api/sandbox/execute-mutation` when a server manifest exists. A parse failure in the analyzer currently risks becoming a silent pass.
6. Catalog verification scripts and frontend constants hardcode 8 shards, 42 katas, 30 L3 katas, and five katas per archetype. Adding new shards or IDs would require editing unrelated count assertions and UI labels.
7. The existing 42 katas have valuable golden evidence and must remain behaviorally stable. The migration must be additive and dual-contract, not a flag-day rewrite.

The accepted direction is a hybrid, evidence-gated runtime: pure JDK 21 capabilities and generic stub enhancements now; real-classpath bundles only after remote-CI measurement. This ADR records the durable decisions behind that direction and the first evaluation-core work item.

## Decision

### 1. Runtime fidelity strategy: Option D (hybrid, evidence-gated)

Adopt Option D. Capabilities are classified into four tiers:

| Tier | Meaning | Current action |
| :--- | :--- | :--- |
| `[IN-SANDBOX-NOW]` | Pure JDK 21 / existing runner capability with no semantic lie | Implement and test on the current JVM |
| `[GENERIC-STUB-ENHANCEMENT]` | Library-agnostic extension to existing stubs, with fidelity tests and zero kata-specific branches | Implement behind fidelity tests; no new external JARs |
| `[REAL-CLASSPATH-SPIKE]` | Offline shared-parent classpath candidate that must be measured in remote CI | Gate every bundle on the spike protocol below |
| `[OUT-OF-SCOPE-INFRA]` | Violates the hard envelope (network, Docker/Testcontainers, full context per mutant, >2,500 ms startup, etc.) | Do not schedule as a live kata |

Wave A (21 katas) uses only the first two tiers. Wave B (9 katas) remains conditional on measured spikes. No production JVM flag or memory limit changes without a separate ADR.

### 2. Spike protocol and acceptance thresholds

All spikes run on a feature branch in GitHub Actions via `remote-verify`; no compilation, tests, typechecks, or Docker builds run on the VPS. Each spike runs inside a sandbox-like container (`--memory=384m`, `--pids-limit=512`, read-only rootfs, 32 MB `/tmp`, no network, production flags `-Xms16m -Xmx128m -XX:+UseSerialGC`) and reports:

- cgroup peak/current memory, heap after GC, Metaspace, loaded classes, threads/PIDs, p50/p95/p99 per test and per submission, GC pauses, OOM/timeout failures;
- cold daemon start and warm steady state, with the worst case reported, not the average;
- classloader reachability, TCCL restoration, inline-mock cleanup, and orphan thread checks;
- soak counts: 100 iterations for S1, S2a, and S3; 1,000 iterations for S2b inline-agent.

Acceptance gates:

- peak container RSS `<= 320 MB` on a `384 MB` cgroup with zero OOM kills;
- per-test p95 `<= 1,000 ms`, every individual test `<= 2,500 ms`, cold start `<= 2,000 ms`;
- warm Metaspace/class count stable within `+/- 5 MB` and `+/- 200` classes;
- peak threads well under 512 PIDs (target `< 100` threads including the daemon pool);
- semantic gate: the fixture must demonstrate at least one behavior impossible in the current stub and pass deterministic repeated runs;
- no production envelope change as part of a spike. A bundle that only passes with more heap is a conditional fail and requires a follow-up ADR.

Reports are persisted under `docs/roadmap/wave_20_testing_arena_research_intake/spikes/`. S1 = JUnit 6.1.3 + AssertJ 3.27.7; S2a = Mockito 5.25.0 interfaces-only proxy; S2b = Mockito 5.25.0 inline ByteBuddy + static agent; S3 = standalone Spring WebMvc + Jackson LTS + Hibernate Validator + offline schema tooling.

### 3. Portfolio and sequencing

Accept the 30-kata portfolio across seven capability planes: 21 Wave A katas and 9 Wave B katas, with 3 duplicate blueprints dropped and 2 existing katas upgraded in place (U1 `kata_test_spring_webmvc_problem_detail`, U2 `kata_test_jackson_financial_pan_masking`) only after their spikes pass.

The settled platform enabler order is:

- **P1** — compiler-grade AST test-quality analyzer;
- **P2** — semantic grading contract v2;
- **P3** — authoring and starter-test repair mode;
- **P4** — remove runner source hacks;
- **P5** — Wave A stub parity;
- **P6** — catalog de-hardcoding;
- **P7** — real-classpath spike harness;
- **P8** — docs, rubrics, and metadata.

The first delivery item is **P4 + P1 + P2 + P6**, split into two contracts: Spec 72 (Evaluation Core v2: P4, P1, P2) and Spec 73 (Catalog Contract v2: P6). P3, P5, P7, and Wave B are explicitly out of those two specs.

### 4. P4 — one explicit compiler-AST static-seam transform

Remove blind source-string replacement from `MutantTargetResolver.applyMutant` and the kata-specific `RiskValuationEngine` injection. Replace them with one explicit, allowlisted transform for declared JDK static calls, keyed by declaring type, method name, and descriptor, and implemented through the existing `jdk.compiler` AST path.

The transform is applied uniformly to the baseline and to every mutant. A source that cannot be parsed or whose seam cannot be resolved is reported as `STILLBORN` with a structured reason; it is never patched by substring replacement. No generic bytecode emulation, no per-kata branches, and no hidden mutation of candidate files.

Kata-specific repairs are limited to the two known debt sites: kata 25 (`kata_test_spy_partial_mocking_var`) is refactored to an interface/port spy (extending generic spy support only if required), and kata 27 (`kata_test_deterministic_time_mockstatic_uuid`) reference tests are rewritten to honest `mockStatic` public-API semantics. The existing 42-kata golden results must be captured before these changes.

### 5. P1 — compiler-grade test-quality analysis

Replace the production use of the lexical `TestQualityScanner` with a resident daemon operation `analyzeTestQuality` implemented with `JavacTask.parse()` + `analyze()` and `Trees`/`TreePathScanner`. `JavaStaticAnalysisEngine.verify` becomes asynchronous; `ChallengeEvaluationSession` Gate 2 awaits it.

Analysis flow: daemon operation, then one bounded retry, then the same Java analyzer through the CLI fallback. If both paths fail or parsing cannot complete, Gate 2 blocks with a structured `ANALYSIS_UNAVAILABLE` failure. It never skips the gate and never reports a clean suite. The legacy lexical scanner is retained only as a non-production shadow/reference during fixture validation.

Finding contract: `rule`, `file`, `lineNumber`, `snippet`, `message`, `severity`, with optional `column` and `endLine`.

ERROR rules (hard gate): `TAUTOLOGICAL_SELF_ASSERTION`, `CONSTANT_TAUTOLOGY`, `RAW_JAVA_ASSERT`, `UNGUARDED_TRY_CATCH`, `ASSERTION_FAILURE_IGNORED`, `DO_NOT_MOCK_VALUE_OR_COLLECTION`, `MOCKING_CUT`, `THREAD_SLEEP`, `UNKNOWN_TEST`, `DISABLED_TEST`.

WARNING rules (each applies a `0.20` warning penalty): `OVERBROAD_EXCEPTION_ORACLE`, `ASSERT_THROWS_MULTIPLE_STATEMENTS`, `CONDITIONAL_OR_LOOP_GATED_ASSERTION`, `SENSITIVE_EQUALITY`.

Advisory WARNING (zero penalty): `ASSERTION_ROULETTE`.

The old five lexical rule IDs are retired. Positive and negative fixtures must prove zero ERROR false positives on `assertAll`, `SoftAssertions.assertSoftly`, deterministic loops over static tables, seeded `Random(42L)`/`Clock.fixed`, parameterized branches, `equals`/`hashCode` reflexivity, and intra-class or `@Nested` assertion helpers.

### 6. P2 — dual grading contracts and semantic score

Add an optional manifest field `gradingContract: 'semantic_v2'`. Absence means `legacy_percentage`. The pipeline and `/api/sandbox/execute-mutation` resolve mutants, `requiredScore`, and the contract from the server manifest when `challengeId` resolves; client-supplied overrides are rejected or ignored. The response echoes the effective contract. Existing 42 katas remain `legacy_percentage` until individually migrated.

Semantic score:

```text
Score = 70 * (sum(w_kill) / N_valid)
      + 15 * OracleDiversity
      + 15 * max(0, 1 - 0.20 * W_warning)
```

Where `w_kill` is `1.0` for an explicit assertion/verification kill, `0.5` for a crash-only kill, and `0.0` for survive or timeout. `ABORTED` never kills. `N_valid` excludes stillborn mutants. The pass threshold is 80/100 unless the kata manifest overrides it. There is no strict `expectedKillMode` zeroing.

v2 hard gates: baseline compiles and passes deterministically; `executedTestCount > 0`; `skippedCount == 0`; `abortedCount == 0`; zero ERROR findings; `stillbornCount == 0` (`STILLBORN_MUTANTS_PRESENT` otherwise).

The analyzer deterministically derives applicable oracle dimensions from the production code and test AST. Optional manifest `oracleDimensions` overrides are validated against the AST. `OracleDiversity = exercised applicable dimensions / total applicable dimensions`. Existing katas carry no mandatory authoring burden.

### 7. Persistence compatibility

Keep `schemaVersion: 2` and add optional fields only. `mutationScore.percentage` means the effective contract score for both legacy and semantic runs. Retain `killedMutants` and `totalMutants`; add optional `gradingContract`, `rawKillPercentage`, `explicitKills`, `crashKills`, `timedOutCount`, `abortedCount`, `oracleDiversity`, `warningPenalty`, `killMatrix`, and `qualityFindings`. Historical rows remain valid and readable.

### 8. Timeout authority

The runtime authority is the existing `2,500 ms` per-test timeout. This ADR and Spec 72 supersede Spec 02's `2,000 ms`, Pitest, and raw-kill scoring statements. Spec 02 remains historical context for the rest of the arena and must not be silently rewritten. A final timeout decision is deferred to a post-spike ADR; no production flag changes now.

### 9. Catalog contract

Spec 73 replaces hardcoded shard/kata/tier/archetype counts with manifest-derived projections in verification scripts, API projections, and frontend filters. A golden baseline snapshot is captured before catalog verification changes. Mutant metadata (`ripr_stage`, `fault_class`, `expected_kill_mode`) is additive and optional, with legacy `unified` compatibility. No full-class mutant duplication expansion occurs until the compact representation versus `mutatedContent` trade-off is measured; the existing full-unit format remains canonical until then.

## Verification & Guardrail

Verification is **pending**. This ADR is not verified by publication, ticket creation, or a backlog link.

Required evidence before status changes to `verified`:

- remote CI on a feature branch via `remote-verify`, never local builds/tests/typechecks;
- a committed golden baseline snapshot for the existing 42 katas, captured before scanner, runner, or JSON changes;
- `npm --prefix backend run test:practice:mutation-golden` green for all existing katas under legacy mode, with starter scores below threshold and golden scores at 100;
- `npm --prefix backend run test:practice:mutation-challenges` green with manifest-derived counts and contiguous ordering;
- `npm --prefix backend run test:practice:task-codes` green, including starter integrity and catalog path resolution;
- `npm --prefix backend run test:mutation:stubs` green for the shared stub fidelity suite;
- `npm --prefix backend run test:practice:ast-verifier` green;
- a new analyzer fixture suite (positive and negative cases) with zero ERROR false positives on all 42 golden suites and on the approved idiom exemptions;
- analyzer-unavailable tests proving Gate 2 blocks with `ANALYSIS_UNAVAILABLE` and never silently passes;
- semantic-scoring tests proving explicit/crash/timeout/aborted/stillborn attribution, the 80-point threshold, and legacy compatibility;
- P4 transform tests proving baseline and mutant receive the same allowlisted rewrite, and that unmapped seams become `STILLBORN`;
- endpoint tests proving server-manifest authority over client-supplied mutants, threshold, and contract;
- the 384 MB / 128 MB / 512 PID / 2,500 ms envelope unchanged;
- spike reports with raw measurements under `docs/roadmap/wave_20_testing_arena_research_intake/spikes/` before any Wave B kata or real-JAR dependency is accepted.

No local Docker build, `tsc`, `npm run build`, `pytest`, `mvn`, `gradle`, or full-disk scan is permitted on this node.

> **Host-aware execution amendment (pointer):** The node-wide prohibition above was written for the 1.8 GB RAM production VPS. Per `AGENTS.md` section 0, local builds/tests are allowed only on the `workstation` profile with resource discipline; remote `ai-verify.yml` remains the mandatory final gate for all profiles. The historical sentence is retained verbatim.

## P8 Verification Evidence (2026-12-24, T39 / #331)

Frontmatter remains `verification: pending` because evidence for the whole ADR (Wave B real-classpath katas and a post-spike ADR for any heap/timeout change) is still outstanding. The ADR-0007 P8 verification items required by Spec 78 section 4.4 were audited and closed in T39 against the delivered Spec 74-79 wave:

- **Review rubrics include RIPR, double-discipline, maintainability, and AI-audit guidance:** all 21 Wave A `semantic_v2` kata prompts (`json/mutation_challenges/09..13_l3_wave_a_*.json`) contain the compact `### 🧭 Рубрика ревью (P8)` block with `Runtime tier: <capabilityTier>`, `RIPR:`, `Test-double discipline:`, `Maintainability & determinism:`, and `AI-audit:` anchors. `backend/tests/verify_all_mutation_challenges.js` deterministically asserts these anchors for every `semantic_v2` kata, and `test:prompts` covers the Gate 4 rubric literals. The Gate 4 `semantic_v2` evaluator rubric (`buildSemanticV2TestingRubric` in `backend/src/prompts/core/testingEvaluatorRubric.ts`, T26 report `semantic_v2_gate4_rubric_report.md`) already states the semantic contract and review_repair contract. Legacy 42 prompts are unchanged.
- **Archetype, filter, and runtime-tier metadata declared:** `archetype`, `capabilityTier`, and catalog filter metadata are declared in `shared/src/schemas/codingChallenge.ts` and resolved through `resolveCatalogMeta`; Wave A manifests carry per-kata archetype and honest capability tier (`in_sandbox_now`: 12, `generic_stub_enhancement`: 9), and frontend filters/counts derive from the loaded manifests without hardcoded literals.
- **Each kata documents its runtime tier:** every Wave A prompt states the tier with its environment (pure JDK 21 LTS + stock JUnit 5/AssertJ/Spec 75 stubs, or JDK 21 LTS + extended Spec 75 stubs) and explicitly states that no new JARs or JVM flags are used.
- **No new JAR or flag:** all 21 Wave A katas run in the unchanged envelope (`-Xmx128m`, `2,500 ms` per-test timeout, no new JARs, no new JVM flags, no Docker/heap changes); `generic_stub_enhancement` relies only on Spec 75 stubs.
- **Snapshot and verification evidence:** `backend/tests/fixtures/mutation_catalog_baseline.json` and `mutation_evaluation_baseline.json` intentionally add the 21 verified Wave A entries (63 katas / 13 shards) with the legacy 42 entries unchanged; `test:practice:mutation-baselines`, `test:practice:mutation-challenges`, `test:practice:authoring-gates`, `test:practice:mutation-golden`, `test:practice:mutation-representation`, frontend `test:catalog-contract`, and remote `ai-verify.yml` evidence are recorded in the functional registry section 2.78 and `delivery_log.md`.

## Post-Spike ADR Pointer (2026-12-24, T46 / #339)

> **Dated pointer:** [`ADR-0008`](0008-s1-real-classpath-capability-profile-and-parent-loader.md) (status `accepted`, verification `pending`) amends this ADR **for the S1 bundle only**: it approves the capability-scoped `s1` real-classpath profile (`capabilityTier: real_classpath_spike`, `junit_platform_suites`, `#23-#27`) with a resident platform-parent loader, pinned offline JUnit 6.1.3 + AssertJ 3.27.7 jars, and the unchanged production envelope (`-Xms16m -Xmx128m -XX:+UseSerialGC`, 2,500 ms per-test timeout, 384 MB / 512 PIDs / 32 MB tmpfs / offline). It authorizes no heap, flag, timeout, or container change; `#12` (S2b FAIL) remains DEFERRED; S3 (`#28-#30`, U1/U2) and the legacy-42 migration require separate decisions. This ADR-0007 frontmatter remains `verification: pending` until its full evidence list above is satisfied.

## Post-Spike ADR Pointer (2026-12-24, ADR-0009)

> **Dated pointer:** [`ADR-0009`](0009-s3-real-classpath-capability-profile-and-standalone-webmvc-jackson-validator.md) (status `accepted`, verification `pending`) amends this ADR **for the S3 bundle only**: it approves a second disjoint capability-scoped `s3` real-classpath profile (`capabilityTier: real_classpath_spike` on `boundary_slices` `#28-#30` and the two explicit U1/U2 IDs in shard 08) with a 43-jar pinned offline closure (Spring WebMvc 7.1.1, single Jackson 2.22.1, Hibernate Validator 9.2.0.Final `ParameterMessageInterpolator`, JSONAssert/json-path/networknt 2.0.8), separate platform-parent loader and cleanup controls, standalone MockMvc only (no `ApplicationContext`/network), and the unchanged production envelope (`-Xms16m -Xmx128m -XX:+UseSerialGC`, 2,500 ms per-test timeout, 384 MB / 512 PIDs / 32 MB tmpfs / offline). It authorizes no heap, flag, timeout, or container change; S1 remains governed by ADR-0008, `#12` (S2b FAIL) remains DEFERRED, legacy-42 outside U1/U2 remains untouched, and this ADR-0007 frontmatter remains `verification: pending` until its full evidence list above is satisfied.

## Consequences

### Positive

- Mutation grading becomes attributable: an explicit assertion kill is distinguishable from an incidental crash, a timeout, a skipped test, and a stillborn mutant.
- Compiler-grade analysis removes the largest class of lexical false positives and false negatives, including conditional/looped assertions and swallowed failures.
- The runner stops containing kata-specific source rewrites, so new katas do not require new runner exceptions.
- The catalog can grow without editing unrelated count constants in scripts, API projections, and UI filters.
- Existing 42 katas remain behaviorally stable under a dual contract, while new katas can opt into semantic grading.
- Wave B remains honest: it is deferred unless measured remote-CI evidence clears the envelope.

### Negative / costs

- Dual contracts increase test and telemetry surface until all katas are migrated.
- The AST analyzer is a substantial new subsystem and must be validated against both legacy and modern JUnit/AssertJ idioms.
- Semantic scoring changes the meaning of a passing score for migrated katas; prompts, rubrics, and candidate-facing explanations must be updated with the contract.
- P4 repair of kata 25 and kata 27 may expose latent test assumptions and require careful golden re-verification.
- Real-classpath spikes consume CI time and may still fail, leaving 9 Wave B katas deferred.
- The analyzer's failure mode is deliberately fail-closed, so an analyzer outage can block submissions rather than degrade silently.

### Follow-ups

- Post-spike ADR for any timeout or heap change.
- P3 starter/repair mode and P5 stub parity as separate contracts.
- Wave B spikes S1/S2a/S2b/S3 and the 9 conditional katas.
- Compact mutant representation measurement before adding new shards.
- Functional registry entries for every touched function, including what was done, hypotheses, rationale, and failure modes.

## Considered & Rejected Alternatives

- **Status-quo simulator expansion:** Rejected. It would amplify verified fidelity gaps and add kata-specific runner debt instead of fixing the evaluation core.
- **Stub-only universal enhancement:** Rejected as an end state. It cannot honestly reproduce full JUnit extension ordering, real Mockito inline behavior, Jackson serializer modifiers, Hibernate Validator semantics, or offline schema validation. It remains a Wave A bridge only.
- **Full real-toolchain sandbox immediately:** Rejected. The memory/latency claims are unmeasured against a 128 MB heap; mixing JUnit, Mockito agents, Spring, Jackson generations, and Validator before a spike risks OOM, timeouts, and classloader leaks.
- **Extending the lexical scanner with more regexes:** Rejected. Regex cannot resolve types, helper-call graphs, conditional assertion gates, or value/collection mocking without unacceptable false positives.
- **Generic bytecode emulation of static seams:** Rejected. It hides the seam and creates a second execution model; the explicit compiler-AST allowlist is auditable and applies identically to baseline and mutants.
- **Counting any mutant failure as a full kill:** Rejected. It rewards incidental crashes and timeouts and contradicts the explicit-oracle goal.
- **Trusting client-supplied mutants, threshold, or contract:** Rejected. The server manifest is the authority; client overrides are rejected or ignored.
- **Keeping hardcoded catalog counts until after new katas land:** Rejected. It would force unrelated script and UI edits during content delivery and make golden comparisons ambiguous.
- **Pitest/bytecode mutation in the live grader:** Rejected for this wave. The existing source-mutant pipeline is the product contract; Pitest remains an offline authoring/reference tool, not the runtime.
- **Raising the production heap or timeout inside a spike:** Rejected. Any envelope change requires a separate ADR with a production-config diff and measured trade-off.
