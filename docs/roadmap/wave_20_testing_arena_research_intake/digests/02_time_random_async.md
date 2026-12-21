---
report_title: "Deterministic Testing of Time, Randomness, Async Workflows, and Resilience Patterns in Java 21"
source_file: "docs/roadmap/wave_20_testing_arena_research_intake/reports_prose/02_Deterministic-Testing-of-Time_-Randomness_-Async-Workflows_-.prose.md"
source_line_count: 326
code_index_file: "docs/roadmap/wave_20_testing_arena_research_intake/reports_prose/02_Deterministic-Testing-of-Time_-Randomness_-Async-Workflows_-.code-index.md"
code_index_line_count: 168
export_origin: "https://gemini.google.com/app/e6ab020640582df5 (exported 2026-12-19T15:37:26.517Z; prose L325-326)"
digest_mode: "read-only research intake; no repo code modified"
core_thesis: "Control every ambient input through explicit seams and advance virtual time on a single thread rather than waiting on wall-clock timers (L2)."
---

# 02 — Deterministic Testing of Time, Randomness, Async Workflows & Resilience Patterns (Java 21)

> All `L###` citations are line numbers in the **prose extract**, not this digest. Code-snippet line refs (e.g. `L74-158`) are the extract's code-block markers; the `.code-index.md` supplies the truncated member signatures.

**Report map:** thesis/verdict `L1-4` · hiring taxonomy `L6-19` · feasibility matrix `L21-49` · time/DST `L51-78` · randomness/UUID `L80-100` · async/virtual time `L102-130` · resilience/idempotency/outbox `L132-160` · failure catalog `L162-175` · five blueprints `L177-278` · contradictions `L280-296` · sources `L298-321`.

---

## 1. Core Thesis and Sandbox Envelope

The report's single architectural principle is stated in `L2`: **control every ambient input through explicit seams and advance virtual time on a single thread instead of waiting on wall-clock timers.** Every technique is graded against four hard Arena boundaries (`L22`):

1. Candidates edit `*Test.java` only.
2. Execution is inside a **resident 384 MB / 512 PID Java 21 JVM** using isolated classloaders.
3. **No external network and no Docker runtime.**
4. **Hard 2500 ms wall-clock timeout per test.**

The report's decisive practical conclusion (`L4`): the vast majority of high-signal L3 determinism/resilience katas — **including all five blueprints** — are executable today as `[IN-SANDBOX-NOW]` using JDK 21 primitives plus constructor-injected seams. Three general-purpose stub upgrades (`[GENERIC-STUB-ENHANCEMENT]`) close the Awaitility 4.4.0 and `MutableClock` gaps with zero external infrastructure. Real offline JARs (`[REAL-CLASSPATH-SPIKE]`) cost only **125.9–281.9 KB disk per bundle**, but **no published live metaspace/RSS benchmark inside a 384 MB resident sandbox exists** — an in-container measurement is mandatory before adopting real JARs (`L4`).

---

## 2. Key Empirical and Numeric Facts

