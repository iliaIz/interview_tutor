---
name: diagnosing-bugs
description: Diagnose hard bugs and performance regressions via a red-capable feedback loop. Use when troubleshooting broken behavior, test failures, or latency regressions.
---

# Diagnosing Bugs

A discipline for hard bugs. Skip phases only when explicitly justified.

When exploring the codebase, read `GLOSSARY.md` (if it exists) to get a clear mental model of the relevant modules, and check ADRs in `docs/adr/` for the area you are touching.

## Redact

This skill has you show commands, outputs, and captured artifacts. **Redact every secret first**: write `<REDACTED>` in its place. Build loops against env vars, so credentials stay in the environment rather than in command logs. Captured artifacts carry auth headers: quote only the lines that carry the signal.

If the redacted output is not enough to diagnose the bug, halt and request clarification from the human engineer.

## Phase 1: Build a Feedback Loop

**This is the foundation of the skill.** Everything else is mechanical. If you have a **tight** pass/fail signal for the bug (one that goes red on *this* bug), you will locate the root cause; bisection, hypothesis-testing, and instrumentation all consume it. If you do not have one, reading code will not save you.

Spend disciplined effort here. Work systematically through the reproduction hierarchy below. If a deterministic red-capable command cannot be constructed after methodical exploration across seams, halt and request environment access or captured artifacts rather than guessing.

### Ways to Construct a Loop (In Priority Order)

1. **Failing test** at whatever seam reaches the bug: unit, integration, or e2e.
2. **Curl / HTTP script** against a running dev server or container.
3. **CLI invocation** with a fixture input, diffing stdout against a known-good snapshot.
4. **Headless browser script** (Playwright) that drives the UI and asserts on DOM, console, or network calls.
5. **Replay a captured trace**: Save a real network request, payload, or event log to disk; replay it through the code path in isolation.
6. **Throwaway harness**: Spin up a minimal subset of the system (one service, real container dependencies) that exercises the bug code path with a single function call.
7. **Property / fuzz loop**: If the bug is intermittent or data-dependent, run 1,000 generated inputs and assert on invariant preservation.
8. **Bisection harness**: If the bug appeared between two known states (commit, dataset, version), automate test execution so you can run `git bisect run`.
9. **Differential loop**: Run the same input through old-version vs new-version (or two configurations) and diff outputs.
10. **HITL bash script**: Last resort. If a human must click, drive the interaction via `scripts/hitl-loop.template.sh` so the loop remains structured and captured output feeds back.

### Tighten the Loop

Treat the loop as an engineering asset. Once you have a working loop, tighten it:
- **Speed**: Cache setup, skip unrelated initialization, narrow test scope to run in seconds.
- **Sharpness**: Assert on the exact symptom and error code, not merely "did not crash".
- **Determinism**: Pin time, seed RNG, isolate filesystem, and freeze network mocks at the system boundary.

### Non-Deterministic Bugs

The goal is not a single clean reproduction but a **statistically high reproduction rate**. Loop the trigger 100×, run parallel threads, inject stress, narrow timing windows, or add controlled latency. A 50%-flake bug is debuggable; a 1% flake is not. Raise the reproduction rate before proceeding.

### When You Cannot Build a Loop

Stop and state the roadblock explicitly. List the approaches attempted. Request:
1. Access to the environment where reproduction occurs.
2. A redacted captured artifact (HAR file, log dump, core dump, screen recording with timestamps).
3. Permission to add temporary production instrumentation.

**Do NOT proceed to hypothesize without a red-capable command.**

### Completion Criterion: A Red-Capable Command

Phase 1 is complete ONLY when you can name **one command** that you have already executed at least once (showing the redacted invocation and output) that is:
- [ ] **Red-capable**: Drives the actual bug code path and asserts the exact reported symptom (fails on the bug, passes when fixed).
- [ ] **Deterministic**: Consistent verdict across runs.
- [ ] **Fast**: Executes in seconds, not minutes.
- [ ] **Agent-runnable**: Can execute unattended in the background.

## Phase 2: Reproduce & Minimise

Run the loop. Confirm the failure appears.

Verify:
- [ ] The loop produces the failure mode described by the user, not an unrelated adjacent failure.
- [ ] The failure reproduces reliably across repeated runs.
- [ ] You have recorded the exact symptom (error stack, payload diff, latency measurement) for post-fix verification.

### Minimise

Shrink the reproduction to the **smallest scenario that still goes red**. Cut inputs, callers, configuration, database rows, and steps one at a time. Re-run the loop after each cut, keeping only load-bearing elements.

A minimal reproduction shrinks the hypothesis space and directly converts into the permanent regression test in Phase 5.

## Phase 3: Hypothesise

Generate **3–5 ranked hypotheses** before testing any of them. Generating a single hypothesis creates cognitive anchoring.

Each hypothesis must be **falsifiable**: state the concrete prediction it makes.
> Format: *"If `<cause>` is true, then `<action Y>` will make the bug disappear, and `<action Z>` will trigger it immediately."*

If you cannot formulate a falsifiable prediction, the hypothesis is ungrounded: discard or sharpen it.

Present the ranked list to the user before testing if interactive. Proceed with the top-ranked hypothesis if operating asynchronously.

## Phase 4: Instrument

Each probe must test a specific prediction from Phase 3. **Change only one variable at a time.**

Instrumentation hierarchy:
1. **Debugger / REPL inspection** where available. One breakpoint inspection beats ten log lines.
2. **Targeted logs** at boundaries that differentiate the hypotheses.
3. Never emit blanket "log everything" dumps.

**Tag every debug probe** with a unique identifier, e.g. `[DEBUG-trace-7b]`. Untagged logs survive into production; tagged logs are cleanly eradicated with a single `git grep`.

For performance regressions, logs distort timing. Use baseline measurements (`performance.now()`, query plans, profilers) and bisect.

## Phase 5: Fix & Regression Test

Write the regression test **before applying the fix**, ensuring an appropriate seam exists.

A correct seam exercises the **real bug pattern** at the true call boundary. If the only available seam is a shallow mock that does not exercise the failing interaction, a passing test provides false confidence.

**If no correct seam exists, document that architectural limitation.**

With a valid seam:
1. Convert the minimised repro into a failing regression test at that seam.
2. Run the test and verify it fails with the expected symptom.
3. Apply the minimal architectural fix.
4. Run the test and verify it passes.
5. Re-run the Phase 1 feedback loop against the original un-minimised scenario to confirm total resolution.

## Phase 6: Cleanup & Closed-Loop Handoff

Required before declaring the task complete:
- [ ] Original Phase 1 feedback loop runs green.
- [ ] Regression test passes cleanly and is committed.
- [ ] All `[DEBUG-...]` instrumentation tags removed (`git grep` verification).
- [ ] Throwaway scripts or test harnesses deleted or archived.
- [ ] The confirmed hypothesis and root cause are clearly documented in the commit/PR message.

### Closed-Loop Handoff

Never conclude a hard bug at the patch level without eliminating the class of failure:
1. **Harness Guardrail**: Direct the human engineer to invoke `/retro` or run a retrospective analysis to determine what deterministic lint rule, typecheck invariant, or pre-commit AST sensor would have prevented this bug from entering the codebase.
2. **Architecture Remediation**: If Phase 5 revealed that no suitable test seam existed to isolate the failure, instruct the human:
   `"No suitable test seam existed for this regression test. Invoke /improve-codebase-architecture to introduce a deep module seam."`
