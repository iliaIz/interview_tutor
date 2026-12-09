---
name: code-review
description: Audit pending diffs against the Artifact-Driven Spec, GLOSSARY.md, ADRs, and a 6-Angle Distributed Systems Sweep using parallel subagents. Use when reviewing branches, PRs, or completed tickets. Do NOT use for basic formatting or syntax linting.
---

# Code Review (Propose-Then-Verify Backend Edition)

Audit the implementation diff against the approved specification, `GLOSSARY.md`, `docs/adr/`, and distributed system invariants.

Separate generation from verification by dispatching parallel read-only explorer subagents across the diff.

## 1. Pre-Flight Verification & Non-Goals Check

Run `git diff --name-only <fixed-point>...HEAD`.

1. **Explicit Non-Goals Check (Absolute Blocker)**: Compare touched files against the specification's `Explicit Non-Goals`. Any modification to a non-goal file is an immediate **CRITICAL (Merge Blocker)** finding.
2. **Deterministic Pre-Flight Sensors**: Execute the pre-flight sensor script:
   `bash skills/code-review/scripts/run_review_sensors.sh`
   Offload 100% of formatting, linting, unused imports, and static security checks to the sensor. Do NOT waste reviewer reasoning tokens on issues tools catch mechanically.
3. **Conditional Reference Rule Packs**: If specific paths changed, inject the relevant local reference guides into subagent briefs:
   - `docs/migrations.md` if SQL/migration files changed.
   - `docs/db.md` if query or repository files changed.
   - `docs/outbox.md` if event publishers or consumers changed.
   - `docs/api-contracts.md` if transport handlers changed.

## 2. Mandatory 6-Angle Parallel Subagent Sweep

Count planned explorer subagents before emitting tool calls. **The count MUST equal 6** (if count < 6, halt and reconcile; never partial-dispatch).

**Subagent Brief Constraint**: Impose ZERO word-count caps on subagent briefs. Instruct each subagent:
> *"Report concrete, reproducible findings only with exact `file:line` references, one entry per finding, zero preamble, zero diff restatement."*

| Explorer Angle | Audit Scope & Reproducible Defect Signatures |
| :--- | :--- |
| **Angle 1: Spec, Contract & Seam Fidelity** | Compare diff against embedded OpenAPI/Protobuf schemas, `OutboxEnvelope` fields, Hoare-logic `{P} C {Q}` contracts, `GLOSSARY.md` terms (flagging `Avoid:` terms in identifiers), and agreed testing seams. |
| **Angle 2: Dual-Write & Outbox Violations** | Hunt for "send-and-pray" broker calls (`Emit`, `Publish`, `Produce`) inside transactional paths lacking `WithOutboxTx`. Flag `tx.Commit(); broker.Emit()` (data loss) and `broker.Emit(); tx.Commit()` (phantom event) as **CRITICAL**. |
| **Angle 3: Idempotency, Concurrency & Retries** | Flag `SELECT`-then-`INSERT` check-then-act races on idempotency keys (must use atomic `INSERT ... ON CONFLICT`), missing tenant key scoping, missing TTL cleanup, missing optimistic `version` checks, or nested multi-layer retry loops. |
| **Angle 4: DB Lock Contention & DDL Safety** | Inspect DDL and queries for unmitigated `ACCESS EXCLUSIVE` locks: missing `SET lock_timeout`, `CREATE INDEX` without `CONCURRENTLY`, blocking `ADD COLUMN ... NOT NULL`, N+1 query loops, or unbounded `SELECT` queries. |
| **Angle 5: Security & Tenancy Isolation** | Audit against `docs/adr/` and trust boundaries for missing tenant ID predicates in SQL `WHERE` clauses, SQL injection, SSRF, insecure deserialization, or external upstream types leaking past an Anti-Corruption Layer (ACL). |
| **Angle 6: Real-Wire Test Verification** | Verify seam tests run against real Testcontainers (flag any mocked DB driver or broker as **CRITICAL**), include concurrent barrier race tests for keyed writes, and assert rollback/failure paths. |

## 3. Triage-Before-Action Output Protocol

Aggregate findings into three strict severity tiers:

- **CRITICAL (Blocks Merge)**: Data-loss vectors, dual-writes, race conditions, lock-induced downtime, contract drift, non-goal violations, or security flaws.
- **IMPORTANT (Requires Fix Before Close)**: Missing edge-case tests, glossary terminology violations, or suboptimal query patterns.
- **NITPICK (Optional / Defer)**: Minor stylistic preferences.

**Implementer Rule**: Sort and resolve **CRITICAL** and **IMPORTANT** findings first before touching any code. Ignore or defer **NITPICK** items so they never trigger reactive code churn.