| # | Fact | Value as stated in report | Line |
|---|---|---|---|
| 1 | Awaitility out-of-box timeout | **10,000 ms** — "four times the sandbox ceiling" | L2 |
| 2 | Deterministic capped backoff, `base=100 ms`, 5 retries | **3,100 ms** real (`100+200+400+800+1600`) | L2, L141 |
| 3 | Same, `base=250 ms` / 4 retries; `base=500 ms` / 3 retries | **3,750 ms**; **3,500 ms** | L141 |
| 4 | Luo et al. (FSE 2014) corpus | **201** flaky-test fix commits across **51** Apache projects | L7 |
| 5 | Flake root-cause split | async-wait **45%**, concurrency **20%**, test-order **12%** | L7 |
| 6 | Flaky from day one | **78%** of classified flaky tests defective when first written | L7 |
| 7 | Async-wait fixes via explicit condition | **54%** | L7 |
| 8 | Google Testing Blog (2017) CI telemetry | **63,000 of 4.2 M** weekly tests (1.5%); **0.5%** small → **14%** large; **1 in 6** newly flaky tracked to a real change was a production bug | L7 |
| 9 | Memon et al. (2017), secondary | **16%** of inventory flaky over time; **84%** of pass→fail transitions involve a flake; **2–16%** of CI compute on reruns | L7 |
| 10 | Leinen et al. (ICST 2024), via Mendral | **≥2.5%** of productive dev time (1.1% investigate + 1.3% repair); **$375,000/yr** for 75 engineers at $200 k loaded | L7 |
| 11 | Bitrise Mobile Insights 2025, via TestDino | **>10 M** builds; teams with flakiness **10% (2022) → 26% (2025)** | L7 |
| 12 | Stack Overflow aggregate, via Diffie | **59%** sometimes ignore CI failures because of flaky history | L7 |
| 13 | Green-build math `(1-p)^n` | 0.05% × 2,000 tests → **63.2%** false red; 0.03% × 4,000 → **69.9%** | L8 |
| 14 | IANA TZDB release used | **2026f, 27 Oct 2026**, **312 zones** in `zone1970.tab` | L58 |
| 15 | NY spring-forward gap | **2026-03-08**: `02:00 EST (−05:00)` → `03:00 EDT (−04:00)`; `02:30` → `03:30−04:00`; `getValidOffsets` empty | L62 |
| 16 | Midnight gap (`atStartOfDay` trap) | `America/Sao_Paulo` **2018-11-04**: DST at `00:00`, `−03:00 → −02:00`; `atStartOfDay` → `01:00−02:00` | L63 |
| 17 | NY fall-back overlap | **2026-11-01**: `01:00–01:59` occurs twice, `EDT(−04:00)` then `EST(−05:00)`; two valid offsets | L64 |
| 18 | Sub-hour DST | `Australia/Lord_Howe` **2026-04-05** `02:00 +11:00 → 01:30 +10:30`; **2026-10-04** `02:00 +10:30 → 02:30 +11:00` | L65 |
| 19 | `Period` vs `Duration` drift | From `2026-10-31T09:00−04:00[America/New_York]`: `plus(Period.ofDays(1))` = `2026-11-01T09:00−05:00` (**25 h**); `plus(Duration.ofDays(1))` = `2026-11-01T08:00−05:00` (**24 h**) | L66 |
| 20 | Month-end / leap clamp | `2026-01-31 → 2026-02-28`; `2028-02-29.plusYears(1) → 2029-02-28`; `MONTHS.between(2026-01-31, 2026-02-28) = 0`; chained `plusMonths(1)` drifts `Jan 31 → Feb 28 → Mar 28` | L67 |
| 21 | Far-epoch anchor rule | `2020-02-29T01:30:00Z` → `America/New_York` = **2020-02-28**, `Pacific/Auckland` (UTC+13) = **2020-02-29**; no single host TZ satisfies both | L70 |
| 22 | Legacy `java.util.Random` period | **2^48** (LCG) | L83 |
| 23 | `L64X128MixRandom` | **192 state bits**, 64-bit LCG + 128-bit Xoroshiro + Doug Lea mixer; **non-thread-safe** | L28, L83 |
| 24 | Generator jump/leap magnitudes | `JumpableGenerator.jump()` ≈ **2^64** steps; `LeapableGenerator.leap()` ≈ **2^128** | L83 |
| 25 | `RandomGeneratorFactory.create(long)` hazard | Java 21 **silently falls back to unseeded `create()`**; JDK 23 throws (`JDK-8332476` / `JDK-8332478`) | L84 |
| 26 | `RandomGenerator.getDefault()` instability | Algorithm not specified across releases (e.g. `L32X64MixRandom` on some JDK 17 builds) | L84 |
| 27 | RFC 9562 §5.7 layout | 48-bit `unix_ts_ms` (valid to **10889-08-02T05:31:50.655Z**), 4-bit version `0b0111`, 12-bit `rand_a`, 2-bit variant `0b10` (→ `variant() == 2`), 62-bit `rand_b` | L87 |
| 28 | Method 1 rollover guard | Clear high bit so **≥ 2,048 values remain per ms**; Methods 2 and 3 also defined (§6.2) | L87 |
| 29 | `UUID.compareTo()` signed defect | `JDK-7025832` / `JDK-8368903`; MSB bit 0 stays `0` until **2^47 ms = 6429-10-17T02:45:55.328Z**; signed `0x0000…0001 > 0x8000…0001` | L91 |
| 30 | Jitter invariants, `U[0,1600]`, n=1,000 | mean **800.0**, σ **461.9**, SE **14.61**, 5σ band **[727.0, 873.0]**, ≈**744** distinct of 1,601 buckets, assert **>500** distinct | L92 |
| 31 | Awaitility versions | **4.4.0 released 2026-11-27**; `spring-boot-starter-test` bundles **4.3.0** | L105 |
| 32 | Awaitility defaults | `atMost` **10,000 ms**, `pollInterval` **100 ms fixed**, `pollDelay` **100 ms** | L106 |
| 33 | Awaitility Arena config | `pollDelay(ZERO).pollInterval(10 ms).atMost(800 ms)` | L106 |
| 34 | `during` inequality | `atMost − pollDelay > during` must strictly hold; omitted `atMost` + `during(10s)` = **20 s** | L107 |
| 35 | Resilience4j clock seam | **2.3.0+** public `CircuitBreakerConfig.Builder.clock(Clock)`; current **2.4.0 (March 2026)**; Issue **#2234** | L3, L148 |
| 36 | Attempt-count divergence | Resilience4j `maxAttempts(3)` = 1 initial + **2** retries; Spring 7 / Boot 4 `@Retryable(maxRetries=3)` = 1 + **3** = **4** calls | L145 |
| 37 | Unseedable library jitter | `IntervalFunction.ofExponentialRandomBackoff` calls `Math.random()` internally | L145 |
| 38 | Idempotency draft | `draft-ietf-httpapi-idempotency-key-header-09`, **2026-11-21**: 409 concurrent, 422 payload mismatch, 5xx release, TTL expiry | L3, L151 |
| 39 | Outbox fault-suite cost | 4 crash/poison scenarios in **< 5 ms**, zero brokers | L152 |
| 40 | Disk footprints | Awaitility 4.3.0 **97.6 KB/76 classes** + Hamcrest 3.0 **126.4 KB/108** = **224.0 KB**; Resilience4j `core` 89.0 + `circuitbreaker` 81.0 + `retry` 42.0 + `slf4j-api` 69.9 = **281.9 KB**; uuid-creator **135.0 KB**; JUG 5.2.0 56.0 + slf4j 69.9 = **125.9 KB**; threeten-extra **280.5 KB/112 classes**; reactor-core **1.9 MB/980 entries** + reactor-test 133.0 = **2,078.6 KB**; jqwik-api **270.0 KB** | L35-40 |

