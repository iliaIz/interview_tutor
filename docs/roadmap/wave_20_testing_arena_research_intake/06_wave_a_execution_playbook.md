# Wave A Execution Playbook (Spec 78 T29–T39)

Operational plan and working rules for delivering the remaining Wave A katas
(`TST-44..TST-63`, shards `09`–`13`) and closing the wave in T39.

- **Status:** owner-approved 2026-12-23. This playbook records *how* we work; it
  never replaces the requirement contract.
- **Contract SSOT:** [`78_SEMANTIC_V2_CANDIDATE_CONTRACT_AND_WAVE_A_KATAS.md`](../../architecture/specs/78_SEMANTIC_V2_CANDIDATE_CONTRACT_AND_WAVE_A_KATAS.md)
  and GitHub issues `#321`–`#331`.
- **Invariants SSOT:** [`AGENTS.md`](../../../AGENTS.md) §0–§10. If this playbook
  ever conflicts with `AGENTS.md` or Spec 78, those win.
- **Mutable state SSOT:** GitHub issues and Actions. Delivery history lives in
  [`delivery_log.md`](delivery_log.md) (append-only).

## 1. Scope and Non-Negotiables

In scope: T29–T38 add 20 katas (`TST-44..TST-63`) in shards `09`–`13`; T39
updates baseline snapshots 42 → 63, docs, registry and the final representation
growth gate.

Hard rules:

1. No threshold hacks, fake PASS, stub approximations, or weakened gates
   (mutation score, break-even, witness/subsumption, scanner/AST, latency).
2. Baseline snapshots stay at **42** until T39. Legacy 42 katas keep
   `legacy_percentage`.
3. No new per-kata libraries/JARs/Maven/Gradle. Sandbox libraries are global Java
   stub sources under `backend/src/services/sandbox/runner/stubs/**`, compiled
   once with the runner into `backend/bin`; `generic_stub_enhancement` uses the
   existing Spec 75 stubs only.
4. Remote `ai-verify.yml` remains the mandatory final gate. Local checks never
   replace it.
5. Never stage `.scratch/`, `docs/guides/`, `uploads/`, or other untracked
   tooling.
6. New JS/TS/Java files ≤ 350 lines; existing JS/TS files over 400 lines are
   decomposed before adding logic (see `AGENTS.md` §8).

## 2. Session Start Ritual (Context Recovery)

Before touching code for any ticket, read in this order:

1. `AGENTS.md` (§0 host profile, §7 MFRDA, §9 domain specs, §10 functional
   registry).
2. This playbook.
3. The GitHub issue for the ticket (`gh issue view <n>`), including comments.
4. The relevant section of Spec 78 (contract + gates for the kata).
5. The current shard JSON and the previous kata's manifest/fixture (TST-43 is
   the reference pattern).
6. `docs/architecture/functional_registry/11_testing_and_mutation_arena.md`
   if touching shared code or guards, plus `delivery_log.md` for latest state.

## 3. Ticket, Stream and Ownership Map

| Stream | Shard(s) | Katas | Tickets | Risk |
| :--- | :--- | :--- | :--- | :--- |
| A | `09` + `10` | `TST-44..TST-49` | T29, T30, T31 | Medium: concurrency + time/identity |
| B | `11` | `TST-50..TST-53` | T32, T33 | Medium/high: Mockito stubs, `STRICT_STUBS`, probes |
| C | `12` | `TST-54..TST-58` | T34, T35, part of T36 | Medium: sociable fakes, transactional fake |
| D | `13` | `TST-59..TST-63` | part of T36, T37, T38 | High: `review_repair`, weak starter suites, assertion probe |

Ownership rules:

- One stream owns its shard JSON files and its authoring fixtures. Two streams
  never edit the same shard file or fixture directory.
- Tickets spanning two streams (T30, T36) are integrated in the main checkout;
  the ticket commit is assembled there after both halves are locally sane.
- Baseline snapshot files, shared guards, and `shared/` schemas are **not**
  owned by content streams; any needed change is raised as a platform task
  before mass authoring.

## 4. Worktrees and Local Concurrency

- Worktrees live on `D:` (e.g. `D:/projects/synced_with_vps/wt_wave20/<stream>`),
  created from the integration branch `feat/wave-20-specs-74-79`.
- Start with **4 workers** (one per stream). Add a 5th (max 6) only when
  measurements show CPU/RAM headroom and zero timeout/flaky regressions.
- Each worker uses its own sandbox daemon port:

| Worker | `SANDBOX_DAEMON_PORT` |
| :--- | :--- |
| Main checkout | 8099 (default) |
| Stream A | 8101 |
| Stream B | 8102 |
| Stream C | 8103 |
| Stream D | 8104 |
| Optional 5th | 8105 |

- Install dependencies per worktree (`npm ci` with warm cache); do not share
  `node_modules` via junctions between branches.
- Never run concurrent builds into the same `dist`/`bin`. Build once in a
  worktree, then run tests; main-checkout integration builds sequentially.
- Stop owned sandbox daemons after runs.

## 5. Risk-First Spikes (Before Mass Authoring)

