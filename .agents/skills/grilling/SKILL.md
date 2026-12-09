---
name: grilling
description: Interview the human engineer to stress-test a backend plan, architecture, or distributed design. Use when stress-testing an idea, planning complex backend features, or resolving design trade-offs. Do NOT use for code implementation or unguided chit-chat.
---

# Grilling (Distributed Backend Edition)

Stress-test a proposed plan by modeling it as an explicit **design tree** of prerequisite and dependent decisions. Do not write application code, specifications, or tickets during this phase.

## 1. Epistemological Split: Facts vs. Decisions

- **Facts are the agent's job**: Never ask the human a question that the codebase, schemas, Git history, or infrastructure manifests can answer. Whenever a frontier question depends on existing repository state, dispatch a read-only exploration subagent to inspect code and return a condensed summary (<200 tokens).
- **Decisions belong to the human**: Present the architectural trade-offs, attach a concrete recommendation grounded in codebase evidence, and wait for human input. Never settle a design trade-off autonomously.

## 2. Mandatory Backend Design-Tree Seeding

When constructing the initial design tree for any backend service, API, database change, or asynchronous workflow, populate branches across six mandatory invariant categories:

| Invariant Branch | Mandatory Probing Targets & Forcing Questions |
| :--- | :--- |
| **1. Workload & Kill Criteria** | Establish read/write ratio, 1-year p99 QPS, latency targets (p50, p95, p99 in ms), SLO/uptime floor, RPO/RTO, tenancy isolation model (`single-tenant`, `shared-multi-tenant`, `isolated-multi-tenant`), and data sensitivity tier (`Public`, `Internal`, `PII`, `PHI`, `PCI`). Halt immediately if a physical kill criterion trips. |
| **2. Consistency & Lock Contention** | Enforce fixed-precision `NUMERIC`/`Decimal` for financial or inventory math. Probe hot-row contention repairs: single-statement critical sections, sharded counters per `(tenant, bucket)` summed on read, or optimistic concurrency (`WHERE id = ? AND version = ?`, aborting on 0 rows). |
| **3. Idempotency & Retry Bounds** | Classify mutations as naturally idempotent (`PUT`/`DELETE`), keyed-idempotent (`POST`, webhook, queue consumer), or non-idempotent. Settle key source, server scoping `(caller_id, route, key)` + `request_hash`, atomic `INSERT ... ON CONFLICT DO NOTHING RETURNING`, `409 Conflict` + `Retry-After` for `in_progress` collisions, `4xx` caching vs `5xx` key clearing, 24-72h TTL, and single-layer retry budgets. |
| **4. Outbox Atomicity & Sagas** | Forbid dual-writes: require a **Transactional Outbox** (`WithOutboxTx` / CDC) so business state and events commit atomically, or require provider-level idempotency keys for external APIs. Choose between **Event Choreography** (2-3 simple steps) and stateful **Sagas** with explicit compensating actions. |
| **5. Schema Evolution Coexistence** | Verify compatibility during rolling deployments where old ($v_1$) and new ($v_2$) application instances run concurrently against the same database. Settle whether DDL requires an **Expand -> Migrate -> Contract** sequence, `pgroll` virtual schema views, or `pg_osc` shadow tables to avoid `ACCESS EXCLUSIVE` locks. |
| **6. Front-Loaded Seams & Non-Goals** | Settle (a) the primary **Testing Seam** (highest-leverage integration boundary where `/tdd` will assert behavior using real-wire Testcontainers), (b) **Explicit Non-Goals** (files, tables, and bounded contexts out of scope), and (c) single-session (`/implement`) vs multi-session (`/to-spec` -> `/to-tickets`) routing. |

## 3. Frontier Execution Rules

Work the design tree in **rounds**. The **frontier** is every decision whose prerequisites are already settled:
- **Batch the Frontier**: Ask all independent frontier questions in a single round. A question whose answer depends on another open question belongs to a *later* round.
- **Monotonic Question Numbering**: Number questions consecutively across all rounds (`**Q1**`, `**Q2**`, `**Q3**`, ...). Never reset numbering to `Q1` on subsequent passes.
- **Neutral Framing**: Phrase every question as a choice between concrete options ("Option A vs Option B") rather than a yes/no question, so agreeing with `➡️ Recommended:` is unambiguous.

### Round Format

```text
❓ **Q1 — [Category: Short Title]**
Context, codebase evidence, and explicit trade-offs.

- **Option A**: Description and trade-offs.
- **Option B**: Description and trade-offs.

➡️ **Recommended**: [Concrete option and 1-sentence architectural rationale.]

---

❓ **Q2 — [Category: Short Title]**
...
```

The session is done when the frontier is empty: every branch visited, all distributed invariants settled, and testing seams agreed. Present a summary of settled invariants, seams, and non-goals, and stop to await explicit human routing.
