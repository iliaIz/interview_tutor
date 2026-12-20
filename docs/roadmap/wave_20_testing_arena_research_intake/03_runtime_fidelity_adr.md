# ADR-20-01: Runtime Fidelity for the Testing & Mutation Arena

- **Status:** Accepted 2026-12-19 (hybrid Option D ratified; formalized as [`docs/adr/0007-hybrid-runtime-and-evaluation-core-v2.md`](../../adr/0007-hybrid-runtime-and-evaluation-core-v2.md); no source, runner, Docker or JSON changes made)
- **Date:** 2026-12-19
- **Scope:** Testing & Mutation Arena (`backend/src/services/sandbox/**`, `sandbox/**`, `json/mutation_challenges/**`, verification scripts)
- **Inputs:** `01_baseline_capability_audit.md`, `02_research_synthesis.md`, digests `01..07`
- **Hard rule:** no local builds, tests, typechecks or Docker builds on the VPS; all spikes run in GitHub Actions on a feature branch via `remote-verify`.

## 1. Context

The arena today executes candidates' `*Test.java` against hand-written library stubs compiled into a static `/app/bin` classpath. Verified production envelope:

- container `mem_limit: 384m`, `pids_limit: 512`, read-only rootfs, `/tmp` tmpfs 32 MB, `sandbox_internal_net` internal (no egress);
- production JVM: `eclipse-temurin:21-jdk-alpine`, `-Xms16m -Xmx128m -XX:+UseSerialGC` (`sandbox/Dockerfile`);
- local-dev fallback spawned by `JvmDaemonClient.ts`: `-Xms32m -Xmx256m -XX:+UseSerialGC` (not the production contract);
- `ResidentSandboxDaemon` 16-thread pool; in-process `javax.tools.JavaCompiler` with `-parameters -Xlint:none --release 21`; per-test timeout `2500 ms`; one baseline + N mutants each loaded in isolated child classloaders;
- 42 katas (6 L0, 6 L1, 30 L3) with full-class mutant copies; verification scripts and frontend constants hardcode shard/archetype/count assumptions.

Verified fidelity gaps from the baseline audit:

- Mockito stub: JDK `Proxy` interfaces/no-arg constructor only; no `@InjectMocks`; generic-erased `ArgumentCaptor`; no `STRICT_STUBS`, `doAnswer`, `doNothing`, `assertArg`, `calls(n)`; `MutantTargetResolver.applyMutant` still string-rewrites `UUID.randomUUID()`/`Instant.now()` and injects `RiskValuationEngine.validateHardwareEntitlement`.
- JUnit/AssertJ stubs: shallow lifecycle/extension model; no compiled `Disabled`, `RepeatedTest`, `Tag`, `Timeout`, `TempDir`, `TestInstance`; minimal AssertJ surface.
- Spring/Jackson/Validation/Awaitility/ArchUnit are custom partial simulators; `SpringTestInjector` hardcodes advice discovery.
- `TestQualityScanner.ts` is lexical (5 rules), no compiler AST/types; grading gives full credit to any mutant failure with no explicit-assertion vs crash separation.
- `VirtualThreadPinningMonitor` and `ConcurrencyHarnessGuard` are real JDK facilities worth preserving.

The 7 Deep Research reports propose `[IN-SANDBOX-NOW]`, `[GENERIC-STUB-ENHANCEMENT]` and `[REAL-CLASSPATH-SPIKE]` capabilities, but all memory/latency estimates for real JARs are analytical models, not measurements in this runner. The binding production heap (`-Xmx128m`) is stricter than several reports assumed (`-Xmx160m` / `-Xmx256m` / "384 MB heap").

## 2. Decision Drivers

