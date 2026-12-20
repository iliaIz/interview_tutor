# Baseline Capability & Fidelity Audit (Testing & Mutation Arena)

> Verified against repository HEAD `fcdc269` on `main` (tracked tree clean).
> Scope: read-only source inspection; no local builds, tests, or typechecks were run.
> Purpose: establish the empirical As-Is state before accepting any of the 7 Deep Research reports into a target architecture.

## 1. Catalog Inventory

| Shard | Count | Level / Focus |
| :--- | ---: | :--- |
| `json/mutation_challenges/01_l0_primitives.json` | 6 | Junior primitives (PRIM-01..06) |
| `json/mutation_challenges/02_l1_reverse.json` | 6 | Junior reverse-engineering basics (REV-01..06) |
| `json/mutation_challenges/03_l3_legacy_seams.json` | 5 | Senior archetype `legacy_seams` |
| `json/mutation_challenges/04_l3_junit5_boundaries.json` | 5 | Senior archetype `junit5_boundaries` |
| `json/mutation_challenges/05_l3_mockito_verification.json` | 5 | Senior archetype `mockito_verification` |
| `json/mutation_challenges/06_l3_state_machines.json` | 5 | Senior archetype `state_machines` |
| `json/mutation_challenges/07_l3_concurrency_loom.json` | 5 | Senior archetype `concurrency_loom` |
| `json/mutation_challenges/08_l3_archunit_webmvc_jackson.json` | 5 | Senior archetype `archunit_slices` |
| **Total** | **42** | 12 Junior + 30 Senior L3 |

