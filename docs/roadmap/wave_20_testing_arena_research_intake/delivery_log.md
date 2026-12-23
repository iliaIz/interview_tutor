# Wave A / Spec 78 Delivery Log

Append-only record of integrated and remote-verified batches. Newest entries at
the bottom. Do not rewrite past entries; add corrections as new dated lines.

Process SSOT: [`06_wave_a_execution_playbook.md`](06_wave_a_execution_playbook.md).

## Format

```text
### YYYY-MM-DD — <batch name>
- Tickets: T.. (#..), ...
- Katas: TST-.. ...
- Commits: `<sha>` <subject>; ...
- Remote CI: ai-verify.yml run <id> — green on `<sha>`
- Issues closed: #..
- Deviations / decisions: none | <one line each>
- Metrics: authoring …, local sanity …, batch integration …, remote CI …
- Log appended: pending (to be filled after green CI)
```

## Entries

### 2026-12-23 — Seed: T24–T28 (pre-playbook, recorded for continuity)
- Tickets: T24 (#316), T25 (#317), T26 (#318), T27 (#319), T28 (#320)
- Katas: TST-43 (`kata_test_vthread_aggregator_bulkhead`, pilot)
- Commits: `e8b58c1` T24, `4af8e1b` T25, `1cded0e` T26, `6a24b0d` T27,
  `701c1d3` T28; docs `1181e64`, `030f0f1`, `d818d81`, `1b9ff2b`, `efe2924`
- Remote CI: runs `51312320989`, `51317609533`, `51320921675`, `51324462868`,
  `51362071721` — all green
- Issues closed: #316–#320
- Deviations / decisions: baseline snapshots intentionally remain at 42 until
  T39; registry through `2.73`.
- Metrics: not captured (pre-playbook).

### 2026-12-23 — Planning docs: execution playbook and delivery log
- Docs only (no CI dispatched): playbook + this log + pointers in README and
  AGENTS.md; owner-approved plan for T29–T39.
- No code, kata, baseline or registry changes.
