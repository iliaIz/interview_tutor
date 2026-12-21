# Proposed Portfolio — 30 New Senior Katas (Wave 20)

- **Status:** Proposed; no source or kata JSON changes made.
- **Inputs:** 7 report digests (`digests/01..07_*.md`), baseline audit (`01_baseline_capability_audit.md`), synthesis (`02_research_synthesis.md`), runtime ADR (`03_runtime_fidelity_adr.md`).
- **Shape:** 30 new katas across 7 capability planes; **21 Wave A** (deliverable on current JDK 21 / sandbox with generic stub + grading enhancements) and **9 Wave B** (real-classpath, conditional on measured remote-CI spikes). No new Mockito-centric clone of the existing 30 L3 katas.

## 1. Portfolio Principles

1. **Capability-first, not API-first.** Each kata targets a transferable Senior competency (oracle design, seam choice, determinism, double discipline, review/repair) and a distinct mutant family.
2. **Real production-like Java 21 LTS only.** No preview flags (`--release 21`), no legacy toy problems, constructor-injected seams, narrow domain ports, deterministic visible contracts.
3. **Honest runtime tiers.** Wave A uses pure JDK or documented generic stub enhancements; Wave B is promised only if its measured spike passes (ADR §5–6). No unmeasured framework claims.
4. **Dedup by behavior + mutant family + strategy**, not by class/domain name. Five report blueprints are dropped or reclassified as in-place upgrades of existing katas (Section 4).
5. **Every kata is a full vertical slice:** frozen production source(s), 4–5 witness-verified semantic mutants, starter test workspace (empty or pre-populated bad suite for review mode), golden test solution, prompt with observable contract (never leaking mutant diffs), rubric, and dedup note.
6. **Authoring quality gates (offline, pre-merge):** witness-verified non-equivalence (minimal black-box test fails only via `AssertionError`), dynamic subsumption minimality against golden + weak/AI suites, arid-node exclusion, low kill rate of a zero-shot baseline suite (≤1–2/5) where applicable.
7. **Platform rules:** new source files ≤ 350 lines; refactor > 400-line files before extending; no parallel runner/Mockito implementations; all verification in remote CI.

## 2. Capability Planes and Distribution

| Plane | Capability | Katas | Wave breakdown |
|---|---|---:|---|
| 1 | Concurrency, Virtual Threads, Lock-Free Invariants & Executable Architecture | 4 | 4 A (1 needs bytecode stub enhancement) |
| 2 | Time, Identity & Async/Outbox Determinism | 3 | 3 A |
| 3 | Interaction Engineering & Test-Double Discipline (Mockito 5) | 5 | 4 A + 1 B (inline ByteBuddy) |
| 4 | Sociable Domain Clusters, High-Fidelity Fakes & Fixtures | 5 | 5 A |
| 5 | Test Adequacy, AI-Suite Audit & Survivor Triage | 5 | 5 A |
| 6 | JUnit Platform Suites, Dynamic Trees & Generative Testing | 5 | 5 B (S1) |
| 7 | In-Process Boundary Slices: Validation, Jackson & Contracts | 3 | 3 B (S3) |
| **Total** | | **30** | **21 A + 9 B** |

## 3. The 30-Kata Catalog Map

> Abbreviations: **R01–R07** = report digest; **B** = blueprint. Tags refer to the *runtime/rung* required by the kata; report 05 blueprints combine `[IN-SANDBOX-NOW]` analysis with `[GENERIC-STUB-ENHANCEMENT]` runner mode.

### Plane 1 — Concurrency, Virtual Threads & Executable Architecture (4, Wave A)

