---
status: accepted
verification: verified
date: 2026-12-24
---

# 0008. S1 Real-Classpath Capability Profile & Production Parent-Loader Integration

Amends ADR-0007 for the S1 bundle only. ADR-0007 remains the parent runtime and evaluation-core decision; its frontmatter stays `verification: pending` until its full evidence list is satisfied.

## Context & Problem Statement

ADR-0007 (2026-12-19) made Wave B real-classpath content conditional on measured remote-CI spikes inside the unchanged production envelope (`--memory=384m`, `--pids-limit=512`, 32 MB `/tmp`, no network, `-Xms16m -Xmx128m -XX:+UseSerialGC`, `2,500 ms` per-test timeout), and deferred any production parent-loader integration, heap/JVM flag change, or timeout reconciliation to a separate post-spike ADR.

Spec 76 bundle **S1 (JUnit 6.1.3 + AssertJ 3.27.7, parent-loader design)** has since passed the canonical spike protocol under that unchanged envelope:

- Report: `docs/roadmap/wave_20_testing_arena_research_intake/spikes/s1_0a68b4c.json` / `.md`;
- Commit `0a68b4c27fce898453cd32c1eef8cd6cd0c33751`, GitHub Actions run `51202057549`, verdict **PASS**, `soakIterations: 100`;
- Peak container RSS `225.98 MB <= 320 MB`, zero OOM kills; heap after GC max `24.04 MB`;
- Metaspace delta `1.75 MB <= 5 MB`, loaded-class delta `9 <= 200`, peak threads `9 < 100`;
- Cold start `588 ms <= 2,000 ms`, per-test p50 `0.72 ms`, p95 `1.78 ms <= 1,000 ms`, max `15.12 ms <= 2,500 ms`, zero timeout failures;
- Cleanup clean: classloader released (`0` of `606` reachable), TCCL restored, zero leaked threads, zero cleanup failures, zero native-buffer growth;
- Semantic gate PASS (3/3 deterministic runs): `@RegisterExtension @Order` onion + `ExtensionContext.Store` `AutoCloseable` cleanup + AssertJ `SoftAssertions`;
- Stub-baseline negative control failed to compile as required (the semantic fixture cannot be satisfied by the existing Wave A stubs).

S1 PASS authorizes planning for Spec 79 items `#23-#27` only (`kata_test_cron_rule_expression`, `kata_test_segment_archiver_tempdir`, `kata_test_freight_tariff_paramclass`, `kata_test_compliance_dynamic_pipeline`, `kata_test_clearing_ledger_generative`). Production activation of the parent-loader design still requires this ADR. Bundle **S2b FAILED** (`spikes/s2b_74fa210.json`, metaspace delta `5.01 MB > 5 MB` at 62/1000) so `#12` remains **DEFERRED** and is explicitly out of scope. Bundle **S3 PASS** (`spikes/s3_0bece79.json`) is for `#28-#30` and U1/U2 and is governed by a separate post-spike ADR after its own ticketization; it is not authorized by this document. The legacy-42 `semantic_v2` migration remains a separate decision gate.

## Decision

Approve a **capability-scoped S1 real-classpath profile** for the resident sandbox daemon, with production packaging limited to the pinned S1 dependency closure and the unchanged runtime envelope.

### 1. Scope and capability routing

- Only requests resolving to the S1 capability profile execute on the real JUnit Platform parent loader. In manifests this is `capabilityTier: 'real_classpath_spike'` on the Plane 6 `junit_platform_suites` archetype (`#23-#27`); the profile is carried explicitly across the TypeScript seam (`ChallengeEvaluationSession` -> `JvmExecutionService` / `JvmMutationEngine` -> daemon payload) and echoed in response telemetry as `runtimeProfile: 's1'`.
- All `legacy_percentage` and `semantic_v2` stub-path requests (legacy 42, Wave A 21, and any non-S1 request) keep the existing `/app/bin` stub compilation/execution path byte-identical. Stub inputs, results, and errors do not change.
- The profile is **fail-closed**: an unknown/missing profile, or missing/corrupt pinned jars/bridge, returns a structured error (`REAL_CLASSPATH_PROFILE_UNKNOWN` or `REAL_CLASSPATH_LIBS_UNAVAILABLE`) and never silently falls back to stub classes or fabricated results.
- `verify:spike-gates` remains the admission authority for content; S2a/S4 never satisfy a gate.

