# Architecture Decision Record (ADR) Format

ADRs live in `docs/adr/NNNN-slug.md` using 4-digit sequential numbering (`0001-slug.md`).

## Template

```markdown
---
status: accepted # proposed | accepted | superseded by ADR-NNNN | deprecated
verification: pending # pending | enforced (evidence: path/to/test_or_code)
date: YYYY-MM-DD
---

# NNNN. {Short Title of Architectural Decision}

## Context & Problem Statement
What is the business context, distributed constraint, or engineering problem forcing this decision?

## Decision
What is the specific architectural choice? State the chosen option crisply.

## Verification & Guardrail
How is this decision enforced deterministically?
- Linter / Static Type rule: e.g., `arch_sensor.py [ARCH-01]`
- Test Seam: e.g., `tests/integration/test_outbox_rollback.py`

## Consequences
- **Positive**: What capabilities or guarantees are unlocked?
- **Trade-offs / Negatives**: What latency, complexity, or operational cost was accepted?

## Considered & Rejected Alternatives
- **Alternative 1**: Why was it rejected? (e.g., dual-write caused phantom events under crash scenarios).
- **Alternative 2**: Why was it rejected? (e.g., distributed 2PC had unacceptable p99 latency).
```

### Invariant Rules for ADRs:
1. **The Three-Part Gate**: Only write an ADR if it is (1) hard to reverse, (2) surprising without context, and (3) a real trade-off was resolved.
2. **Verification State Separation**: Track both `status` (what was agreed) and `verification` (whether automated tests or CI gates enforce it). Backlog tickets never count as architectural enforcement.