| # | Proposed ID | Source | Tag | Core behavior / mutant family | Enablers & dedup note |
|---:|---|---|---|---|---|
| 1 | `kata_test_vthread_aggregator_bulkhead` | R01-B1 | `[IN-SANDBOX-NOW]` | Virtual-thread fan-out aggregator: virtual-thread identity + true parallelism, `Semaphore` bulkhead peak, permit release on failure, fail-fast sibling cancellation, in-memory JFR zero-pinning oracle | Uses existing `VirtualThreadPinningMonitor`; no `Thread.sleep`; extends existing `TST-28` from single pin diagnostic to aggregator orchestration/bulkhead/cancellation (only 1/5 mutant touches the known pinning pattern) |
| 2 | `kata_test_cas_quota_ledger_epoch` | R01-B2 | `[IN-SANDBOX-NOW]` | Immutable-snapshot CAS quota ledger: 8-thread × 200 reserve conservation, concurrent observer invariant `available+reserved==capacity`, ABA/epoch mismatch rejection, release epoch regression | Adjacent to `TST-26` (race ledger) and `TST-29` (lock-free ring buffer), differentiated by immutable snapshot publication + epoch-versioned ABA guard; if kill-matrix proves subsumption, retire one mutant with a distinct one |
| 3 | `kata_test_hexagonal_bytecode_fitness` | R01-B4 | `[GENERIC-STUB-ENHANCEMENT]` | Hexagonal/vertical-slice fitness: onion boundaries, slice cycles, lambda/method-body forbidden calls (`Instant.now()`), field injection/`@Transactional` boundary, record immutability; synthetic/bridge filtering | Requires daemon bytecode class-file scanner (no external JAR); current 4 ArchUnit katas are source/reflection-only and cannot observe method-body/lambda calls; distinct capability upgrade, not duplicate |
| 4 | `kata_test_vthread_worker_coordinator` | R01-B5 | `[IN-SANDBOX-NOW]` | Single-flight coordinator on virtual threads: 12 callers one loader invocation, no carrier pinning inside `computeIfAbsent`, post-completion eviction, interrupt-flag restoration, zero live worker threads after `close()` | Uses custom `ThreadFactory` tracking + latches; no overlap with existing concurrency katas |

### Plane 2 — Time, Identity & Async Determinism (3, Wave A)

| # | Proposed ID | Source | Tag | Core behavior / mutant family | Enablers & dedup note |
|---:|---|---|---|---|---|
| 5 | `kata_test_billing_cutoff_dst` | R02-B1 | `[IN-SANDBOX-NOW]` | `BillingCutoffScheduler`: anchor-date clamp/rebound, DST spring gap and fall overlap (`withLaterOffsetAtOverlap`), `Period` vs `Duration` 25 h renewal, grace strictness, far-epoch opposing-zone (`New_York`/`Auckland`) kills ambient clock | Pure `java.time`; complements `PRIM-06`/`TST-03`/`TST-22` which do not test DST/tzdb/calendar traps |
| 6 | `kata_test_monotonic_uuid_v7` | R02-B2 | `[IN-SANDBOX-NOW]` | Hand-rolled RFC 9562 UUIDv7 generator: version/variant layout, 500 same-ms strictly unsigned-increasing IDs, clock rollback pinning, 12-bit counter rollover to `+1 ms`, negative epoch rejection, replay determinism; tests must avoid signed `UUID.compareTo()` trap | Pure `InstantSource` + `RandomGenerator`; orthogonal to `TST-19` (which is about `mockStatic` seams) |
| 7 | `kata_test_idempotent_outbox_relay` | R02-B5 | `[IN-SANDBOX-NOW]` | `IdempotentOutboxProcessor`: replay returns same receipt, payload-hash mismatch (422), re-entrant in-progress conflict (409), transient failure leaves no ghost outbox event, TTL expiry, poison event dead-lettered while next event publishes, retry cap | Requires shared `MutableClock` + scripted in-memory doubles; distinct from `TST-10` (account double-spend guard) and `TST-24` (saga compensations); see dedup note vs #15 below |

### Plane 3 — Interaction Engineering & Test-Double Discipline (5: 4 A + 1 B)

