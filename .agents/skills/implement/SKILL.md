---
name: implement
description: Execute an issue tracker ticket test-first in a fresh session with real dependencies. Use when implementing an approved ticket or single feature. Do NOT use for multi-ticket orchestration or speculative coding.
disable-model-invocation: true
---

# Implement (Single-Ticket Execution Edition)

Implement a single approved ticket or vertical slice test-first, from a **fresh context session**, driving verification at the pre-agreed testing seam.

## 1. Fresh Context Invariant

Each ticket must run in its own fresh context window (<100k–150k tokens). If previous conversation remains in context, instruct the engineer to execute `/clear` before starting.

## 2. Context Loading & Spec Anchoring

1. **Read the Full Parent Specification**: Never read only the ticket body or the first 60 lines of the parent spec. Load the parent specification to verify overall architecture, SLOs, and integration contracts.
2. **Read the Ticket's Embedded Contract Slice**:
   - Extract the locked **Pre-Agreed Testing Seam** and **Verification Command**.
   - Review the embedded OpenAPI, Protobuf, DDL, or `{P} C {Q}` clauses.
   - Note the **Explicit Non-Goals**: any edit to a non-goal file is an immediate blocker.

## 3. Test-Driven Implementation Loop

Call the Skill tool with `"tdd"` to drive the implementation:
1. **Red**: Write one focused integration test at the agreed seam verifying the ticket's invariants against real ephemeral dependencies (Testcontainers). Confirm the test goes red for the right behavioral reason.
2. **Green**: Write the minimal surgical code in `src/` to make the test pass.
3. **Distributed Invariants**: If the ticket implements keyed mutations or events, include the concurrent barrier race test and outbox rollback assertion.
4. **Sensor Verification**: Run `python skills/tdd/scripts/check_test_hygiene.py tests/` to verify zero internal mocks.

## 4. Review & Completion

1. Run the repository test suite once before declaring done.
2. Call the Skill tool with `"code-review"` to audit the branch diff against the spec and coding standards.
3. Once clean, commit the changes using conventional commits, update ticket status to `ready-for-review` or closed, and instruct the engineer to execute `/clear` before picking up the next ticket.