1. **Behavioral fidelity:** candidate idiomatic JUnit/AssertJ/Mockito/Jackson/Validation code must not fail or silently pass due to simulator quirks.
2. **Hard envelope:** 384 MB container / 128 MB heap production / 512 PIDs / no network / 2,500 ms per test must hold with headroom and zero flakiness.
3. **Determinism and grade integrity:** no LLM judge, no crash-inflated kills, no skipped/aborted tests counted as kills, no environment-dependent `@TempDir` artifacts.
4. **Lowest irreversible debt:** no kata-specific runner patches; no new hardcoded catalog counts; no external processes/agents unless measured and gated.
5. **Delivery speed:** Wave A katas that are pure JDK or small generic stub enhancements should not wait on a large framework migration.

## 3. Options Considered

| Option | Description | Verdict |
|---|---|---|
| A. Status-quo simulator expansion | Add katas only against existing stubs, extend kata-specific mappings when needed | **Rejected.** Amplifies verified fidelity gaps and hardcoded runner debt; tests simulator literacy, not real toolchain skill. |
| B. Stub-only universal enhancement | Never add external JARs; grow generic Proxy/JUnit/AssertJ/ArchUnit/Awaitility stubs indefinitely | **Rejected as end state; accepted as Wave A bridge.** Works for Wave A planes but cannot honestly reproduce FastCSV params, full extension onion, Jackson serializer modifiers/views, Hibernate Validator semantics, or real Mockito inline mocking. Every added API becomes permanent parity maintenance. |
| C. Full real-toolchain sandbox immediately | Bundle JUnit 6.1.3 + AssertJ 3.27.7 + Mockito 5.25.0 inline + Spring standalone + Validation + Jackson + ArchUnit at once | **Rejected.** Unmeasured memory/latency risk against 128 MB heap; mixes incompatible Jackson generations and ByteBuddy agents; high chance of cgroup OOM/timeout and weeks of soak. |
| D. Hybrid, measured two-tier platform | Now: pure JDK adapters + generic stub enhancements + `jdk.compiler` AST grading. Later: pre-warmed offline real-JAR parent loader only after per-bundle remote-CI measurement and soak; keep honest stub fallback | **Recommended.** Delivers 21 low-risk katas without framework dependency and makes remaining 9 katas conditional on measured evidence. |

## 4. Decision

**Adopt Option D (hybrid, evidence-gated).**

1. **Tier 0 — `[IN-SANDBOX-NOW]`:** pure JDK 21 LTS capabilities (Clock/InstantSource, ZoneRules, RandomGenerator, UUIDv7 production code, virtual threads/JFR, ThreadMXBean, barriers/latches, sociable clusters/fakes, deterministic generators, AST analysis via already-loaded `jdk.compiler`). No new JARs, no JVM flag changes.
2. **Tier 1 — `[GENERIC-STUB-ENHANCEMENT]`:** library-agnostic additions to existing stubs, each with fidelity tests and zero kata-specific branches. Required Wave A set:
   - shared `MutableClock` + single-threaded `VirtualScheduler` (priority queue by `(scheduledNanos, sequence)`, `advanceBy`, `runUntilIdle`, no background threads);
   - Awaitility parity hardening: cap implicit `atMost` at 1500 ms, `during` ≤ 300 ms, `pollDelay`, `pollInterval`, `atLeast`, `failFast`, `onTimeout`, `untilOrTimeout`, `pollInSameThread`, `doNotCatchUncaughtExceptionsByDefault`, `reset()`, no global `UncaughtExceptionHandler` mutation, no `Thread.sleep` loop, exempt exceptions list (assertions propagate);
   - Mockito Proxy-stub parity: `Strictness.STRICT_STUBS`/`LENIENT`, `UnnecessaryStubbingException`, `PotentialStubbingProblem`, `MockitoSettings`, `doAnswer(Answer)`/`InvocationOnMock`, `doNothing()` chains on void, `assertArg`, `intThat`/`longThat`/`booleanThat`, non-greedy `InOrder.calls(n)`, recursive interface spy collection, `@InjectMocks` constructor injection, generic `@Captor` type preservation, matcher `ThreadLocal` reset/validate in `finally`, remove kata-specific source rewrites;
   - AssertJ universal subset: `AbstractAssert<SELF, ACTUAL>` base, `extracting`, `allSatisfy`, `anySatisfy`, `SoftAssertions.assertSoftly` (pure-Java collector; no ByteBuddy), `assertThat` collection/throwable improvements; keep existing AssertJ API compatible;
   - JUnit annotations/lifecycle: compiled `@Disabled`, `@RepeatedTest` + `RepetitionInfo`, `@Tag`, minimal `@TempDir` on tmpfs with `ALWAYS` cleanup and closure audit support, `@Timeout` API parity (cooperative same-thread semantics; do not spawn per-test threads), `Assumptions` throwing `TestAbortedException`; `ABORTED` never kills a mutant;
   - ArchUnit classifier extension: in-memory class-file constant-pool/`Code` analyzer fed by `CompilerService`'s `byte[]` map (method-body/lambda calls, synthetic/bridge filtering, slice cycle detection); generic `@RestControllerAdvice`/`@RequestHeader`/consumes-produces dispatch and RFC 9457 `ProblemDetail` stub may follow for in-place upgrades U1/U2, not required for Wave A.
