---
report_title: "Социабельное модульное тестирование, высокоточные фейки и устойчивые к рефакторингу швы в Java 21 (Sociable Unit Testing, High-Fidelity Fakes, and Refactoring-Resilient Seams in Java 21)"
source_file: "docs/roadmap/wave_20_testing_arena_research_intake/reports_prose/07__-_-_-_-_-_-_-_-_.prose.md"
code_index: "docs/roadmap/wave_20_testing_arena_research_intake/reports_prose/07__-_-_-_-_-_-_-_-_.code-index.md"
source_line_count: 304
source_url: "https://gemini.google.com/app/16ae0afc9ecdff75"
exported_at: "2026-12-19T12:58:11.193Z"
scope: "Testing & Mutation Arena redesign intake (read-only digest). Report defines the candidate as editing only `*Test.java` with frozen production code; sandbox = resident JVM Java 21, mem_limit 384 MB, pids_limit 512, no network/Docker, <= 2500 ms per-test timeout, source-level library stubs."
core_thesis: >
  Sociable unit testing over real in-process domain clusters, high-fidelity stateful in-memory fakes
  with defensive copying/optimistic locking/rollback, contract tests for fakes, immutable
  Test Data Builders, and multi-step domain invariants are the main Senior/Staff differentiator in
  late-2026 Java hiring; they also fit the InterviewPrep AI sandbox's 384 MB / 512 PID / no-network /
  2500 ms limits on pure JDK 21 with zero extra classloader cost, while mock-heavy isolated tests
  (over-represented in AI-generated tests) are fragile and blind to cross-collaborator mutants.
---

# Digest 07 — Sociable Unit Testing, High-Fidelity Fakes, Refactoring-Resilient Seams (Java 21)

Citations use `(L<n>)` = line number in the prose extract. Nothing below is added beyond the report unless explicitly marked as repo-side context.

## 1. Key Empirical Facts, Versions, and Primary Identifiers (as stated)

