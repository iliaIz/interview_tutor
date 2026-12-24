---
status: accepted
verification: verified
date: 2026-12-24
---

# 0009. S3 Real-Classpath Capability Profile & Standalone WebMvc / Jackson / Validation Integration

Amends ADR-0007 for the S3 bundle only, and extends the capability-scoped runtime pattern established by ADR-0008 to a second disjoint real-classpath profile. ADR-0008 remains the verified S1 decision and is not modified here. ADR-0007 frontmatter stays `verification: pending` until its full evidence list is satisfied.

## Context & Problem Statement

ADR-0007 (2026-12-19) made Wave B real-classpath content conditional on measured remote-CI spikes inside the unchanged production envelope (`--memory=384m`, `--pids-limit=512`, 32 MB `/tmp`, no network, `-Xms16m -Xmx128m -XX:+UseSerialGC`, `2,500 ms` per-test timeout), and deferred any production loader integration, heap/JVM flag change, or timeout reconciliation to a separate post-spike ADR.

Spec 76 bundle **S3 (standalone Spring WebMvc 7.1.1 + single Jackson 2.22.1 generation + Hibernate Validator 9.2.0.Final with `ParameterMessageInterpolator` + JSONAssert/json-path/networknt 2.0.8 offline, no full Spring `ApplicationContext`, no network)** has since passed the canonical spike protocol under that unchanged envelope:

- Report: `docs/roadmap/wave_20_testing_arena_research_intake/spikes/s3_0bece79.json` / `.md`;
- Commit `0bece79e183b3e472c6c87de8134414c962db966`, GitHub Actions run `51126641477`, verdict **PASS**, `soakIterations: 100`, `33/33` threshold checks, `failedGroups: []`;
- Peak container RSS `292.77 MB <= 320 MB`, zero OOM kills, zero timeout failures; heap after GC max `28.69 MB`;
- Metaspace delta `2.86 MB <= 5 MB`, loaded-class delta `16 <= 200`, peak threads `9 < 100`, child PIDs peak `16`;
- Cold start `960 ms <= 2,000 ms`, per-test p50 `2.68 ms`, p95 `10.28 ms <= 1,000 ms`, p99 `13.44 ms`, max `21.2 ms <= 2,500 ms`, submission p50 `546.94 ms`;
- Cleanup clean: `cleanupFailureCount: 0` across `618` cleanups, TCCL restored after every variant, zero leaked threads, zero native-buffer growth, classloader released (`stillReachable=0`);
- Per-test lifecycle controls: `602` soak lifecycle runs, `1106/1106` mappers created/released, `1106/1106` validators created/closed, `1106/1106` interpolator instances configured, `counterReadFailures: 0`;
- S3 controls: single Jackson generation (`gen2=true`, `gen3=false`, `jacksonGeneration: "2"`, `jacksonVersion: "2.22.1"`), `unifiedElAbsent=true`, `parameterMessageInterpolatorPresent=true`, `standaloneMockMvcOnly=true`, `noFullApplicationContext=true`, `applicationContextUsed=false`, `offlineSchemaClasspathIri=true`, bytecode scan completed with zero violations, startup violations empty;
- Semantic gate PASS (12/12 deterministic runs, baseline failures 0): standalone WebMvc advice slice, validation groups/EL safety, Jackson polymorphic money/views, and offline schema-contract fixtures; stub-baseline negative control failed to compile as required (all 4 fixtures).

S3 PASS authorizes planning for Spec 79 items `#28-#30` only (`kata_test_validation_groups_el_safety`, `kata_test_jackson_polymorphic_money`, `kata_test_schema_evolution_contract`) and the two authorized in-place upgrades **U1** (`kata_test_spring_webmvc_problem_detail`) and **U2** (`kata_test_jackson_financial_pan_masking`). Production activation still requires this ADR. Bundle **S2b FAILED** (`spikes/s2b_74fa210.json`) so `#12` remains **DEFERRED** and out of scope. Bundle **S1** is already delivered under ADR-0008 and remains untouched. S2a/S4 never gate content. The legacy-42 `semantic_v2` migration remains a separate final decision gate and is not authorized beyond U1/U2.

