---
name: domain-modeling
description: Align ubiquitous language and architectural decisions across GLOSSARY.md, GLOSSARY-MAP.md, and docs/adr/. Use when defining domain terms, mapping bounded contexts, or recording ADRs. Do NOT use for implementation code or database schemas.
---

# Domain Modeling (Multi-Service Backend Edition)

Maintain strict alignment between spoken engineering terms, the repository's ubiquitous language glossaries, and the codebase implementation.

## 1. Multi-Context Orientation (`GLOSSARY-MAP.md` & `GLOSSARY.md`)

Inspect the repository root for `GLOSSARY-MAP.md` and `GLOSSARY.md` (if legacy `CONTEXT-MAP.md` or `CONTEXT.md` files exist, execute an atomic `git mv CONTEXT.md GLOSSARY.md` and `git mv CONTEXT-MAP.md GLOSSARY-MAP.md`).
- When `GLOSSARY-MAP.md` exists, identify the target bounded context and load only the relevant `./<context>/GLOSSARY.md` files to conserve context budget.
- Split a glossary into sub-contexts listed in `GLOSSARY-MAP.md` only when a sub-domain has distinct domain invariants, its own ubiquitous language cluster, and an independent service or team boundary—never based on line count alone.

## 2. Active Vocabulary & Code Fact-Checking

- **Challenge against the Glossary**: When an engineer or agent uses a term that contradicts `GLOSSARY.md` or appears on an `Avoid:` list, challenge it immediately by citing the existing glossary definition.
- **Cross-Reference Claims with Code**: Whenever an engineer states how a service, transaction, or state machine works, verify the claim against the codebase. If the code contradicts the statement (e.g., synchronous dual-write where an outbox was claimed, or cross-boundary database mutations), surface the contradiction with `file:line` evidence.

## 3. Inline `GLOSSARY.md` Purity & Format Rules

Update `GLOSSARY.md` inline the moment a term crystallizes; create the file lazily only when the first term is settled.

**The Purity Rule**: `GLOSSARY.md` must remain completely devoid of implementation details, SQL column types, framework names, and API route URLs. Where two bounded contexts reference the same concept, the context persisting the durable database state owns the canonical definition; downstream contexts reference it via Published Language or an Anti-Corruption Layer (ACL).

Consult [`GLOSSARY-FORMAT.md`](GLOSSARY-FORMAT.md) for entry formatting (Canonical Definition, Avoid list, Durable State Owner, Invariants).

## 4. Architecture Decision Records (`docs/adr/`)

Propose and write an ADR under `docs/adr/NNNN-slug.md` **only** when a decision passes all three gates:
1. **Hard to reverse**: The cost of changing your mind later is meaningfully expensive.
2. **Surprising without context**: A future reader would wonder "why did they do it this way?"
3. **The result of a real trade-off**: Genuine alternatives existed and a real trade-off was resolved.

If any of the three is missing, skip the ADR. Consult [`ADR-FORMAT.md`](ADR-FORMAT.md) for required template structure and verification state tracking.