---

## 3. Feasibility Tag Inventory (every tagged item in the report)

### `[IN-SANDBOX-NOW]` — zero wall-clock wait, 0 KB, 0 threads

| Technique | Verdict / note | Line |
|---|---|---|
| JDK 21 `Clock`, `InstantSource`, `ZoneRules`, `ZonedDateTime` | Primary foundation for all time/DST/billing/TTL katas | L26 |
| Test-side `MutableClock` (`Clock` subclass) + monotonic `Ticker` (`LongSupplier`) | Immediately usable; promote to shared stub | L27 |
| `RandomGenerator`, `SplittableGenerator`, `RandomGeneratorFactory` | Primary API for seeded jitter, UUID v7, fault worlds | L28 |
| Fixed-prod RFC 9562 UUID v7 generator (§6.2 Method 1/2) | Ideal L3 kata: bit layout, monotonicity, rollback, rollover | L29 |
| Discrete-event `VirtualScheduler` / `Sleeper` (`Consumer<Duration>`) / tick loop | Preferred over wall-clock polling; **0 background threads** | L30 |
| Scripted deterministic fault doubles (in-memory queue / seeded world) | "Cleaner and more expressive than Mockito stub chains" | L31 |
| Existing custom Awaitility stub (`atMost`, `until`, `untilAsserted`) | Keep only for true cross-thread effects, `atMost ≤ 1000 ms` | L32 |
| Four-double virtual-time wiring (virtual clock, seeded RNG, virtual scheduler, scripted fault double) | Runs entire workflow on the JUnit thread | L114 |
| Blueprints 1–5 | See §4 | L181, L201, L221, L241, L261 |

### `[GENERIC-STUB-ENHANCEMENT]` — highest ROI, pure Java, 0 extra threads

| Item | Required surface | Line |
|---|---|---|
| Awaitility 4.4.0 parity hardening | `pollDelay`, `pollInterval`, `atLeast`, `during`, `failFast(String, Callable)`, `failFast(String, ThrowingRunnable)`, `onTimeout(Consumer<TimeoutEvent>)`, `untilOrTimeout`, `pollInSameThread()`; **cap implicit `atMost` at 1500 ms**; never mutate `Thread.setDefaultUncaughtExceptionHandler` | L33, L47 |
| Shared `MutableClock` | `Clock` over `AtomicReference<Instant>` so `withZone(...)` observes later `advance`/`setInstant` | L34, L48 |
| Single-threaded `VirtualScheduler` | Priority queue keyed by `(scheduledNanos, monotonicSequence)`; `advanceBy`, `runUntilIdle`, `pendingTaskCount`; modeled on jMock `DeterministicScheduler` + Tickloom tick loop | L34, L49 |
| Placement | All three under `backend/src/services/sandbox/runner/stubs` | L45 |

### `[REAL-CLASSPATH-SPIKE]` — offline JAR, needs in-container RSS/metaspace measurement

| Bundle | Risk / verdict | Line |
|---|---|---|
| Awaitility 4.3.0/4.4.0 + Hamcrest 3.0 | **High unless overridden** (10 s default); +1 poll thread per await; global `UncaughtExceptionHandler` mutation. Only viable with `doNotCatchUncaughtExceptionsByDefault()`, `setDefaultTimeout(1500ms)`, `Awaitility.reset()` | L35 |
| Resilience4j `core`+`circuitbreaker`+`retry`+`slf4j-api` | **Low** for CircuitBreaker with injected `Clock` + `automaticTransition=false`; **High** for synchronous `Retry` sleeps; **0 threads** | L36 |
| `uuid-creator:6.1.1` / `java-uuid-generator:5.2.0` | Lightweight, 0 threads; fixed-prod RFC 9562 code yields **richer semantic mutants** than wrapping a library | L37 |
| `threeten-extra:1.8.0` `MutableClock` | **Rejected** — 280.5 KB for behavior a 0 KB stub matches | L38, L294 |
| Reactor `StepVerifier.withVirtualTime` | **Rejected** — 2,078.6 KB and global `Schedulers` hook mutation in a 384 MB JVM | L39, L293 |
| jqwik 1.10.x | **Rejected** — separate `TestEngine`, default `tries=1000` + shrinking can exceed 2500 ms; emulate with `@ParameterizedTest` + `@ValueSource` | L40 |