3. **Tier 2 — `[REAL-CLASSPATH-SPIKE]`, conditional:** any real library bundle must pass its gate (Section 5) in remote CI before a single kata may depend on it. Bundles are isolated in a **shared resident parent ClassLoader** pre-warmed once; production SUT/test classes remain in disposable child loaders. No per-mutant framework reload. Mandatory controls:
   - `LauncherConfig` with auto-registration disabled (for JUnit 6.1.3) and direct `selectClass` discovery;
   - `CancellationToken` wired to the 2,500 ms watchdog + fail-fast listener; `junit.platform.execution.memory.cleanup.enabled=true`;
   - per-test `ObjectMapper`/`ValidatorFactory` instances with teardown `close()` (no shared caches retaining mutant `Class<?>` keys);
   - `ParameterMessageInterpolator` where Hibernate Validator is used (no Unified EL);
   - static `-javaagent:mockito-core-5.25.0.jar` only (never `ByteBuddyAgent.install()` self-attach); `Mockito.framework().clearInlineMocks()`, `clearAllCaches()`, thread-local cleanup and TCCL restore after every variant;
   - one Jackson major generation per track; pin patched versions (`assertj-core >= 3.27.7`; Jackson `2.21.10+` or `3.1.10+`; Mockito `5.25.0`).
4. **Out of scope (`[OUT-OF-SCOPE-INFRA]`):** full `@WebMvcTest`/`@SpringBootTest` context per mutant, Testcontainers/Docker, WireMock/Pact brokers/network sockets, embedded H2/SQLite, jqwik, PITest/Arcmutate/Descartes/PMD/Error Prone/SpotBugs/JavaParser in live grading, LLM-as-judge, dynamic slicing, JEP 468 preview syntax, JDK 24+/25-only APIs (`java.lang.classfile`, `VirtualThreadSchedulerMXBean`, JEP 491 behavior on Java 21).

## 5. Runtime Capability Decision Matrix