### 2. Pinned dependency contract (offline at runtime)

The S1 runtime uses the complete transitive runtime closure of the versions pinned in `backend/tests/spikes/pom.xml` (`junit.version = 6.1.3`, `assertj.version = 3.27.7`, `byte-buddy.version = 1.18.17`):

- `org.junit.jupiter:junit-jupiter` 6.1.3 (api, params, engine);
- `org.junit.platform:junit-platform-launcher` 6.1.3 (+ platform engine/commons transitives);
- `org.assertj:assertj-core` 3.27.7 (+ transitive `net.bytebuddy:byte-buddy` 1.18.17);
- transitives required by the above (opentest4j, apiguardian-api, jspecify, etc.).

No Mockito, Spring, Jackson, Hibernate Validator, JSON-schema, or other S2/S3 jar is included. No `-javaagent` is used. Jars are pinned in a committed manifest with Maven coordinates, filenames, and SHA-256 checksums; they are fetched only during image build or CI bootstrap (network-capable), verified by SHA-256, and consumed offline at runtime (image runtime is `network: none`).

### 3. Parent-loader architecture

- **Resident parent loader:** a `URLClassLoader` over the pinned jars and the separately compiled S1 bridge classes, created once per resident daemon and reused across requests. Its parent is the JVM **platform classloader**, not the daemon application classloader, so the S1 subtree never resolves `/app/bin` stub classes (`org/junit/**`, etc.) that shadow real JUnit/AssertJ APIs.
- **Bridge placement:** S1 bridge Java sources live outside `backend/src/services/sandbox/runner` (e.g. `backend/src/services/sandbox/realclasspath/s1/`) and are compiled against the pinned jars into a separate output (`/app/s1-bridge` in the image, local bootstrap dir on workstation/CI). `buildSandbox` continues to compile only `runner/**` stubs into `backend/bin`; the daemon calls the bridge across a narrow JDK-types-only reflective JSON boundary (e.g. `runVariant(String json) -> String json`), so the bridge package is never loaded by the daemon application classloader.
- **Disposable child loader per submission/variant:** each compiled variant (baseline or mutant) is loaded in a fresh child loader whose parent is the resident S1 parent loader. Submission sources are compiled in-process with `ToolProvider.getSystemJavaCompiler()` using explicit pinned-jar `-classpath`, `-proc:none`, and `--release 21`. No stub classpath entry is added for S1. Test classes are selected directly with `DiscoverySelectors.selectClass(...)`; no classpath scanning.
- **Isolation:** JUnit/AssertJ classes, extension registries, and test classes of one variant are never reused by another variant; classloader release is audited (weak reference cleared after GC) and TCCL is saved/restored around every variant.

### 4. Launcher and execution controls

S1 execution follows the measured spike controls exactly:

- `LauncherConfig` with all auto-registration toggles disabled (`enableTestEngineAutoRegistration`, `enableLauncherSessionListenerAutoRegistration`, `enableLauncherDiscoveryListenerAutoRegistration`, `enablePostDiscoveryFilterAutoRegistration`, `enableTestExecutionListenerAutoRegistration` all `false`) and explicit `addTestEngines(new JupiterTestEngine())`.
- Direct `DiscoverySelectors.selectClass(testClass)` discovery.
- Configuration parameter `junit.platform.execution.memory.cleanup.enabled=true`.
- `CancellationToken.create()` per run; a daemon-thread watchdog scheduled at `2,500 ms` cancels the token; a `TestExecutionListener` fails fast by cancelling the token on the first `FAILED` test. Per-test durations and a `timedOut` flag are recorded, with passed/failed/skipped counts and failure summaries (throwable simple class name + message).
- **Mutation attribution:** baseline failure keeps `baselinePassed: false` fail-closed; an uncompilable mutant is `STILLBORN` with reason; explicit kills are real assertion failures from JUnit/AssertJ/opentest4j (`AssertionFailedError`, `AssertionError`, `MultipleFailuresError` and assertion subclasses); other thrown failures are `CRASH` (0.5 weight); timeouts and aborted tests are never kills (0.0 weight); `killMatrix`/`mutantResults` keep the existing response contract.

### 5. Cleanup invariants and telemetry

After every variant (including failed/timed-out runs), in a `finally` chain:

