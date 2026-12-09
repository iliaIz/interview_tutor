---
name: implement-spec
description: Orchestrate parallel multi-ticket delivery across isolated Git worktrees along the ready frontier. Use when executing a complete multi-ticket spec. Do NOT use for single-ticket builds or speculative refactoring.
disable-model-invocation: true
---

# Implement Spec (Parallel DAG Worktree Orchestrator)

Orchestrate the parallel delivery of a multi-ticket specification across a Directed Acyclic Graph (DAG) using isolated Git worktrees and a shared integration branch.

## 1. The 8-Step Execution Protocol

```mermaid
sequenceDiagram
    participant Lead as Lead Orchestrator
    participant Tracker as Issue Tracker (DAG)
    participant WT as Worker Subagents (Worktrees)
    participant Int as Integration Branch

    Lead->>Tracker: 1. Parse Graph & Identify Ready Frontier
    Lead->>Int: 2. Cut Integration Branch from Default
    loop While Frontier Not Empty
        Lead->>WT: 3. Dispatch Parallel Implementers (Worktrees)
        WT->>WT: 4. Drive TDD against Testcontainers
        WT->>Int: 5. Merge Integration Tip into Worktree
        WT-->>Lead: 6. Report Completion
        Lead->>Int: 7. Fast-Forward Merge Completed Slices
    end
    Lead->>Int: 8. Whole-Branch Code Review & Open PR
```

### Step 1: Verify Issue Tracker Configuration
Confirm tracker access and fetch the ticket DAG. If no tracker is configured, halt and instruct the user to run `/setup-matt-pocock-skills`.

### Step 2: Parse Ticket Graph & Ready Frontier
Read all tickets belonging to the parent spec. Parse `Blocked by` relationships into a DAG. Detect and reject circular dependencies. The **Ready Frontier** is all tickets whose blocking edges are 100% resolved.

### Step 3: Shared Architectural Exploration
If multiple frontier tickets touch unfamiliar modules, dispatch a read-only exploration subagent. Write shared architectural notes to `$TMPDIR` outside the repository so all workers can reference them.

### Step 4: Cut Integration Branch
Cut a single integration branch (`feat/<spec-slug>`) from the default branch tip and push it to remote. All tickets in this spec will land here.

### Step 5: Dispatch Parallel Implementer Subagents
For each ticket on the ready frontier, spawn a background implementer subagent in an isolated Git worktree (`isolation: "worktree"`):
- The implementer reads the ticket and full parent spec.
- Drives `tdd` at the pre-agreed seam using real-wire Testcontainers.
- **Semantic Collision Prevention**: Before reporting completion, the implementer must fetch and merge the current tip of the integration branch into its local branch to verify that parallel changes compile and tests stay green.

### Step 6: Advance the Frontier & Merge Slices
As implementer subagents finish:
- Fast-forward merge completed worker branches into the integration branch.
- Open a Draft Pull Request after the first merge lands.
- Recompute the DAG: tickets whose blockers have landed enter the ready frontier. Spawn new workers until the graph is empty.

### Step 7: Whole-Branch Code Review
Once all tickets are merged into the integration branch, run a comprehensive whole-branch review:
- Call the Skill tool with `"code-review"` over `git diff main...feat/<spec-slug>`.
- Launch a fixer subagent to resolve any **CRITICAL** or **IMPORTANT** findings.

### Step 8: Worktree Cleanup
Remove temporary Git worktrees and prune local ticket branches. Mark the parent specification complete.
