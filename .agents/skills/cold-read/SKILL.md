---
name: cold-read
description: Probe a published spec and its tickets from a fresh zero-context session to surface unrecorded decisions and interpretive drift. Use before launching /implement. Do NOT use for defect auditing or quality scoring.
disable-model-invocation: true
---

# Cold Read Comprehension Check

Read the provided specification and ticket files from a **clean, zero-context session** (after executing `/clear`).

The goal is to detect **warm-to-cold drift**: identifying constraints that were assumed in conversation but never recorded in the specification.

## Execution Rules

Read the specification and ticket files carefully. Respond strictly with the three sections below, based solely on what is written in those artifacts and the repository files they reference:

### 1. The Purpose
In one paragraph, in plain words, state what this feature or change accomplishes and what existing boundaries it leaves untouched.

### 2. What Each Ticket Builds
For every ticket in sequence, list:
- The exact file paths it will create or modify.
- The concrete shape of the schema, contract, or domain code change.
- The observable behavior and Testcontainers tests that prove completion.

### 3. Where Choices Were Required
List every ticket, contract field, transaction boundary, or failure path that could reasonably be read in more than one way:
- State the alternative interpretations.
- Indicate which interpretation was selected to form the build plan above.

## Prohibitions
- **Do NOT audit the specification for defects**: An agent instructed to hunt for issues will manufacture false positives rather than letting real ambiguities surface naturally.
- **Do NOT issue a readiness grade or verdict**: A grade forces the model to justify a conclusion rather than reporting comprehension.
- **Do NOT add commentary outside these three sections**.