### `[OUT-OF-SCOPE-INFRA]` — structurally incompatible with the resident sandbox

| Item | Reason | Line |
|---|---|---|
| JDK 26 `UUID.ofEpochMillis(long)` (`JDK-8334015`) | Java 21 baseline; **no same-ms counter monotonicity** (fills all 74 bits with CSPRNG) | L41, L295 |
| OpenDST (`--patch-module`), CMU Fray (native agent), Camel `camel-test-dst` | JVM startup hooks; 100s–1000s of schedules vs. single 2500 ms run; violates isolated-classloader model. **Adopt their explicit-seam patterns only** | L42, L291-292 |
| Antithesis hypervisors, Testcontainers, WireMock, Toxiproxy, real network/brokers | **Fatal** — container startup + real TCP/NTP breaches 2500 ms; violates no-Docker/no-network/384 MB/512 PID | L43, L296 |

---

## 4. Five L3 Kata Blueprints

Shared contract (`L178`): fixed self-contained Java 21 production code, **well under 50 ms**, **zero `Thread.sleep`**, **100% mutant kill on 5 semantic mutants**, and explicit non-overlap with the **4 existing Awaitility katas** plus the "upcoming" Mockito `mockStatic` UUID/Instant and cascading-retry katas. Grading: **L3 pass 80% (4/5), golden 100% (5/5)**.

### Blueprint 1 — `BillingCutoffScheduler` `[IN-SANDBOX-NOW]`
- **Production code** (`L180-185`, 52 lines): `Clock`-injected scheduler with `billingDateForCycle(anchorDate, cycleIndex)`, `resolveCutoff(billingDate, localCutoffTime)`, `isPastGraceDeadline(...)`, `nextDailyRenewal(previousRenewal)`, `todayInBillingZone()` (signatures: code-index L106-112).
- **Candidate strategy** (`L186`): 6 behaviors — (1) anchor-31 clamp `2026-02-28` / leap `2028-02-29` / rebound `2026-03-31`; (2) spring-forward `2026-03-08 02:30` → `03:30−04:00` and Lord Howe `2026-10-04 02:15` → `02:45+11:00`; (3) fall-back `2026-11-01 01:30` → `−05:00` (`06:30Z`), not `−04:00`; (4) grace boundary `false` at exact deadline, `true` at `+1 ns`; (5) `nextDailyRenewal` keeps wall-clock `09:00` (25 h); (6) `todayInBillingZone` = `2020-02-28` NY vs `2020-02-29` Auckland.
- **Mutants** (`L191-195`): **M1** `LocalDate.now()` instead of `LocalDate.now(clock)` → far-epoch opposing-zone kill; **M2** missing `withLaterOffsetAtOverlap()` → offset/`Instant` assert; **M3** `Duration.ofDays(1)` instead of `Period.ofDays(1)` → 25 h vs 24 h; **M4** `>=` instead of strict `>` → exact-deadline assert; **M5** sequential `plusMonths(1)` instead of anchor+index → `2026-03-31` vs drifted `2026-03-28`.
- **Runtime risk**: pure synchronous, 0 threads (`L26-27`); **no per-blueprint budget stated beyond the shared < 50 ms preamble (`L178`)**. Residual risk is host tzdb/TZ dependence, neutralized by far-epoch + opposing non-UTC zones (`L70`). Rubric requires `TestQualityScanner` pass and asserting both `ZoneOffset` and `Instant` (`L197`).

### Blueprint 2 — `MonotonicUuidV7Generator` `[IN-SANDBOX-NOW]`
- **Production code** (`L200-205`, 46 lines): ctor `(InstantSource clock, RandomGenerator random)`; `synchronized UUID next()`; constants `MAX_TS_48 = 2^48−1`, `MAX_COUNTER_12 = 0xFFF`, `SEED_GUARD_MASK = 0x7FF` (code-index L115-120).
- **Candidate strategy** (`L206`): seed `L64X128MixRandom.create(1337L)` + boundary RNG returning max seed `0x7FF`; 6 behaviors — version `7`/variant `2`/extracted 48-bit `(msb >>> 16)`; **500** same-ms IDs strictly unsigned-increasing; clock stepped back **2,000 ms** pins `lastTimestampMs`; **2,050** calls from `0x7FF` roll over to `+1 ms`; negative epoch `−1 ms` throws `IllegalArgumentException`; identical `(clock, seed)` replays bit-identical streams.
- **Mutants** (`L211-215`): **M1** drops variant mask `0x2L << 62` → `variant() == 2` burst; **M2** `nowMs != lastTimestampMs` → rollback pinning; **M3** `counter = 0` without `lastTimestampMs++` → rollover; **M4** counter not incremented (stateless `ofEpochMillis` imitation) → 100-ID strict ordering; **M5** omits `nowMs < 0` validation → negative epoch throws.
- **Runtime risk**: no per-blueprint number stated; cost is pure CPU over **500 + 2,050** iterations with zero sleeps. Rubric bans `isNotNull()`-only checks and requires unsigned-128 or canonical-string ordering, not solely `UUID.compareTo()` (`L217`).