## Decision

Approve a **second capability-scoped real-classpath profile `s3`** for the resident sandbox daemon, sharing the profile-aware runtime plumbing with S1 while using a disjoint pinned 43-jar closure, a separate bridge and jar directory, distinct standalone Spring/Jackson/Validation controls, and the unchanged production envelope.

### 1. Scope and capability routing

- Only requests resolving to the S3 capability profile execute on the S3 real-classpath loader. In manifests this is `capabilityTier: 'real_classpath_spike'` on the Plane 7 `boundary_slices` archetype (`#28-#30`, new shard `15_l3_wave_b_boundary_slices.json`) and the two explicit U1/U2 IDs (`kata_test_spring_webmvc_problem_detail`, `kata_test_jackson_financial_pan_masking`) upgraded in place inside existing shard `08_l3_archunit_webmvc_jackson.json`.
- Profile discrimination is manifest-driven and deterministic: `real_classpath_spike` + `junit_platform_suites` continues to resolve to `s1`; `real_classpath_spike` + `boundary_slices` or the two explicit U1/U2 IDs resolves to `s3`. The resolved profile is carried explicitly across the TypeScript seam (`ChallengeEvaluationSession` -> `JvmExecutionService` / `JvmMutationEngine` -> daemon payload) and echoed in response telemetry as `runtimeProfile: 's3'`.
- Any other/unmapped `real_classpath_spike` manifest, explicit unknown profile value, or missing profile authorization fails closed with a structured error (`REAL_CLASSPATH_PROFILE_UNKNOWN`), never a silent stub fallback. For backward compatibility with already delivered S1 content, a request with `capabilityTier: real_classpath_spike` and no explicit profile key continues to route to `s1` exactly as in ADR-0008; S3 requests always carry the explicit `s3` profile.
- All `legacy_percentage` and `semantic_v2` stub-path requests (legacy 42, Wave A 21, non-S3 requests) and all S1 requests keep their existing paths and behavior byte-identical. Stub inputs, results, and errors do not change.
- `verify:spike-gates` remains the admission authority for content; S2a/S4 never satisfy a gate.

### 2. Pinned dependency contract (offline at runtime)

The S3 runtime uses the complete transitive runtime closure of the versions pinned in `backend/tests/spikes/pom.xml` (`-Ps3`, `-DincludeScope=runtime`), measured as **43 jars**:

- JUnit Platform 6.1.3 (`junit-jupiter` 6.1.3 api/params/engine, `junit-platform-launcher` 6.1.3, `junit-platform-engine`/`commons` 6.1.3, `opentest4j` 1.3.0, `apiguardian-api` 1.1.2) and AssertJ 3.27.7 (`assertj-core` 3.27.7; `byte-buddy` excluded);
- Spring Framework 7.1.1 (`spring-webmvc`, `spring-web`, `spring-test`, `spring-context`, `spring-beans`, `spring-core`, `spring-expression`, `spring-aop`), `jakarta.servlet-api` 6.1.0, `micrometer-observation` 1.18.1 (+ `micrometer-commons` 1.18.1), `commons-logging` 1.3.5, `jspecify` 1.0.1;
- Jackson 2.22.1 single generation (`jackson-databind`, `jackson-core`, `jackson-datatype-jsr310`, `jackson-dataformat-yaml`) + `jackson-annotations` 2.22, `snakeyaml` 2.5; no Jackson 3 (`tools.jackson`) artifacts;
- Hibernate Validator 9.2.0.Final, `jakarta.validation-api` 3.1.1, `jboss-logging` 3.6.3.Final, `classmate` 1.8.0, `hibernate-accessor` 0.1.0; no Jakarta EL implementation or API;
- offline contract tooling: `jsonassert` 2.0-rc1, `org.json:json` 20240303, `json-path` 3.0.0, `json-smart` 2.6.0, `accessors-smart` 2.6.0, `asm` 9.7.1, `json-schema-validator` 2.0.8, `itu` 1.14.0, `slf4j-api` 2.0.17;
- forbidden prefixes/artifacts: `mockito`, `byte-buddy`, `jakarta.el`, `xstream`, `tools.jackson`.