| # | Proposed ID | Source | Tag | Core behavior / mutant family | Enablers & dedup note |
|---:|---|---|---|---|---|
| 8 | `kata_test_idempotent_ledger_dispatcher` | R06-K1 | `[IN-SANDBOX-NOW]` | Command/query boundary: duplicate short-circuit with `verifyNoInteractions`, blocked compliance audit + `markFailed`, gateway exception compensation, exact-arg single transfer, real `record` request; tests must not mock records or over-verify read-only queries | Extends existing 7 Mockito katas from API mechanics to absence-of-call invariants; Refactor-Resilience Probe adds read-only `store.isExpired` to punish blanket `verifyNoMoreInteractions` |
| 9 | `kata_test_doanswer_batch_snapshot` | R06-K2 | `[GENERIC-STUB-ENHANCEMENT]` | Reuse of one mutable `ArrayList` buffer cleared after each send: capture immutable `List.copyOf(...)` inside `doAnswer`, detect post-call mutation aliasing, exact chunk/order, tail flush, no empty sends, off-by-one batch threshold | Requires `doAnswer`/`InvocationOnMock`/`Answer` in Proxy stub; distinct from `TST-15` argument captor basics |
| 10 | `kata_test_webhook_callback_chain` | R06-K3 | `[GENERIC-STUB-ENHANCEMENT]` | Synchronous settlement callbacks triggered from `doAnswer` on `submit`: settled confirm + telemetry exception swallowed, declined retryable vs terminal routing, NoAction duplication, order/argument integrity | Requires `doAnswer`, `doNothing().doThrow()` chains; all on JUnit thread; distinct from existing retry/InOrder katas |
| 11 | `kata_test_strict_routing_policy` | R06-K4 | `[GENERIC-STUB-ENHANCEMENT]` | `STRICT_STUBS` discipline: region normalization and risk-tier thresholds in exact stubs, `PotentialStubbingProblem` on mismatch, `assertArg` payload validation with matcher-stack hygiene, missing-policy exception contract, `RouteEnvelope` lacking `equals` | Requires strictness sessions, `assertArg`, matcher cleanup; teaches boundary not API trivia; distinct from `TST-07` InOrder audit |
| 12 | `kata_test_sealed_mocked_construction` | R06-K5 | `[REAL-CLASSPATH-SPIKE]` (`S2b`) | `sealed interface` decisions + records never mocked; `MockedConstruction<LegacyComplianceClient>` try-with-resources counts construction only in Approved/ManualReview branches, validates constructor endpoint/timeout and `pushRecord` args; Declined constructs zero clients | **Conditional:** real Mockito 5.25.0 inline ByteBuddy + static `-javaagent` + 1,000-submission soak + Metaspace/TCCL cleanup + heap decision; no simulator approximation unless labeled honestly |

### Plane 4 — Sociable Domain Clusters, Fakes & Fixtures (5, Wave A)

| # | Proposed ID | Source | Tag | Core behavior / mutant family | Enablers & dedup note |
|---:|---|---|---|---|---|
| 13 | `kata_test_sociable_order_pricing` | R07-B1 | `[IN-SANDBOX-NOW]` | Real `OrderPricingEngine` cluster with only `InMemoryCouponRepository` fake: VAT on discounted subtotal not gross, coupon threshold vs post-tier amount, 30% discount cap, excluded category base split, banker's rounding `HALF_EVEN` vs `HALF_UP` | Pure JDK 21 + Test Data Builder; no Mockito import needed for internal policies; orthogonal to `TST-11` combinatorial parameterized pricing (same broad domain, new sociable seam/oracle gap) |
| 14 | `kata_test_transactional_wallet_ledger` | R07-B2 | `[IN-SANDBOX-NOW]` | High-fidelity transactional `WalletRepository` + `LedgerRepository` fake (snapshots, optimistic version, rollback): rollback debit on credit failure, version conflict not swallowed, zero-sum double entry, self-transfer rejected; includes fake self-contract `@Nested` block | Requires author seams: mutable `Wallet.reconstitute`, explicit `TransactionRunner`; adjacent to `TST-26` race theme but tests transactional/rollback/sociable fake fidelity, not thread race |
| 15 | `kata_test_checkout_outbox_fake_gateway` | R07-B3 | `[IN-SANDBOX-NOW]` | `CheckoutOutboxService` with programmable idempotent gateway fake + transactional order/outbox store: `GatewayTimeout` stays `PENDING`, `Declined` writes no outbox row, replay on `PAID` performs exactly one charge/event, deterministic idempotency key, full payload fields | Dedup tension with #7: #7 tests idempotency-key HTTP semantics/TTL/relay/poison; #15 tests sociable fake gateway + transactional consistency. Confirm no mutant subsumption during authoring; if overlap, keep both only with distinct mutant families |
| 16 | `kata_test_underwriting_graph_builders` | R07-B4 | `[IN-SANDBOX-NOW]` | Deep immutable records/sealed `UnderwritingDecision`: composable builder with neutral-valid defaults, claim-window boundary at exactly 36 months, multi-reason decline retained, `Decline` outranks `Refer`, risk-band surcharge affects premium + deductible, coverage base calculation; domain assert helper | Pure JDK 21; fixture-blindness defense; optional `AbstractAssert` enhancement not required (domain wrapper assert works today) |
| 17 | `kata_test_subscription_lifecycle_quota` | R07-B5 | `[IN-SANDBOX-NOW]` | Multi-step subscription FSM + two consistent fakes: upgrade preserves consumed usage, quota rejected in `SUSPENDED`, trial cancel bills nothing vs active upgrade exact proration, one active subscription per tenant, post-terminal transitions rejected with state unchanged | Pure JDK 21 + recording billing port; distinct from `TST-05` single-mechanism FSM and `TST-10` idempotent account; focuses on cross-port temporal coherence |