| Capability bundle | Tag | Needed by | Gate before acceptance | Fallback if gate fails |
|---|---|---|---|---|
| Pure JDK 21 deterministic time/RNG/UUID/outbox/concurrency/sociable fakes | `[IN-SANDBOX-NOW]` | Planes 1, 2, 3(K1), 4, 5 | Existing runner fidelity tests; golden gate under 2,500 ms | None needed (known feasible) |
| `jdk.compiler` AST analyzer + weighted grading + starter repair mode | `[GENERIC-STUB-ENHANCEMENT]` | Plane 5, all grading | Rule fixture suite (positive/negative, 0% ERROR FP on golden); backward compatibility 42 katas | Keep lexical scanner as diagnostic only until fixtures pass |
| Awaitility hardening / MutableClock + VirtualScheduler | `[GENERIC-STUB-ENHANCEMENT]` | Plane 2, existing Awaitility katas | Unit fidelity tests vs real Awaitility 4.4 docs/defaults; no global handler mutation | Keep current stub banned for new katas requiring parity |
| Mockito Proxy-stub parity + spy/captor/InjectMocks fixes | `[GENERIC-STUB-ENHANCEMENT]` | Plane 3 (K1–K4), existing Mockito katas | Fidelity matrix vs Mockito 5.25.0 documented semantics; matcher-leak isolation test | Freeze new Mockito API katas until fixed |
| AssertJ `AbstractAssert`/soft/extracting subset | `[GENERIC-STUB-ENHANCEMENT]` | Planes 3–5 | API parity tests; no ByteBuddy dependency | Use domain wrapper asserts + `assertAll` |
| JUnit `@TempDir`/`@RepeatedTest`/`Assumptions` basics | `[GENERIC-STUB-ENHANCEMENT]` | Plane 5 / pre-Wave B experiments | tmpfs cleanup test; aborted-never-kills test | Keep Wave B blocked on S1 |
| ArchUnit bytecode classifier | `[GENERIC-STUB-ENHANCEMENT]` | Plane 1 (K4) | Bytecode fixture: lambda body call, cycle, synthetic filter, record immutability | Defer kata until S1 ArchUnit JAR spike passes |
| **S1** JUnit 6.1.3 + AssertJ 3.27.7 parent loader | `[REAL-CLASSPATH-SPIKE]` | Plane 6, Plane 5 optional | 100-iteration soak, RSS/Metaspace/classcount stable, p95 per test ≤ 1000 ms, peak RSS ≤ 320 MB, TCCL/child loader cleanup | Keep Wave B katas deferred or reimplement only minimal `ValueSource`/`CsvSource`/`TempDir` subset; do not claim JUnit 6 parity |
| **S2a** real Mockito 5.25.0 `mockito-proxy` (interfaces only, no agent) | `[REAL-CLASSPATH-SPIKE]` | Optional fidelity path for Plane 3 | Same soak; classloader cleanup; no ByteBuddy instrumentation triggered | Keep Proxy-stub parity tier only |
| **S2b** real Mockito 5.25.0 inline + ByteBuddy static `-javaagent` | `[REAL-CLASSPATH-SPIKE]` | Plane 3 K5 (`LegacyCheckoutFacade`) | 1,000-submission soak; peak RSS ≤ 320 MB *with current heap or approved raised heap*; zero Metaspace leak; 24-retransform budget; agent failure handling | Defer K5; replace with another `[GENERIC-STUB-ENHANCEMENT]` kata only if semantically honest |
| **S3** Spring WebMvc standalone + Jackson LTS + Hibernate Validator (`ParameterMessageInterpolator`) + JSONAssert/json-path/networknt offline | `[REAL-CLASSPATH-SPIKE]` | Plane 7 (3 katas) + in-place upgrades U1/U2 | 100-iteration soak; pre-warmed cold ≤ 2000 ms, warm p95 ≤ 1000 ms, peak RSS ≤ 320 MB; per-test mapper/validator teardown; zero classloader leak | Defer Plane 7; do not ship partial fake Spring semantics under real-library names |
| Spring Modulith / jMolecules / ArchUnit 1.5.1 JARs | `[REAL-CLASSPATH-SPIKE]` | None required for Wave A | Optional S1-adjacent spike only if bytecode scanner proves insufficient | Use daemon bytecode scanner |
| Lincheck/Fray/JCStress/WireMock/Pact/Testcontainers/Test engines | `[OUT-OF-SCOPE-INFRA]` | Staff-level offline discussion only | n/a | Do not add to live sandbox |

## 6. Spike Plan (Remote CI Only)

All spikes are branches off `main`, built by GitHub Actions; the VPS is never used for compilation. Each spike produces a report persisted under `docs/roadmap/wave_20_testing_arena_research_intake/spikes/` with raw logs/measurements.