Jars are pinned in a committed manifest (`backend/src/services/sandbox/realclasspath/s3/s3-jars.json`) with Maven coordinates, filenames, and SHA-256 checksums, plus a normalized LF lock copy (`s3-jars.lock.json`) verified by the daemon manifest check. Jars are fetched only during image build or CI bootstrap (network-capable), verified by SHA-256, and consumed offline at runtime (`network: none`). No `-javaagent` is used. The S1 closure (12 jars, manifest SHA `551edebdaf81844afd3fcafd6a1f5727f92a6997bf6abc2b518719d205fdcc4a`) and S1 bridge remain unchanged; the two profiles never share a classloader, jar directory, or bridge.

### 3. Profile-aware runtime and loader architecture

- **Generalize, don't clone:** the resident daemon's real-classpath routing becomes profile-aware (shared manifest/lock verification, fail-closed init, cleanup-failure fail-closed handling, response telemetry) rather than a second parallel WebSocket/daemon path. The existing `s1` package/bridge classes stay untouched; S3 bridge sources live in a distinct package (`backend/src/services/sandbox/realclasspath/s3/`) compiled against the S3 closure into a separate bridge directory.
- **Distinct directories and env:** container defaults `/app/lib/real-classpath/s3` and `/app/s3-bridge`; env `SANDBOX_S3_LIBS_DIR` / `SANDBOX_S3_BRIDGE_DIR`; local bootstrap dirs `backend/bin-s3-libs` / `backend/bin-s3-bridge` (gitignored). S1 env/paths/defaults are unchanged. Bootstrap script resolves and SHA-256-verifies the S3 closure and compiles the S3 bridge via staging + atomic rename, without changing `buildSandbox` stub compilation.
- **Resident parent loader:** a `URLClassLoader` over the 43 pinned jars and the compiled S3 bridge with parent = JVM **platform classloader**, created once per resident daemon and reused across requests, so the S3 subtree never resolves `/app/bin` stub classes.
- **Disposable child loader per submission/variant:** each compiled variant (baseline or mutant) is loaded in a fresh child loader whose parent is the resident S3 parent loader. Submission sources are compiled in-process with `ToolProvider.getSystemJavaCompiler()` using explicit pinned-jar `-classpath`, `-proc:none`, and `--release 21`. No stub classpath entry is added for S3. Test classes are selected directly (JUnit Platform `DiscoverySelectors.selectClass(...)`, no classpath scanning), with the same `LauncherConfig` auto-registration lockdown, direct Jupiter engine, `CancellationToken` 2,500 ms watchdog, fail-fast listener, and mutation attribution semantics as S1 (explicit assertion kills vs `CRASH` 0.5 weight; timeouts/aborts never kills; stillborn on uncompilable mutant).
- **Isolation:** S3 classes, Spring/Jackson/Validator static caches, and test classes of one variant are never reused by another variant; the S3 bridge is never loaded by the daemon application classloader; the boundary uses JDK types only (narrow reflective JSON entrypoint).

### 4. S3 execution and lifecycle controls (exactly as measured in the spike)

- **Standalone MockMvc only:** no full Spring `ApplicationContext`, no Spring Boot, no `webAppContextSetup`, no network/socket/HTTP server. Child bytecode is scanned for forbidden tokens (`org/springframework/context/`, `ApplicationContext`, `webAppContextSetup`, `SpringApplication`, `org/springframework/boot/`, `java/net/`, `javax/net/`, `com/sun/net/`, `ServerSocket`, `HttpServer`, `openConnection`, `java/net/Socket`) and violations fail the variant.
- **Validation without EL:** Hibernate Validator 9.2.0.Final with a per-validator `ParameterMessageInterpolator`; no Unified EL (`jakarta.el` absent), so `${1+1}` message templates are never evaluated as expressions.
- **Single Jackson generation:** only Jackson 2.22.1 is on the S3 classpath; generation 3 (`tools.jackson`) is absent and forbidden. Per-test `ObjectMapper` instances are created and released per test; each `ObjectMapper` is not closeable and must not be cached across tests.
- **Offline schema contract:** Draft 2020-12 validation through networknt 2.0.8 with a classpath schema IRI (`SchemaRegistry` / `SchemaLocation`), `formatAssertionsEnabled(true)`, no network schema fetch.
- **Per-test teardown:** every validator factory created per test is closed; `ObjectMapper` and validator create/release counters must balance. Cleanup after every variant (including failures/timeouts) in a `finally` chain: restore TCCL, clear Spring/Jackson/Introspector caches (`CachedIntrospectionResults.clearClassLoader(loader)`, `ResolvableType.clearCache()`, `AnnotationUtils.clearCache()`, `ReflectionUtils.clearCache()`, `Introspector.flushCaches`), close the disposable child loader and audit GC release, shut down the per-run watchdog executor, and assert zero leaked threads. Any cleanup failure fails closed and is echoed in `cleanupAudit`.