### Plane 5 — Test Adequacy, AI-Suite Audit & Survivor Triage (5, Wave A)

> All five use a **pre-populated starter `*Test.java`** (passing baseline, high coverage, weak oracle or rotten-green) that the candidate must audit/harden/repair. Grading contract: zero ERROR AST findings on final submission, zero skipped/aborted tests, explicit-assertion kill attribution, `70/15/15` oracle score; starter intentionally fails threshold.

| # | Proposed ID | Source | Tag | Core behavior / mutant family | Enablers & dedup note |
|---:|---|---|---|---|---|
| 18 | `kata_test_audit_coverage_illusion` | R05-BP1 | `[IN-SANDBOX-NOW]` + `[GENERIC-STUB-ENHANCEMENT]` | Audit/harden a 96%-branch-covered `TokenBucketRateLimiter` suite (8 tests, 1/5 kills): exhaustion boundary `>=` vs `>`, burst cap `Math.min`, partial-permit rollback, exact `retryAfter`, typed `InvalidPermitRequestException` | Needs starter-test mode, AST scanner, weighted scoring, assertion execution probe; orthogonal to plain Clock katas because seam is already wired — skill is reviewing an existing green suite |
| 19 | `kata_test_metamorphic_split_allocator` | R05-BP2 | same | Metamorphic/algebraic oracles for largest-remainder proportional allocation: penny conservation, permutation invariance + deterministic tie-break by id, weight monotonicity, caller-list immutability, zero-weight entry semantics | AST loop exemption for deterministic metamorphic loops/streams mandatory; distinct from golden-master/approval katas |
| 20 | `kata_test_boundary_fx_converter` | R05-BP3 | same | Happy-path-biased FX converter suite hardening: tier threshold triplets, `HALF_EVEN` tie for 2-digit currencies, negative-amount typed error, cause-chain preserved in `FxConversionException`, target currency fraction digits (JPY 0 / USD 2 / KWD 3) | Targets BlindSpotEval blind spots (negative/null/rounding/catch); pure Java; requires AST exception-oracle rules (`UNGUARDED_TRY_CATCH`, `OVERBROAD_EXCEPTION_ORACLE`) |
| 21 | `kata_test_audit_overmocking_payout` | R05-BP4 | same | Repair an over-mocked `IdempotentPayoutOrchestrator` suite: remove record/`List` mocks, retain real `PayoutCommand`, selective verification of duplicate no-screener/no-save, deleted publish event, swapped account args, missing compensation on broker exception, event-before-save ordering via `InOrder` or stateful fake | Needs AST `DO_NOT_MOCK_VALUE_OR_COLLECTION`, CUT-mock flag, dangling `verify(m)`; ties Mockito/Payout domain to review competency, not API checklist |
| 22 | `kata_test_rotten_green_order_fsm` | R05-BP5 | same | Repair a rotten-green `OrderStateMachine` suite: assertion under untaken `if`, loop over empty error list, `try/catch` without `fail()`, local-alias tautology, brittle `toString()`; mutants: illegal `DRAFT→SETTLED`, `REFUNDED→AUTHORIZED`, live mutable history list, zero-amount transition, stale `fromState` record | Needs AST scanner + baseline assertion-execution probe; existing `TST-05` is normal state-machine kata, this is forensic test review/repair (different starter and rubric) |

### Plane 6 — JUnit Platform Suites & Generative Testing (5, Wave B; S1 gate)

