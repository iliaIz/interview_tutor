---
name: improve-codebase-architecture
description: Scan hot spots for module deepening opportunities, generate an interactive HTML report, and grill selected refactors. Use when addressing structural tech debt.
disable-model-invocation: true
---

# Improve Codebase Architecture

Surface architectural friction and propose **deepening opportunities**: structural refactors that turn shallow pass-through modules into deep, high-leverage abstractions with minimal interfaces.

This workflow is guided by the project's domain model and unified design vocabulary:
- Call the Skill tool with "codebase-design" for the canonical architecture vocabulary (**module**, **interface**, **depth**, **seam**, **adapter**, **leverage**, **locality**) and invariants. Use these terms precisely; ban generic words like "component," "service," or "layer."
- Read `GLOSSARY.md` for ubiquitous domain terminology and `docs/adr/` for recorded architectural decisions.

## Process

### 1. Scope & Explore

**Scope before scanning**: Deepening a module pays dividends only where future change occurs. Prioritize active code paths over dormant ones:
1. Walk commit history (`git log --oneline -n 100 --stat`) to identify **churn hotspots**—files modified repeatedly across recent PRs.
2. Check for deterministic architecture sensors (`archunit`, `dependency-cruiser`, `import-linter`, `eslint-plugin-boundaries`). If present, run them first to identify concrete boundary violations deterministically.
3. If the user specified a subsystem or problem area, constrain the review to that scope.

Read `GLOSSARY.md` and any ADRs under `docs/adr/` touching the target modules.

Dispatch a read-only explorer subagent with a fresh context to examine the hotspot modules:
- Where does understanding a single capability require traversing multiple shallow classes?
- Where are module interfaces almost as complex as their implementations?
- Where have pure helper functions been extracted for testing, leaving caller coordination brittle and untested (lack of **locality**)?
- Where do mock-heavy unit tests expose shallow seams instead of deep behavioral interfaces?

**The Deletion Test**:
If deleting an intermediate module concentrates complexity into a simpler, unified module behind a minimal interface, it is shallow.
> **UI Deletion Test Exception**: Never treat UI components containing conditional rendering, keyboard navigation, or accessibility (ARIA) contracts as shallow pass-throughs. Deleting a UI module pushes complexity onto end-users or root containers. The deletion test applies strictly to backend domain logic, data mappers, and orchestration layers.

### 2. Present Candidates as an Interactive HTML Report

Render candidates into a self-contained HTML file written to the system temporary directory:
- Resolve `$TMPDIR` / `%TEMP%`, saving to `<tmpdir>/architecture-review-<timestamp>.html`.
- Launch the report in the user's default browser (`start <path>` on Windows, `open <path>` on macOS, `xdg-open <path>` on Linux) and display the absolute path.

Use CDN-hosted Tailwind CSS and Mermaid JS (see [HTML-REPORT.md](HTML-REPORT.md) for full scaffold and component classes).

For each candidate card, include:
- **Files**: Exact relative paths involved.
- **Problem**: Root cause of friction (shallowness, leaked abstractions, shallow mocks).
- **Solution**: Concrete proposal for deep interface and hidden implementation.
- **Benefits**: Locality gains, interface simplification, and real-dependency test seams.
- **Visual Comparison**: Side-by-side Mermaid or SVG before/after diagram showing the structural collapse.
- **Recommendation Badge**: `Strong`, `Worth exploring`, or `Speculative`.
- **ADR Impact**: If the proposal touches a previous ADR in `docs/adr/`, flag it explicitly with justification.

Conclude with a **Top Recommendation** card.

Halt and prompt the user:
> *"Which architectural candidate would you like to explore and deepen?"*

### 3. Interactive Grilling & Refinement Loop

Once the human engineer selects a candidate:
1. Call the Skill tool with "grilling" to interrogate design trade-offs, state invariants, failure modes, and test seams.
2. Call the Skill tool with "domain-modeling" to reflect newly crystallised terms in `GLOSSARY.md`.
3. If alternative public interfaces are debated, call the Skill tool with "codebase-design" to execute the *Design It Twice* pattern with parallel subagents.
4. If a candidate is rejected due to a permanent architectural constraint, offer to record a lightweight ADR in `docs/adr/` to prevent future review cycles from re-proposing it.