### 5. Unchanged production envelope and timeout authority

This ADR authorizes **no** production flag, heap, timeout, or container-envelope change:

- JVM flags remain `-Xms16m -Xmx128m -XX:+UseSerialGC`;
- per-test timeout remains `2,500 ms` (Spec 72 / ADR-0007 section 8 authority unchanged; cooperative `CancellationToken` cancellation, never preemptive thread detach);
- container limits remain 384 MB memory, 512 PIDs, 32 MB `/tmp` tmpfs, read-only rootfs, no network;
- the S3 profile runs inside these limits as measured in the S3 PASS report (peak RSS 292.77 MB, max per-test 21.2 ms, cold start 960 ms).

Any future heap/flag/timeout change, S2b re-spike, or additional real-classpath bundle requires its own ADR with fresh measured evidence; this ADR cannot be cited to raise limits.

### 6. Packaging and CI verification path

- `sandbox/Dockerfile` (multi-stage) additionally fetches the 43 pinned S3 jars (SHA-256 verified) into `/app/lib/real-classpath/s3/` and compiles the S3 bridge against them into `/app/s3-bridge`, while preserving runtime `USER sandboxuser`, the unchanged `CMD` JVM flags, the existing S1 runtime paths, and offline runtime.
- Local/CI bootstrap resolves the S3 jars with SHA-256 verification into the local S3 libs dir and compiles the S3 bridge, so golden/authoring gates can execute S3 katas and U1/U2 offline; `ai-verify.yml` invokes it before `build:sandbox`/golden gate. On a machine without S3 jars/bridge, non-S3 tests still pass and S3 requests fail closed.
- `deploy.yml` continues to build the sandbox image from `sandbox/Dockerfile`; image build may use network, runtime tests run offline.

### 7. Explicit non-goals

- No `#12` / S2b inline Mockito (`#12` stays DEFERRED; no surrogate).
- No legacy-42 `semantic_v2` migration beyond the two authorized in-place upgrades U1/U2; the other 40 legacy katas stay `legacy_percentage` and untouched.
- No S2a/S4 jars or content; S2a/S4 never gate.
- No scoring formula change (`70/15/15`), no threshold weakening, no stub approximation of Spring WebMvc/Jackson/Validation semantics.
- No new shards beyond `15_l3_wave_b_boundary_slices.json`; no manifest edits outside `08_l3_archunit_webmvc_jackson.json` (U1/U2 only) and shard 14 (unchanged); no changes to S1 runtime/manifests.

## Verification & Guardrail

`verification: verified` (2026-12-24). Verified after all evidence below was committed and remote `ai-verify.yml` run `51628331157` on commit `35de44065886ed453fba56113658b578a61606df` (`feat/wave-20-specs-74-79`) completed green (job `159581128110`, all 40 steps):

