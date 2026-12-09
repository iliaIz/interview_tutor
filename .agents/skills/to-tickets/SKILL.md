---
name: to-tickets
description: Break an Artifact-Driven Backend Spec into dependency-ordered tickets on the issue tracker using Prefactoring, Vertical Tracer Bullets, and Expand-Contract subgraphs. Use when decomposing a spec into buildable slices. Do NOT use for horizontal layer slicing.
disable-model-invocation: true
---

# To Tickets (Tri-Modal Backend Slicing Edition)

Decompose the approved specification into self-contained, agent-ready tickets on the configured issue tracker, each sized to execute in a single fresh context window (<100k–150k tokens) with explicit blocking edges.

## 1. Absolute Prohibition of Horizontal Layer Slicing

**Never slice tickets horizontally by architectural layer** (e.g., Ticket 1: Database Schema, Ticket 2: Repository & Outbox, Ticket 3: Service Logic, Ticket 4: REST Controller). Horizontal layer slices cannot be verified end-to-end in isolation and cause ~75% agent rework due to speculative mocking. Every ticket must conform to one of the three archetypes below.

## 2. The Tri-Modal Slicing Engine

```mermaid
flowchart TD
    Prefactor["Archetype A: Prefactoring Ticket<br/>(Root Node, unblocked: extract seams/adapters, 100% green tests)"]
    Prefactor --> Tracer1["Archetype B: Tracer Bullet 1<br/>(Vertical cut: Schema + Domain + Outbox + API + Real-Wire Test)"]
    Prefactor --> Expand["Archetype C: Expand Ticket<br/>(Add new column/view/contract + dual-write adapter)"]
    Expand --> Migrate1["Migrate Batch 1<br/>(Package/Service A)"]
    Expand --> Migrate2["Migrate Batch 2<br/>(Package/Service B)"]
    Migrate1 --> Contract["Contract Ticket<br/>(Drop legacy column & dual-write code)"]
    Migrate2 --> Contract
```

| Ticket Archetype | Sizing & Invariant Rules | Blocking Edge Topology |
| :--- | :--- | :--- |
| **Archetype A: Prefactor** | Extract deep-module interfaces, shared adapters, or idempotency/outbox plumbing first ("Make the change easy, then make the easy change"). Must alter internal structure with zero external behavior change. 100% of existing tests must remain green. | **Root Node** (Blocked by: None; blocks downstream feature slices). |
| **Archetype B: Tracer-Bullet** | Cut a razor-thin, complete vertical path through ALL layers in ONE ticket: additive DDL migration + domain aggregate invariant + idempotency reservation / `WithOutboxTx` + transport handler + real-wire Testcontainers integration test at the agreed seam. Self-contained and independently verifiable. | Blocked only by prerequisite Prefactor or upstream Tracer-Bullet tickets. |
| **Archetype C: Expand–Migrate–Contract** | Used for wide mechanical refactors, column renames, type migrations, or breaking API changes across multiple services. Eliminates `ACCESS EXCLUSIVE` table locks and compilation breaks.<br>1. **Expand**: Add new column/view (`pgroll start`) or v2 field + dual-write adapter. CI stays green.<br>2. **Migrate Batches**: Migrate callers and backfill rows in bounded batches (per package/service).<br>3. **Contract**: Drop old structure (`pgroll complete`) and delete dual-write code once zero callers remain. | `Expand` (unblocked) $\rightarrow$ `Migrate Batches 1..N` (parallel) $\rightarrow$ `Contract` (blocked by all batches). |

## 3. Mandatory Seam & Invariant Propagation (No-Leak Templates)

Because each ticket will be picked up by a fresh `/implement` session with zero conversational memory, every ticket must embed its pre-agreed testing seam, invariants, and non-goals.

### Local Ticket Template (`.scratch/<feature>/issues/<NN>-<slug>.md`)

```markdown
# <NN>: [<Archetype>] <Ticket Title>

**Archetype:** [Prefactor | Tracer-Bullet | Expand | Migrate-Batch | Contract]
**Blocked by:** Issue numbers (e.g., #01, #02) or "None (can start immediately)"
**Status:** ready-for-agent

## What to Build
The end-to-end observable behavior this ticket delivers, from the caller's perspective.

## Pre-Agreed Verification Seam & Command
- **Testing Seam**: Path to the public interface under test (e.g., `src/api/handlers/order_handler.py`).
- **Dependencies**: Required Testcontainers (PostgreSQL 16, Kafka, Redis). Zero internal mocks.
- **Verification Command**: `uv run pytest tests/integration/test_order_slice.py`

## Embedded Contract Slice & Invariants
- **Contract Fragment**: Embed the exact OpenAPI, Protobuf, or `OutboxEnvelope` JSON Schema clause from the parent spec.
- **Hoare-Logic {P} C {Q}**: Pre-conditions, Concurrency Algorithm (`INSERT ... ON CONFLICT`), Post-conditions, and Orthogonal Invariants owned by this slice.

## Explicit Non-Goals
Files, tables, and bounded contexts this ticket is **strictly forbidden from modifying**.

## Acceptance Criteria
- [ ] Integration test at pre-agreed seam passes against real Testcontainers
- [ ] Idempotency race barrier test verifies single execution
- [ ] Zero internal domain mocks
```

### Issue Tracker Template (GitHub / GitLab / Linear)

```markdown
## Parent
Parent specification issue URL or identifier. (The implementing agent must read the full parent specification).

## Archetype
[Prefactor | Tracer-Bullet | Expand | Migrate-Batch | Contract]

## Pre-Agreed Verification Seam
- **Primary Seam**: Exact interface under test.
- **Verification Command**: Specific CLI test invocation.
- **Real-Wire Dependencies**: Required Testcontainers (Zero internal mocks).

## What to Build
End-to-end behavior delivered by this ticket.

## Embedded Contract Slice & Invariants
Exact schema fragments, DDL diffs, and {P} C {Q} rules from the parent spec.

## Explicit Non-Goals
Forbidden modules and database tables.

## Acceptance Criteria
- [ ] Acceptance criterion 1
- [ ] Acceptance criterion 2

## Blocked by
Native issue blocking links or issue numbers.
```

## 4. Pre-Publication User Quiz & Phase Boundary

1. Present the numbered ticket DAG (titles, archetypes, blocking edges, and deliverables).
2. Ask the user:
   - Does each ticket fit inside a single fresh context window (<100k–150k tokens)?
   - Are the blocking edges minimal and accurate?
   - Are wide refactors and schema migrations correctly sequenced as Expand–Migrate–Contract subgraphs?
3. Once approved, publish tickets.
4. **Phase Boundary Transition**: Execute `/clear` to wipe conversational memory, then run `/cold-read` in a fresh window before launching `/implement` or `/implement-spec`.
