---
report_title: "Инженерия границ в тестировании взаимодействий и Mockito 5: архитектура, семантика и эталонные ката для Testing & Mutation Arena"
source_file: "docs/roadmap/wave_20_testing_arena_research_intake/reports_prose/06__-_-_-_-_-_-Mockito-5-_-_.prose.md"
code_index: "docs/roadmap/wave_20_testing_arena_research_intake/reports_prose/06__-_-_-_-_-_-Mockito-5-_-_.code-index.md"
line_count: 296
exported_at: "2026-12-19T12:58:04.675Z"
core_thesis: >
  Interaction-testing skill is defined by where the boundary is drawn between verifying external
  side effects (commands) and coupling to internal implementation (queries), not by API breadth.
  The arena should evolve in two phases: universal Proxy-stub enhancements [GENERIC-STUB-ENHANCEMENT]
  first, then a real offline Mockito 5.25.0 + ByteBuddy 1.18.17 classpath [REAL-CLASSPATH-SPIKE]
  only under a static -javaagent, with no kata-specific patches in MutantTargetResolver.
---

# Digest 06 — Mockito 5 interaction-testing engineering

## 1. Core thesis and scope

- Central claim (L2): professional interaction testing is about the **command/query boundary**, not about how much of the Mockito API a candidate knows.
- Recommended path is a **two-phase sandbox evolution**, explicitly forbidding kata-specific workarounds such as the current `RiskValuationEngine` exception in `MutantTargetResolver` (L3, L136).
- Phase 1 `[GENERIC-STUB-ENHANCEMENT]`: extend the existing Proxy stubs with `Strictness.STRICT_STUBS`, `doAnswer`/`doNothing`, `assertArg`, non-greedy `InOrder` (`calls(n)`), multi-interface spy proxying, strict `ThreadLocal` matcher-stack hygiene, and an AST grader on the already-loaded `jdk.compiler` (`JavacTask` / `Trees` / `TreePathScanner`).
- Phase 2 `[REAL-CLASSPATH-SPIKE]`: real offline JARs (Mockito 5.25.0 + ByteBuddy 1.18.17 + Objenesis 3.6; **5.76 MB, 3,789 classes** per Maven manifests, Oct 2026) fit in 384 MB **only** with a static `-javaagent:mockito-core-5.25.0.jar` and `Mockito.framework().clearInlineMocks()` after each isolated `ClassLoader`.
- Every technique/API/blueprint in the report carries exactly one of four tags (L4): `[IN-SANDBOX-NOW]`, `[GENERIC-STUB-ENHANCEMENT]`, `[REAL-CLASSPATH-SPIKE]`, `[OUT-OF-SCOPE-INFRA]`.

## 2. Empirical and numeric facts (as stated)