- real-wire tests (`backend/tests/test_sandbox_real_classpath_s3.js`) proving standalone MockMvc + Hibernate Validator `ParameterMessageInterpolator` + single Jackson 2.22.1 + offline schema validation work through the S3 profile, stub-baseline compile failure negative control, S3/S1 classpath isolation and fail-closed profile/missing-jar errors, per-test mapper/validator lifecycle and cache/classloader/TCCL/thread cleanup, forbidden bytecode rejection, and mutation baseline/explicit/crash/timeout/stillborn attribution;
- existing stub/legacy tests, S1 real-wire tests, and golden/authoring gates stay green (S1, stub path, and production envelope unchanged);
- S3 Wave B katas `TST-69..TST-71` in shard `15_l3_wave_b_boundary_slices.json` and upgraded U1/U2 (`TST-41`/`TST-42` in shard 08) pass authoring gates, golden gate (`explicitKills: 5`, `crashKills: 0`, score 100, zero stillborn, zero scanner ERROR), scanner, task-codes, starter-integrity, and baseline/representation checks with intentional snapshots (`71 katas / 15 shards`; only 3 appended entries + the two reviewed U1/U2 rows changed; legacy 42 other 40 rows byte-identical);
- `verify:spike-gates` green with S3/U1/U2 recognized as delivered and S1 unchanged; `#12` still FAIL/DEFERRED;
- frontend `boundary_slices` metadata/contract tests green;
- remote `ai-verify.yml` green on the feature branch.

### T58 local verification evidence (2026-12-24, `feat/wave-20-specs-74-79`, based on content tip `27c76f2`)

- Golden gate `verify_mutation_golden_gate.js`: 71/71 PASS, baseline equivalence 71/71 matched (wall 117,905 ms); authoring gates `verify_kata_authoring_gates.js`: 40/40 PASS; `verify_mutation_baselines.js`: 71 katas / 15 shards, `capturedFromCommit: 27c76f2`, tiers `L0=6 L1=6 L3=59`, `boundary_slices=3`, `ADDED: 0`.
- Snapshots captured from verified golden results (real 71 starter + 71 golden run through `capture_mutation_baselines.js`): only U1 (`kata_test_spring_webmvc_problem_detail`, starter 34 / golden 100 / 5 killed) and U2 (`kata_test_jackson_financial_pan_masking`, starter 20 / golden 100 / 5 killed) rows changed; TST-69/70/71 appended (starters 30/25/20, golden 100 / 5 killed); the prior 66 non-U rows are byte-identical; `#12` is absent/DEFERRED.
- `verify_all_mutation_challenges.js`: 71 katas / 307 mutants, contiguous 1..71, baseline guard matched (`ADDED: none UPDATED: none`); `verify:spike-gates` + `test_spike_gate_verifier.js` (10/10): `#23-#30` + U1/U2 delivered, `#12` FAIL/DEFERRED.
- Real-wire `test_sandbox_real_classpath_s1.js` and `test_sandbox_real_classpath_s3.js` PASS; core sandbox/mutation regression suite (`test_mutation_runner`, `test_static_seam_transform`, `test_evaluation_core_counters`, `test_stillborn_mutant_handling`, `test_sandbox_inner_class`, `test_sandbox_infinite_loop_timeout`, `test_compiler_service_json_unicode`, `test_parameterized_tests`, `test_sandbox_runner`, `test_sandbox_build_daemon_lifecycle`) PASS.
- `verify-hygiene`, `test:practice:task-codes` (101/101 starter workspaces; seeder contiguous TST-01..TST-71), `test:catalog-paths`, `test:prompts`, `test:practice:scanner` (71 golden suites, 0 ERROR, 65 warnings), `test:practice:resilience`, `test:practice:jfr-pinning`, `test:practice:ast-verifier`, `test:mutation:stubs` PASS.
- Frontend `typecheck:tests` + `test:catalog-contract` PASS (`practiceCatalogContract`: shards=15, total=71, archetypes=15; `practiceSemanticTelemetryContract`: OK); `boundary_slices` presentation added and contract-covered. `test:navigation` has a pre-existing Windows CRLF-only failure in `practiceCatalogQueue.test.ts` (source-string witness searches for an LF substring; normalizing CRLF makes the assertion pass) and is unrelated to S3.
- Local representation deviation (resolved): `measure_mutation_representation.js` originally failed only local latency (`1.1443 ms > 0.9475 ms` target; all proofs/tooling/golden handoff 71/71 true). Resolved without touching the threshold or semantics by optimizing the production line-hunk apply path (`prepareMutantPatchBase` line offsets + `applyMutantPatchPrepared` rope concatenation; measurement uses that production API) in commit `35de440`; local re-run: `0.8229 ms <= 0.9475 ms` target, ALL PROOFS PASSED.

