---
name: grill-with-docs
description: Interview the human engineer to stress-test a backend plan while recording glossary terms and ADRs. Use when starting feature design in a git repository. Do NOT use outside a working directory.
disable-model-invocation: true
---

# Grill With Docs

Conduct a structured, relentless interview to stress-test an architecture, feature, or backend system change while capturing domain terminology in `GLOSSARY.md` and durable decisions in `docs/adr/`.

## Execution

Call the Skill tool twice:
1. Call the Skill tool with `"grilling"` to walk the active decision frontier and settle distributed invariants.
2. Call the Skill tool with `"domain-modeling"` to align ubiquitous language in `GLOSSARY.md` and capture decisions passing the 3-part test in `docs/adr/`.