1. restore the thread context classloader to the daemon classloader and verify it;
2. close the disposable child loader (and release its class map) and audit GC release;
3. shut down the per-run watchdog executor (`shutdownNow` + bounded `awaitTermination`);
4. clear AssertJ soft-assertion/thread-local state and any S1 static caches;
5. assert no leaked S1 threads remain.

Any cleanup failure fails closed (the variant/request fails and the cleanup failure is reported). Responses echo `runtimeProfile` and `cleanupAudit` (`classloaderReleased`, `tcclRestored`, `leakedThreads`, `cleanupFailures`) so verification and tests can assert isolation without inspecting internals. Stub-path telemetry and behavior remain unchanged.

### 6. Unchanged production envelope and timeout authority

This ADR authorizes **no** production flag, heap, timeout, or container-envelope change:

- JVM flags remain `-Xms16m -Xmx128m -XX:+UseSerialGC`;
- per-test timeout remains `2,500 ms` (Spec 72 / ADR-0007 section 8 authority unchanged; watchdog cancels cooperatively via `CancellationToken`, never preemptive thread detach);
- container limits remain 384 MB memory, 512 PIDs, 32 MB `/tmp` tmpfs, read-only rootfs, no network;
- the S1 profile runs inside these limits as measured in the S1 PASS report (peak RSS 225.98 MB, max per-test 15.12 ms).

Any future heap/flag/timeout change or additional real-classpath bundle (S2b re-spike, S3 content) requires its own ADR with fresh measured evidence; this ADR cannot be cited to raise limits.

### 7. Packaging and CI verification path

- `sandbox/Dockerfile` becomes multi-stage: fetch pinned S1 jars (SHA-256 verified) into `/app/lib/real-classpath/s1/`, compile the S1 bridge against them into `/app/s1-bridge`, preserve runtime `USER sandboxuser` and the unchanged `CMD` JVM flags; runtime has no network.
- A local/CI bootstrap script (invoked by `ai-verify.yml` before `build:sandbox` and the golden gate) resolves the same pinned jars with SHA-256 verification into a local directory and compiles the bridge against them, so golden and authoring gates can execute S1 katas offline. On a machine without the jars/bridge, non-S1 tests still pass and S1 requests fail closed.
- `deploy.yml` continues to build the sandbox image from `sandbox/Dockerfile`; image build may use network, runtime tests run offline.

### 8. Explicit non-goals

- No `#12` / S2b inline Mockito (`#12` stays DEFERRED; no surrogate).
- No S3 katas (`#28-#30`) or U1/U2 upgrades; no S3/S2a/S4 jars.
- No legacy-42 `semantic_v2` migration; legacy 42 remain `legacy_percentage` and untouched.
- No scoring formula change (`70/15/15`), no threshold weakening, no stub approximation of JUnit 6 features.
- No new Wave B manifests in this ADR's scope; content delivery is T48-T51 and requires `verify:spike-gates` + authoring/golden/scanner gates.

## Verification & Guardrail