### Common measurement protocol
1. Build a minimal spike harness in a feature branch; do not touch production catalog/kata JSON.
2. Run inside the canonical sandbox-like container envelope: `--memory=384m`, `--pids-limit=512`, read-only FS with 32 MB `/tmp`, no network, production JVM flags (`-Xms16m -Xmx128m -XX:+UseSerialGC`).
3. Execute N sequential submissions over the in-memory compile + baseline + 5 mutant loop (6 isolated classloaders per submission) using representative fixture sizes (1–3 source classes per kata, 5 mutants each).
4. Collect every iteration: cgroup `memory.peak`/`memory.current`, JVM heap used after GC, Metaspace committed/used, loaded class count, thread count, child PIDs, wall time p50/p95/p99 per submission and per test, GC pauses, OOM/timeout failures, `jcmd VM.native_memory summary` at start/end.
5. Measure both a cold daemon start and steady-state warm state; report the worst-case peak, not averages.
6. Soak counts: **100 iterations** for S1, S2a, S3 (per reports 03/04); **1,000 iterations** for S2b inline agent (per report 06).
7. Verify cleanup: classloader reachable/unreachable after release, `clearInlineMocks`, TCCL restored, no leftover JFR/agent threads, no `Unlinked` native buffers growth.

### Acceptance thresholds (proposed; adjust only by explicit ADR revision)
- **Peak container RSS ≤ 320 MB** on a 384 MB cgroup (≥ 64 MB / ~17% headroom); zero OOM kills across all soak iterations.
- **Per-test p95 ≤ 1000 ms**, cold start test ≤ 2000 ms; every individual test ≤ 2500 ms (hard timeout); no client-visible timeout inflation.
- **Metaspace/class count stable after warm-up**: no monotonic growth beyond ±5 MB / ±200 classes between iteration 20 and final iteration; zero leaked framework loaders.
- **PIDs/threads bounded:** peak threads stay well under 512 PID limit with margin (target < 100 threads including daemon pool; no non-daemon consumer threads left behind).
- **Envelope unchanged unless separately approved:** no raising memory or timeout limits inside the spike; if a bundle only passes with more heap, record as **conditional fail** and propose flag change via a follow-up ADR with production-config diff.
- **Semantic gate:** each spike fixture must demonstrate at least one behavior impossible in the current stub (e.g., extension ordering onion, `@ParameterizedClass` matrix, Jackson `@JsonView`/modifier redaction, Hibernate `@GroupSequence`, Mockito `MockedConstruction`) and pass deterministic repeated runs.

### Spike sequence and kill criteria
- **S1** JUnit 6.1.3 + AssertJ 3.27.7 (parent-loader design per report 04). Kill/defer if peak RSS > 320 MB, Metaspace leak across 100 iterations, cold-start > 2000 ms, or AssertJ ByteBuddy loading breaks heap margin. Deliver metrics + recommendation for Plane 6.
- **S2a** Mockito 5.25.0 interfaces-only proxy. Measure whether `mockito-proxy` truly avoids ByteBuddy/agent costs; if pass, consider replacing parity risk for interface tests; if fail, keep Proxy stub for Wave A.
- **S2b** Mockito 5.25.0 inline ByteBuddy + static `-javaagent`, `-Xmx` per current production flags first; only if it fails with current flags run an informational variant at `-Xmx160m` (per report 06) and record trade-off. Any production heap-flag change requires a separate ADR. Kill/defer K5 if 1,000-submission soak fails.
- **S3** standalone Spring WebMvc + Jackson 2.21.10+ LTS + Hibernate Validator 9.x + JSONAssert/json-path/networknt (single Jackson generation). Test one representative fixture per blueprint: RFC 9457 advice/media type + idempotency headers, group-sequence validation with container paths, polymorphic BigDecimal/OffsetDateTime + PII modifier, offline schema validation with `formatAssertionsEnabled(true)`. Kill/defer Plane 7 if RSS/latency fails or classloader leaks through `SerializerCache`/`BeanMetaDataManager`.
- **Optional S4** ArchUnit 1.5.1 JAR vs daemon bytecode classifier; only run if bytecode scanner cannot reach required fidelity on Plane 1 K4.