### Blueprint 3 — `SlidingWindowCircuitBreaker` `[IN-SANDBOX-NOW]`
- **Production code** (`L220-225`, **141 lines** — the largest): `State{CLOSED,OPEN,HALF_OPEN}`, `CallNotPermittedException`, ctor `(Clock, windowSeconds, minCalls, …)`, `execute`, `acquirePermission`, `onIgnoredException`, `onOutcome`, `evaluateClosedWindow`, `transitionToOpen/Closed` (code-index L122-135).
- **Candidate strategy** (`L226`): `window=10 s`, `minCalls=4`, `failureRate=0.50`, `openWait=30 s`, `permittedHalfOpenCalls=2`; record transient 5xx, ignore `IllegalArgumentException`. 5 behaviors — 3 failures stay `CLOSED`; 5 ignored exceptions stay `CLOSED`; `+11 s` expires aged buckets; 4 calls @50% trips `OPEN` and `29.999 s` throws with **0 downstream invocations**; exact `30.000 s` lazily enters `HALF_OPEN`, 2 probes admitted, 3rd rejected, both `HALF_OPEN→OPEN` and `→CLOSED` with cleared buckets verified.
- **Mutants** (`L231-235`): **M1** drops `(nowSec - sec) < windowSeconds` expiry; **M2** `isAfter` instead of `!isBefore` (or leaks `Instant.now()`) → exact-30 s probe + 29.999 s reject; **M3** records all `RuntimeException` ignoring predicate; **M4** `transitionToClosed` forgets to clear `bucketTotal`/`bucketFailed`; **M5** closes after first successful probe instead of awaiting `permittedHalfOpenCalls`.
- **Runtime risk**: **must execute < 20 ms with zero sleeps** (`L237`); explicitly asserts invocation count does not increment while `OPEN`. Note the blueprint's `permittedHalfOpenCalls` re-entrancy test relies on single-threaded re-entrancy, not real concurrency.

### Blueprint 4 — `JitteredRetryOrchestrator` `[IN-SANDBOX-NOW]`
- **Production code** (`L240-245`, 82 lines): `RetryableException(msg, retryAfter)` with `Optional<Duration> retryAfter()`; ctor `(maxAttempts, baseDelay, maxDelay, …)`; `execute(Supplier<T>)`; `retriesConsumed()` (code-index L137-144).
- **Candidate strategy** (`L246`): recording `List<Duration>` sleeper (**0 ms** wall time) + extremal RNG (`0`, `bound−1`) + fixed seed `42L`. 5 behaviors — `maxAttempts=4` → 4 calls / 3 sleeps; `IllegalStateException` fails fast on attempt 1 with 0 sleeps and 0 budget; extremal max-RNG yields `100, 200, 400, 500 ms` with `cap=500`, min-RNG yields `0 ms`; `Retry-After` within tolerance overrides backoff while `> maxRetryAfterTolerated` fails fast with 0 sleeps; budget exhaustion halts retries with `maxAttempts` headroom remaining.
- **Mutants** (`L251-255`): **M1** `attempt >= maxAttempts` off-by-one → `invocations==3`, `sleeps.size()==2`; **M2** removes jitter → min-RNG expects `ZERO`, mutant returns `100 ms`; **M3** drops `Math.min(cap, …)` → expects `[100,200,400,500]`, mutant sleeps `800 ms`; **M4** ignores `retryAfter > tolerance` guard → `Retry-After=60 s` vs `5 s` tolerance; **M5** omits budget decrement → 2 requests against `maxRetryBudget=2`.
- **Runtime risk**: **< 10 ms, zero `Thread.sleep`** (`L257`). This is the blueprint that directly neutralizes the 3,100 ms real-backoff failure (`L141`).

