---
name: to-spec
description: Synthesize settled grilling decisions into a Contract-First, Artifact-Driven Backend Specification. Use after /grill-with-docs when ready to formalize requirements. Do NOT use for conversational interviewing or agile user stories.
disable-model-invocation: true
---

# To Spec (Artifact-Driven Backend Edition)

Synthesize the decisions settled during grilling, `GLOSSARY.md`, and `docs/adr/` into a deterministic, machine-verifiable specification.

Do NOT interview the human engineer or invent new architectural decisions. If a decision is missing or ambiguous, halt and return to `grilling`.

## 1. Pre-Write Seam Verification

Verify that the testing seam was agreed during grilling. Prefer existing deep-module boundaries (HTTP/gRPC transport handlers, queue consumer entrypoints, or domain service facades) over creating new internal seams.
- Default to **one primary seam per specification** unless an external architectural boundary forces another.
- Seam tests must run against real ephemeral dependencies (Testcontainers); zero internal mocks are permitted at this seam.

## 2. Ban on "AI Theatre" & User Stories

**Do NOT generate lists of agile user stories (`As a <user>, I want...`) for backend or CRUD logic.** Generating repetitive user stories wastes context tokens and obscures data models, locking semantics, and error codes. Author the specification across these six mandatory sections:

### Mandatory Specification Sections

```markdown
# Spec: [Feature Title]

## 1. Intent & Workload Envelope
- **Context & Glossary**: Link target `GLOSSARY.md` and governing `docs/adr/NNNN-*.md` files.
- **Operating Envelope**: Target p50/p95/p99 latency (ms), projected QPS, tenancy isolation (`single-tenant`, `shared-multi-tenant`, `isolated-multi-tenant`), and data classification tier (`Public`, `Internal`, `PII`, `PCI`).

## 2. Explicit Non-Goals (Blast-Radius Protection)
Enumerate the exact repository modules, database tables, legacy adapters, and external contracts that the implementation agent is **physically forbidden from modifying**. Any touch to these paths during build or review is an immediate blocker.

## 3. Pre-Agreed Verification Seams
- **Primary Seam**: File/interface path under test (e.g., `src/api/handlers/order_handler.py`).
- **Real-Wire Dependencies**: Required Testcontainers (e.g., PostgreSQL 16, Kafka, Redis). Zero internal domain mocks.

## 4. Formal Wire & Messaging Contracts
- **Synchronous API Contract**: Embed exact OpenAPI 3.1 YAML/JSON or Protobuf v3 `.proto` service/message definitions. Must declare `Idempotency-Key` headers, request/response types, and `409 Conflict` / `429` error schemas.
- **Asynchronous Event / Outbox Envelope**: Embed exact JSON Schema or typed struct for `OutboxEnvelope` (`version`, `route_key`, `definition_key`, `target`, `transport`, `destination`, `aggregate_id`, `idempotency_key`, `policy`, `event`).

## 5. Storage & Zero-Downtime Migration Contract
- **Rollout Strategy**: `Additive-Only`, `Expand-Migrate-Contract`, `pgroll Virtual Schema`, or `pg_osc Shadow Table`.
- **Lock-Safety Annotations**: `SET lock_timeout = '2s'`, `CREATE INDEX CONCURRENTLY`, `ADD CONSTRAINT ... NOT VALID`.
- **Schema Diff**: Embed exact SQL DDL migration statements or `pgroll` JSON manifest (`up` and `down`).

## 6. Hoare-Logic Behavioral Contracts ({P} C {Q})
For each state transition or endpoint:
- **Pre-Conditions {P}**: Required caller permissions, aggregate version, idempotency key state.
- **Algorithm C**: Atomic DB reservation (`INSERT ... ON CONFLICT DO NOTHING`), optimistic `version` check, single-statement critical section, `WithOutboxTx` wrapper.
- **Post-Conditions {Q}**: Guaranteed persisted state, outbox row committed, verbatim cached replay payload.
- **Orthogonal Invariants**: Properties that must hold true across all intermediate steps, crash recoveries, and saga compensation rollbacks.
```

## 3. Publication & Phase Continuation

1. Publish the specification as a single issue to the configured issue tracker (or `.scratch/specs/<slug>.md`).
2. **Context Continuation**: If total session tokens remain inside the **Smart Zone** (<150k tokens), continue in the same context window (`Continue`) and proceed directly to `/to-tickets`. Grilling trade-offs must not be flattened during synthesis.
3. Once tickets are published, execute `/clear` and run `/cold-read` in a fresh window before launching `/implement`.
