# Spec 75: Wave A Stub Parity — Generic Sandbox Library Enhancements (P5)

> **Governing Glossary:** `Evaluation Core v2`, `Test Quality Finding`, `Stillborn Mutant`, `Analysis Unavailable` ([GLOSSARY.md](../../../GLOSSARY.md))  
> **Governing ADR:** [ADR 0007](../../adr/0007-hybrid-runtime-and-evaluation-core-v2.md)  
> **Companion Specs:** [Spec 72](72_EVALUATION_CORE_V2.md), [Spec 66](66_TESTING_MUTATION_ARENA.md), [Spec 78](78_SEMANTIC_V2_CANDIDATE_CONTRACT_AND_WAVE_A_KATAS.md)  
> **Domain Classification:** `Shared-Multi-Tenant` · `Internal` · resident JVM sandbox runner stubs · `<= 350L` new files

---

## 1. Intent & Workload Envelope

Close verified **Wave A stub fidelity gaps** generically so Planes 1–5 can rely on library-agnostic behavior with zero external JARs and zero kata-specific branches:

- shared deterministic time/scheduling package (`MutableClock`, `VirtualScheduler`);
- Awaitility parity hardening (bounded waits, no global handler mutation, no sleep loop);
- Mockito Proxy-stub parity (`STRICT_STUBS`, `doAnswer`, `doNothing` chains, `assertArg`, non-greedy `InOrder.calls(n)`, `@InjectMocks`, generic captor, matcher hygiene);
- AssertJ subset (`AbstractAssert<SELF, ACTUAL>`, `extracting`, `allSatisfy`, `anySatisfy`, pure-Java `SoftAssertions.assertSoftly`);
- JUnit annotations/lifecycle (`@Disabled`, `@RepeatedTest` + `RepetitionInfo`, `@Tag`, `@TempDir` cleanup, cooperative `@Timeout`, `Assumptions` aborted semantics);
- ArchUnit in-memory bytecode classifier (constant-pool/`Code` analysis fed by `CompilerService`'s `byte[]` map, method-body/lambda calls, synthetic/bridge filtering, slice cycles, record immutability).

All additions extend the existing `backend/src/services/sandbox/runner/stubs/` tree and existing Mockito implementation. A second Mockito/Mutation runner is forbidden.

### Operating Envelope

| Dimension | Contract |
| :--- | :--- |
| Runtime | existing JDK 21 sandbox JVM only; **no new JARs, no ByteBuddy, no `-javaagent`, no JVM flag changes** |
| Stub footprint | compile-time sources under `runner/stubs/`; bytecode scan uses `CompilerService`'s in-memory `byte[]` map only |
| Determinism | no background scheduler threads; bounded waits; no global `UncaughtExceptionHandler` mutation |
| Per-test cap | unchanged `2,500 ms`; `@Timeout` is cooperative same-thread and never spawns per-test threads |
| Tenancy / data | `Internal`; fixtures are synthetic Java sources, no PII/persistent storage |
| Persistence | none; compiled stub artifacts only in the runner image/`/app/bin` |

---

## 2. Explicit Non-Goals (Blast-Radius Protection)

The implementation agent is physically forbidden from:

- **Real-classpath bundles / P7:** no JUnit 6, AssertJ, Mockito, Spring, Jackson, Hibernate Validator, ArchUnit JARs; no parent ClassLoader; no spike harness; no `-javaagent`; no ByteBuddy self-attach.
- **Wave B / content:** no Wave B katas, no new kata JSON or shards; #1–#22 content belongs to Spec 78.
- **P3/P8 changes:** no starter-mode/golden-gate logic, no prompt/rubric/UI changes, no evaluation-core scoring contract changes.
- **Compact mutants:** no patch format decoder/cutover; that is Spec 77.
- **Parallel implementations:** no new mock framework, reflection-based Mockito clone, new scheduler framework, or second ArchUnit stack; extend existing stubs.
- **Kata-specific behavior:** no branches keyed by kata ID, challenge ID, class name, or test name. Generic library semantics only.
- **Legacy 42 migration:** all 42 stay `legacy_percentage`; migration to `semantic_v2` is a separate final phase only after all remaining Wave 20 work (Specs 74–79), with its own grilling/ADR/spec.
- **Runtime flags / Docker:** no changes to `sandbox/Dockerfile`, `docker-compose.prod.yml`, heap, GC, PIDs, tmpfs, or network policy.

---

## 3. Pre-Agreed Verification Seams

### Primary Seam

`backend/src/services/sandbox/runner/CompilerService.java` + `backend/src/services/sandbox/JvmExecutionService.ts` executing real Java test sources against the compiled `backend/src/services/sandbox/runner/stubs/` classpath, verified through the real-wire suite `backend/tests/mutation_stub_fidelity.js`. This is the single primary seam for stub parity.

### Real-Wire Dependencies

- real `ResidentSandboxDaemon` / `CompilerService` compilation and isolated classloader execution;
- real compiled stub sources under `runner/stubs/` (no mocks of the stub library);
- real `JvmExecutionService.execute(...)` responses (`passedCount`, `testResults`, counters);
- existing `backend/tests/test_sandbox_runner.js`, `test_parameterized_tests.js`, `test_assertj_fluent_stubs.js` regression suites;
- zero internal mocks at the primary seam.

### Verification Commands (Remote CI Only)

```bash
npm --prefix backend run test:mutation:stubs
npm --prefix backend run build:sandbox
npm --prefix backend run test:practice:scanner
npm --prefix backend run test:practice:mutation-golden
```

`mutation_stub_fidelity.js` is extended with one or more real compilation/execution cases per API group in §4 and remains imported by `test_mutation_runner.js`, so `test:mutation:stubs` is the blocking gate. All commands run in GitHub Actions on a feature branch via `remote-verify`; no local builds/tests/typechecks.

---

## 4. Formal Wire & Messaging Contracts

### 4.1 Shared Deterministic Time & Scheduling Package

New shared stubs with exact FQNs:

- `com.assessment.testing.MutableClock` — implements `java.time.Clock`:
  - constructors/factories for initial instant + zone;
  - `instant()`, `getZone()`, `withZone(ZoneId)`, `advance(Duration)`, `advanceMillis(long)`, `setInstant(Instant)`;
  - rejects negative advances with `IllegalArgumentException`; no system clock fallback; thread-visible state changes are observable by code holding the injected clock.
- `com.assessment.testing.VirtualScheduler`:
  - single-threaded priority queue ordered by `(scheduledNanos, sequence)`; tie-break by FIFO registration order;
  - supports one-shot, fixed-rate and fixed-delay scheduling with `Cancellable`/handle cancellation;
  - `advanceBy(Duration)`, `runUntilIdle()`, `currentTime()`/`now()`;
  - **no background threads**; tasks execute on the calling thread; no `Thread.sleep`;
  - a task scheduled at the current virtual time during `advanceBy` runs deterministically in the same drain; overdue fixed-rate tasks follow documented virtual-time semantics with no drift from wall clock.

### 4.2 Awaitility Hardening (`org.awaitility.core.ConditionFactory`)

Extend the existing stub while keeping current API compatibility:

- caps: effective `atMost` is clamped to `<= 1500 ms`; `during` is clamped to `<= 300 ms`; a larger requested value never exceeds the cap;
- methods: `pollDelay`, `pollInterval`, `atLeast`, `failFast`, `onTimeout`, `untilOrTimeout`, `pollInSameThread`, `doNotCatchUncaughtExceptionsByDefault`, `reset`; aliases `await(...)`/`until(...)` keep existing signatures;
- default/cap semantics documented in source comments and covered by fidelity cases;
- no mutation of global `Thread.setDefaultUncaughtExceptionHandler`; handler state is captured/restored only as local configuration;
- assertion/exception propagation: assertion errors and `Throwable`s not in the ignored-exception set propagate immediately unless `ignoreExceptions()` explicitly requested;
- no `Thread.sleep` loop in the stub implementation and no per-poll busy sleep; polling stays single-threaded on the calling thread with bounded waits and clear timeout exception (`ConditionTimeoutException`).

### 4.3 Mockito Proxy-Stub Parity (`org.mockito.*`)

Extend the existing Proxy-based implementation only (interfaces, no inline instrumentation):

| Capability | Required contract |
| :--- | :--- |
| Strictness | `Strictness.STRICT_STUBS`, `LENIENT`, `WARN`; `Mockito.lenient()`; `MockitoSettings(strictness=...)` on `MockitoExtension` |
| Strict failures | unused strict stubbing throws `UnnecessaryStubbingException`; argument mismatch on a strict stubbed method throws `PotentialStubbingProblem` with expected/actual args |
| Void stubbing chains | `doAnswer(Answer)` / `InvocationOnMock` (`getArgument(s)`, `getArguments`, `callRealMethod` where supported, `getMock`), `doNothing()`, `doThrow(...)`, chained `.doThrow().doNothing()` semantics |
| Argument assertions | `assertArg`, `assertArgMatches`; matcher factories `intThat`, `longThat`, `booleanThat` |
| Ordering | `InOrder` supports non-greedy verification and `calls(n)` counting in declared order |
| Spies | recursive interface spy proxying for nested interface return values; multi-interface spies |
| Injection | `@InjectMocks` constructor injection (resolved constructor selection deterministic), field injection; `@Mock`, `@Spy`, `@Captor`, `@InjectMocks` lifecycle with `MockitoExtension` |
| Captors | generic `@Captor`/`ArgumentCaptor.forClass` preserves generic compile-time type; `capture()` returns typed value; multiple captures readable via `getAllValues()` |
| Matcher hygiene | argument-matcher `ThreadLocal` stack is reset/validated in a `finally` after each stubbing/verification; leaked matcher state cannot cross tests or threads; invalid mixed matcher usage throws `InvalidUseOfMatchersException` |

All existing documented stub methods remain source-compatible. No Mockito class-file instrumentation; services remain Proxy-only.

### 4.4 AssertJ Universal Subset (`org.assertj.core.api.*`)

- `AbstractAssert<SELF extends AbstractAssert<SELF, ACTUAL>, ACTUAL>` base enabling custom domain asserts with fluent `is...`/`satisfies` chaining and self-type return;
- `extracting` (single property/function and multi-argument tuple variants needed by existing/assertion usage), `allSatisfy`, `anySatisfy`, `noneSatisfy`, `as`/`describedAs` descriptions;
- `SoftAssertions.assertSoftly(Consumer<SoftAssertions>)` implemented as a pure-Java collector that accumulates all failures and throws one `AssertionError` listing every failure; **no ByteBuddy**;
- perturbation: existing `Assertions` API stays source-compatible; `assertThat` improvements for collections/throwables/`Optional` do not regress existing cases in `test_assertj_fluent_stubs.js` and `mutation_stub_fidelity.js`.

### 4.5 JUnit Annotations & Lifecycle (`org.junit.jupiter.api.*`)

- compiled `@Disabled` (method/class), `@RepeatedTest` + `RepetitionInfo` with deterministic repetition totals, `@Tag` (retained in metadata; browser filtering out of scope), `@TempDir` on `/tmp` tmpfs with **ALWAYS cleanup** even when tests fail/abort and closure-audit support, `@Timeout` API parity with cooperative same-thread semantics (no per-test thread spawn; cooperative deadline honored by the runner loop);
- `Assumptions.assumeTrue/assumeFalse/assumingThat` throw an aborted `TestAbortedException`; runner reports `ABORTED` and `abortedCount` increments; an aborted test **never kills a mutant** (Spec 72 invariant);
- lifecycle annotations (`@BeforeEach`, `@AfterEach`, `@BeforeAll`, `@AfterAll`, `@Nested`, parameterized tests) continue to compose with the new annotations;
- results remain `PASSED | FAILED | ERROR | ABORTED` with accurate `executedTestCount`/`skippedCount`/`abortedCount`.

### 4.6 ArchUnit Bytecode Classifier (`com.tngtech.archunit.*`)

Extend the existing stub API (no external JAR) backed by the `CompilerService` compiled-class map:

- integration point: `CompilerService.runCompilationAndTests` already owns `byteCodes = memoryFileManager.getAllByteCodes()` and currently calls `ClassFileImporter.clear()` then `ClassFileImporter.registerClass(cls, effectiveSources.get(cName))` for every compiled class. The bytecode classifier MUST be fed from that same `byteCodes` map (`byte[]` per class) through a byte[]-based registration path on `ClassFileImporter`, while keeping the existing `registerClass(Class<?>, String)` API source-compatible and preserving the thread-scoped `InheritableThreadLocal` registry isolation (`KATA-TEST-31`: concurrent mutant evaluations never observe each other's imported classes; virtual threads inherit the registry);
- class-file constant-pool/`Code` analyzer reads compiled `byte[]` classes, not test source text;
- detects method-body and lambda synthetic-method calls and forbidden dependencies, field injection, annotation presence on classes/methods/fields, record component immutability, package/slice dependencies;
- filters synthetic/bridge/accessor methods and compiler-generated classes as documented; cycle detection supports slice-cycle rules;
- rule evaluation failures are deterministic `AssertionError`s with offending class/method evidence;
- malformed/unreadable class bytes fail closed with an explicit analysis error, never a silent pass;
- existing ArchUnit stubs (`ClassFileImporter`, `ArchRuleDefinition`, `SlicesRuleDefinition`, `Architectures`, `ArchTest`, `AnalyzeClasses`) remain API-compatible.

---

## 5. Storage & Zero-Downtime Migration Contract

### Rollout Strategy

`Expand -> Migrate -> Contract` for stubs with no stored schema.

1. **Expand:** add new stub classes/annotations and additive methods while keeping existing APIs intact; compile with the sandbox build.
2. **Migrate:** extend `mutation_stub_fidelity.js` and related stub tests; update any runner stub registration lists; confirm existing 42 katas' golden gate results are unchanged (same scores/stillborn; no legacy regressions).
3. **Contract:** no removal of existing stub APIs in this spec; deprecated behavior may be documented but remains until a separate cleanup spec.

### Schema and Storage Diff

- **SQL DDL / persisted evaluation:** none.
- **Catalog JSON:** none.
- **Runner sources:** new/modified Java sources under `backend/src/services/sandbox/runner/stubs/`; new package directory `stubs/com/assessment/testing/`. New source files `<= 350` lines; files over 400 lines are decomposed before adding logic.
- **Compiled classpath:** `npm --prefix backend run build:sandbox` compiles stubs into `/app/bin`; no dependency manifests/JAR downloads added.

### Lock Safety and Compatibility

- No data migration, no lock impact.
- Old stubs behavior is preserved except where this spec defines corrected documented semantics (e.g. matcher cleanup, cap values); any intentional behavior change must be documented in the functional registry append.
- Rollback is a source revert; no persisted state depends on stub internals.
- No production JVM flags or Docker envelope changes.

---

## 6. Hoare-Logic Behavioral Contracts ({P} C {Q})

### 6.1 MutableClock & VirtualScheduler

**{P}** A test constructs a `MutableClock`/`VirtualScheduler` and injects it; no background threads exist.

**C** Advance virtual time or schedule tasks; execute due tasks in `(scheduledNanos, sequence)` order on the calling thread; run until idle or until the requested advance completes.

**{Q}** Virtual time advances exactly by requested duration; every executed task observes the scheduled virtual time; cancellation prevents execution; no wall-clock sleeps or threads are created; repeated identical schedules produce identical execution order.

**Orthogonal invariants:** No shared static scheduler state leaks across tests; negative advances rejected; a task throwing propagates per documented scheduling semantics without corrupting queue ordering.

### 6.2 Awaitility Hardening

**{P}** A condition is awaited through the stub `ConditionFactory` with any supported configuration.

**C** Clamp `atMost`/`during` to caps; poll on the calling thread; apply ignored exceptions; propagate assertion errors by default; restore local handler state.

**{Q}** Effective timeout never exceeds `1500 ms` and effective `during` never exceeds `300 ms`; global uncaught-exception handler is unchanged after the call; assertion failure propagates immediately unless explicitly ignored; timeout throws `ConditionTimeoutException`; no `Thread.sleep` loop remains.

**Orthogonal invariants:** Parallel tests do not share mutable polling configuration; existing Awaitility katas retain their pass behavior within caps.

### 6.3 Mockito Strictness, Stubbing & Matcher Hygiene

**{P}** A test creates Proxy mocks/spies via the existing stub and optional `MockitoExtension`; interface types only.

**C** Register stubbings and invocations with strictness tracking; execute stubbing answers/void chains; validate matcher stack in `finally`; finalize unused-stubbing checks at test end.

**{Q}** `UnnecessaryStubbingException`/`PotentialStubbingProblem` fire under `STRICT_STUBS` when documented; `doAnswer`/`doNothing` chains execute in order; `InOrder.calls(n)` counts non-greedily; constructor/field injection supplies declared mocks; generic captor returns typed values; a failed test leaves no matcher residue for the next test/thread.

**Orthogonal invariants:** Strictness is per-mock/session and does not bleed globally; `LENIENT` suppresses strict failures; spies over multiple interfaces preserve existing behavior; no ByteBuddy or class instrumentation occurs.

### 6.4 AssertJ Soft Assertions & JUnit Aborted/Timeout/TempDir

**{P}** Test sources compile against stubs; `@TempDir` points to `/tmp` tmpfs; runner executes tests on the calling/worker test thread.

**C** Run soft assertions collecting failures; run lifecycle hooks and repeated tests; create temp directories; throw aborted exception for assumptions; enforce cooperative timeout deadline without spawning per-test threads; clean up temp directories in `finally`.

**{Q}** `SoftAssertions` reports all accumulated failures once; custom `AbstractAssert` chains return self-type; `Assumptions` yields `ABORTED` counted in `abortedCount` and never a kill; disabled tests increment `skippedCount` without executing; `@TempDir` content is deleted on pass, fail, abort, and timeout; cooperative timeout surfaces as the runner's timeout outcome without leaving test threads.

**Orthogonal invariants:** Cleanup runs even on failure; aborted/skipped counts never inflate kills; repeated-test invocation counts are deterministic; no extra threads remain after a test.

### 6.5 ArchUnit Bytecode Classifier

**{P}** `CompilerService` has compiled production/test class bytes; classes are available through the stub class map.

**C** Parse class-file structures and `Code` attributes; resolve method/lambda/field/annotation dependencies; filter synthetic/bridge members; evaluate requested architecture rule including slice cycles; throw `AssertionError` on violation.

**{Q}** A rule violation present only inside a method/lambda body is detected from bytecode; synthetic/bridge noise does not trigger false positives on golden classes; slice-cycle rules report the cycle; malformed bytes produce an explicit failure; golden reference solutions for existing ArchUnit katas stay green.

**Orthogonal invariants:** Scanner reads compiled bytes, never source strings; result is deterministic for identical bytecode; no external ArchUnit JAR is loaded.