| # | Proposed ID | Source | Tag | Core behavior / mutant family | Enablers & dedup note |
|---:|---|---|---|---|---|
| 23 | `kata_test_cron_rule_expression` | R04-B1 | `[REAL-CLASSPATH-SPIKE]` (S1) | Cron-like 5-field rule parser/evaluator: qualified `@Nested` BDD suite, strict `@ParameterizedTest` + FastCSV `@CsvSource`, `@FieldSource` Supplier, `TypedArgumentConverter`, `SimpleArgumentsAggregator`, fixed-seed generator round-trip invariants; mutants: range boundary, `*/0`, step offset, alias case, non-idempotent serializer | Requires JUnit 6.1.3 + AssertJ 3.27.7 parent-loader spike pass; no jqwik; zero clock dependency |
| 24 | `kata_test_segment_archiver_tempdir` | R04-B2 | `[REAL-CLASSPATH-SPIKE]` (S1) | `@TempDir`-isolated NIO segment archiver: CRC-truncated record rejection, `.tmp` cleanup on abort, rotation only `.seg`, symlink escape check, deterministic compaction order; FD-closure audit because Linux unlink hides open descriptors | Minimal `@TempDir` subset could be stub-enhanced later, but full kata depends on S1; `NEVER`/`IgnoreFailures` banned; tmpfs 32 MB usage bounded |
| 25 | `kata_test_freight_tariff_paramclass` | R04-B3 | `[REAL-CLASSPATH-SPIKE]` (S1) | `@ParameterizedClass` + nested tier × zone matrix, `IndicativeSentences`/`@SentenceFragment`, custom `AbstractAssert` + `AllOf` conditions, `BigDecimal` scale 2 `HALF_EVEN`; mutants: rounding, tier eligibility, volumetric `min` vs `max`, floor clamp order, discount stacking cap | Requires S1 (`@ParameterizedClass`, AssertJ `AbstractAssert`); optionally reduces to `@ParameterizedTest` only if S1 fails, but then not counted as same capability |
| 26 | `kata_test_compliance_dynamic_pipeline` | R04-B4 | `[REAL-CLASSPATH-SPIKE]` (S1) | `@TestFactory` dynamic container tree with per-node fixtures, static `@RegisterExtension` with explicit order, `ExtensionContext.Store` + `AutoCloseable` session cleanup, non-swallowing `TestExecutionExceptionHandler`, deep cause-chain assertions; mutants: accumulate-all short-circuit, truncated cause, unclosed session on abort, DENY/ALLOW order, warning counted as blocking | Requires real Jupiter extension/lifecycle machinery from S1; explicitly encodes swallowing-handler failure mode |
| 27 | `kata_test_clearing_ledger_generative` | R04-B5 | `[REAL-CLASSPATH-SPIKE]` (S1 for `@Timeout`/full) | Double-entry clearing ledger with `ThreadLocal` correlation ID: pure-Java deterministic stateful generator (`SplittableRandom` seed, 200 action chains of 15–30 commands, reference oracle), deterministic shrinker, grouped conservation/hold/netting invariants, cooperative `assertTimeout` dense 50-account graph; mutants: double release, partial capture leak, netting cent loss, quadratic search, null correlation ID | Core generator is `[IN-SANDBOX-NOW]`; counted Wave B because full `@Timeout(SAME_THREAD)` and suite mechanics depend on S1; preemptive timeout banned (detaches `ThreadLocal`) |

### Plane 7 — In-Process Boundary Slices: Validation, Jackson & Contracts (3, Wave B; S3 gate)

| # | Proposed ID | Source | Tag | Core behavior / mutant family | Enablers & dedup note |
|---:|---|---|---|---|---|
| 28 | `kata_test_validation_groups_el_safety` | R03-BP2 | `[REAL-CLASSPATH-SPIKE]` (S3) | `MockMvcTester.of` + Hibernate Validator 9.x + `ParameterMessageInterpolator`: `@GroupSequence` short-circuit, class-level cross-field constraint property node, `List<@Valid>` indexed container paths sorted deterministically, `${1+1}` / `$\A{1+1}` EL injection attempts, query-param validation → 422, malformed JSON → 400; mutants: dropped group sequence, missing property node, dropped container `@Valid`, duplicate-key/unsorted map, missing handler-method validation | Requires standalone bundle S3; `LocalValidatorFactoryBean` closed in teardown; no full Spring `ApplicationContext`; distinct from `TST-41` ProblemDetail happy path |
| 29 | `kata_test_jackson_polymorphic_money` | R03-BP3 | `[REAL-CLASSPATH-SPIKE]` (S3) | Production `LedgerWireCodec` with sealed entry hierarchy + `TypeReference`: heterogeneous list preserves discriminator, `BigDecimal` scale/plain text/precision, `OffsetDateTime` offset preserved, unknown discriminator/spoofed class/array/trailing tokens rejected; mutants: list type erasure, BigDecimal scale/scientific, offset adjustment, invalid-subtype fallback, trailing tokens accepted | Requires real Jackson (single generation, patched Dec-2026 CVE versions); per-test mapper not shared; distinct from `TST-42` PAN serializer (basic masking) and #30 schema validation |
| 30 | `kata_test_schema_evolution_contract` | R03-BP5 | `[REAL-CLASSPATH-SPIKE]` (S3) | Versioned subscription controller/contract: offline Draft 2020-12 schema registry (`formatAssertionsEnabled(true)`), v1 and closed v2 validation, additive backward compatibility, tolerant reader for frozen v1 DTO against live v2 JSON, `Deprecation`/`Sunset`/`Link` headers, unsupported/missing version → 400; mutants: breaking field rename, bad date format in wire, missing deprecation headers, undocumented extra field, unsupported version fallback | Requires standalone Spring 7 `ApiVersionStrategy` (or documented Boot 3.4/3.5 header-matched fallback), offline SchemaRegistry with classpath IRI, no network; closes catalog's zero contract/schema-kata gap |