### Blueprint 5 — `IdempotentOutboxProcessor` `[IN-SANDBOX-NOW]`
- **Production code** (`L260-265`, 102 lines): records `Command(idempotencyKey, payloadHash, aggregateId, eventPayload)` / `Receipt(receiptId, replayed)`; `OutboxStatus{PENDING,PUBLISHED,DEAD_LETTER}`; exceptions `PayloadMismatchException` (422), `ConcurrentRequestException` (409), `PermanentBrokerException`, `TransientBrokerException`; interfaces `DomainExecutor`, `MessageBroker`; `IdempotencyRecord(payloadHash, inProgress, receiptId, expiresAt)`; `handle`, `relayPendingOnce`, `outboxSnapshot` (code-index L146-168).
- **Candidate strategy** (`L266`): `MutableClock` + scripted doubles, **0 threads, < 5 ms**. 7 paths — replay returns `replayed=true` with identical `receiptId` and 1 outbox row; mutated `payloadHash` → 422 without executing; **re-entrant** `handle(sameCmd)` from inside the `DomainExecutor` stub → 409 deterministically on one thread; attempt-1 transient failure leaves **0 outbox rows** ("no ghost event") and releases the lock; `keyTtl + 1 ns` allows fresh execution; poison Event #1 → `DEAD_LETTER` while Event #2 publishes in the same pass; transient broker errors retry to `maxDeliveryAttempts`.
- **Mutants** (`L271-275`): **M1** omits `keys.remove(...)` in `catch` → wedged `IN_PROGRESS`; **M2** skips `payloadHash` comparison → 422; **M3** does not reserve `IN_PROGRESS` before `execute` → 409 via re-entrancy; **M4** `break`/rethrow on `PermanentBrokerException` → head-of-line stall, `publishedCount==1`; **M5** omits TTL check `!now.isAfter(existing.expiresAt())` → re-execution after `keyTtl + 1 ns`.
- **Runtime risk**: zero `Thread.sleep`, **zero extra threads** — 409 is proved by single-threaded re-entrancy rather than scheduling races (`L277`). This is the blueprint most dependent on the `[GENERIC-STUB-ENHANCEMENT]` `MutableClock` sharing semantics (`L48`).

---

## 5. Nine High-Frequency Traps ("looks right, fails in practice", `L165-175`)

1. **UTC-only / non-DST tests** — passes on UTC CI all year; misses host-zone leakage, 23/25 h drift, NY gap, São Paulo midnight gap, Lord Howe 30-min shift.
2. **`Clock.fixed(Instant.now(), …)`** — a mutant swapping in `Instant.now()` reads the same day/second and survives.
3. **Awaitility defaults + blanket `ignoreExceptions()`** — 10,000 ms timeout, 100 ms first-poll delay, swallows `NPE`/`AssertionError` until timeout hides the defect.
4. **Premature pass & `during`/`atMost` trap** — `count >= 1` passes before a duplicate bumps to 2; `during(500ms).atMost(500ms)` fails immediately.
5. **Global `UncaughtExceptionHandler` pollution** — `ConditionAwaiter` swaps the JVM-wide handler; parallel/resident tests clobber each other and leak references.
6. **Tautological UUID checks** — `isNotNull()` passes for v4; signed `compareTo()` inverts order when variant bits are corrupted.
7. **Real-time backoff + unseeded jitter asserts** — `100+200+400+800+1600 = 3100 ms`; range-only checks pass when jitter is stripped.
8. **Happy-path-only idempotency** — misses wedged `IN_PROGRESS` after 5xx, stale 200 instead of 422, 200 instead of 409, and TTL expiry.
9. **Outbox without poison-pill/crash-after-ACK** — head-of-line blocking stalls the partition; crash between ACK and `markPublished()` duplicates consumer effects.

---

## 6. Contradictions, Trade-Offs, and Report Rulings (`L280-287`)

| # | Tension | Report ruling |
|---|---|---|
| 1 | Wall-clock Awaitility vs. discrete-event `VirtualScheduler` | **Default to `VirtualScheduler` + `MutableClock`.** Reserve Awaitility strictly for katas whose explicit objective is polling cross-thread effects, enforcing `atMost ≤ 1000 ms`, `pollDelay(ZERO)`, `failFast`. |
| 2 | `Clock`/`InstantSource` vs. monotonic `LongSupplier`/`Ticker` | **Teach both.** `Clock` for calendar/TTL/Resilience4j-aligned katas; monotonic `Ticker` (`t1 − t0`, difference check not `t1 >= deadline`) for rate-limiter refill, leases, slow-call duration. |
| 3 | Fixed-seed determinism vs. multi-seed/property exploration | **Extremal boundary stubs + a small deterministic seed set** (`@ValueSource(longs = {1L, 42L, 999L, 12345L})`). Avoids seed overfitting without breaking the deterministic pass/fail contract. |
| 4 | Explicit seams vs. bytecode agents vs. hypervisors | **Explicit seams are the sole practical standard** in a resident isolated-classloader JVM; agents need `-javaagent`/`--patch-module` and hypervisors need full VM virtualization. |
| 5 | Resilience4j `RetryImpl.sleepFunction` static patching vs. injected `Sleeper` | **Reject static field patching** (unsafe in a resident multi-test JVM, couples to internals). Inject `Consumer<Duration>` / `ScheduledExecutorService`, or test `IntervalFunction` directly alongside public `clock(Clock)`. |

**Key unaddressed trade-off the report itself flags (`L4`):** real-JAR adoption rests on **disk footprint only**; no published metaspace/RSS measurement exists for a 384 MB resident sandbox, so `[REAL-CLASSPATH-SPIKE]` remains an unproven hypothesis rather than a validated option.

