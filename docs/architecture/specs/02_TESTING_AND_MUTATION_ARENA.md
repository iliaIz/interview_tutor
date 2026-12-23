# Testing & Mutation Arena Specification (Pillar 2 SSOT)

> **Document:** `02_TESTING_AND_MUTATION_ARENA.md`  
> **Status:** Authoritative Single Source of Truth (SSOT)  
> **Target Standard:** SOTA Late September 2026  
> **Parent Master Architecture:** [docs/architecture.md](file:///d:/projects/interview_projects/spring/docs/architecture.md)  
> **Mutation Runner Specs:** Spec 66 (JVM Sandbox Mutation Runner & Evaluation Gates) and Spec 67 (42-Kata Curriculum & Gold Standard Contract) - tracked in [epic #244](https://github.com/iliaIz/interview_tutor/issues/244)  
> **AI Pair-Programmer Ground-Truth & Telemetry Spec:** [Spec 69](69_TESTING_MUTATION_AI_GROUND_TRUTH_AND_TELEMETRY_PARITY.md) (On-Demand `inspect_challenge_ground_truth`, Gate 2/4 & Mutant Telemetry Parity, Intent-Aware Anti-Spoiler)  
> **Decision History:** [`docs/architecture/functional_registry/11_testing_and_mutation_arena.md`](../functional_registry/11_testing_and_mutation_arena.md)  
> **Supersession Notice (2026-12-19):** The Pitest engine description, raw-kill formula, `2,000 ms` timeout, and scanner-only assertion enforcement in this document are superseded by [Spec 72](72_EVALUATION_CORE_V2.md) and [ADR 0007](../../adr/0007-hybrid-runtime-and-evaluation-core-v2.md). The rest of this document remains historical arena context and is not silently rewritten.
> **Supersession & Delivery Pointer (2026-12-24):** Starter/repair authoring, Wave A stub parity, compact mutant representation, semantic v2 candidate contract + Wave A katas, and spike-gated Wave B/U1/U2 content are governed by [Spec 74](74_STARTER_TEST_AUTHORING_MODE.md), [Spec 75](75_WAVE_A_STUB_PARITY.md), [Spec 77](77_COMPACT_MUTANT_REPRESENTATION_V2.md), [Spec 78](78_SEMANTIC_V2_CANDIDATE_CONTRACT_AND_WAVE_A_KATAS.md), and [Spec 79](79_WAVE_B_KATAS_AND_IN_PLACE_UPGRADES.md). Delivered catalog as of T39: 63 katas / 13 shards, contiguous `TST-01..TST-63` (legacy 42 remain `legacy_percentage`; Wave A `TST-43..TST-63` use `semantic_v2`; P1-P8 delivered; Wave B/U1/U2 remain spike-gated by the Spec 79 gate record; legacy-42 `semantic_v2` migration remains a deferred decision gate). The historical text of this document is preserved verbatim and is not silently rewritten.

---

## 1. Domain Vision & Anti-Potemkin Paradigm

Traditional coding interview platforms rely solely on line coverage, allowing candidates to submit "Potemkin tests" (100% coverage with zero assertions or trivial tests that never fail).

The **Testing & Mutation Arena** subjects candidate unit tests to real bytecode mutations (Pitest engine). A candidate passes a kata only when their test suite catches and kills $\ge 80\%$ of injected mutants.

```mermaid
sequenceDiagram
    autonumber
    actor Candidate as Candidate Test Code (JUnit 5 / AssertJ)
    participant API as Backend Route (/api/practice/run)
    participant Security as AstSecurityScanner & Quality Guard
    participant Sandbox as JVM Sandbox Daemon (:8099)
    participant Pitest as Pitest Mutation Engine
    participant DB as SQLite Submissions & Telemetry

    Candidate->>API: Submit Test Code (POST /api/practice/run)
    API->>Security: Static AST Check (Block System.exit, enforce assertions)
    Security-->>API: Pass (Zero security violations)
    API->>Sandbox: Dispatch compile & run request
    Sandbox->>Sandbox: Compile candidate test against challenge source
    Sandbox->>Pitest: Execute Bytecode Mutation Suite (<80ms)
    Pitest-->>Sandbox: Mutation Report (Mutants: Total, Killed, Survived, Timed Out)
    Sandbox-->>API: Execution Result (Exit 0, Test Results, Mutation Score)
    API->>DB: Record submission (score, killed mutants, duration)
    API-->>Candidate: Visual Scorecard + Testing Compass Radar
```

---

## 2. Bytecode Mutation Engine & Operators

### 2.1. Active Mutation Operators
The Pitest engine dynamically alters compiled JVM bytecode in memory without modifying source files:

| Operator Group | Mutation Logic | Candidate Flaw Caught |
| :--- | :--- | :--- |
| **Conditionals Boundary** | Replaces `<` with `<=`, `>` with `>=` | Off-by-one errors in sliding windows, pagination, and rate limiters |
| **Negate Conditionals** | Inverts `==` to `!=`, `if (x)` to `if (!x)` | Missing negative test cases and inverted guard clauses |
| **Return Values** | Mutates primitives to `0`/`1`, objects to `null`, optionals to `empty` | Tests that call methods but never assert return values |
| **Math Inversion** | Replaces `+` with `-`, `*` with `/`, `++` with `--` | Flawed accumulator calculations and incorrect financial calculations |
| **Void Method Elimination** | Strips out calls to void methods (e.g. `cache.evict()`, `publisher.send()`) | Missing verification of critical side effects |

### 2.2. Scoring Formula & Graduation Thresholds
$$\text{MutationScore} = \frac{\text{MutantsKilled}}{\text{TotalMutants} - \text{MutantsTimedOut}} \times 100\%$$

- **Junior Baseline:** $\ge 65\%$ killed.
- **Senior Standard:** $\ge 80\%$ killed.
- **Staff / Principal Standard:** $\ge 90\%$ killed with 0 survived edge cases.

---

## 3. Heuristic Testing Compass (`Ctrl + /`)

The Testing Arena features an interactive 4-axis heuristic radar accessible via `Ctrl + /`:

```
          [ Mutation Score (%) ]
                   ▲
                   │
[ Edge-Case Res ] ───┼─── [ Assertion Density ]
                   │
                   ▼
          [ Line Coverage (%) ]
```

1. **Mutation Score:** Percentage of injected bytecode mutants terminated.
2. **Assertion Density:** Ratio of assertions (`assertThat`, `assertEquals`) to executable lines of test code.
3. **Edge-Case Resilience:** Evaluation against null boundaries, empty collections, maximum values, and concurrency transients.
4. **Line Coverage:** Baseline executable instruction path verification.

---

## 4. 42-Kata Industrial Challenge Catalog

The Arena provides 42 curated katas partitioned into 3 distinct complexity tiers:
- **Tier 1 (Foundation):** String calculators, boundary checks, state machine transitions.
- **Tier 2 (Enterprise Spring):** Cache evictions, `@Transactional` boundaries, exception translations.
- **Tier 3 (High-Concurrency & Distributed):** Striped locks, sliding window rate limiters, idempotent message consumers.

---

## 5. Security & Execution Invariants

1. **Deterministic Execution Bounds:** JVM execution timeout is capped at **2,000 ms** to eliminate infinite loop attacks.
2. **Assertion Enforcement:** Submissions with 0 assertions are rejected before execution by `TestQualityScanner.ts`.
3. **Tree Edit Distance:** `TreeEditDistanceGuard.ts` prevents candidates from modifying read-only challenge infrastructure classes.

---

## 6. Verification Commands

```bash
# Run local practice resilience & fault injection test suite
npm --prefix backend run test:practice:resilience

# Verify challenge task code integrity
npm --prefix backend run test:practice:task-codes

# Two-sided real-wire golden gate (42 starter + 42 golden suites, Spec 67 T12)
npm --prefix backend run test:practice:mutation-golden

# JFR pinning attribution guards (p99 <= 300 ms, 100-cycle leak sentinel)
# Spec: https://github.com/iliaIz/interview_tutor/issues/258
npm --prefix backend run test:practice:jfr-pinning
```
