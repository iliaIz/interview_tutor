---
name: tdd
description: Drive deterministic Red-Green test loops at pre-agreed deep-module seams using real-wire Testcontainers and concurrency barriers. Use when building features or fixing bugs test-first. Do NOT use for shallow mock testing or post-hoc unit tests.
---

# Test-Driven Development (Real-Wire Backend Edition)

Drive implementation strictly through the **Red $\rightarrow$ Green** loop at the exact **Primary Testing Seam** agreed in the specification or ticket.

Never invent unagreed internal seams, and never mock out core persistence or messaging infrastructure.

## 1. Seams: Where Tests Go

A **seam** is the public boundary where you observe behavior without reaching inside. Tests live at seams, never against internal collaborators.

### Candidate Seam Trade-off Disclosure
When agreeing on seams with the engineer, present each candidate seam with three concrete disclosures:
1. **What it catches**: Exact failure classes verified (e.g., SQL constraints, transactional atomicity, serialization).
2. **What it misses**: Failure modes outside this boundary (e.g., network partitions, frontend layout).
3. **Execution Latency Cost**: Milliseconds or seconds per run (e.g., ~20ms in-memory vs. ~800ms containerized).

## 2. Real-Wire Ephemeral Storage (Zero Internal Mock Policy)

- **Sociable Unit Tests**: Unit tests invoke the Deep Module's public entrypoint while allowing all internal domain entities, calculators, and policy classes to run as real code. **Never mock internal domain collaborators.**
- **Real-Wire Ephemeral Dependencies**: For persistence and messaging, execute tests against real ephemeral containers provisioned via **Testcontainers** (PostgreSQL 16+, Redis 7, Kafka/RabbitMQ) or embedded engines (PGlite, SQLite WAL).
- Configure container reuse (`withReuse(true)` and `TESTCONTAINERS_REUSE_ENABLE=true`) and enforce fail-fast `SELECT 1` pre-flight probes on startup.
- See [`mocking.md`](mocking.md) for strict boundaries on when stubs are permitted.

## 3. The Atomic Red-Green Loop

For each behavior or invariant in the ticket's Hoare-logic contract `{P} C {Q}`:

1. **RED**: Write one focused integration test at the agreed seam asserting the exact post-condition `{Q}` or invariant. Run ONLY that single test file and confirm it fails for the expected behavioral reason rather than a syntax or setup error.
2. **GREEN**: Write the minimal surgical production code required to satisfy the contract and turn the test green. Run typecheckers and confirm the single test passes.
3. **REFACTOR IS SEPARATED**: In-loop refactoring during agentic TDD frequently leads to design lock-in and high token burn. Structural refactoring belongs exclusively to `/code-review`.

## 4. Mandatory Distributed Systems Verification Cases

Whenever implementing stateful or distributed endpoints, write these deterministic test slices before declaring done:

| Mechanism Touched | Required Deterministic Test Assertion |
| :--- | :--- |
| **Keyed Idempotency & Race Conditions** | Synchronize at least 2 concurrent identical requests at a barrier (`CountDownLatch` / `WaitGroup` / `Promise.all`) with the same `(caller, Idempotency-Key)`. Assert side effect executes **once**, in-flight duplicate gets `409 Conflict` + `Retry-After` (or `200 OK` + `Idempotent-Replay: true` post-completion), and mutated payload with same key gets `422`. |
| **Transactional Outbox Atomicity** | Inject a fault that aborts/rolls back the SQL transaction immediately after the domain write and outbox insert. Assert **zero** rows persist in `outbox` and **zero** phantom events reach the broker. |
| **Optimistic Concurrency Control** | Load the same aggregate version across two concurrent workers; commit Worker A first, then assert Worker B's update (`WHERE id = ? AND version = ?`) affects 0 rows and rolls back cleanly without overwriting Worker A. |

## 5. Computational Sensor Verification

Before completing the ticket, execute the AST mock hygiene sensor:
`python scripts/check_test_hygiene.py tests/`
The sensor will enforce that mock-to-assertion ratio remains $\le 0.20$ and reject any mock targeting internal domain packages.