---

## 7. Root-Cause Recommendations for 384 MB / 512 PIDs / No-Network / 2500 ms

1. **Never allow an unconfigured `await()`** — its 10 s default is 4× the ceiling; a surviving mutant will always be killed by the 2500 ms runner timeout, converting a semantic failure into an indistinguishable timeout (`L2`, `L106`).
2. **Cap stub `atMost` at 1500 ms and `during` at 300 ms**, and assert `atMost − pollDelay > during` at configuration time (`L33`, `L47`, `L107`).
3. **Use `pollInSameThread()`** — every default `await()` costs +1 poll thread against the 512 PID budget (`L110`, `L120`).
4. **Disable process-wide handler swapping** (`doNotCatchUncaughtExceptionsByDefault()`), call `Awaitility.reset()` in `@AfterEach`, and manually shut down any `pollExecutorService` (`L110`, `L171`).
5. **Prefer virtual time over every wall-clock hold** — a simulated 30 s lease or 24 h timer costs **< 1 ms** and is immune to GC/CPU throttling that can triple latency (`L22`, `L118-120`).
6. **Keep the JUnit thread as the only executor** — the virtual-time table shows 0 extra threads vs. +1 per active await (`L120`).
7. **Ban real sleeps in katas** — 3,100 / 3,750 / 3,500 ms backoff sums all breach 2500 ms before GC (`L141`).
8. **Reject `-javaagent`, `--patch-module`, native agents, and Docker/network fakes** — structurally incompatible, not merely slow (`L42-43`, `L291-296`).
9. **If a real JAR is trialled, measure RSS/metaspace in-container first**; 125.9–281.9 KB is disk, not heap (`L4`, `L40`).

---

## 8. What to Reuse in InterviewPrep AI