- `curriculumOrder` is contiguous 1..42 and drives TST task codes (`TST-17` = Senior #3 / order 16, `kata_test_legacy_security_context_seam`).
- Senior L3 katas are exactly 6 archetypes x 5 katas = 30. Each kata carries 4–5 full-class mutants (`mutatedContent`) and a required mutation score (mostly 80–85%).
- Frontend `TESTING_ARCHETYPES` (`frontend/src/components/practice/PracticeCatalogConstants.ts`) is hardcoded to the current archetypes and IDs.

## 2. Feature Coverage in Existing 42 Katas (static scan)

| Capability / API | Katas mentioning it | Notes |
| :--- | ---: | :--- |
| JUnit 5 | 42/42 | Custom source-level stubs, not real JUnit Platform |
| AssertJ | 39/42 | Custom subset of fluent assertions |
| Mockito | 11 total (7 ahead of TST-17) | `orders 4, 5, 9, 11, 23, 24, 25, 26, 27, 32, 41` |
| Extension / lifecycle (`@ExtendWith`, `@BeforeAll`, etc.) | 9 | Implemented partially in custom executor/stubs |
| Clock / Time injection | 8 | Deterministic seams mostly modeled in user code |
| Parameterized / CSV | 4 | Custom `ParameterizedSourceResolver` |
| Awaitility | 4 | Custom polling stub; not real Awaitility mechanics |
| ArchUnit | 4 | Custom bytecode/class model subset |
| Concurrency tests | 4 | Custom harness + blast mode |
| Loom / virtual threads | 2 | JFR pinning diagnostic available |
| `mockStatic` | 1 (order 27) | Only works for custom Mockable seams / rewritten calls |
| Spy | 1 (order 25) | Proxy limited to first interface / concrete limits |
| MockMvc / WebMvc | 1 (order 41) | Homegrown reflection injector + custom MockMvc |
| Jackson | 1 (order 42) | Custom JacksonTester/JsonContent subset |
| Random / seed | 1 | Custom deterministic seam |
| Testcontainers / Pact / WireMock / jqwik / `@TempDir` / Assumptions / `@Timeout` / `@Tag` / `@RepeatedTest` / `@TestInstance` / `@BeforeAll` / `@InjectMocks` / strictness / `doAnswer` / `doNothing` / deep stubs | 0 | Not represented in catalog |

**Implication:** Adding 30 more katas inside the existing 6 senior archetypes would mostly re-teach the same Mockito/JUnit-5 shapes and amplify simulator quirks. The missing capabilities are orthogonal planes, not more instances of the same archetypes.

## 3. Sandbox Runtime Truth (verified config + code)

| Constraint | Verified value | Source |
| :--- | :--- | :--- |
| Container memory | `mem_limit: 384m` | `docker-compose.prod.yml` |
| PID limit | `pids_limit: 512` | `docker-compose.prod.yml` |
| Filesystem | `read_only: true`, `/tmp` tmpfs 32M | `docker-compose.prod.yml` |
| Network | `sandbox_internal_net` is `internal: true` | `docker-compose.prod.yml` |
| JVM (prod container) | `eclipse-temurin:21-jdk-alpine`, `-Xms16m -Xmx128m -XX:+UseSerialGC` | `sandbox/Dockerfile` |
| JVM (local dev fallback) | Backend spawns local daemon with `-Xms32m -Xmx256m -XX:+UseSerialGC` when `SANDBOX_DAEMON_HOST` is loopback | `JvmDaemonClient.ts:125-128`, `:211` |
| Runtime classpath | Only compiled daemon + all hand-written stubs in `/app/bin`; no Maven/Gradle dependencies or external JARs | `sandbox/Dockerfile` |
| Daemon concurrency | `Executors.newFixedThreadPool(16)` over `ServerSocket` | `ResidentSandboxDaemon.java` |
| Per-test timeout (code authority) | `TEST_TIMEOUT_MS = 2500L` | `NestedTestExecutor.java` |
| Per-test timeout (older spec text) | Spec 02 §5 says 2,000 ms JVM cap; must reconcile (runtime code enforces 2,500 ms) | `docs/architecture/specs/02_TESTING_AND_MUTATION_ARENA.md:97` |
| Compilation | In-process `javax.tools.JavaCompiler` into in-memory bytecode map; `MemoryClassLoader` has parent `CompilerService.class.getClassLoader()` | `CompilerService.java`, `SandboxClassLoader.java` |
| Static mutation | `MutantTargetResolver.applyMutant` accepts full compilation units or single-line patches | `MutantTargetResolver.java` |

**Hard feasibility consequence:** anything requiring Docker-in-Docker, Testcontainers, large Spring `ApplicationContext` boots, network sockets, external daemons, or >2.5s single-test startup cannot run as-is. Every proposed capability must be explicitly classified as in-sandbox, stub enhancement, real-classpath spike, or out-of-scope infrastructure.

## 4. Stub / Simulator Fidelity Gaps (verified in source)

### 4.1 Mockito emulation
- `Mockito.java` is a 230-line facade over `MockitoExecutionContext` and `MockitoVerificationEngine`; per-thread state is used (`ThreadLocal`).
- `Mockito.mock(Class)` tries a no-arg constructor first and otherwise uses `java.lang.reflect.Proxy.newProxyInstance` (`Mockito.java:43-49`). That means **concrete classes without a no-arg constructor cannot be mocked**; final classes/methods, private constructors, and real ByteBuddy instrumentation are unavailable.
- `spy(T instance)` creates a JDK proxy from `clazz.getInterfaces()` only (`Mockito.java:64`), so concrete-class / multi-interface spy semantics are incomplete.
- `MockitoExtension.initMocks` injects `@Mock`, `@MockitoBean`/`@MockBean`, `@Captor`, and `@Spy`, but **does not implement `@InjectMocks`** and creates `ArgumentCaptor.forClass(Object.class)` for every `@Captor` field, erasing generic type metadata (`MockitoExtension.java:20-59`).
- `mockStatic` exists as a facade (`Mockito.java:209-213`) but real static bytecode instrumentation is absent; only code paths routed through `MockableInstant`, `MockableUUID`, or rewritten source can observe it.
- `MutantTargetResolver.applyMutant` still performs string replacements on every mutant's `mutatedContent`:
  - `UUID.randomUUID()` -> `org.mockito.internal.MockableUUID.randomUUID()`
  - `Instant.now()` -> `org.mockito.internal.MockableInstant.now()`
  - a hardcoded `RiskValuationEngine.validateHardwareEntitlement` stub seam injected into that class (`MutantTargetResolver.java:140-158`).
- The functional registry claims these source injects were removed from `SandboxJsonCodec.parseSourcesFromJson`. That is true for `SandboxJsonCodec`, but **not for `MutantTargetResolver`**: the mutation-application path still rewrites candidate/mutant source. This is a registry-vs-code drift that must be fixed or recorded as a known invariant exception.

### 4.2 Spring / WebMvc / Validation / Jackson
- `SpringTestInjector` is a homegrown reflection injector: it calls the Mockito stub initializer, initializes `JacksonTester` via its stub, scans for a `MockMvc` field, resolves the controller class from `@WebMvcTest(controllers=...)` or a field heuristic, resolves advice from three hardcoded FQNs plus suffix heuristics (`ExceptionHandler`/`Advice`/`ProblemDetail`), and constructs `new MockMvc(controllerInstance, adviceInstance)`.
- It does **not** boot Spring, does **not** run real DispatcherServlet/HandlerMapping/HandlerAdapter/Converter/Validator/Advice chains, and does **not** process real bean wiring, AOP, transactions, or security filters.
- `MockMvc` and `MockMvcResultMatchers`/`JsonPathResultMatchers` are custom stubs. Findings from Report 03 about real `MockMvcTester`, Hibernate Validator, Jackson, and RFC 9457 semantics cannot be assumed to transfer to a candidate's mental model without a real classpath.
- Jackson stubs cover only a tiny annotation/serializer surface; `JacksonTester`/`JsonContent` are custom.

- Static `/app/bin` classpath is used by the production container; local development fallback from `JvmDaemonClient` may compile to `backend/bin` and spawn with `-Xmx256m`, so any spike must state which mode it measured. Production is the binding constraint (`-Xmx128m` in `sandbox/Dockerfile`, 384 MB container).

### 4.3 JUnit 5 & AssertJ
- Test discovery/execution is custom (`NestedTestExecutor`), not JUnit Platform. It supports top-level classes, recursive `@Nested`, method sorting by name, lifecycle methods, `@ParameterizedTest`, `@RepeatedTest`, `@TestFactory`, and bounded concurrency blast mode.
- Extension model is shallow: only `BeforeEachCallback`/`AfterEachCallback` and `ExtendWith` exist; no `BeforeAllCallback`, `AfterAllCallback`, `TestInstancePostProcessor`, `ParameterResolver`, `ExecutionCondition`, `TestExecutionExceptionHandler`, or real extension ordering.
- The registry mentions `@BeforeAll`/`@AfterAll` and executor code checks for `@RepeatedTest`/`@Disabled` by annotation simple name, but there are **no compiled stub annotations** for `Disabled`, `RepeatedTest`, `Tag`, `Timeout`, `TempDir`, or `TestInstance` under `runner/stubs/org/junit/jupiter`. Candidates using them cannot compile today. Current lifecycle stubs cover only `BeforeAll`, `AfterAll`, `BeforeEach`, `AfterEach`, `Test`, `Nested`, `DisplayName`, `DynamicTest`/`DynamicNode`/`TestFactory`, basic extension callbacks, and `ParameterizedTest` with `CsvSource`/`MethodSource`/`ValueSource`.
- Compiler options are fixed to `-parameters -Xlint:none --release 21` (`CompilerService.java:154`), so `--enable-preview` APIs (e.g. preview Structured Concurrency on Java 21) are unavailable; code must use standard Java 21 LTS only.
- No JUnit `@TempDir` or `@Timeout` exists; `@Timeout` is unnecessary internally because `NestedTestExecutor` enforces 2500 ms per invocation, but API parity is missing.
- AssertJ is a small custom class with only selected assertions; fluent metadata and comparator semantics are partial (see Report 05 for scanner expectations).
- `TestMethodSupport.executeTestFactoryMethod` and `ParameterizedSourceResolver` are custom and have their own parsing limits.

### 4.4 ArchUnit / Awaitility / JFR
- ArchUnit is a custom subset (`ClassFileImporter`, `JavaClass`, `JavaClasses`, `ArchRule`, `Architectures`, `SlicesRuleDefinition`, `PackageMatcher`); registry notes an inverted positive-rule caveat for `classes().should(condition)`.
- Awaitility is a custom stub (`Awaitility`, `ConditionFactory`) and therefore does not reproduce real Awaitility 4.4.0 polling/default-timeout/global exception-handler semantics.
- `VirtualThreadPinningMonitor` is a real session-scoped JDK JFR facility (`jdk.jfr.Recording`, JFR events) added for pinning diagnostics; this is one of the few real JVM-platform capabilities in the sandbox.

## 5. Quality Scanner & Grading State

- `TestQualityScanner.ts` (~286 lines) is a lexical/string-aware scanner over five rules:
  1. `FLAKY_SLEEP` (regex `Thread.sleep` / `TimeUnit.sleep`)
  2. `NO_ASSERTIONS` (looks for assertion-like identifiers inside annotated test methods)
  3. `OVER_MOCKING` (only mocks of `List/Map/Set/Collection/ArrayList/HashMap/HashSet.class`)
  4. `IGNORED_TEST` (`@Disabled`/`@Ignore`)
  5. `TAUTOLOGY_ASSERTION` (literal self-comparison, standalone not-null)
- It uses `javaTestLexer` for comment/string stripping and balanced delimiter checks, so it is not pure regex, but it has **no compiler AST, no type resolution, no symbol tracking beyond simple literals**, and misses:
  - over-mocking of records/value objects/`Optional`/`Stream`/`java.time.*`
  - mocking the class under test (CUT)
  - assertion roulette / multiple assertions in a single `assertThrows` lambda (`assertThrows` scanning is not AST-typed)
  - assertions inside conditionals/loops, broad exception oracles, sensitive equality (`BigDecimal`/`double`), mock echo, stub-only assertions, soft assertions without `assertAll`, disabled/flaky patterns beyond `sleep`, etc.
- Mutation grading currently rewards killing mutants via any test failure; it does not semantically distinguish explicit assertion kills from accidental crashes (null pointer, uncaught runtime exception) or reward oracle diversity. Report 05's weighted scoring needs a grading contract change, not just a scanner swap.

## 6. Verification & Scaling Debt

- `backend/tests/verify_all_mutation_challenges.js` hardcodes: 8 shard files, 42 total katas, 30 L3 katas, 5 katas per archetype, exact archetype IDs.
- `backend/tests/verify_mutation_golden_gate.js` hardcodes `TOTAL_KATAS = 42`, expects 42 starter + 42 golden real-wire runs, contiguous `curriculumOrder`.
- Every mutant embeds a full `mutatedContent` string (full class copy). 30 new katas x 4–5 mutants = roughly 120–150 full-class copies, increasing JSON size, review noise, and drift risk (mutant must be regenerated whenever source changes).
- `json/mutation_challenges` shards total ~713 KB currently; adding 30 katas at current average will roughly double the catalog.
- `frontend/src/components/practice/PracticeCatalogConstants.ts` hardcodes archetype names/counts/IDs; adding capabilities requires updating UI filters and snapshot tests.
- `ResidentSandboxDaemon` runs a 16-thread pool; `Mockito` is ThreadLocal, but static/source rewriting and JFR/ThreadMXBean checks require careful serialization (JFR recording is session-scoped and per-thread/global interactions need concurrency review).

## 7. Root-Cause Conclusions (As-Is)

1. **The arena currently grades against a simulator, not against real test libraries.** Candidate solutions that use idiomatic JUnit 5/AssertJ/Mockito/Spring skills may fail or behave differently inside the sandbox. Adding more Mockito-shaped katas without closing this fidelity gap would scale a teaching artifact, not production-grade testing skill.
2. **The 384MB / 128MB heap / 2500ms / no-network constraints are hard.** The right expansion path is not "boot Spring / Testcontainers / WireMock" but:
   - in-sandbox JDK 21 deterministic seams (time/random/clock, locks, barriers, JFR, ThreadMXBean),
   - compiler-AST-based test quality/oracle analysis,
   - selective, offline, pre-warmed real-classpath JARs for small libraries (JUnit Platform + AssertJ + Mockito + ArchUnit + Hibernate Validator standalone + Jackson) if memory/latency spikes stay under budget,
   - custom stub enhancement only where the real library cannot fit and the emulation contract is documented and fidelity-tested.
3. **Most valuable current capability is mutation testing; most fragile is Mockito/Spring/ArchUnit emulation.** New katas should diversify capability planes rather than deepen the same emulation.
4. **Catalog/verification/UI hardcoded counts and full-class mutant copies are scaling debt** that will block any 30-kata expansion unless fixed first (or alongside a capability-shard architecture).

## 8. Open Verification Items (before implementation)

- Decide runtime strategy via Report 03/04/06 evidence: `[REAL-CLASSPATH-SPIKE]` vs generic stub enhancement vs keep simulator.
- Re-run a minimal real-JAR memory/latency spike in remote CI (not on this VPS) before committing to `MockMvcTester`, Hibernate Validator, or full JUnit 6.1.3 + AssertJ + Mockito classpath together.
- Reconcile registry claims with code: `MutantTargetResolver` source rewriting, `@InjectMocks` absence, `ArgumentCaptor` generic erasure, `@Disabled` stub presence, ArchUnit rule inversion.
- Confirm whether candidate tests are allowed to use real JUnit 5 APIs only in new capability shards or across the whole catalog (backward compatibility with 42 existing katas and golden solutions).