### T58 remote verification evidence (2026-12-24, `feat/wave-20-specs-74-79`, commit `35de44065886ed453fba56113658b578a61606df`)

- Remote `ai-verify.yml` run `51628331157` (job `159581128110`): **GREEN** on `35de440`, all steps passed — backend build, S1 and S3 real-classpath builds, golden gate, authoring gates, representation proof gate, catalog/scanner/AST/frontend checks, frontend production build.
- Remote golden gate: 71/71 baseline matched (wall 83,283 ms); authoring gates: 40/40 fixtures/controls PASSED, 0 failed; representation gate: ALL PROOFS PASSED, `compactApplyTotalMsMedian=0.5378 ms` (`1.75 us/mutant`) `<= 0.9475 ms` scaled target, golden handoff 71/71 matched.
- Follow-up commits that made remote gates green on top of the T58 content commit `27c76f2`: `19e792c` (T58 snapshots/frontend/docs), `3815f93` (`LocalVerifyProfiles` mirrors S3 build + real-classpath test), `18075de` (authoring witness fixture synced with deterministic golden test), `35de440` (prepared decoder latency optimization).
- Issues `#345-#351` (T52-T58) closed with per-ticket commits and remote run evidence; `#302` remains open for the legacy-42 `semantic_v2` migration / `#12` DEFERRED decision gate. ADR-0007 frontmatter remains `verification: pending`.

## Consequences

### Positive

- `#28-#30` and U1/U2 can execute real standalone Spring WebMvc 7.1.1, single-generation Jackson 2.22.1, Hibernate Validator 9.2.0.Final (`ParameterMessageInterpolator`), and offline Draft 2020-12 schema validation inside the existing 128 MB / 2,500 ms / offline envelope.
- A single profile-aware runtime pipeline serves both S1 and S3 with disjoint pinned closures, platform-parent isolation, and structured fail-closed errors; stub and S1 behavior stay untouched.
- U1/U2 upgrade in place while preserving their catalog IDs and leaving the legacy-42 migration as a separate decision.

### Negative / costs

- Sandbox image size and build time grow by the 43-jar S3 closure plus the S3 bridge; daemon bootstrap manages a second profile with its own manifest/lock/cleanup verification.
- Spring/Jackson/Validation static caches add cleanup surface that must stay covered by real-wire tests and `cleanupAudit`.

## Considered & Rejected Alternatives

- **Putting S3 jars on the daemon application classpath or sharing the S1 loader:** Rejected. It would shadow/duplicate stub classes, mix disjoint closures, and break per-profile isolation and fail-closed routing.
- **Full Spring `ApplicationContext` / Spring Boot test slices:** Rejected. The S3 spike passed with standalone MockMvc only; a full context increases heap/metaspace and violates the measured envelope and no-ApplicationContext control.
- **Using Unified EL for validation messages:** Rejected. `ParameterMessageInterpolator` with no Jakarta EL is the measured control and prevents expression evaluation of `${...}` message templates.
- **Caching one `ObjectMapper`/validator across tests or variants:** Rejected. Per-test create/release/close lifecycle keeps counters balanced and avoids cross-test state/classloader leaks.
- **Silent fallback to stubs or to the S1 profile when S3 jars/bridge/profile are unavailable:** Rejected. It would fabricate results for semantics stubs/S1 cannot provide; structured fail-closed errors are required.
- **Raising `-Xmx`, timeout, or changing container limits:** Rejected. S3 PASSed inside the unchanged envelope (peak RSS 292.77 MB, max per-test 21.2 ms); no limit change is justified.
- **Starting legacy-42 `semantic_v2` migration or `#12` surrogate content:** Rejected. Both remain separate gates (`#12` DEFERRED on S2b FAIL; legacy-42 migration needs its own grilling/ADR/spec).
