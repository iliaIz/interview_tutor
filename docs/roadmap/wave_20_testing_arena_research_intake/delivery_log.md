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

### 2026-12-23 — Wave A Stream A+B batch: T29–T33 (+ deterministic kill-matrix fixes)
- Tickets: T29 (#321), T30 (#322), T31 (#323), T32 (#324), T33 (#325)
- Katas: TST-44 `kata_test_cas_quota_ledger_epoch`, TST-45
  `kata_test_hexagonal_bytecode_fitness`, TST-46
  `kata_test_vthread_worker_coordinator`, TST-47 `kata_test_billing_cutoff_dst`,
  TST-48 `kata_test_monotonic_uuid_v7`, TST-49
  `kata_test_idempotent_outbox_relay`, TST-50
  `kata_test_idempotent_ledger_dispatcher`, TST-51
  `kata_test_doanswer_batch_snapshot`, TST-52 `kata_test_webhook_callback_chain`,
  TST-53 `kata_test_strict_routing_policy`
- Commits: `a3cf040` T29 TST-44/TST-45; `4f62bd3` T30 TST-46/TST-47;
  `3c3ce34` T31 TST-48/TST-49; `21d3de9` T32 TST-50/TST-51; `a23a222` T33
  TST-52/TST-53; `33d7d21` fix(T30) TST-44 CAS mutant contention windows;
  `6261abb` fix(testing) TST-46/TST-48 weak kill-matrix determinism
- Remote CI: ai-verify.yml run `51405096614` — green on `6261abb` (9m57s;
  full workflow `Quality Gate & Invariant Tests` success). Earlier runs:
  `51389155580` failed on `3c3ce34` (TST-44 golden score 72, M1/M3 survived);
  `51400881468` failed on `a23a222` (TST-46/TST-48 kill-matrix dominance);
  both fixed before the green anchor run.
- Issues closed: #321–#325
- Deviations / decisions: baseline snapshots intentionally remain at 42 until
  T39; registry appended through `2.74`. TST-46/TST-48 kill matrices were made
  deterministic on 2-core CI (barrier/return coordination and bounded
  contention windows) without threshold or gate weakening.
- Metrics: authoring time not captured; competing rework count 2 (CI-only
  determinism failures); local sanity + batch integration green before push
  (authoring gates 20/20, mutation challenges 53 katas/217 mutants, golden gate
  53/53 + baseline equivalence 42/42, scanner 53 suites 0 ERROR, frontend
  catalog contract shards=11/total=53 and production build); remote CI 9m57s
  success; flaky/timeout events 2 (both determinism-only, fixed).
- Log appended: 2026-12-23 after green CI run `51405096614` on `6261abb`.

### 2026-12-23 - Wave A Stream C: T34-T36 (TST-54..TST-59)
- Tickets: T34 (#326), T35 (#327), T36 (#328)
- Katas: TST-54 `kata_test_sociable_order_pricing`, TST-55
  `kata_test_transactional_wallet_ledger`, TST-56
  `kata_test_checkout_outbox_fake_gateway`, TST-57
  `kata_test_underwriting_graph_builders`, TST-58
  `kata_test_subscription_lifecycle_quota`, TST-59
  `kata_test_audit_coverage_illusion`
- Commits: `d60b3b8` T34 TST-54/TST-55 (shard 12); `580605b` T35 TST-56/TST-57
  (shard 12); `ed3a072` T36 TST-58 (shard 12); `c6cd364` T36 TST-59 (new shard
  13, first `review_repair` + `assertionProbeRequired`)
- Remote CI: ai-verify.yml run `51415730590` - green on `c6cd364` (workflow
  `403603723`, ~9m57s; full `Quality Gate & Invariant Tests` success).
- Issues closed: #326-#328
- Deviations / decisions: baseline snapshots intentionally remain at 42 until
  T39; legacy 42 stay `legacy_percentage`; registry appended through `2.75`.
  TST-59 is the first review/repair kata with `starterTestMode:
  'review_repair'`, `assertionProbeRequired: true`, calibrated starter
  (`aiBaselineCalibration`, 90% branch coverage, expected starter scanner
  defect `CONSTANT_TAUTOLOGY@...TokenBucketRateLimiterTest.java:128`), golden
  59/59 PASS with baseline equivalence 42/42 and authoring gates 26/26.
- Docs: added `07_adding_katas_guide.md` (step-by-step instructions for future
  katas) and linked it in the wave README; docs-only commit, no CI dispatch.
- Metrics: local authoring gates 26/26, golden gate 59/59, baseline equivalence
  42/42; remote CI success; no flaky/timeout events in this batch.
- Log appended: 2026-12-23 after green CI run `51415730590` on `c6cd364`.

### 2026-12-23 - Wave A Stream C: T37 (#329) (TST-60, TST-61)
- Ticket: T37 (#329)
- Katas: TST-60 `kata_test_metamorphic_split_allocator` (package
  `com.enterprise.split.allocator`), TST-61 `kata_test_boundary_fx_converter`
  (package `com.enterprise.fx.converter`), both shard 13
- Commits: `6fde70f` TST-60; `47e1dcb` TST-61; `1e86e9d` docs
  (delivery log, registry, `07_adding_katas_guide.md` + README link)
- Remote CI: ai-verify.yml run `51419230889` - green on `1e86e9d` (workflow
  `403603723`; full `Quality Gate & Invariant Tests` success).
- Issue closed: #329
- Deviations / decisions: baseline snapshots intentionally remain at 42 until
  T39; legacy 42 stay `legacy_percentage`; registry appended through `2.76`.
  TST-60 starter 30% / TST-61 starter 8%, golden 100%; expected starter defects
  only `CONSTANT_TAUTOLOGY` (TST-60 line 43; TST-61 lines 29/89), logged via the
  calibrated review_repair starter exemption; golden has 0 ERROR/0 warnings.
  TST-60/TST-61 kill matrices are ideal exclusive antichains, witness kills all
  5 explicitly with `AssertionError`; `07_adding_katas_guide.md` added as
  authoring guide for future katas.
- Metrics: local kill-matrix ideal, authoring gates 28/28 PASS, golden gate
  61/61 PASS, baseline equivalence 42/42; remote CI success; no flaky/timeout
  events in this batch.
- Log appended: 2026-12-23 after green CI run `51419230889` on `1e86e9d`.

### 2026-12-23 - Wave A Stream C: T38 (#330) (TST-62, TST-63) + Spec 77 latency amendment
- Ticket: T38 (#330)
- Katas: TST-62 `kata_test_audit_overmocking_payout` (package
  `com.enterprise.payout.orchestrator`), TST-63 `kata_test_rotten_green_order_fsm`
  (package `com.enterprise.order.fsm`), both shard 13 `test_adequacy_review` /
  `review_repair` / `generic_stub_enhancement`
- Commits: `09b0f06` TST-62; `aa2f92f` TST-63; `585f8c0` fix(testing) Spec 77
  latency budget normalized per mutant (0.5 ms x mutantCount / 162 = 0.8241 ms
  at 267 mutants; owner-approved dated amendment, no decoder/measurement/threshold
  change)
- Remote CI: ai-verify.yml run `51450896103` - green on `585f8c0` (job
  `158991806398`; full `Quality Gate & Invariant Tests` success). Latency
  `0.7781 ms` (2.91 us/mutant, target `<= 0.8241 ms`, met=true), ALL PROOFS
  PASSED, golden 63/63, authoring 30/30.
- Issue closed: #330
- Deviations / decisions: T38/T39 non-goal "no threshold changes" was explicitly
  overridden by the owner after three consecutive CI failures on `aa2f92f` that
  failed ONLY at the absolute 0.5 ms latency bound (0.7982 / 0.5783 / 0.6564 ms;
  2.17-2.99 us/mutant) while every structural proof, golden 63/63 and authoring
  30/30 stayed green. Root cause: 0.5 ms was calibrated at 162 mutants
  (`0.3563 ms` = 2.2 us/mutant) and implies <=1.87 us/mutant at 267 mutants,
  below GitHub runner variance; scaling by mutant count preserves the T10
  per-mutant rate. Baseline snapshots still intentionally remain at 42 until
  T39; legacy 42 stay `legacy_percentage`; registry appended through `2.77`.
  TST-62 starter 26.25% / TST-63 starter 30%, golden 100%; expected starter
  defects only `DO_NOT_MOCK_VALUE_OR_COLLECTION@...IdempotentPayoutOrchestratorTest.java:24`
  and `CONSTANT_TAUTOLOGY@...OrderStateMachineTest.java:29`, logged via the
  calibrated review_repair starter exemption; golden has 0 ERROR/0 warnings and
  kill matrices are ideal exclusive antichains (witness kills all 5 explicitly).
- Metrics: local kill-matrix ideal, authoring gates 30/30 PASS, golden gate
  63/63 PASS, baseline equivalence 42/42; competing rework count 3 (CI-only
  latency failures, root-caused and fixed by the amendment); remote CI success.
- Log appended: 2026-12-23 after green CI run `51450896103` on `585f8c0`.