### Empirical studies
- **Hora & Robbes, *Are Coding Agents Generating Over-Mocked Tests? An Empirical Study* (MSR '26, Feb/Apr 2026, arXiv:2602.00409)** — 48,563 AI-agent commits, 169,361 test commits, 44,900 mock-adding commits. AI agents add mocks in **36%** of their test commits vs **26%** for humans; **95%** of repos with agentic mock activity rely on the `mock` type; engineers use **fakes 57%** and **spies 51%**. Agents modify tests more actively but over-isolate, producing tests that are easy to auto-generate yet verify real component interactions poorly (L2, L7, L284).
- **Spadini, Aniche, Bruntink, Bacchelli — *To Mock or Not to Mock?* (MSR 2017) & *Mock objects for testing Java systems* (EMSE Vol. 24, June 2019)** — mocks usually appear in the first revision of a test class, persist for the code's lifetime, increase coupling to internals, force rewrites on every production change (L11, L285).
- **Shift Asia review citing *State of AI-assisted Software Development* (2025) + Stack Overflow 2026** — AI adoption positively associated with delivery speed, negatively correlated with release stability; **58%** of developers use AI to write/improve tests, only **48%** trust AI answers when convenient verification exists (L11, L298).
- **SE@Google, Ch. 13 *Test Doubles* / Ch. 14 *Larger Testing*** — *Prefer Realism Over Isolation*; Google deliberately moved away from mass mock-framework use toward real implementations and fakes; defines fake **fidelity** (same return values, exceptions, state transitions; *fail fast* on unsupported branches) (L12, L32, L290).
- **Khorikov four pillars** (regression protection, refactoring resistance, fast feedback, maintainability): mock-isolated tests systematically fail *refactoring resistance*, producing false positives and eroding trust (L12).
- **Rainsberger** — uncontrolled multi-layer "integrated" tests cause combinatorial branch explosion: 10 layers × 4 branches = 4¹⁰ ≈ 10⁶ paths; recommends pairing collaboration tests + contract tests (L266).
- **No independent Metaspace benchmarks** exist in open primary sources for third-party JARs (`assertj-core`, `instancio-core`, `datafaker`) inside a 384 MB isolated classloader, and **no peer-reviewed mutant-kill comparisons** exist between sociable vs isolated tests on Java 21; any `[REAL-CLASSPATH-SPIKE]` needs profiling in the sandbox container first (L4).

### Versions & status as of late 2026
| Item | Status stated | Line |
| --- | --- | --- |
| JEP 468 Derived Record Creation `e with { ... }` | OpenJDK status **Candidate (Preview)**; discussed March 2026 on `amber-spec-experts`; **not available in Java 21 LTS** (only explicit `withX(...)` methods in Java 21) | L4, L59, L104, L276, L286 |
| Instancio 5.5.x (5.5.0/5.5.1) | Java 21 + JUnit 5 branch; `Model`, `withSeed`, `MAX_DEPTH = 8` | L60, L101, L288 |
| Instancio 6.0.0 (RC/release 2026) | Java 17+, **requires JUnit 6** for `instancio-junit`; incompatible with arena JUnit 5 | L4, L60, L101, L275, L288 |
| Datafaker 3.0.0 (released 28 Nov 2026) | Java 17+, new `Selection` provider, thread-scoped `doWith`, `timeAndDate()`, GraalVM metadata; warns of changed dictionaries and provider data order (unsafe for exact-value fixtures) | L61, L102, L289 |
| AssertJ Core 3.27.x (up to 3.27.7) | stable; includes **`byte-buddy`** dependency (confirmed in issue #3946) | L66, L100, L287 |
| AssertJ 4.0.0 (`4.0.0-M1`..`M3`) | milestones revised Nov 2025; baseline Java 17+; removes deprecated 3.x methods | L66, L287 |
| `RecordBuilder` / Naver `Fixture Monkey` | Actively developing ecosystem projects (annotation-processor builder/wither generation; arbitrary managed objects for Java/Kotlin) — not recommended for the frozen-production arena | L63 |
| H2 JAR | ~2.5 MB per forum estimate; pure Java; SQL dialect/locking differs from PostgreSQL | L103 |
| SQLite (`sqlite-jdbc`) | ~10–30 MB RAM (default cache ~8 MB), 50–150 ms cold start, native JNI extraction (JabRef #12708) | L103, L299 |
| Testcontainers (PostgreSQL/Kafka/Redis) | needs Docker + Ryuk; one PostgreSQL container start **3–5 s**, violating `<= 2500 ms` | L105, L273, L299 |

## 2. Competency Taxonomy (L14–L19)

| Axis | Junior L0 / typical AI-agent output | Middle L1 | **Senior L3 (arena target)** | Staff L4+ |
| --- | --- | --- | --- | --- |
| SUT boundary | one class fully isolated; stub all ctor deps | real value objects, stubbed internal policies/calculators | **sociable cluster of real domain objects; doubles only at port boundary** | seam design (Hexagonal/A-Frame), pyramid strategy |
| Storage/gateway ports | primitive stubs / naive `HashMap` without copying | basic in-memory `HashMap` CRUD fake | **high-fidelity fake: defensive copy, version/uniqueness, atomic rollback, deterministic sort** | contract parity fake ↔ real adapter; fake complexity threshold |
| Test data | long ctor calls / copied fixtures | centralized Object Mother with hidden defaults | **composable Test Data Builders / `record` withers exposing only scenario-relevant fields** | domain DSL + fixed-seed controlled generation |
| Assertions | tautological non-null / binding to internal calls | explicit `assertEquals` on individual fields | **observable result, aggregate invariants, domain asserts** | multi-step process invariants; no broad exceptions in recursive comparison |

## 3. Sociable vs Mockist Stance, Test-Double Boundaries, Review Stance

### Sociable vs solitary/mockist
- Terms from Jay Fields (*Working Effectively with Unit Tests*), popularized by Fowler: mockist/London school = module is one class, replace all collaborators; classicist/Detroit school = module is **a unit of observable business behavior**, naturally spanning tightly coupled classes (L22).
- Fowler: much of the "pyramid / honeycomb / testing trophy" debate is terminology — what trophy advocates call integration tests is often sociable unit tests (L22).
- James Shore *Overlapping Sociable Tests*: internal method calls between objects are implementation detail; tests verify only external consequences. Refactoring (extracting a calculator, rewiring discount/tax policy graph, adding transparent caching) keeps sociable tests green; they break only on business-spec change (L27).
- **Narrow sociable tests** (no network/disk boundary): cascade-failure risk is minimal; failure localization via call stack + collaborator's own leaf tests is near-instant. Payoff: kills **deep semantic mutants at collaborator seams** (wrong policy order, lost scale/currency when passing a VO, missing aggregate invariant before delegation) that are invisible when collaborators are stubbed (L28).
- Khorikov dependency taxonomy + Google realism: in-process domain objects (entities, VOs, calculators, policies, FSMs) always real; isolation starts strictly at outgoing ports. Managed dependencies (own DB) → **high-fidelity stateful fake with state-based testing**; unmanaged dependencies (payment gateways, brokers, mail) → **recording fake / hand-written spy at the system boundary** (L23).
- **Nullables (James Shore, popular 2024–2026)** — production classes with `createNull()` factory, embedded stubs, Output Tracking. Effective without mock frameworks in full projects, but requires editing production code (`createNull()` + output interception); under the arena invariant (candidate edits only `*Test.java`) it is unusable unless the kata author pre-built it. Classic hexagonal constructor-injected Java interfaces give full freedom to implement fakes in the test file (L29, L106, L277).
- CQRS caveat: complex analytical reports (groupings, window functions) should NOT be squeezed into Repository/in-memory fakes; move to a separate read layer and test on a real DB (L266).

### Test-double boundary principles (five fidelity properties, L35–L39)
1. **Defensive copying** on input and output (aliasing hides a forgotten `save()`; naive `HashMap` returns the same live reference). Store isolated copy / immutable Java 21 `record` snapshot on `save()`, return a fresh copy per read.
2. **Optimistic locking + uniqueness constraints** (business keys SKU, email, `idempotencyKey`; verify `expectedVersion`, increment, throw domain exception on conflict).
3. **Transaction atomicity / rollback fidelity** — buffer immutable snapshot map on transaction entry, commit only on normal completion, auto-rollback all writes on any `RuntimeException`.
4. **Deterministic query semantics + `Optional`** — explicit sorting before `skip`/`limit`; filter logic for `null` criteria; return `Optional.empty()` not `null`.
5. **Idempotency in gateways/event buses** — track idempotency keys in `Map<String, Result>`, repeat call returns original result without repeating side effect.

### Contract tests & limits of fakes (L44–L49)
- **Fake drift**: a fake encodes the developer's *belief* about the dependency contract (example: fake warehouse rejects reservation on insufficient stock while real SQL forgot the condition → production goes negative). Remedy: **Contract Tests** (SE@Google, Fowler, Rainsberger) — shared port-interface test suite run against both fake and real adapter.
- Java 21 form: abstract test class or JUnit 5 interface with `default` methods. Production: `InMemoryWalletRepositoryContractTest` (ms) vs `PostgresWalletRepositoryContractTest` (integration stage). In-arena: compact `@Nested` contract block doubles as candidate's self-check of fake quality `[IN-SANDBOX-NOW]` (L45; code-index block line 47, 31 lines: `mutatingLoadedAggregateWithoutSaveDoesNotAffectStoredState`, `staleVersionSaveThrowsOptimisticLockException`).
- Relational limits (Esko Luontola, hotel-booking case study 2025): implicit FK chains (`room timeline -> room -> hotel -> hotel chain`); `HashMap` fake easily creates rows with nonexistent `roomId`. JPA/Hibernate specifics (dirty checking, first-level cache, `LazyInitializationException`) are not reproduced by an in-memory fake → fakes need narrow integration tests against a real DB in real projects (L49).

### Code review of production-like test suites / independent test-suite review (implicit but concrete in report)
- Hiring signal: mock-heavy isolated tests are "fined" (штрафуют) at Senior/Staff interviews; the differentiator is choosing the right SUT boundary, designing honest in-memory fakes, and expressive fixtures (L7, L12).
- Rubrics in every blueprint include **static review checks**: no import of a mock framework for internal policies, `TestQualityScanner` compliance, presence of fake self-contract tests, no `Mystery Guest` / tautological `isNotNull()`, meaningful asserts, absence of hardcoded stubs on `QuotaStore`, presence of end-to-end multi-step checks (L176, L197, L218, L239, L260).
- Review heuristics: **ban `ignoringExpectedNullFields()`**; explicitly list technical fields (`id`, `createdAt`) or use a domain assert; reject broad regexes (`".*Amount"`) and `ignoringFieldsOfTypes(...)`; require explicit fields affecting the expected result in the Arrange section; neutral-valid defaults; fixed `withSeed` (L70, L153, L154, L268).
- AI-era review: because AI-generated tests are easy to synthesize, the style itself ceases to signal engineering maturity; agents systematically over-mock (36% vs 26%), hence review must scrutinize boundary choice, fixture transparency, and fake fidelity rather than presence/coverage of tests (L11, L12, L7).

### Assertions guidance (L66–L70)
- `extracting(...)` / `allSatisfy(...)`; custom asserts `extends AbstractAssert<SELF, ACTUAL>`; `usingRecursiveComparison()` only with explicit technical-field exclusions. Domain wrapper `ReceiptAssert.assertReceipt(x)` on pure JDK works without `AbstractAssert` (L96, code-index block line 372: asserts `status`, `total.amount`, `total.currency`, `receiptId` not blank, `cancellationReason()` null).

### Test-data tooling matrix (L55–L63)
| Approach | Verdict |
| --- | --- |
| Object Mother | mature; only for small stable canonical set; hides defaults (`Mystery Guest`), method explosion, shared mutable objects |
| Test Data Builder (Nat Pryce) | industry standard; very high blindness protection, medium boilerplate; no side effects in builders, immutable modifiers |
| Java 21 `record` + explicit withers (vs JEP 468) | high for flat immutable records (3–6 fields); if production record lacks withers, candidate builds wrapper builder in `*Test.java` |
| Instancio 5.5.x | very low boilerplate, deep graphs in one line; risks: `MAX_DEPTH = 8` silent truncation, no seed = non-determinism, random values violate invariants |
| Datafaker 3.0.0 | plausible primitives, no aggregate composition; dictionary/order changes break exact-value fixtures |
- Meszaros smells: *Mystery Guest*, *General Fixture*, *Irrelevant Information*, *Minimal Fixture*, *One Bad Attribute* (L52, L63, L295). Example: Object Mother returning `creditScore = 780`, `income = 120 000` makes a minimum-income-threshold test pass through the premium-scoring branch (L52).
- Arena recommendation: immutable Nat Pryce–style Test Data Builder (`anOrder().withLine(...)`) + *One Bad Attribute*; defaults must be **neutral-valid** (not near discount/rejection/penalty thresholds); every result-affecting attribute explicitly set in Arrange (L63).

## 4. Feasibility Classification Matrix (exact tags preserved) (L89–L106)

| Technique / tool | Exact tag | Notes (sandbox impact, 384 MB / 2500 ms) |
| --- | --- | --- |
| Sociable unit tests of domain clusters (Entities, VO, Policies, State Machines) | `[IN-SANDBOX-NOW]` | pure JDK 21, zero RAM/classloader overhead, units of ms (L91) |
| High-fidelity transactional in-memory fakes (defensive copy, versions, uniqueness, rollback, deterministic sort) | `[IN-SANDBOX-NOW]` | pure JDK 21 (`HashMap`, `List.copyOf`, `record` snapshots); GC cleans between tests (L92) |
| Contract tests for fakes (abstract class or `@Nested` port-parity block) | `[IN-SANDBOX-NOW]` | existing JUnit 5 subset (`@Test`, inheritance or `@Nested`); zero overhead (L93) |
| Recording fakes/spies at unmanaged port boundary (Gateway, EventBus, Outbox) | `[IN-SANDBOX-NOW]` | pure JDK 21 (`ArrayList`, idempotency-key `Map`); removes mock-framework dependency (L94) |
| Test Data Builders (Nat Pryce) + explicit copy/wither methods for Java 21 `record` | `[IN-SANDBOX-NOW]` | pure JDK 21 inside `*Test.java`; instant in-memory `javac`; zero Metaspace load (L95) |
| Domain asserts via lightweight wrapper (`ReceiptAssert.assertReceipt(x)`) | `[IN-SANDBOX-NOW]` | pure JDK 21 over existing `assertThat(...)` stubs; no `AbstractAssert` inheritance needed (L96) |
| `extends org.assertj.core.api.AbstractAssert<SELF, ACTUAL>` | `[GENERIC-STUB-ENHANCEMENT]` | universal stub extension: `actual`, `myself`, `isNotNull()`, `failWithMessage(...)`; small clean source (L97) |
| AssertJ `extracting`, `allSatisfy`, `anySatisfy`, `SoftAssertions.assertSoftly` | `[GENERIC-STUB-ENHANCEMENT]` | universal extension over functional interfaces (`Function`, `Consumer`); no reflection, near-zero memory (L98) |
| AssertJ `usingRecursiveComparison()` (`ignoringFields`, `withEqualsForType`, `ignoringCollectionOrder`) | `[GENERIC-STUB-ENHANCEMENT]` **or** `[REAL-CLASSPATH-SPIKE]` | full graph walk (cycles, records, collections, nested comparators) hard to hand-stub; either universal reflective base-subset stub or real `assertj-core:3.27.7` (L99) |
| Real `assertj-core` 3.27.x (offline JAR in parent classloader) | `[REAL-CLASSPATH-SPIKE]` | loaded once in parent ClassLoader; 3.x pulls `byte-buddy` (issue #3946); Metaspace in 384 MB unmeasured → profile (L100) |
| Instancio 5.5.x (`instancio-core`, `Model`, `withSeed`) | `[REAL-CLASSPATH-SPIKE]` | Java 21 + JUnit 5 compatible (6.0.0 requires JUnit 6); needs reflective access to candidate classes; measure Metaspace (L101) |
| Datafaker 3.0.0 | `[REAL-CLASSPATH-SPIKE]` | locale dictionaries + transitive deps (`commons-lang3`, `libphonenumber`, `jbanking`, etc.); RAM load and cross-version data drift for minimal benefit (L102) |
| Embedded SQL DBs: H2 / SQLite (`sqlite-jdbc`) | `[REAL-CLASSPATH-SPIKE]` *(not recommended)* | H2 ~2.5 MB JAR, dialect/locking gaps; SQLite 10–30 MB RAM, 50–150 ms cold start, JNI native extraction (L103) |
| JEP 468 syntax (`record with { ... }`) | `[OUT-OF-SCOPE-INFRA]` | absent from Java 21 LTS; Candidate (Preview) in 2026 (L104) |
| Testcontainers (PostgreSQL / Kafka / Redis in Docker) | `[OUT-OF-SCOPE-INFRA]` | requires Docker + Ryuk; PG startup 3–5 s > 2500 ms (L105) |
| Pattern `Nullables` (`createNull()` in production code) | `[OUT-OF-SCOPE-INFRA]` *(as candidate choice)* | requires editing immutable production code (L106) |

Contrasting code pairs (L111–L142) — all in standard Java 21 LTS, no preview flags:
1. `[IN-SANDBOX-NOW]` Naive `HashMap` aliasing fake vs transactional fake with defensive copying (assumes mutable `Wallet(id, balance, version, reconstitute)`, `WalletRepository`, `TransactionRunner`; blocks at source lines 145–164 and 166–221; code-index shows `NaiveWalletRepository` vs `InMemoryWalletRepository implements WalletRepository, TransactionRunner` with `WalletSnapshot` record) (L111–L118).
2. `[IN-SANDBOX-NOW]` Opaque Object Mother (fixture blindness) vs immutable Java 21 builder + `record` wither (blocks 225–236, 238–307; `LoanApplicationBuilder`, explicit static wither `withRequestedAmount`, boundary test `rejectsWhenDebtToIncomeExceedsFortyPercentBoundary`: at-boundary `Approved`, over-boundary `Rejected(DTI_EXCEEDED)`) (L120–L126).
3. `[IN-SANDBOX-NOW]` Brittle isolated test (`calculatesTotal_solitaryAntiPattern` expecting `108.00`) vs sociable domain scenario (`calculatesVatOnDiscountedSubtotalRatherThanGrossAmount`: discount `10.00`, tax `18.00` = 20% of 90.00 not 100.00, grand total `108.00`) (L128–L134).
4. `[GENERIC-STUB-ENHANCEMENT]` / `[IN-SANDBOX-NOW]` Leaky recursive comparison (`checkoutProducesValidReceipt_blindRecursiveComparison`) vs domain assert (`ReceiptAssert`, block 372–396) (L136–L142).

## 5. Failure-Mode Catalog — "Looks right, breaks in practice" (L144–L154)

| # | Failure mode | Masking mechanism | Surviving mutant / prod bug | Countermeasure |
| --- | --- | --- | --- | --- |
| 1 | Reference aliasing in `HashMap` fake | stores/returns live mutable reference; service mutates without saving | deleted `repository.save(entity)`; partial mutation before throw | immutable `record` snapshots or defensive copy in `save()` and `find*()` |
| 2 | "Permissive" fake without invariants | `put` silently overwrites duplicates, ignores `version`, unordered `values()` | lost update, duplicate SKU/email, unstable pagination | uniqueness indexes, `version` compare/increment, sort before `skip/limit` |
| 3 | Fake shares the author's illusion | fake contains guard (`stock >= qty`) missing from real SQL | real adapter defect never caught | treat fake as a hypothesis; run shared contract test on real adapter |
| 4 | Fake over-engineering / leaky abstractions | heavy "mini-SQL engine" or generic `GenericInMemoryRepository` without FK/dirty checking | bugs in the fake itself; FK failures, `LazyInitializationException` on real DB | minimal fake for narrow port contract; *fail-fast* on unsupported methods |
| 5 | Leaky `usingRecursiveComparison()` | `ignoringExpectedNullFields()`, broad regexes (`".*Amount"`), `ignoringFieldsOfTypes(...)` | corruption/nullification of accidentally excluded business fields | ban `ignoringExpectedNullFields()` in review; explicit technical fields (`id`, `createdAt`) or domain assert |
| 6 | Fixture blindness & hidden graph truncation | opaque Object Mother (*Mystery Guest*), unseeded generators, silent depth truncation (`MAX_DEPTH = 8`) | boundary mutants (`>` vs `>=`), defects in deep graph nodes | neutral defaults, explicit Arrange fields, fixed `withSeed(...)` |

## 6. The Five L3 Blueprints (all `[IN-SANDBOX-NOW]`, 5 mutants each, L3 threshold `>= 80%` = 4/5, golden = `100%`)

Common protocol: candidate edits only `*Test.java`; frozen Java 21 production code; 100% determinism; `<= 2500 ms`; `<= 384 MB`; no runner hacks; each blueprint targets an orthogonal seam and exactly 5 concrete semantic mutants (L157).

### Blueprint 1 — Sociable pricing/promo cluster: `OrderPricingEngine` (L159–L178) — `[IN-SANDBOX-NOW]`
- **Production code:** 4 real domain classes + 1 narrow outgoing port `CouponRepository`: `Order` (Java 21 `record`: `CustomerTier`, `List<LineItem>`, `Optional<String> couponCode`, `Currency`), `TieredDiscountPolicy` (tier discount + total cap `30%`), `CouponPolicy` (reads `Coupon`, checks min `subtotal`, excluded categories), `VatTaxCalculator` (`RoundingMode.HALF_EVEN`), facade `OrderPricingEngine` → `PricingBreakdown`.
- **Candidate test strategy:** wire engine with **real** policies + only a light `InMemoryCouponRepository`; via composable `OrderBuilder` test end-to-end scenarios: discount/VAT order, 30% cap, excluded coupon categories, banker's rounding.
- **Mutants:** (1) VAT computed on pre-discount `subtotal` — cart `100.00`, discount `10.00`, VAT 20% → tax `18.00` vs `20.00`, total `108.00` vs `110.00`; (2) min-coupon threshold compared against post-loyalty amount — `subtotal = 100.00`, `GOLD` 10% leaves 90.00, coupon from `100.00` must apply; (3) missing `maxDiscountCap = 30%` — `GOLD` 15% + coupon 25% must give 30%, not 40%; (4) excluded category `GIFT_CARD` included in coupon base — mixed cart checks discount only on regular share; (5) `HALF_EVEN` → `HALF_UP` — price `0.50`, VAT 5% (`0.025`): `0.02` vs `0.03`.
- **Runtime/static gates:** no mock-framework import for internal policies; `TestQualityScanner` pass.
- **Dedup claim:** multi-class cluster collaboration + inter-collaborator contracts (computation order, caps, tax base split).

### Blueprint 2 — Transactional wallet transfer + ledger: `WalletTransferService` (L180–L199) — `[IN-SANDBOX-NOW]`
- **Production code:** mutable `Wallet` (`id`, `BigDecimal balance`, `long version`, `debit()`/`credit()`, `reconstitute(...)`); `WalletRepository` (`findById`, `save` throwing `OptimisticLockException`); `LedgerRepository` (`append(LedgerEntry)` uniqueness `(transferId, side)`, `findByWalletId` deterministic sort); `TransactionRunner.executeInTransaction`; `WalletTransferService.transfer(TransferCommand cmd)` (debit, credit, save both wallets, double ledger entry in one transaction).
- **Candidate test strategy:** one transactional in-memory fake with defensive copying of `Wallet`, version checks, ledger uniqueness, atomic rollback of both stores on exception, plus fake **self-contract block**. Scenarios: successful transfer, rollback of debit on credit failure, version conflict, zero/net-zero double entry, self-transfer prohibition.
- **Mutants:** (1) removed `walletRepo.save(source)` after `source.debit(amount)` (naive HashMap shares reference); (2) transfer body outside `transactionRunner.executeInTransaction(...)` — rollback test catches; (3) on `OptimisticLockException` at target wallet service swallows exception and returns success — version bump to target between saves; (4) both ledger entries positive — invariant `sum(entries.signedAmount) == 0` + exact debit/credit check; (5) missing `sourceId.equals(targetId)` — self-transfer preserves balance and version.
- **Runtime/static gates:** review rubric includes no reference aliasing (via built-in mini contract test) and `TestQualityScanner`.
- **Dedup claim:** building a high-fidelity transactional store fake (defensive copy, optimistic locks, rollback) — the only seam where naive `HashMap` fake guarantees mutants #1 and #2 survive.

### Blueprint 3 — Idempotent checkout + transactional Outbox: `CheckoutOutboxService` (L201–L220) — `[IN-SANDBOX-NOW]`
- **Production code:** immutable record `CheckoutOrder` (statuses `PENDING`, `PAID`, `FAILED`); managed ports `OrderRepository`, `OutboxRepository` (`save(OutboxEvent)` unique `eventId`, `findUnpublishedOrdered()`), `TransactionRunner`; unmanaged boundary port `PaymentGateway` (`ChargeResult charge(String idempotencyKey, Money amount)`, `ChargeResult` = `sealed interface` of `Approved`, `Declined`, `GatewayTimeout`). `checkout(String orderId)` synchronously calls gateway with deterministic key, updates order, atomically writes `OrderPaidEvent` to Outbox.
- **Candidate test strategy:** programmable idempotent gateway fake (`FakePaymentGateway` with idempotency table + queued scripted responses) + transactional `InMemoryOrderAndOutboxStore`. Tests: synchronous retry after `GatewayTimeout`, no Outbox event on `Declined`, no double charge on already-`PAID` order.
- **Mutants:** (1) `UUID.randomUUID()` instead of deterministic `orderId` key — two synchronous `checkout(orderId)` calls must show same `idempotencyKey` and exactly 1 unique operation; (2) Outbox event written on `ChargeResult.Declined` — `outbox.findUnpublishedOrdered().isEmpty()`; (3) `GatewayTimeout` moves order to terminal `FAILED` instead of keeping `PENDING` — next call with `Approved` must reach `PAID`; (4) repeat `checkout(orderId)` on `PAID` calls gateway and duplicates event — exactly 1 gateway log record + 1 Outbox event; (5) `OrderPaidEvent` contains `subtotal` without delivery cost or wrong currency — assert full payload (`hasSize(1)` is insufficient).
- **Runtime/static gates:** clear separation of managed state vs boundary recording fake without brittle mock-framework binding.
- **Dedup claim:** unmanaged gateway boundary contract, idempotency, transactional consistency with Outbox — fully synchronous, no network servers, no async timers/Awaitility.

### Blueprint 4 — Insurance underwriting deep graph + fixture-blindness defense: `UnderwritingDecisionEngine` (L222–L241) — `[IN-SANDBOX-NOW]` *(optionally `[GENERIC-STUB-ENHANCEMENT]` if `extends AbstractAssert`)*
- **Production code:** deep graph of 6 immutable records and `sealed interface`s: `PolicyApplication(Applicant, PropertyAsset, CoverageRequest, List<ClaimHistory>)`; result `UnderwritingDecision` (`Approved(Money annualPremium, Money deductible, RiskBand band)`, `ReferredToManualReview(Set<ReferralReason>)`, `Declined(Set<DeclineReason>)`); real rule cluster `AgeRiskRule`, `FloodZoneRule`, `ClaimsFrequencyRule`, `PremiumCalculator`; pure `UnderwritingDecisionEngine.evaluate(PolicyApplication app, LocalDate evaluationDate)`.
- **Candidate test strategy:** composable immutable Test Data Builders (`aPolicyApplication().withApplicant(...).withClaims(...)`) with neutral-valid defaults + domain assert `DecisionAssert`. All boundary dates explicit relative to passed `LocalDate evaluationDate` (100% deterministic, no system clock).
- **Mutants:** (1) early return on first decline reason loses others — 2 violations (flood zone + excessive claims), assert `containsExactlyInAnyOrder(FLOOD_ZONE, EXCESSIVE_CLAIMS)`; (2) priority inverted so `Refer` overrides hard `Decline` — one Decline factor + one Refer factor must yield `Declined`; (3) strict `<` instead of `<=` at 36-month claim-window boundary — claims explicitly at `evaluationDate.minusMonths(36)` and `minusMonths(37)`; (4) `RiskBand.HIGH` surcharge not applied to `deductible` — `DecisionAssert` checks `annualPremium`, `deductible`, `RiskBand` jointly; (5) age coefficient multiplied by `coverageAmount` instead of base rate — test-built comparison of two different coverage amounts reveals distortion.
- **Runtime/static gates:** no *Mystery Guest*, no tautological `isNotNull()`; `TestQualityScanner` confirms assert substance.
- **Dedup claim:** Java 21 complex graph construction via builders, eliminating fixture blindness, exhaustive `sealed`-result checks — distinct from stateful DB fakes and mock katas.

### Blueprint 5 — Multi-step subscription lifecycle + quota store: `SubscriptionLifecycleService` (L243–L262) — `[IN-SANDBOX-NOW]`
- **Production code:** aggregate `Subscription` FSM (`TRIAL -> ACTIVE -> PAST_DUE -> SUSPENDED -> CANCELLED`) with tiers (`FREE`, `PRO`, `ENTERPRISE`); managed ports `SubscriptionRepository` (single active subscription per `tenantId`, history sorted by start date) and `QuotaStore` (`consume(tenantId, resource, units)`, `updateLimit(tenantId, newLimit)`, `currentUsage(tenantId)`); unmanaged `BillingPort` (`createProrationCharge(...)`). Service coordinates activation, upgrade, quota consumption, overdue, cancellation.
- **Candidate test strategy:** two consistent in-memory fakes (`InMemorySubscriptionRepository` with unique active-per-tenant index; `InMemoryQuotaStore` with hard balance check) + recording `RecordingBillingPort`. Tests are **multi-step domain scenarios** verifying state-transition invariants and cross-port consistency.
- **Mutants:** (1) `FREE -> PRO` upgrade resets accumulated usage to 0 — consume 80 of 100 (`FREE`) → upgrade `PRO` (limit 500) → remaining must be `420`, not `500`; (2) quota consumption allowed in `SUSPENDED` — chain `ACTIVE -> PAST_DUE -> SUSPENDED` → `consume()` rejected, `currentUsage` unchanged; (3) cancel from `TRIAL -> CANCELLED` wrongly creates `BillingPort` charge — `RecordingBillingPort` proves no charge on trial cancel and exact prorated charge on `ACTIVE` upgrade; (4) second parallel `ACTIVE` subscription for same `tenantId` allowed — repeated activation on uniqueness-enforcing fake checks domain rejection; (5) illegal transition from terminal `CANCELLED` back to `PAST_DUE`/`ACTIVE` — post-terminal step asserts `IllegalStateTransitionException` and repository state unchanged.
- **Runtime/static gates:** no hardcoded stubs on `QuotaStore`; presence of end-to-end multi-step checks; `TestQualityScanner`.
- **Dedup claim:** multi-step FSM invariants and cross-port consistency (`SubscriptionRepository` + `QuotaStore` + `BillingPort`) — the only scenario checking temporal coherence of a business-command sequence.

## 7. Contradictions, Trade-offs, and Root Causes for the 384 MB / 512 PID / No-Network / 2500 ms Sandbox (L264–L278)

### Open tensions
1. **When does a fake become too complex to maintain?** SE@Google: fakes pay off when created at the root of an inaccessible dependency and owned by its team. Counterpoint (Luontola 2025): fake DAOs accumulate duplicated queries, leaky abstractions, and contract-test upkeep; Shore prefers embedded stubs for low-level infrastructure wrappers. Rainsberger: multi-layer integrated tests explode combinatorially (4¹⁰). **Practical consensus (Java 21):** in-memory fake of **40–80 lines** is ideal for narrow aggregate ports (3–5 methods with clear invariants); complex reports belong in a CQRS read layer tested on a real DB (L266).
2. **In-memory fake vs embedded DB (H2/SQLite) vs Testcontainers:** outside the sandbox, Testcontainers is the 2026 industry standard for data-layer integration because H2/SQLite mask dialect gaps, missing types (`JSONB`), locking and migration differences. Inside the sandbox Testcontainers is impossible (no Docker; PG start 3–5 s > 2500 ms), and H2/`sqlite-jdbc` would add a false illusion of a "real DB" at the cost of ~10–30 MB RAM + JNI extraction (SQLite) and would shift kata focus from domain seams to DDL scripts (L267).
3. **`usingRecursiveComparison()` vs explicit/custom asserts:** convenient for large `equals()`-less structures, but `ignoringExpectedNullFields()` abuse systematically lowers mutant sensitivity. Prefer explicit invariant checks + domain wrappers (or `AbstractAssert` after universal stub extension); allow recursive comparison only with short explicit technical-field exclusions (`id`, `createdAt`) (L268).

### Rejected alternatives (L271–L278)
| Rejected | Reason |
| --- | --- |
| Testcontainers/Docker for L3 katas | violates no-Docker/no-network; PG start 3–5 s > 2500 ms |
| Embedded H2 / `sqlite-jdbc` in sandbox | no PostgreSQL parity; memory/JNI risk; drifts kata to JDBC/DDL setup |
| Instancio 6.0.0 | `instancio-junit` 6.0 needs JUnit 6 (incompatible with arena JUnit 5); only `5.5.x` allowed for a spike |
| `e with { ... }` (JEP 468) in kata code | does not compile on Java 21 LTS |
| `Nullables` (`createNull()`) as candidate task | requires production-code edits (frozen) |
| Pre-supplied `GenericInMemoryRepository<T, ID>` in stubs | devalues the core tested skill (defensive copy, uniqueness, transactional rollback) and invites leaky abstractions |

### Root-cause stance mapped to sandbox limits
- **Zero classloader/Metaspace overhead path:** everything core (sociable clusters, transactional fakes, contract `@Nested`, recording spies, builders/withers, domain wrapper asserts) is pure JDK 21 → no new JARs, no reflection, no risk inside 384 MB (L83, L91–L96).
- **Hard runtime ceilings:** per-test `<= 2500 ms` rules out container starts (3–5 s) and SQLite cold start (50–150 ms per instantiation is a meaningful slice, plus JNI extraction); 384 MB RAM + 512 PIDs rule out embedded DBs and any network/daemon dependency; determinism rules out Wall-clock dates/random UUIDs (Blueprint 4 fixes `evaluationDate`; Blueprint 3 requires deterministic `orderId` idempotency key) and fixed seeds/neutral defaults combat fixture blindness.
- **Only measured-expansion candidates** are `[REAL-CLASSPATH-SPIKE]` (real `assertj-core` 3.27.x with `byte-buddy`, Instancio 5.5.x, Datafaker 3.0.0) — unmeasured Metaspace risk, so profile first (L4, L100–L102).
- **Stub-extension middle path:** `[GENERIC-STUB-ENHANCEMENT]` items (`AbstractAssert` base, `extracting`/`allSatisfy`/`anySatisfy`/`SoftAssertions.assertSoftly`, maybe a reflective `usingRecursiveComparison` subset) are universal, kata-agnostic stub source extensions with negligible memory (L97–L99).
- **Kata-author obligations:** frozen production code must expose 4 clean seams — (1) all ports/policies injected via public constructor (no internal `new`, no static singletons); (2) narrow domain-language port interfaces without ORM/JDBC types; (3) safe aggregate cloning/reconstruction (`record` snapshots, copy-constructor, `reconstitute(...)` factory) so candidates can implement defensive copying; (4) explicit `TransactionRunner` boundary instead of Spring `@Transactional` proxies (L75–L80).

## 8. What to Reuse in InterviewPrep AI

> Repo-side mapping only (not claims from the report). Existing arena SSOT: `docs/architecture/specs/02_TESTING_AND_MUTATION_ARENA.md`, stage plan: `docs/roadmap/wave_12_platform_code_and_uiux_actualization/STAGE_02_MUTATION_TESTING_ARENA.md`, services in `backend/src/services/sandbox/` (`JvmExecutionService.ts`, `TestQualityScanner.ts`, `AstSecurityScanner.ts`, `JvmMutationEngine.ts`).

1. **New L3 kata blueprints (highest-value reuse):** the five blueprints map directly onto the arena's "candidate edits `*Test.java` only + frozen Java 21 production + 5 manifest mutants + `>= 80%` L3 gate" format. Blueprints 2 and 3 (wallet transfer + checkout Outbox) fit existing financial/idempotency themes; Blueprint 5 (subscription FSM + quota) extends current state-machine/rate-limiter tier; Blueprint 4 (underwriting sealed-interface graph) is a pure builder/fixture-blindness kata. Each blueprint already names `TestQualityScanner` as a static gate.
2. **Port/seam contract for kata production code:** enforce the report's 4 seams (L75–L80) as a kata-author checklist so candidates can implement fakes without reflection — public constructor injection, narrow domain port interfaces, `reconstitute(...)`/record snapshots for defensive copying, explicit `TransactionRunner`. This also avoids needing Spring proxies in katas.
3. **Anti-mock review signals for `TestQualityScanner` / rubric:** encode the report's review heuristic — ban `ignoringExpectedNullFields()`, flag `ignoringFieldsOfTypes` / broad regex field patterns, require observable-result/state assertions and explicit Arrange on result-affecting fields, reject mock-framework imports for in-process policies, require a mini contract test block for fakes, and detect Object Mother defaults near thresholds. Keep existing checks (`Thread.sleep`, missing assertions, over-mocking) intact.
4. **Stub strategy (no new JARs first):** implement domain-wrapper asserts (`ReceiptAssert`-style) and the `AbstractAssert`/`extracting`/`allSatisfy`/`anySatisfy`/`SoftAssertions.assertSoftly` universal stub extensions (`[GENERIC-STUB-ENHANCEMENT]`) before considering `assertj-core` 3.27.x (`byte-buddy`) or Instancio 5.5.x `[REAL-CLASSPATH-SPIKE]`; skip Datafaker, H2/SQLite, Testcontainers, Nullables, JEP 468 syntax, and do not pre-ship a `GenericInMemoryRepository` stub.
5. **Determinism & test-time hygiene:** blueprint patterns reinforce existing time-virtualization invariants (`LocalDate evaluationDate` parameter instead of `now()`, deterministic `orderId` idempotency keys, fixed seeds, neutral-valid builder defaults) and stay within 2500 ms / 384 MB / 512 PIDs with zero network.
6. **Failure-mode catalog as review checklist:** the 6 "looks right, breaks in practice" modes (aliasing, permissive fake, author-illusion fake, over-engineered fake, leaky recursive comparison, fixture blindness) can become reviewer guidance and `/code-review` prompts for candidate submissions, and root-cause language for the testing-arena domain spec.
7. **Reusable mutant taxonomy:** the 25 mutants (5 per blueprint) are concrete semantic mutants at collaborator seams (wrong tax base, wrong cap, rounding mode, missing `save`, missing transaction, swallowed optimistic lock, sign error in double entry, self-transfer guard, random idempotency key, outbox on decline, timeout handling, duplicate checkout, payload field, early-return losing reasons, priority inversion, `<` vs `<=` at 36 months, deductible not adjusted, coefficient multiplied by amount, usage reset on upgrade, consume while suspended, billing on trial cancel, duplicate active subscription, illegal post-terminal transition) — directly usable as `manifest.mutants` seeds.

## 9. Primary Sources Cited (L282–L299)

- Andre Hora, Romain Robbes — *Are Coding Agents Generating Over-Mocked Tests? An Empirical Study* (MSR '26, Feb/Apr 2026) — https://arxiv.org/abs/2602.00409
- Davide Spadini, Mauricio Aniche, Magiel Bruntink, Alberto Bacchelli — *To Mock or Not to Mock?* (MSR 2017); *Mock objects for testing Java systems* (EMSE Vol. 24, June 2019) — https://www.researchgate.net/publication/318123668_To_Mock_or_Not_to_Mock_An_Empirical_Study_on_Mocking_Practices
- OpenJDK Project Amber — *JEP 468: Derived Record Creation (Preview)* & `amber-spec-experts` (March 2026) — https://openjdk.org/jeps/468
- AssertJ Core docs 3.27.x / 4.0 migration guide — https://docs.assertj.dev/assertj-core/3.27/assertions-guide/recursive-comparison.html
- Instancio releases — https://github.com/instancio/instancio/releases
- Datafaker *Release 3.0.0* (28 Nov 2026) — https://www.datafaker.net/releases/3.0.0/
- *Software Engineering at Google* Ch. 13 Test Doubles, Ch. 14 Larger Testing — https://abseil.io/resources/swe-book/html/ch13.html
- Google Testing Blog — *Fake Your Way to Better Tests* / *Don't Overuse Mocks* / *Don't Mock Types You Don't Own* (2013 / July 2020) — https://testing.googleblog.com/2013/06/testing-on-toilet-fake-your-way-to.html
- Martin Fowler — *UnitTest* & *ContractTest* (Bliki) — https://martinfowler.com/bliki/UnitTest.html / https://martinfowler.com/bliki/ContractTest.html
- Vladimir Khorikov — *Unit Testing Principles, Practices, and Patterns* & blog (2019 / Dec 2021) — https://khorikov.org/posts/2021-12-06-unmanaged-dependencies-docker/
- James Shore — *Testing Without Mocks: A Pattern Language* (2023–2024) — https://www.jamesshore.com/v2/projects/nullables/testing-without-mocks
- Gerard Meszaros — *xUnit Test Patterns* (*Obscure Test*, *Minimal Fixture*, *Creation Method*) — http://xunitpatterns.com/Obscure%20Test.html
- Nat Pryce (via Mark Seemann / TU Delft) — *Test Data Builders* (2007; reviews 2015–2017) — https://blog.ploeh.dk/2017/08/15/test-data-builders-in-c/
- Esko Luontola — *Taming Backend Complexity* (2025) — https://www.luontola.fi/articles/2025/taming-backend-complexity/
- Shift Asia (citing Stack Overflow 2026, *State of AI-assisted Software Development* 2025) — https://shiftasia.com/column/the-test-pyramid-how-to-balance-unit-integration-and-end-to-end-testing/
- JabRef Engineering Issue #12708 & QA Skills Testcontainers Guide (2025–2026) — https://github.com/JabRef/jabref/issues/12708 / https://qaskills.sh/blog/testcontainers-docker-integration-testing