## 7. Consequences

### Positive
- 21 of 30 new katas are deliverable on the existing JVM with zero external JAR risk and zero unmeasured claims (Wave A).
- Fidelity gaps in Mockito/JUnit/AssertJ/Awaitility/ArchUnit are fixed generically once, benefiting existing 42 katas and removing kata-specific hacks.
- Grading shifts from "any failure kills mutant" to RIPR-aware explicit-oracle grading, which is the core senior signal and closes known accidental-crash inflation / skipped-test bypasses.
- Wave B (9 katas) is explicitly conditional; no fake promise that unmeasured Spring/Jackson/Mockito JARs fit.

### Negative / costs
- Platform enablers P1–P8 are substantial engineering work (AST analyzer, scoring contract migration, starter-test mode, stub parity, catalog de-hardcoding, spike harness, docs/rubrics) and must land before or alongside first new planes; existing 42 katas need compatibility fixtures.
- Wave B delivery is blocked until remote-CI spikes complete; schedule depends on CI capacity and measurement results.
- Some intended real-library semantics remain unavailable if spikes fail; fallback must be honestly labeled, never simulated with misleading stubs.
- Changing from 2,500 ms code timeout to spec 2,000 ms (or vice versa) requires a spec reconciliation decision; current ADR uses 2,500 ms runtime authority.

## 8. Migration & Compatibility Rules

1. **No behavioral change to existing 42 katas without golden baseline snapshot.** Capture baseline golden results before modifying `TestQualityScanner`, runner, or JSON schema.
2. **Dual-format support:** new semantic mutant metadata (`ripr_stage`, `fault_class`, `expected_kill_mode`) and starter-test fields must be optional/backward-compatible until all existing shards are migrated.
3. **Feature-branch discipline:** implement platform enablers and each plane behind tests in feature branches; remote CI only; follow `docs/architecture/functional_registry/` logging invariant for every modified subsystem.
4. **Production flags remain unchanged** until a spike-backed ADR explicitly changes `sandbox/Dockerfile` and `docker-compose.prod.yml`; dev fallback differences must be documented in test reports.
5. **No full-class mutant duplication expansion without review:** current design embeds full `mutatedContent` per mutant; before adding 30×4–5 mutants, evaluate compact patch format or generator validation to avoid catalog bloat. Existing format remains supported.
6. **Spec alignment:** reconcile `docs/architecture/specs/02_TESTING_AND_MUTATION_ARENA.md` timeout/scoring statements with the new ADR once accepted; do not silently edit historical registry rationale.

## 9. Resolved Questions (Ratified 2026-12-19)

1. Hybrid two-tier strategy: **accepted** (Option D). 21 Wave A katas now on pure JDK 21 / generic stub enhancement; 9 Wave B katas conditional on remote-CI spikes S1/S2a/S2b/S3.
2. Platform enabler sequencing: **accepted** with canonical numbering **P1** AST test-quality analyzer, **P2** semantic grading v2, **P3** authoring/starter mode, **P4** remove runner source hacks, **P5** stub parity, **P6** catalog de-hardcoding, **P7** spike harness, **P8** docs/rubrics/metadata. First delivery item is P4 + P1 + P2 + P6 (Specs 72 and 73). Existing 42 katas remain `legacy_percentage` until individually migrated.
3. Remote-CI spikes S1/S2a/S2b/S3: **accepted**; no local builds; any change beyond `-Xmx128m` / the existing envelope requires a separate ADR before touching production flags.
4. Timeout authority: **keep runtime `2500 ms`**; Spec 72 supersedes Spec 02's `2000 ms` statement; final timeout deferred to a post-spike ADR.
5. Wave B conditional fallback: **defer** any kata whose spike fails rather than fabricating simulator-heavy replacements; no reserve-list substitution without a new decision.
