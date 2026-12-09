---
name: handoff
description: Generate a portable, redacted handoff artifact to transfer state across harnesses, worktrees, or colleagues. Use when crossing external agent boundaries.
argument-hint: "What will the next session be used for?"
disable-model-invocation: true
---

# Handoff

Compact the active session into a deterministic, portable handoff artifact to bridge external boundaries (swapping CLI harnesses, switching git worktrees, delegating to an asynchronous subagent, or transferring to a colleague).

*Note*: For in-session context management, consult `PHASE-BOUNDARIES.md` first. Prefer `/clear` + resume or Subagent dispatch over `/handoff` when continuing within the same working tree.

## Process

1. **Classify Session State**:
   - **Landed**: Commits, PRs, merged branches, updated specs, or approved ADRs.
   - **In Flight**: Active branch, uncommitted diffs, open ticket numbers, or pending test failures.
   - **Debris**: Abandoned dead-ends, scratch scripts, or superseded theories. State explicitly: *"Discard these."*

2. **Compose the Handoff Document**:
   Write to the OS temporary directory (`$TMPDIR` / `%TEMP%`, saving to `<tmpdir>/handoff-<session-id>.md`)—never in the working git tree.

   Include:
   - **Objective**: The goal of the receiving session (incorporating user argument hint).
   - **Artifact Pointers**: Exact paths to `GLOSSARY.md`, the spec, the active ticket, and the feature branch (do NOT duplicate their prose).
   - **Verification Seam**: Exact command to run the red/green test loop or deterministic sensor.
   - **Suggested Skills**: Explicit list of skills the next agent should call the Skill tool for.

3. **Mandatory Redaction**:
   Sanitize the document: replace API tokens, credentials, cookie headers, and internal hostnames with `<REDACTED>`.

4. **Shell-Safe Invocation Protocol**:
   To prevent backtick expansion, newline loss, or shell argument truncation when launching the next agent:
   - **Preferred**: Pass the file path directly to the receiving harness:
     `claude --resume-from-file <tmpdir>/handoff-<session-id>.md`
   - **Shell Argument Fallback**: Use the double-dash `--` terminator:
     `claude --bg --name "<session-name>" -- "$(cat <tmpdir>/handoff-<session-id>.md)"`

Display the absolute path of the generated handoff document and the recommended startup command to the human engineer.