Two time-boxed spikes run first in throwaway worktrees; they do not commit
content to the integration branch.

- **Spike R — `review_repair` / `assertionProbeRequired`.** Exercise one lazy
  starter suite (candidate: TST-59 or TST-63) through the real golden gate,
  authoring fixture, expected starter ERROR handling, and assertion probe.
  Exit: list of confirmed platform capabilities plus any concrete gaps.
- **Spike S — Spec 75 generic stubs.** Exercise the stubs needed by T32/T33 and
  T29/T30: bytecode ArchUnit classifier, `doAnswer` chains, `STRICT_STUBS`,
  `assertArg`, matcher hygiene, without new JARs/flags. Exit: confirmation or a
  concrete gap list.

If a spike reveals a platform gap, stop and create a small dedicated platform
task (contract + verification) before writing the affected katas. Do not patch
around gaps inside individual katas.

## 6. Verification Tiers

1. **Kata sanity (stream worktree, real wire):** build the sandbox once, then
   run the new kata through the real sandbox daemon — baseline/starter passes
   and stays below 80, golden gets 5 explicit kills / 0 crash / 0 stillborn /
   score 100, weak suites kill only their own mutants, scanner is clean.
2. **Batch integration (main checkout, after 2–3 tickets):** sequential build,
   then targeted catalog gates:
   - `npm --prefix backend run test:practice:mutation-challenges`
   - `npm --prefix backend run test:practice:authoring-gates`
   - `npm --prefix backend run test:practice:starter-integrity`
   - `npm --prefix backend run test:practice:task-codes`
   - `npm --prefix backend run test:practice:mutation-baselines`
   - `npm --prefix backend run test:practice:mutation-representation`
   - full `verify_mutation_golden_gate` once per integrated batch
   - host-profile-appropriate `verifyLocal.js` profile with `--jobs` and
     isolated ports where needed.
3. **Remote gate:** one `ai-verify.yml` dispatch per locally green batch of
   2–3 tickets (see §7). Inspect the concise logs and fix failures before
   closing anything.

## 7. Commits, CI Batching and Closure

- One atomic conventional commit per ticket on `feat/wave-20-specs-74-79`.
- Docs-only commits do not dispatch CI.
- Batch rule: integrate and locally verify 2–3 tickets, push the anchor commit,
  and dispatch `ai-verify.yml` once. All ticket commits in the batch must be
  ancestors of the pushed commit.
- Only after the remote run is green: append the delivery-log entry, append the
  functional-registry entry where code requires it, comment on and close the
  corresponding issues.
- Never close issues or edit registry/baseline snapshots before green CI.
- Do not force-push or rewrite commits that already have green remote evidence.

## 8. Definitions of Done

**Kata DoD:**

- Manifest in the target shard with production, starter and reference solution
  sources; `semantic_v2` metadata per Spec 78; exactly 5 valid mutants in compact
  patch representation, each with RIPR/fault-class rationale.
- Authoring fixture with weak suites, ARID review, dedup note, and required
  probe fields (`assertionProbeRequired` / `refactorResilienceProbe` when the
  contract specifies them).
- Kata sanity evidence (starter and golden behavior, weak-suite isolation).
- No edits to baseline snapshots 42, legacy katas, or shared guards unless
  explicitly scheduled.

**Ticket DoD:**

- All katas in the ticket satisfy Kata DoD.
- Local batch integration checks green on the integration commit.
- Remote `ai-verify.yml` green for the batch commit.
- Issue comment with commit SHA, CI run ID, and concise evidence; issue closed.
- Delivery log appended; registry appended for shared code changes.
- No stray files staged; worktree/daemons cleaned up.

## 9. Context Preservation Protocol

- **Process rules and stream assignments:** this playbook (change only with a
  dated note and reason; never silently).
- **What was delivered:** append a dated entry to `delivery_log.md` per green
  batch: tickets, commit SHAs, remote run ID, issues closed, deviations and
  decisions.
- **Per-ticket deviations:** comment on the GitHub issue at the moment they are
  discovered.
- **Code-level decisions/invariants:** append to the relevant functional
  registry file (§10 of `AGENTS.md`).
- **Contract changes:** Spec 78 (or a new spec) — never hidden in a playbook or
  issue comment.

Do not paste this playbook into issues or AGENTS.md. Keep a pointer, not a copy.

## 10. Forbidden Moves

- No per-kata library bundles or cached JAR schemes: unnecessary against the
  global stub architecture and adds payload/risk.
- No large hand-maintained status file: status derives from GitHub and CI.
- No machine-readable plan file until real tooling consumes it.
- No plan stored only in `.scratch/` or chat history.
- No parallel validators or shortened gates; reuse real loaders/decoders/scanner
  and golden/authoring gates.
- No speculative roadmap files or "locked" phase plans before empirical checks.

## 11. Metrics to Track

Record per batch in `delivery_log.md` (or linked spike notes): authoring time
per kata, competing rework count, local sanity duration, batch integration
duration, remote CI duration and outcome, and any flaky/timeout events. Use
these numbers — not intuition — to decide on the optional 5th/6th worker or
workflow changes.