## 4. Dedup Decisions vs 42 Existing Katas

### 4.1 Five blueprints dropped or reclassified (35 report blueprints → 30 new IDs)

| Report blueprint | Disposition | Reason |
|---|---|---|
| R01-B3 Multi-Account Transfer Coordinator | **Dropped (duplicate)** | Existing `kata_test_deadlock_provocation_ordered_locking` (`TST-27`) already targets canonical ID-ordered lock acquisition + `ThreadMXBean` deadlock cycle; mutant family and strategy overlap too closely |
| R02-B3 SlidingWindowCircuitBreaker | **Dropped (duplicate)** | Existing `kata_test_resilience_circuit_breaker` (`TST-17`) + `kata_test_sliding_window_rate_limiter` (`TST-23`) already cover ring-bucket clock boundaries and half-open recovery; unique delta (single-threaded re-entrancy probes) is insufficient for a full Senior kata |
| R02-B4 JitteredRetryOrchestrator | **Dropped (duplicate)** | Existing `kata_test_resilient_cascading_retry` (`TST-18`) already covers retry/backoff + sleeper injection; report 02 itself was stale on this catalog entry |
| R03-BP1 HTTP-RFC9457-Idempotency | **In-place upgrade U1, not new kata** | Existing `kata_test_spring_webmvc_problem_detail` (`TST-41` per baseline snapshot) already owns RFC 7807/9457 WebMvc slice; after S3 passes, extend it with idempotency key, ETag/`If-Match`, weak ETag 412, scrubbed 500 and strict media-type/status parity rather than add a duplicate ID |
| R03-BP4 PII-Redaction-Modifier | **In-place upgrade U2, not new kata** | Existing `kata_test_jackson_financial_pan_masking` (`TST-42` per baseline snapshot) already owns Jackson PAN masking; after S3 passes, evolve it to real Jackson `BeanSerializerModifier`/`ValueSerializerModifier`, `@JsonView`, nested collections, `NON_EXTENSIBLE` and raw-PII negative assertions |

### 4.2 Adjacent-domain risks explicitly accepted (must be monitored at authoring)
- **#1 vs TST-28:** one shared pinning diagnostic, four new orchestration mutants.
- **#2 vs TST-26/TST-29:** same concurrency family, different snapshot/epoch invariant; replace a redundant mutant if kill-matrix overlap is proven.
- **#7 vs #15:** protocol/idempotency-relay semantics vs sociable fake-gateway/transactional consistency; verify no mutant subsumption (Section 3 table notes).
- **#13/#16/#17 vs existing pricing/FSM/state katas:** different capability (sociable fakes, fixture builders, multi-port temporal coherence), domain names may be adjusted to reduce surface confusion.
- **#18/#20/#22 vs existing rate limiter/tax/order katas:** existing katas grade test construction; these grade audit/repair of pre-populated bad suites — distinct starter mode and rubric.

## 5. Platform Enablers (Content Must Not Outrun Platform Truth)