| Fact | Value | Source / line |
| --- | --- | --- |
| FSE 2025 corpus | 4,652 tests, 11 large Java projects | Zhu et al., Jul 2025, arXiv 2503.19284 (L2, L13) |
| Mock assertions present | 41% of tests containing test doubles | L13 |
| Calls verified by `verify()` | mean **9%** of calls on doubles (range 5%–21%) | L2, L13 |
| Unique mutant detection | **50%** of mutants killed by mock assertions were missed by classic state/output asserts | L2, L13 |
| Assert overlap | 32% between mutants killed by classic asserts and mock assertions | L13 |
| Manual triage | 258 uniquely killed mutants: **95%** on side-effecting methods; in the overall check structure external resources 32.9%, state mutators 27.2%, callbacks 12.3%; 89% were conditional calls (59.6%) or consumers of computed data (33.8%) | L13 |
| Aggressive mocking cost | **31%** false alarms (Shamshiri et al., cited in the FSE study) | L13 |
| Mock evolution | 4,419 test modules (Spadini et al., MSR 2017 / EMSE 2019); 17% of mocks added later, 13% later removed (MockSniffer, ASE 2020) | L13 |
| Accessor checks | **27.6%** of accessor verifications legitimately guard branching or caching | L174 |
| MockBench | 165 tasks, 660 analysed failures; **66.67%–81.54%** of AI-agent mock artifacts fail on mock assertions or omit them | Ning et al., 5 Nov 2026, arXiv 2610.14629 (L2, L16, L34) |
| JAR footprint | Mockito 5.25.0 + ByteBuddy 1.18.17 + Objenesis 3.6 = **5.76 MB / 3,789 classes** | L3, L132 |
| Retransformation load | 6 `ClassLoader`s per submission (1 base + 5 mutants); 4 mocked types → **24** `retransformClasses()` safepoint calls per submission; 2,400 class definitions per 100 submissions | L136 |
| Agent fork cost | `ByteBuddyAgent.install()` child `Attacher` ≈ **+75 MB RSS** → ~**374 MB** peak against a 384 MB cap; one reproduced failure took **462 ms** of the 2,500 ms budget (ByteBuddy #1118) | L3, L136 |
| Memory model inputs | 50 MB HotSpot/threads + 30 MB JIT CodeCache + 45 MB base Metaspace (JDK/javac) + 46 MB ByteBuddy/retransformation buffer, 128 MB active heap | L132 |

> **Epistemic caveat stated by the report (L132):** no independent public benchmark of Mockito 5.25.0 + ByteBuddy 1.18.17 in multi-classloader 384 MB containers exists. All memory figures are an **analytical HotSpot budget model** built from exact JAR/class counts plus conservative Non-Heap assumptions, not measurements.

## 3. Mockito 5.x / ByteBuddy / JDK facts

| Version | Date | Facts and identifiers (as reported) |
| --- | --- | --- |
| 5.0.0 | Jan 2023 | `InlineByteBuddyMockMaker` becomes default; Java 11 baseline; `ArgumentCaptor` type checking (L46, L63) |
| 5.3.0 | 2023 | `ArgumentMatchers.assertArg(Consumer)` (PR #2949); `@Mock(withoutAnnotations = true)` (L50) |
| 5.11.0 | 2024 | Reified `ArgumentCaptor.captor(U... reified)` documented (L51) |
| 5.14.0 | Autumn 2024 | `mockito-core` runnable as `-javaagent` (`Premain-Class`); self-attach warning on JDK 21+ (PR #3437); suppression via `-XX:+EnableDynamicAgentLoading` fixed Dec 2024 (#3512) (L52) |
| 5.15.0 | 2025 | Better diagnostics for mocking `sealed` classes/interfaces (commit `7c277ac`, #3086) (L53) |
| 5.21.0 | 9 Dec 2025 | JDK 25 compatibility (ByteBuddy 1.17.7); varargs-reified `mockStatic(T... reified)` (L54) |
| 5.22.0 | 27 Feb 2026 | `Mockito.mockSingleton()` (`MockedSingleton` on `ScopedMock` + thread-local `WeakHashMap`); forbids mocking private/package-private `static` methods of `java.*` in `InlineBytecodeGenerator` (L55) |
| 5.23.0 | 11–12 Mar 2026 | `mockito-android` → `dexmaker-mockito-inline` (API 28+, #3792); `@Nullable` on `Mockito.when` param (#3503); `StackOverflowError` with `AbstractList` after `mockSingleton` (#3790) (L56) |
| 5.24.0 | 23–24 Sep 2026 | `Mockito.spyStatic` (PR #3794, TOC says 5.23.0); global `<clinit>` suppression `-Dmockito.suppress.clinit` (#3801, #3815, agent-only); `mockMaker` option on `@Spy` (#3835); preserves `MethodParameters` after `clearInlineMocks` (#3847); singleton deregistration fix (#3829); `InvocationContainerImpl` data race (#3819); reflective field printing without `toString()` (#3844) (L57) |
| 5.25.0 | 26–28 Nov 2026 | `@DoNotMock` annotation `toString()` (#3592); `VarargMatcher` removed (#2835); `UnfinishedStubbingException` fix for `RETURNS_DEEP_STUBS` + `do*` (#1636); `ProxyMockMaker` rejection paths (#3880); deps `byte-buddy`/`byte-buddy-agent` 1.18.17, `objenesis` 3.6 (L58) |

**Three `MockMaker` engines (L122):**
- `ProxyMockMaker` (`mockito-proxy`, `java.lang.reflect.Proxy`) — interfaces only, no ByteBuddy, no agent.
- `SubclassByteBuddyMockMaker` (`mockito-subclass`, ByteBuddy subclass + Objenesis).
- `InlineByteBuddyMockMaker` — default since 5.0, in-place retransformation via `java.lang.instrument.Instrumentation`.

**Type limits (L126):**
- `record` is implicitly `final`: unavailable to Proxy and Subclass makers; technically mockable inline (rare annotated-parameter bugs, #3107) but architecturally a value type and should never be mocked.
- `sealed` classes/interfaces: impossible in **every** `MockMaker` — `java.lang.reflect.Proxy` throws `IllegalArgumentException: ... is a sealed interface`; inline still generates a subclass and violates `PermittedSubclasses` (#2315, #2975, #3086). Correct answer: pass real permitted subtypes.
- `InlineBytecodeGenerator` excludes `Class`, `String`, and all primitive wrappers (`Boolean`, `Byte`, `Short`, `Character`, `Integer`, `Long`, `Float`, `Double`) via `EXCLUDES`; injects `MockMethodDispatcher` (packed as `MockMethodDispatcher.raw`, #1198) into the bootstrap classloader.
- `mockSingleton()`, `spyStatic()`, `-Dmockito.suppress.clinit` all depend on the agent infrastructure; `mockito.suppress.clinit` works **only** when the JVM starts with `-javaagent`.

**JDK integrity trajectory (L129):**
- **JEP 451** (JDK 21, updated 23 Jul 2026): warning on dynamic agent loading; `-javaagent` fully supported.
- **JEP Draft JDK-8388877** (created 23 Jul 2026, updated 29 Oct 2026, `Submitted`, target `JDK NN`): turns the warning into a hard `com.sun.tools.attach.AgentLoadException: ... Dynamic agent loading is not enabled`.
- **JEP 500** (JDK 26, updated 21 Jan 2026): deep reflective mutation of `final` fields (`Field.set`, incl. spy `FieldCopier`) moves to `--illegal-final-field-mutation=warn`, then `deny` (`IllegalAccessException`). `--add-opens` is insufficient; needs `--enable-final-field-mutation=<module|ALL-UNNAMED>`; `sun.reflect.ReflectionFactory` is restricted to `java.io.Serializable` classes. Harmless on JDK 21, but prices the future runtime upgrade.

## 4. Feasibility classification matrix (L141–L152)

| Capability | Tag | Effort / risk on 384 MB / 2,500 ms |
| --- | --- | --- |
| Basic `mock(Interface)`, `when/thenReturn/thenThrow`, `verify`, `times`, `never`, `atLeastOnce`, `atMost`, `verifyNoInteractions`, basic `InOrder`, `ArgumentCaptor` for immutable args | `[IN-SANDBOX-NOW]` | Zero work; ~2 MB Metaspace by the model; no retransforms, no forks |
| `Strictness` (`STRICT_STUBS`, `LENIENT`, `WARN`), `UnnecessaryStubbingException`, `PotentialStubbingProblem`, `Mockito.lenient()`, `@MockitoSettings` | `[GENERIC-STUB-ENHANCEMENT]` | Small (2–3 eng-days): `used` flag on stubbing rules + argument-mismatch check + runner finalization hook; zero OOM/PID risk |
| `doAnswer(Answer<T>)`, `InvocationOnMock`, `doNothing()`, `doNothing().doThrow()` chains on void methods | `[GENERIC-STUB-ENHANCEMENT]` | Small (1–2 days): `Answer` handler queue in the stub `InvocationHandler`; enables mutable-buffer and sync-callback katas without ByteBuddy |
| `assertArg(Consumer)`, `argThat`, `intThat`/`longThat`/`booleanThat`, `ArgumentCaptor.captor()`, strict matcher `ThreadLocal` stack + reset in `finally` | `[GENERIC-STUB-ENHANCEMENT]` | Small (2 days): exact match to Mockito 5 stack semantics; protects the resident worker from cross-test contamination |
| Non-greedy `InOrder` (`calls(n)`), `ignoreStubs(...)`, precise `inOrder.verifyNoMoreInteractions()` cursor semantics | `[GENERIC-STUB-ENHANCEMENT]` | Small (1–2 days): global call sequence number + verification cursor in the stub `InOrderImpl` |
| Multi-interface `spy`, `AdditionalAnswers.delegatesTo`, constructor injection `@InjectMocks`, universal FQN-based `MutantTargetResolver` (removing the `RiskValuationEngine` hack) | `[GENERIC-STUB-ENHANCEMENT]` | Medium (2–3 days): recursive interface collection for `Proxy.newProxyInstance`; removes all kata-specific runner crutches |
| AST quality grader on `jdk.compiler` (`JavacTask`, `Trees`, `TreePathScanner`) + runtime `MockingDetails` telemetry + Refactor-Resilience Probe | `[GENERIC-STUB-ENHANCEMENT]` | Medium (3–5 days): reuses the already-loaded `jdk.compiler`, no external JARs, no process fork |
| Real offline JARs + `mockito-proxy` (`ProxyMockMaker`, no ByteBuddy agent) | `[REAL-CLASSPATH-SPIKE]` | Small (2–3 days): 100% authentic Mockito 5 semantics without `-javaagent`/retransforms; interfaces only (no final/classes/static/constructors) |
| Real offline JARs + ByteBuddy `InlineByteBuddyMockMaker` (classes/final, `mockStatic`, `spyStatic`, `mockSingleton`, `mockConstruction`, self-call-intercepting `@Spy`) | `[REAL-CLASSPATH-SPIKE]` | High (1–2 weeks incl. mandatory 1,000-submission soak). Requires `-javaagent:mockito-core-5.25.0.jar`, `-XX:MaxMetaspaceSize=128m`, `-Xmx160m`, `clearInlineMocks()` + `ThreadLocal` reset + `contextClassLoader` restore per `ClassLoader`, worker recycle on Metaspace threshold |
| Real DBs/brokers, Testcontainers, network calls, tests > 2,500 ms | `[OUT-OF-SCOPE-INFRA]` | Direct violation of container invariants (no Docker, no network, 384 MB / 2,500 ms) |

## 5. The six reference code pairs (L68–L99)

| Pair | Strong vs hidden anti-pattern | Tag |
| --- | --- | --- |
| 1 | Verify commands with exact args vs verifying pure queries and using "deaf" `any()` matchers | `[IN-SANDBOX-NOW]` |
| 2 | `STRICT_STUBS` argument-mismatch diagnostics vs blanket `LENIENT` hiding dead stubs | `[GENERIC-STUB-ENHANCEMENT]` |
| 3 | `doAnswer` snapshot of a mutable buffer vs `ArgumentCaptor` after mutation | `[GENERIC-STUB-ENHANCEMENT]` |
| 4 | Non-greedy `InOrder` `calls(n)` vs greedy `times(n)` and the `inOrder.verifyNoMoreInteractions()` blind spot | `[GENERIC-STUB-ENHANCEMENT]` |
| 5 | Safe `@Spy` (`doReturn`/`doNothing`) on a concrete class vs `when(spy)` and the shallow-copy trap | `[REAL-CLASSPATH-SPIKE]` (interface delegation without self-call interception is `[GENERIC-STUB-ENHANCEMENT]`, L91) |
| 6 | Mockito 5.3+ `assertArg` with soft aggregation vs asserts inside `argThat` and mixed matchers | `[GENERIC-STUB-ENHANCEMENT]` |

## 6. The five L3 blueprints

The catalog already has 7 Mockito katas (basic `InOrder`, basic `ArgumentCaptor`, basic `@Spy` `doReturn` vs `when`, cascading retry, `mockStatic` for `UUID`/`Instant`). These 5 are orthogonal to that block (L179).

### Kata 1 — `IdempotentLedgerDispatcher` (absence-of-call invariants, idempotency, command vs query) `[IN-SANDBOX-NOW]`
- **Production seam (L184):** coordinates four interface ports — `IdempotencyStore` (`boolean claim(String)`, `void markFailed(String)`), `ComplianceGate` (`ComplianceDecision evaluate(PayoutRequest)`), `PaymentGateway` (`String executeTransfer(String accountId, long amountCents, String idempotencyKey)`), `AuditSink` (`void recordEvent(String type, String key, String reason)`). `PayoutRequest` is a `record`. Rules: duplicate → `DUPLICATE` with no gate/gateway/audit call; `BLOCKED(reason)` → audit `COMPLIANCE_BLOCKED` with exact reason, `markFailed(key)`, no gateway; `GatewayException` → `markFailed(key)`, audit `GATEWAY_ERROR`, rethrow; success → exactly one transfer with exact args and `DISPATCHED`.
- **Candidate strategy (L185):** real `PayoutRequest`; mock 4 interface ports; verify only commands and absence invariants — `verifyNoInteractions(gateway, compliance)` on duplicate, `verify(gateway, never()).executeTransfer(...)` on block, `times(1)` with exact args on success, `verify(store).markFailed(key)` on failure; no gratuitous `verify()` on read-only calls.
- **Mutants (L186–L194):** M1 Double-Charge on Duplicate (early `return DUPLICATE` removed); M2 Missing Audit on Block; M3 Stuck Idempotency Key (compensating `markFailed` removed); M4 Amount/Argument Corruption (`amountCents - 1`, swapped `accountId`/`key`); M5 Silent Gate Bypass (missing exact `reason`/skipped compliance).
- **Automated checks (L196):** AST forbids mocking `PayoutRequest` (`ElementKind.RECORD`) and warns on wildcard `any()` on `executeTransfer`; Refactor-Resilience Probe adds an internal `store.isExpired(key)` call that must not break the test — penalizing blanket `verifyNoMoreInteractions(store)`; rubric grades failure-branch isolation and absence of duplicated setup.
- **Runtime risk:** baseline only; gains unused-stub diagnostics once `STRICT_STUBS` lands. No new memory/PID pressure.

### Kata 2 — `MutableBatchExporter` (mutable-buffer snapshot via `doAnswer` vs `ArgumentCaptor` aliasing) `[GENERIC-STUB-ENHANCEMENT]`
- **Production seam (L202):** exporter takes `List<MetricEntry>`, reuses a **single `ArrayList<MetricEntry> buffer`** of capacity `batchSize`; fills it, passes it to `BatchTransport.send(List<MetricEntry>)`, then **immediately calls `buffer.clear()`** before the next chunk; flushes a non-empty tail and clears again.
- **Candidate strategy (L203):** recognize post-call mutation (#967), reject after-the-fact `ArgumentCaptor`, register `doAnswer(inv -> { chunks.add(List.copyOf(inv.getArgument(0))); return null; }).when(transport).send(anyList())`, and assert exact chunk composition, record order, and absence of empty sends.
- **Mutants (L204–L212):** M1 Clear Before Send (captor sees empty lists; `times(2).send(anyList())` still passes); M2 Missing Clear/Duplication (duplicates leak into chunk 2); M3 Dropped Tail Flush (inputs that are multiples of `batchSize` never reach it); M4 Spurious Empty Flush (extra `send(emptyList)`); M5 Off-by-One Batch Size (`==` → `>`).
- **Automated checks (L214):** AST warns on `ArgumentCaptor<List<...>>` without element inspection; forbids mocking `List`/`MetricEntry`; rubric checks immutable copying (`List.copyOf` / `new ArrayList<>`) inside `doAnswer`.
- **Runtime risk:** requires universal `doAnswer`, `Answer<T>`, `InvocationOnMock` in the Proxy stub; zero OOM/PID risk.

### Kata 3 — `WebhookCallbackOrchestrator` (synchronous callbacks and sequential void stubs) `[GENERIC-STUB-ENHANCEMENT]`
- **Production seam (L220):** submits orders to `ClearingClient` (`void submit(TransferOrder order, SettlementCallback callback)`); `SettlementCallback` has `void onSettled(String txId)` and `void onDeclined(String code, boolean retryable)`. `onSettled` → `LedgerPort.confirm(orderId, txId)` plus non-critical `TelemetryPort.increment("settled")` whose exceptions **must** be swallowed; `onDeclined(code, false)` → `LedgerPort.refund(orderId, code)`; `onDeclined(code, true)` → `DeadLetterPort.enqueue(orderId, code)` with no refund; batch processing must survive.
- **Candidate strategy (L221):** `doAnswer` on `ClearingClient.submit` extracts `inv.getArgument(1)` and synchronously fires `onSettled`/`onDeclined` without threads; `doNothing().doThrow(new RuntimeException("metrics down")).doNothing().when(telemetry).increment(anyString())`; assert all 3 orders confirmed.
- **Mutants (L222–L230):** M1 Inverted Retryable Branch; M2 Telemetry Failure Aborts Batch (try/catch removed); M3 Confirm After Telemetry (confirm lost on metrics failure); M4 Swapped `txId`/`code`; M5 Double Action on Declined (missing `else`).
- **Automated checks (L232):** AST requires `doAnswer` on `ClearingClient` (no direct callback creation bypassing `submit`); forbids mocking `TransferOrder` and any threads/`Thread.sleep`.
- **Runtime risk:** requires `doAnswer`, `doNothing().doThrow()` chains and `STRICT_STUBS`; no additional memory cost beyond the generic stub work.

### Kata 4 — `StrictRoutingPolicyEvaluator` (`STRICT_STUBS` discipline, matcher hygiene, `assertArg`) `[GENERIC-STUB-ENHANCEMENT]`
- **Production seam (L238):** `RoutingRequest(String tenantId, String region, int priorityScore, long amountCents)`; normalizes `region` (`trim().toUpperCase(Locale.ROOT)`); `RiskTier.HIGH` when `amountCents >= 100_000L` or `priorityScore >= 80`, else `STANDARD`; calls `PolicyRepository.findRule(String tenantId, String normalizedRegion, RiskTier tier)`; on a rule, calls `DownstreamRouter.dispatch(String targetCluster, RouteEnvelope envelope)`. `RouteEnvelope` deliberately **does not override `equals()`** and carries an internal `traceTag` beside contract fields `tenantId`, `slaMs`, `encrypted`, `effectiveTier`.
- **Candidate strategy (L239):** work in `STRICT_STUBS`; stub `findRule` with exact normalized args (never `any()`) so normalization/threshold mutants fail with `PotentialStubbingProblem`; verify `dispatch(eq("eu-secure-1"), assertArg(env -> assertThat(env).satisfies(...)))` while keeping the matcher stack consistent.
- **Mutants (L240–L248):** M1 Boundary `>=` → `>` at `100_000L`; M2 Missing Region Normalization; M3 Encryption Flag Cleared; M4 Wrong Cluster Routing (`fallbackCluster` vs `primaryCluster`); M5 Silent Dispatch on Missing Policy (`Optional.empty()` routed to a default cluster instead of `PolicyNotFoundException`).
- **Automated checks (L250):** AST penalty for `@MockitoSettings(strictness = LENIENT)`; forbids `assertThat` inside `argThat`; checks `java:S6073` matcher consistency; warns on `any()` in `findRule` stubs.
- **Runtime risk:** depends on `assertArg` semantics (Mockito 5.3+), `eq` stack hygiene, and strict-stub finalization; all generic-stub work, no agent.

### Kata 5 — `LegacyCheckoutFacade` (Java 21 `sealed` + `record` limits, `MockedConstruction` lifecycle) `[REAL-CLASSPATH-SPIKE]`
- **Production seam (L256):** immutable legacy facade consumes `sealed interface PaymentDecision permits Approved, Declined, ManualReview` (`Approved(String authCode, long chargedCents)` and `Declined(String reason)` are records), does a pattern-matching `switch`, builds `record CheckoutReceipt(String orderId, String status, long chargedCents)`, and in `Approved`/`ManualReview` branches directly does `new LegacyComplianceClient("https://audit.internal", 3000)` (real implementation throws `IOException` offline on `pushRecord(...)`); the `Declined` branch **never instantiates** it.
- **Candidate strategy (L257):** never mock `PaymentDecision` or `CheckoutReceipt` — use real permitted subtypes; intercept `new LegacyComplianceClient(...)` inside `try (MockedConstruction<LegacyComplianceClient> mc = mockConstruction(LegacyComplianceClient.class, (mock, ctx) -> { ... }))`, asserting `ctx.arguments()`, `mc.constructed()` count (exactly 1 for `Approved`/`ManualReview`, 0 for `Declined`) and `pushRecord(...)` args.
- **Mutants (L258–L266):** M1 Constructed on Declined (construction hoisted above the switch); M2 Wrong Constructor Endpoint/Timeout; M3 Missing `pushRecord` on `ManualReview`; M4 Zeroed Amount on `Approved`; M5 Duplicate Client Construction.
- **Automated checks (L268):** AST rule forcing try-with-resources for `MockedConstruction` (`MustBeClosedChecker` analog); forbids `mock(PaymentDecision.class)` / `mock(CheckoutReceipt.class)`; runner must force `clearInlineMocks()`.
- **Runtime risk (L255):** the only blueprint deliberately gated on phase 2 — needs real Mockito 5.25.0 + inline ByteBuddy with static `-javaagent`, Metaspace ceiling, retransformation storm control and soak testing.

## 7. Failure catalog — "looks right, but passes/fails wrongly" (L103–L117)

| Scenario | Mechanism | Correct defense | Tag |
| --- | --- | --- | --- |
| Capturing a mutable collection/entity | `CapturingMatcher` stores a reference, no copy (#967) | Snapshot at invocation time via `doAnswer` + `List.copyOf` | `[GENERIC-STUB-ENHANCEMENT]` |
| `verifyNoMoreInteractions()` masking unrelated failures | Checks every unverified call; in `@AfterEach` it shadows the original failure | Explicit `never()` / `verifyNoInteractions()` on target command ports; never in `@AfterEach` | `[IN-SANDBOX-NOW]` |
| `inOrder.verifyNoMoreInteractions()` blind spot | Only checks calls after the last verified step | Verify from the first critical step or combine with `never()` | `[IN-SANDBOX-NOW]` |
| `when(spy.foo())` | Argument evaluates before `when()`, running the real method/side effect | `doReturn`/`doThrow` on spies (and `doNothing()` for voids after the enhancement) | `[IN-SANDBOX-NOW]` / `[GENERIC-STUB-ENHANCEMENT]` |
| Shallow `spy(real)` vs `delegatesTo` | `spy()` clones fields via `FieldCopier`; `delegatesTo` forwards with `this == real`, so self-calls bypass the proxy | Partial-class mocking with self-call interception requires ByteBuddy and working strictly through the spy reference | `[REAL-CLASSPATH-SPIKE]` |
| Matcher `ThreadLocal` corruption | `ArgumentMatcherStorageImpl` accumulates; validation fires on the *next* Mockito call | All-or-nothing matcher rule + reset in the runner's `finally` | `[GENERIC-STUB-ENHANCEMENT]` |
| `argThat` autoboxing on primitives | `argThat` returns `null`, unboxed into `int`/`long`/`boolean` | Use `intThat`/`longThat`/`booleanThat` | `[GENERIC-STUB-ENHANCEMENT]` |
| Stubbing/verifying `equals`, `hashCode`, `toString` | `equals`/`hashCode` reserved by Mockito internals (`MissingMethodInvocationException`); `toString` cannot be verified because IDEs/loggers call it arbitrarily | Use real value objects; never mock `Object` methods | `[IN-SANDBOX-NOW]` |
| `mockStatic(UUID.class)` breaking `UUID.toString()` on JDK 25+ | JDK 25 `UUID.toString()` calls internal statics that the full static mock intercepts (#3778) | `mockStatic(UUID.class, CALLS_REAL_METHODS)` or `spyStatic(UUID.class)` (5.24+) | `[REAL-CLASSPATH-SPIKE]` |
| Unclosed `MockedStatic` / `MockedConstruction` | `ScopedMock` is thread-bound (`DetachedThreadLocal`) until `close()` | Always try-with-resources + `closeOnDemand()` in the runner | `[REAL-CLASSPATH-SPIKE]` |
| `mock(..., withSettings().strictness(STRICT_STUBS))` without a session | No `DefaultStubbingLookupListener`, no `finishMocking()` | `@ExtendWith(MockitoExtension.class)` or explicit `MockitoSession` | `[GENERIC-STUB-ENHANCEMENT]` |
| `doReturn` on a regular `@Mock` | `doReturn(Object)` bypasses `OngoingStubbing<T>` type checking; fails at runtime with `WrongTypeOfReturnValue` | Prefer `when().thenReturn()` on `@Mock` | `[IN-SANDBOX-NOW]` |
| `assertArg` on repeated calls | Runs the consumer as a matcher and throws on the first mismatch | Capture the list with `ArgumentCaptor.getAllValues()` when 2+ calls | `[IN-SANDBOX-NOW]` |

## 8. Critical stance: where Mockito's model ends

- **Strict stubs are session-bound, not mock-bound (L61).** `MockitoExtension` defaults to `STRICT_STUBS`; it throws `UnnecessaryStubbingException` for unused stubs, throws `PotentialStubbingProblem` immediately on a mismatched argument set instead of silently returning `null`/`0`/`Optional.empty()`, and counts used stubs as verified for `verifyNoMoreInteractions()`. But a manual `Mockito.mock(..., withSettings().strictness(STRICT_STUBS))` without a session leaves `stubbingLookupListeners` empty and validates nothing; the same is true for `@MockitoBean` in `@SpringBootTest` without `MockitoExtension`. Precedence is narrow→wide: `lenient().when(...)` > `@Mock(strictness=...)` (default `TEST_LEVEL_DEFAULT` since 4.6.1, #2656) > `@MockitoSettings(strictness=...)`. Overloads with `null` args were historically matched by method name (#1496), so typed `isNull()` is safer.
- **Matchers are a thread-local stack, not objects (L62).** `any()`/`eq()`/`argThat()` push a predicate onto `ThreadSafeMockingProgress` → `ArgumentMatcherStorageImpl` and return a dummy value. Mixing raw args and matchers corrupts the arg-count/stack alignment (`InvalidUseOfMatchersException`), and because validation happens on the *next* Mockito call, a matcher leaked outside `when()`/`verify()` typically breaks the **next correct test** in the same thread. In a resident runner this mandates `validateMockitoUsage()`/reset in every test's `finally`. `argThat` on primitives NPEs; `ArgumentMatcher.matches(T)` must return `false` and must never throw `AssertionError`. `assertArg(Consumer<T>)` (5.3.0) keeps AssertJ/JUnit diagnostics but does not filter among repeated calls and short-circuits on the first failure inside the lambda unless `assertSoftly`/`satisfies`/`assertAll` is used (#3199).
- **Captors capture references, not values (L63).** Type checking since 5.0.0; reified `captor()` since 5.11.0; the Javadoc discourages using `ArgumentCaptor` in `when()` stubbing. The killer case is SUT mutation after the call (#967): `list.clear()` wipes the data before `getValue()`. The only correct fix for immutable production code is a defensive copy inside `doAnswer` at interception time.
- **`InOrder` is greedy by default and has two different `verifyNoMoreInteractions` (L64).** `times(n)` in `InOrder` is greedy and can fail with `VerificationInOrderFailure` when calls interleave (#1397, #2957); `calls(n)` is the non-greedy step. `Mockito.verifyNoMoreInteractions(mock)` requires no unverified calls for the whole test, while `inOrder.verifyNoMoreInteractions()` only checks calls *after* the cursor and is blind to anything before the first verified step.
- **Spies are shallow copies, and `when(spy)` runs real code (L65).** `spy(real)` does not delegate to `real`; it copies fields (`FieldCopier`), so mutations diverge while `this.helper()` self-calls are intercepted. `mock(Iface.class, delegatesTo(real))` calls the real object with `this == real`, so self-calls bypass the proxy and cannot be stubbed or verified. `doReturn(Object)` loses compile-time return-type checking, which is why Error Prone `MockitoDoSetup` recommends `when().thenReturn()` on plain `@Mock`.
- **`Object` methods are a hard boundary (L66).** `equals()`/`hashCode()` can be neither stubbed nor verified (Mockito internals rely on identity; attempts raise `MissingMethodInvocationException`); `toString()` can be stubbed but **not** verified because debuggers and loggers call it arbitrarily.
- **Over-mocking is empirically costly, not just stylistically bad (L13, L16, L34).** 31% false alarms under aggressive mocking; MockBench shows AI-generated tests are "executable but wrong" — 66.67%–81.54% of defects are mock-assertion errors/omissions. The report's answer is a boundary matrix (L21–L31): verify outgoing commands, absence invariants, multiplicity, partial saga order, audit/security hooks; never verify pure queries; never mock records/DTOs/JDK collections/internal helpers.
- **`@InjectMocks` and Spring/CDI are thin spots in the report.** `@InjectMocks` appears exactly once, as constructor injection inside the `[GENERIC-STUB-ENHANCEMENT]` matrix row (L148); there is no treatment of field-vs-constructor injection pitfalls, partial injection, or `@InjectMocks` silently doing nothing. Spring is mentioned only via the `@MockitoBean` strictness caveat (L61). **CDI, Quarkus, Weld, Arquillian, and Spring test-slice alternatives are not discussed at all** — do not infer a position from this report. Testcontainers/real DBs/brokers are explicitly `[OUT-OF-SCOPE-INFRA]` (L152, L291).
- **Real classpath vs custom stubs is a semantics-vs-risk trade (L143–L151).** Custom Proxy stubs cost zero memory/PIDs and can cover the `[IN-SANDBOX-NOW]` surface, but every added API (`doAnswer`, `assertArg`, `calls(n)`, strictness) must be re-implemented to match Mockito's exact stack/cursor semantics. `mockito-proxy` gives 100% authentic semantics for interfaces with no agent and no retransforms (2–3 days), but cannot touch classes, finals, statics, or constructors. Full inline ByteBuddy is the only path to those, at 1–2 weeks plus agent, Metaspace, TCCL, and soak obligations.

## 9. Contradictions, trade-offs, and root-cause recommendations

| Tension | Positions in the report | Resolution for the arena |
| --- | --- | --- |
| `verifyNoMoreInteractions()` | Szczepan Faber + Javadoc advise against routine use (brittle); financial/protocol teams defend `verifyNoMoreInteractions(ignoreStubs(commandSink))` because `never()` only blocks enumerated methods (L274) | Do not ban syntactically; use the Refactor-Resilience Probe so it is punished on read-only/infra ports and tolerated on critical command gateways |
| `STRICT_STUBS` vs `LENIENT` | Strict is the `MockitoExtension` default and Senior consensus; critics cite friction in shared `@BeforeEach` fixtures, branching early-exit scenarios, and overload edge cases (#1496) (L275) | Fix `STRICT_STUBS` by default; allow local `lenient().when(...)`; penalize class-level `Strictness.LENIENT` |
| London (mockist) vs Detroit (classical) | Largely converged by 2026: GOOS already demanded mocking boundary roles, not internals; FSE 2025 shows mature practice = state/output checks + 9% targeted interaction verification (L276) | Grade the boundary, not the school |
| `assertArg` vs `ArgumentCaptor` | `assertArg` is terser for a single call (with `satisfies`/`assertSoftly`, #3199); captor is irreplaceable for series (`getAllValues()`) and cross-references (L276) | Both allowed; AST warns on captor misuse and on `assertArg` over repeated calls |
| Static/final mocking | `mockStatic`/`spyStatic`/`mockConstruction` exist, but `sealed` is impossible everywhere, `record` is architecturally wrong, `private`/`Object` methods are unsupported, and JDK 25 broke `UUID.toString()` under full static mocks (#3778) | Teach the limits, not PowerMock; gate static mocking to explicit kata allowances |
| Memory feasibility | No public 384 MB multi-classloader benchmarks; model predicts ~374 MB peak with the `Attacher` fork (L132, L136) | Static `-javaagent` only; mandatory 1,000-submission internal soak before enabling phase 2 (L277) |

**Root-cause recommendations for the 384 MB / 512 PIDs / no-network / 2,500 ms sandbox:**
1. **Never let ByteBuddy self-attach.** `ByteBuddyAgent.install()` forks an `Attacher` child (JDK 9–21+ forbids self-attach without `-Djdk.attach.allowAttachSelf=true`; ByteBuddy #612, #1283; Mockito #3042) → ~+75 MB RSS and hundreds of ms of the 2,500 ms budget, plus possible container-capability failure (L136). Pass `-javaagent:/opt/sandbox/libs/mockito-core-5.25.0.jar` at worker start. This is also the only way `-Dmockito.suppress.clinit` works (L126) and the only forward-compatible stance under JEP 451/JDK-8388877 (L129).
2. **Budget Metaspace and retransforms explicitly.** `-XX:MaxMetaspaceSize=128m` + `-Xmx160m`; call `Mockito.framework().clearInlineMocks()` and periodically `Mockito.clearAllCaches()`; without them the resident JVM degrades to `OutOfMemoryError: GC overhead limit exceeded` (#1532, #1533, #2503). Pin **5.25.0** (or ≥5.24.0) for the singleton deregistration fix (#3829) and `MethodParameters` retention after `clearAllCaches()` (#3847) (L136).
3. **Restore the context classloader.** The runner must set `Thread.currentThread().setContextClassLoader(isolatedCl)` around each variant to avoid package-private visibility failures in `SubclassBytecodeGenerator` (#2303) (L136).
4. **Delete kata-specific patches at the root.** Replace the `RiskValuationEngine` branch in `MutantTargetResolver` with FQN-based source mapping from the `JavaFileManager`/`javac` AST table, and make the Proxy spy collect the full implemented-interface hierarchy instead of a single direct interface (L136, L148).
5. **Soak before shipping.** 1,000 sequential submissions with Metaspace/RSS monitoring; the retransformation storm (24 safepoint calls per submission, 2,400 class definitions per 100 submissions) is the real risk, not steady-state allocation (L136, L277).

## 10. What to reuse in InterviewPrep AI

- **The existing Proxy-stub layer is the phase-1 target.** `backend/src/services/sandbox/runner/stubs/org/mockito/` already contains `Mockito.java`, `MockitoExecutionContext`, `MockitoVerificationEngine`, `ArgumentCaptor`, `InOrder`, `MockedStatic`, `MockitoExtension`, `InjectMocks`, `Spy`, `Mock`, `Captor`. A local grep confirms **no `doAnswer`, `doNothing`, `assertArg`, `STRICT_STUBS`, or `calls(n)`** — exactly the `[GENERIC-STUB-ENHANCEMENT]` gap the report names (L3, L143–L149). Extend these files; do not fork a second Mockito.
- **Fix the spy interface hierarchy.** `Mockito.spy(T)` currently proxies `clazz.getInterfaces()` directly (`Mockito.java:62–64`) and `mock(Class)` falls back to `spy(ctor.newInstance())` for concrete types (`Mockito.java:39–46`). That is the seam where the report's "recursive interface collection" and the `[REAL-CLASSPATH-SPIKE]` self-call/final-class gap actually live.
- **Retire the `RiskValuationEngine` rewrite.** `MutantTargetResolver.java:151–158` injects `isStubbing`/`hasStub`/`getStub` source lines for one class — the exact anti-pattern the report forbids (L3, L136, L289). That file also source-rewrites `UUID.randomUUID()`/`Instant.now()` (lines 142–143) — a separate mechanism from the FQN-based resolution the report asks for.
- **Adopt the kata split.** Keep the 7 existing Mockito katas; add Kata 1 as `[IN-SANDBOX-NOW]`, Katas 2–4 as `[GENERIC-STUB-ENHANCEMENT]`, and hold Kata 5 until the `[REAL-CLASSPATH-SPIKE]` passes the 1,000-submission soak (L179, L255).
- **Reuse `jdk.compiler` for grading, not regexes.** The sandbox already compiles `*Test.java` in memory with `javax.tools.JavaCompiler`, so `JavacTask`/`Trees`/`TreePathScanner` adds zero JARs and zero processes; pair it with `MockingDetails` runtime telemetry and port the Error Prone/SonarSource rule set named in the report (`MockitoUsage`, `DirectInvocationOnMock`, `MockNotUsedInProduction`, `MockitoDoSetup`, `@DoNotMock`, `MustBeClosedChecker`; `java:S5979`, `S6068`, `S6073`) (L162, L168–L176).
- **Use the Refactor-Resilience Probe as the anti-change-detector gate.** One semantically equivalent production refactor (plus an added read/metric call) objectively exposes `verifyNoMoreInteractions` abuse and eager stubbing without a subjective stylistic ban (L175, L274).
- **Respect the hard "no" list.** No PowerMock 2.0.9 (last release 1 Nov 2020), JMockit 1.49 (29 Dec 2019), EasyMock 5.7.0 / jMock 2.13–2.14, MockK 1.14.11 / Spock 2.5 (Kotlin/Groovy), no `RETURNS_DEEP_STUBS`/`reset()` katas, no private/`Object`/JDK-collection mocking, no Docker/Testcontainers/network (L283–L291).

## 11. Primary-source identifiers named in the report

- FSE 2025: arXiv `2503.19284` (Zhu et al., Jul 2025). MockBench: arXiv `2610.14629` (Ning et al., 5 Nov 2026). Spadini: `sback.it/publications/msr2017b.pdf`; MockSniffer: `liliweise.github.io/materials/ASE20_MockSniffer.pdf`.
- JEP 451, JEP Draft `JDK-8388877`, JEP 500; OpenJDK `Proxy.java`; Mockito `InlineBytecodeGenerator.java`.
- Mockito issues: #967, #1198, #1397, #1496, #1532, #1533, #1636, #2303, #2315, #2503, #2656, #2835, #2949, #2957, #2975, #3042, #3086, #3107, #3199, #3437, #3503, #3512, #3592, #3778, #3790, #3792, #3794, #3801, #3815, #3819, #3829, #3835, #3844, #3847, #3880; ByteBuddy #612, #1118, #1283.
- Rule IDs: Error Prone `MockitoUsage`, `DirectInvocationOnMock`, `MockNotUsedInProduction`, `MockitoDoSetup`, `@DoNotMock`, `MustBeClosedChecker`; SonarSource `java:S5979`, `java:S6068`, `java:S6073`; MockSniffer categories `INT`, `ABS`, `JDK`, `FIELD`, `DEP`.
- Book sources: *Software Engineering at Google* ch. 13 (2020); Freeman & Pryce, *Growing Object-Oriented Software, Guided by Tests* (Oct 2009); Khorikov, *Unit Testing Principles, Practices, and Patterns* (2019).