`verification: verified` (2026-12-24). All integration and content evidence below is committed on `feat/wave-20-specs-74-79` and green on remote `ai-verify.yml` run `51569833271` on commit `b87a549` (job `159385533118`, 42 steps success; S1 closure T51 #344):

- real-wire tests (`backend/tests/test_sandbox_real_classpath_s1.js`) proving real JUnit 6/AssertJ features impossible on stubs (`@Nested`, `@ParameterizedTest` + `@CsvSource`/`@FieldSource`, `TypedArgumentConverter`/`SimpleArgumentsAggregator`, `@ParameterizedClass`, `@RegisterExtension` ordering + `ExtensionContext.Store` `AutoCloseable` cleanup + AssertJ `SoftAssertions`/`AbstractAssert`), stub-baseline compile failure negative control, stub-class invisibility from S1 child loader, TCCL restore + child-loader release, mutation baseline/explicit/crash/timeout-abort/stillborn attribution, and fail-closed unknown-profile/missing-jars errors;
- existing stub/legacy tests and golden/authoring gates green (stub path unchanged);
- Wave B S1 katas `TST-64..TST-68` pass authoring gates, golden gate (`explicitKills: 5`, `crashKills: 0`, score 100, zero stillborn, zero scanner ERROR), scanner, task-codes, starter-integrity, and baseline/representation checks with intentional snapshots `68 katas / 14 shards` and legacy 42 byte-identical;
- `verify:spike-gates` still green against `spikes/s1_0a68b4c.json`;
- production envelope unchanged (flags, 2,500 ms timeout, 384 MB/512 PIDs/32 MB tmpfs/offline);
- remote `ai-verify.yml` green on the feature branch.

Evidence closure: local workstation gates (Node v24.18.0 / Java 21.0.8) — golden gate 68/68 with baseline equivalence 68/68 matched (`identicalForBaseline:true`), authoring gates 35/35, catalog/evaluation baselines 68/14 with 0 ADDED, starter-integrity 98/98, mutation-challenges 68/292, scanner 68 suites 0 ERROR (55 expected warnings), task-codes/catalog-paths/prompts/stubs/spike-gates green, frontend `test:catalog-contract` (`shards=14, total=68, archetypes=14`), `typecheck:tests`, `build` green. Remote run `51569833271` (job `159385533118`) confirms golden 68/68 (runtime 70.2 s), baseline equivalence 68/68 matched, authoring 35/35 (122.7 s), baselines 68/14, representation proofs all true with latency `0.5969 ms` (2.04 us/mutant <= `0.9012 ms` target, met=true), lossless 292/292, scanner/AST 68 suites / 292 mutants, `verify:spike-gates` 10/10, starter-integrity 98, real-classpath S1 test PASS, pre-flight and frontend checks green. Wave B S1 katas TST-64..TST-68 are delivered in shard `14_l3_wave_b_junit_platform.json` (`#23-#27`). TST-46 starter eviction test was made deterministic in `b87a549` after remote run `51565977662` exposed a completion/eviction race (`starterScore 48/2` vs expected `34/1`); the starter still baseline-passes and kills only `mutant_wc_03_missing_eviction`. Earlier remote failures `51561011657` (stale spike-gate verifier expectation, fixed `cb81dc1`) and `51562073805` (pre-T51 baseline shardCount 13 vs 14) were resolved before the green run. Production envelope, legacy/stub path, legacy 42, Wave A, `#12` (still DEFERRED), S3/U1/U2 remain unchanged.

ADR-0007 frontmatter remains `verification: pending`; its status flips to `verified` only when the full ADR-0007 evidence list (including S3/U1/U2 and legacy-42 decisions) is satisfied.

## Consequences

### Positive

- `#23-#27` can execute real JUnit 6.1.3 / AssertJ 3.27.7 semantics (nested BDD, parameterized/field sources, parameterized classes, dynamic tests, extension ordering/store lifecycle, soft assertions, custom assertions) inside the existing 128 MB / 2,500 ms / offline envelope.
- Stub and legacy behavior stay untouched; real classes are isolated in a platform-parent loader that never sees stub classes, and every variant is disposable and audited.
- Dependency set is minimal, pinned, SHA-256 verified, and fetched only at build/CI bootstrap, not at runtime.
- Capability-scoped routing and structured fail-closed errors prevent silent fidelity lies.

### Negative / costs

- Sandbox image size and build time grow by the pinned JUnit/AssertJ/Buddy jar closure plus bridge classes.
- Daemon-to-bridge reflective boundary and fail-closed profile validation add maintenance surface; S1 isolation/cleanup must stay covered by real-wire tests.
- `#12` and S3 still require separate ADR/ticketization; the hybrid two-tier runtime remains until then.

## Considered & Rejected Alternatives

- **Putting S1 jars on the daemon application classpath (`-cp /app/bin:/app/lib/...`):** Rejected. It would shadow/duplicate stub `org.junit.*` classes for all requests, make stub vs real routing implicit, and violate stub-path isolation.
- **Compiling JUnit/AssertJ stub sources into `/app/bin` and loading real JUnit on top with the app loader as parent:** Rejected. Parent-first delegation would load stubs first; child-first hacks would break package/extension visibility and are not the measured spike design.
- **Raising `-Xmx` or timeout, or enabling a Java agent:** Rejected. S1 PASSed inside the unchanged envelope with max per-test 15.12 ms and peak RSS 225.98 MB; no limit change is justified.
- **Silent fallback to stubs when jars/bridge are unavailable:** Rejected. It would fabricate passing results for semantics stubs cannot provide; fail-closed errors are required.
- **Reusing S1 jars for S2b/S3:** Rejected. S2b is FAIL and S3 requires its own dependency set and post-spike ADR.