| Enabler | Contents | Required by | Order |
|---|---|---|---|
| **P1 AST test-quality analyzer** | Replace `TestQualityScanner.ts` with daemon-side `jdk.compiler` `JavacTask`/`Trees`/`TreePathScanner` analyzer; ERROR rules (`TAUTOLOGICAL_SELF_ASSERTION`, `CONSTANT_TAUTOLOGY`, `RAW_JAVA_ASSERT`, `UNGUARDED_TRY_CATCH`, `ASSERTION_FAILURE_IGNORED`, `DO_NOT_MOCK_VALUE_OR_COLLECTION`, `MOCKING_CUT`, `THREAD_SLEEP`, `UNKNOWN_TEST`, `DISABLED_TEST`); scoring WARNING rules (`0.20` each: `OVERBROAD_EXCEPTION_ORACLE`, `ASSERT_THROWS_MULTIPLE_STATEMENTS`, `CONDITIONAL_OR_LOOP_GATED_ASSERTION`, `SENSITIVE_EQUALITY`); advisory WARNING (`ASSERTION_ROULETTE`, zero penalty); zero-FP exemptions (`assertAll`/`assertSoftly`, deterministic loops, seeded RNG/Clock, parameterized branches, `equals`/`hashCode` reflexivity); fail-closed `ANALYSIS_UNAVAILABLE` if parse cannot complete (lexer is shadow-only, never a production fallback); positive/negative rule fixtures | All new planes, especially Plane 5; grading contract | First platform enabler; legacy scanner kept read-only during shadow validation |
| **P2 Grading contract v2** | `70/15/15` weighted score (mutant kills 70 with `1.0` explicit assertion kill / `0.5` crash-only kill / `0.0` survive-timeout; Oracle Diversity 15; Warning penalty 15); hard preconditions baseline compiles/passes deterministically, `executedTestCount > 0`, `skippedCount == 0`, `abortedCount == 0`, `stillbornCount == 0`, zero ERROR findings; pass threshold `80/100` unless kata overrides; `ABORTED` never kills; per-mutant metadata (`ripr_stage`, `fault_class`, `expectedKillMode`, legacy `unified` accepted); per-test kill matrix; backward-compatibility mode for legacy 42 katas | All katas; requires explicit prompt/rubric update | After P1 fixtures; snapshot legacy golden results first |
| **P3 Authoring & starter-test mode** | Pre-populated starter `*Test.java` support for review/repair katas; baseline assertion-execution probe; optional Refactor-Resilience Probe (K1/K4); offline authoring gates script (witness proof, subsumption kill matrix, arid-node review, AI-baseline calibration) | Plane 5; probes for #8/#11 | With P2; authoring gates run offline before JSON merge |
| **P4 Remove runner source hacks** | Delete kata-specific `RiskValuationEngine` injection and string rewrites of `MockableInstant`/`MockableUUID` in `MutantTargetResolver`; replace with explicit FQN mapping/AST resolution or provider seam; fix registry/code drift in `docs/architecture/functional_registry/11_testing_and_mutation_arena.md` | All; prerequisite for trust in mutation pipeline | Early; regression-test existing `mockStatic` kata `TST-19` |
| **P5 Wave A stub parity** | Awaitility hardening (caps, `pollDelay`, `failFast`, `pollInSameThread`, no global handler, no sleep loop); shared `MutableClock` + `VirtualScheduler`; Mockito Proxy parity (`STRICT_STUBS`, `doAnswer`, `doNothing`, `assertArg`, `calls(n)`, multi-interface spy, `@InjectMocks`, generic captor, matcher cleanup); AssertJ `AbstractAssert`/`extracting`/`allSatisfy`/`anySatisfy`/`SoftAssertions.assertSoftly`; JUnit `@Disabled`/`@RepeatedTest`/`@Tag`/`@TempDir`/`@Timeout`/`Assumptions`; ArchUnit bytecode scanner | Planes 1, 2, 3, 4, 5 | Split into small PRs, each with fidelity tests; do not reimplement a second Mockito; extend existing stubs |
| **P6 Catalog de-hardcoding** | Remove hardcoded 8-shard/42-total/30-L3/5-per-archetype assumptions in `verify_all_mutation_challenges.js`, `verify_mutation_golden_gate.js`, frontend `TESTING_ARCHETYPES`, UI filters/snapshots; schema-driven counts; evaluate compact mutant representation vs full `mutatedContent` before adding ~120–150 mutants; golden snapshot | All new katas, CI | Before adding new shards / IDs |
| **P7 Real-classpath spike harness** | Feature-flagged parent-loader design, CI container job with 384 MB/512 PID/no-network, metrics capture (cgroup RSS, heap, Metaspace, classes, threads, p50/p95 latency), soak driver 100 vs 1,000 iterations, spike report artifacts | Wave B (#12, #23–#30) plus U1/U2 | Parallelizable with Wave A; gate only, no catalog dependency until pass |
| **P8 Docs, rubrics & metadata** | Update arena spec + functional registry with decisions/hypotheses/failure modes; add review rubrics (RIPR, double discipline, maintainability, AI-audit) to kata prompts; add archetype/filter metadata; document runtime tier per kata | All | Per vertical slice |

### Enabler dependency matrix (summary)
- **P1 + P2 + P3 + P4 + P6** = baseline platform prerequisites for any Wave A delivery.
- **P5-shared** (`MutableClock`, `VirtualScheduler`, AssertJ subset, JUnit annotations) = before #7, #13–#17, #18–#22.
- **P5-Mockito** = before #9, #10, #11; P5-ArchUnit bytecode = before #3; P5-Awaitility hardening = incidental/regression, not strictly blocking Wave A.
- **P7 (S1)** = gate for #23–#27; **P7 (S2b)** = gate for #12; **P7 (S3)** = gate for #28–#30 + upgrades U1/U2.

## 6. Staging Plan & Exit Gates

### Stage 0 — Platform foundations (no new katas)
1. Create golden baseline snapshot for existing 42 katas.
2. Ship P4 (remove source hacks), P1 (AST analyzer + shadow validation vs legacy scanner fixtures), P2 (weighted grading behind legacy compatibility flag), P6 (catalog de-hardcoding).
3. Add P5 non-Mockito shared stubs (`MutableClock`, `VirtualScheduler`, AssertJ subset, JUnit annotations, Awaitility hardening).
4. **Exit:** existing 42 golden/kill results unchanged under legacy mode; AST fixtures pass with zero ERROR false positives on all 42 golden solutions; remote CI green.

### Stage 1 — Wave A core (Planes 1–4 + first Mockito wave)
1. Ship P5-Mockito parity + ArchUnit bytecode scanner; add P3 starter mode + probes.
2. Deliver Plane 1 (#1–#4), Plane 2 (#5–#7), Plane 4 (#13–#17), Plane 3 #8–#11.
3. **Exit per plane:** golden 5/5 explicit kills, starter below threshold, zero stillborn, scanner clean, kill-matrix no subsumption, witness tests pass, per-test p95 measured under 2500 ms, no legacy regressions.

### Stage 2 — Wave A review/repair plane
1. Enable P3 pre-populated starter mode and assertion-execution probe.
2. Deliver Plane 5 (#18–#22), including zero-shot AI baseline calibration (high coverage, ≤2/5 kills) and AST ERROR-rules fixtures.
3. **Exit:** starter baseline fails threshold with documented high coverage; golden kills 5/5 explicitly; reproducibility checks pass.

### Stage 3 — Conditional Wave B (remote CI measurement first)
1. Run spikes in order S1 → S2a/S2b → S3; publish measurement reports; decide pass/fail per ADR thresholds before any JSON/kata work.
2. If S1 passes: deliver Plane 6 (#23–#27) in a dedicated high-fidelity test-runtime profile.
3. If S2b passes and heap decision approved: deliver #12; if not, defer #12 without a fake substitute.
4. If S3 passes: deliver Plane 7 (#28–#30) and in-place upgrades U1/U2.
5. **Exit:** measured metrics within thresholds across soak; zero orphan classloaders/threads; Wave B katas fail honestly as `[REAL-CLASSPATH-SPIKE]` if gate fails; all existing + Wave A gates unchanged.

### Stage 4 — Feedback & refresh
- Collect candidate mutation/oracle-distribution telemetry; triage surviving mutants for genuine gap vs equivalent vs underspecified contract; refresh prompts/rubrics only on evidence.
- Revisit JDK 25 LTS migration (JEP 491/484/506) as a separate ADR after the arena stabilizes.

## 7. Summary Counts & Open Confirmation

- **New katas:** 30 = 21 Wave A (`[IN-SANDBOX-NOW]` + `[GENERIC-STUB-ENHANCEMENT]`) + 9 Wave B (`[REAL-CLASSPATH-SPIKE]` gated).
- **Report blueprints disposition:** 30 accepted as new katas + 2 in-place upgrades (U1/U2) + 3 dropped duplicates = 35 total.
- **New external JARs required for Wave A:** none.
- **Production JVM flag changes required for Wave A:** none.
- **Requires user approval before any implementation:** portfolio selection, platform enabler sequencing, spike branches and fallback policy.
