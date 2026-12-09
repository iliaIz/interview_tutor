---
name: setup-matt-pocock-skills
description: Scaffold issue tracker, triage labels, GLOSSARY.md layout, and AGENTS.md index. Run once before first use of other engineering skills.
disable-model-invocation: true
---

# Setup Matt Pocock's Skills

Scaffold the per-repo configuration and Tier 0 index that the engineering skills assume:

- **Issue tracker**: where issues live (GitHub by default; GitLab and local markdown are also supported)
- **Triage labels**: the strings used for the canonical triage roles (`ready-for-agent`, `needs-triage`, etc.)
- **Domain docs**: where `GLOSSARY.md` and `docs/adr/` live, and consumer rules for reading them
- **Tier 0 Index**: minimal `<50`-line index table in `AGENTS.md` / `CLAUDE.md`

This is an interactive verification skill, not an open-loop bash script. Explore, present findings, confirm choices with the human engineer, then write.

## Process

### 1. Explore

Inspect the repository starting state. Read whatever exists; do not assume:

- `git remote -v` and `.git/config`: verify host (GitHub vs GitLab vs local).
- `AGENTS.md` and `CLAUDE.md` at repo root: check for existing `## Agent skills` section or orientation tables.
- `GLOSSARY.md` and `GLOSSARY-MAP.md` at repo root. If legacy `CONTEXT.md` / `CONTEXT-MAP.md` exists, offer to run `git mv` to the standardized `GLOSSARY` names.
- `docs/adr/` and any `src/*/docs/adr/` directories.
- `docs/agents/`: check if configuration docs already exist.
- `.scratch/`: indicates whether local markdown issue tracking or scratch pads are active.
- Presence of `skills/triage/`: determines whether Section B runs.
- Monorepo signals (`pnpm-workspace.yaml`, workspace packages, `go.work`, multi-crate `Cargo.toml`).

### 2. Present Findings and Ask

Summarize what exists and what is missing. Proceed sequentially through the sections below.

Lead each section with the recommended option so the user can confirm immediately.

**Section A: Issue Tracker**

Default posture: These skills are designed for GitHub with native sub-issue support.
- **GitHub**: Issues live in GitHub Issues (uses `gh` CLI 2.94+ with native `--parent` and `--blocked-by`).
- **GitLab**: Issues live in GitLab Issues (uses `glab` CLI).
- **Local Markdown**: Issues live as structured files under `.scratch/<feature>/`.
- **Other** (Linear, Jira): Record external workflow in prose.

Record choice in `docs/agents/issue-tracker.md`. Verify remote connectivity (`gh repo view` or `glab repo view`) before proceeding.

**Section B: Triage Label Vocabulary**

Skip this section if `skills/triage` is not installed.

If installed, ask:
> *"Do you want to use the canonical triage labels? (Recommended: **yes**)*"

Canonical labels:
- `needs-triage`: Fresh incoming issue.
- `needs-info`: Blocked on missing reproduction or user details.
- `ready-for-agent`: Fully specified with test seams; autonomous agents may claim.
- `ready-for-human`: Requires product, design, or architectural decision.
- `wontfix`: Closed as out of scope.

On **yes**, record as-is and create any missing labels on the remote (`gh label create`). On **no**, record existing tracker equivalents.

**Section C: Domain Documentation Layout**

- **Single-Context (Default)**: Root `GLOSSARY.md` + `docs/adr/`. Fits 95% of repositories.
- **Multi-Context**: Root `GLOSSARY-MAP.md` pointing to per-package `GLOSSARY.md` files. Propose only when monorepo signals are confirmed.

### 3. Confirm and Edit

Show a unified diff of:
- The `## Agent skills` index block to add to `AGENTS.md` (or `CLAUDE.md`).
- `docs/agents/issue-tracker.md`, `docs/agents/domain.md`, and `docs/agents/triage-labels.md`.

Wait for human confirmation before writing to disk.

### 4. Write

**Target file selection**:
- If `AGENTS.md` exists, update it.
- Else if `CLAUDE.md` exists, update it.
- If neither exists, create `AGENTS.md` with the standard Tier 0 index table (<50 lines).

Never maintain duplicate copies of `AGENTS.md` and `CLAUDE.md`.

Format of the `## Agent skills` block:

```markdown
## Agent skills

| Topic | Pointer |
| :--- | :--- |
| **Issue Tracker** | See `docs/agents/issue-tracker.md` (GitHub native sub-issues & blockers) |
| **Triage Labels** | See `docs/agents/triage-labels.md` (`ready-for-agent`, `needs-info`) |
| **Domain Docs** | See `docs/agents/domain.md` (`GLOSSARY.md`, `docs/adr/`) |
```

Write documentation templates to `docs/agents/`:
- `docs/agents/issue-tracker.md` (from `issue-tracker-github.md`, `gitlab.md`, or `local.md`)
- `docs/agents/domain.md` (from `domain.md`)
- `docs/agents/triage-labels.md` (from `triage-labels.md`, if triage enabled)

### 5. Completion Verification

Run non-destructive read operations to verify the scaffolding:
1. `cat docs/agents/issue-tracker.md`
2. `cat docs/agents/domain.md`
3. Validate `AGENTS.md` / `CLAUDE.md` line count is $\le 50$ lines.

Instruct the human engineer that setup is complete and upstream workflow skills (`/to-spec`, `/to-tickets`, `/wayfinder`, `/implement`) are now grounded in these contracts.