### 8.1 The `[GENERIC-STUB-ENHANCEMENT]` gap is real and already located
`backend/src/services/sandbox/runner/stubs/org/awaitility/core/ConditionFactory.java` (93 lines) currently exposes only `atMost` (default **`Duration.ofSeconds(10)`**, L7), `pollInterval` (default **50 ms**, L8), `during`, `until`, `untilAsserted`. It lacks `pollDelay`, `atLeast`, `failFast`, `onTimeout`, `untilOrTimeout`, `untilThrown`, `pollInSameThread`, `reset`, and `doNotCatchUncaughtExceptionsByDefault` — exactly the `L47` backlog. Two of its current behaviors *are* the report's traps:
- `until` catches `Throwable` and keeps polling (L53-55) → the blanket-swallow trap (`L108`, catalog #3).
- `during` re-polls with `Thread.sleep(10)` in a wall-clock loop (L44-49) → the mandatory real hold the report caps at ≤300 ms (`L33`).

### 8.2 Heap envelope is tighter than the report's "384 MB"
`backend/src/services/sandbox/JvmDaemonClient.ts:127` launches the resident daemon with `-Xms32m -Xmx256m -XX:+UseSerialGC`. Any `[REAL-CLASSPATH-SPIKE]` decision must be validated against **256 MB heap**, not the 384 MB container ceiling.

### 8.3 Kata-catalog dedup must be re-verified before adoption
The 42-kata catalog (`backend/tests/verify_all_mutation_challenges.js`) already contains: `kata_test_awaitility_polling_stability` (concurrency_loom, L66), `kata_test_resilience_circuit_breaker`, `kata_test_sliding_window_rate_limiter`, `kata_test_idempotent_account_service` (state_machines, L61-63), `kata_test_deterministic_time_mockstatic_uuid`, `kata_test_resilient_cascading_retry` (mockito_verification, L55-56), and `kata_test_overloaded_constructor_clock_seam` (L40).
- **Discrepancy:** the report calls the mockStatic UUID/Instant and cascading-retry katas "upcoming"/"scheduled" (`L178`, `L198`, `L218`, `L238`, `L258`), but both **already exist**. Its dedup claims therefore reference a future catalog state, not the shipped one.
- **Nominal overlap to check:** Blueprint 3 vs. `kata_test_resilience_circuit_breaker` / `kata_test_sliding_window_rate_limiter`; Blueprint 5 vs. `kata_test_idempotent_account_service`. Confirm actual production-code and mutant sets differ before adding.

### 8.4 Zero-cost alignment with existing guards
- `TestQualityScanner.ts:203` already bans `Thread.sleep` in tests — matches every blueprint rubric (`L197`, `L237`, `L257`, `L277`).
- `AstAuditService.ts:233` already recommends constructor `Clock` injection — Blueprint 1 is the natural L3 extension.
- `stubs/org/junit/jupiter/params/provider/ValueSource.java` already exists, so the multi-seed `@ValueSource(longs = {1L, 42L, 999L, 12345L})` ruling (`L285`) needs **no new stub**.

### 8.5 Suggested intake order (report-grounded, lowest risk first)
1. Ship the three `[GENERIC-STUB-ENHANCEMENT]` items (`L45-49`) — highest ROI, 0 KB, 0 threads, unblocks all five blueprints.
2. Adopt Blueprints **1, 2, 4, 5** as `[IN-SANDBOX-NOW]`; they need only `MutableClock`, a recording sleeper, scripted doubles, and `ValueSource`.
3. Treat Blueprint **3** as the highest-line-count (141) and highest-overlap candidate; confirm its production file stays a single responsibility and that the kata's total footprint (production + test + mutant config) fits the repo's file-hygiene rule.
4. Defer every `[REAL-CLASSPATH-SPIKE]` until an in-container RSS/metaspace measurement exists (`L4`).
5. Do **not** pursue `[OUT-OF-SCOPE-INFRA]` items; mine OpenDST/Fray/camel-test-dst for seam *design patterns* only (`L42`).

---

## 9. Primary Sources as Cited (`L298-321`)

| Source | Date | URL |
|---|---|---|
| RFC 9562 (UUIDs; §5.7, §6.2, App. A.6) | May 2024 | https://www.rfc-editor.org/info/rfc9562/ |
| `draft-ietf-httpapi-idempotency-key-header-09` | 2026-11-21 | https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/ |
| Java 21 `Clock` / `InstantSource` Javadoc | JDK 21 | https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/time/Clock.html |
| `ZonedDateTime` / `ZoneId` / `LocalDate` Javadoc | JDK 21 | https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/time/ZonedDateTime.html |
| `ZoneRules` / `System.nanoTime` | JDK 8–21 | https://docs.oracle.com/javase/8/docs/api/java/time/zone/ZoneRules.html |
| JEP 356 + Java 21 PRNG guide | 2023-02-01 / JDK 21 | https://openjdk.org/jeps/356 · https://docs.oracle.com/en/java/javase/21/core/choosing-prng-algorithm.html |
| `JDK-8357251`, `JDK-8368903`, `JDK-7025832` | Nov 2025 / JDK 26 | https://bugs.openjdk.org/browse/JDK-8368903 |
| `JDK-8332476` (`create(long)` behavior) | JDK 23 | https://builds.shipilev.net/backports-monitor/release-notes-23.html |
| IANA TZDB (2026f) | 2026-10-27 | https://www.iana.org/time-zones/releases |
| Awaitility docs + 4.4.0 changelog | 2026-11-27 | https://www.awaitility.org/docs/usage/pitfalls/ |
| Resilience4j Issue #2234 + Javadoc | 2.3.0 / 2.4.0 (Mar 2026) | https://github.com/resilience4j/resilience4j/issues/2234 |
| Spring Framework 7.0 resilience | Jul–Oct 2025 | https://spring.io/blog/2025/07/17/spring-framework-7-0-0-M7-available-now |
| Unmesh Joshi, Deterministic Simulation Testing (Tickloom) | undated | https://martinfowler.com/articles/deterministic-simulation-testing.html |
| TigerBeetle, Protocol-Aware DST | 2026-05-14 / 2026-08-20 | https://tigerbeetle.com/blog/ |
| Apache Camel 4.24 `camel-test-dst` | 2026-12-03 | https://camel.apache.org/blog/2026/12/camel424-whatsnew/ |
| OpenDST / CMU Fray (OOPSLA 2025) | Oct 2025 | https://github.com/pingidentity/opendst · https://github.com/cmu-pasta/fray |
| AWS Builders' Library: backoff/jitter, idempotent APIs | Mar 2015 / ref | https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/ |
| microservices.io Transactional Outbox | ref | https://microservices.io/patterns/data/transactional-outbox.html |
| Luo et al. FSE 2014 + Google Testing Blog | FSE 2014 / 2017-04 | https://mir.cs.illinois.edu/lamyaa/publications/fse14.pdf · https://testing.googleblog.com/2017/04/where-do-our-flaky-tests-come-from.html |
| uuid-creator / JUG / ThreeTen-Extra / jMock / Reactor | 2025 | https://github.com/f4b6a3/uuid-creator/wiki/1.7.-UUIDv7 · https://jmock.org/threading-scheduler.html |

---

## 10. Open Questions for the Intake Owner

1. **Metaspace/RSS**: no primary source measures real-JAR cost inside a 384 MB (or 256 MB heap) resident sandbox — needs an in-container spike before any `[REAL-CLASSPATH-SPIKE]` decision (`L4`).
2. **TZDB drift**: the report pins 2026f behavior, but correctness depends on the JDK's bundled tzdb; a JDK tzdb bump could silently change gap/overlap expectations.
3. **"4 existing Awaitility katas"**: the report never names them; the repo shows one explicitly named Awaitility kata plus adjacent async/state-machine katas — identity must be confirmed before enforcing non-overlap.
4. **Blueprint 3 sizing**: at 141 lines of production code it is the largest artifact in the set. The report specifies no decomposition, and the kata's total footprint (production + test + mutant config) is unknown, which matters under the repo's 350-line new-file ceiling.
