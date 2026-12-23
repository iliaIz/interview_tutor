# Spec 78 T28 (#320) — Wave A Pilot: `TST-43` / `kata_test_vthread_aggregator_bulkhead`

## Scope Delivered

- New Wave A shard `json/mutation_challenges/09_l3_wave_a_concurrency.json` containing exactly one kata:
  `kata_test_vthread_aggregator_bulkhead` (`TST-43`, `curriculumOrder: 43`, `catalogTier: L3`,
  `archetype: concurrency_vthreads`, `capabilityTier: in_sandbox_now`, `gradingContract: semantic_v2`,
  `requiredMutationScore: 80`, no P3 fields).
- Frozen production source `VirtualThreadAggregator` (Java 21 LTS, no preview flags): virtual-thread fan-out with
  input-order aggregation, virtual-thread identity/true parallelism, fair `Semaphore` bulkhead with peak tracking,
  permit release on failure, fail-fast sibling cancellation, constructor validation, and in-memory JFR pinning oracle
  via `VirtualThreadPinningMonitor` (no `Thread.sleep`).
- Starter workspace (contract-preserving skeleton) and reference solution overlay; prompt in `instructionsMarkdown`
  describes the observable contract and RIPR/oracle guidance without leaking mutant diffs, mutant names, or
  reference tests.
- Exactly five witness-verified break-even mutants, all stored as `patch`:
  `mutant_vta_01_synchronized_pin` (`RIPR_2`/`CONCURRENCY_PINNING`),
  `mutant_vta_02_bulkhead_bypass` (`RIPR_3`/`BOUNDARY`),
  `mutant_vta_03_permit_leak_on_failure` (`RIPR_2`/`RESOURCE_LEAK`),
  `mutant_vta_04_no_fail_fast` (`RIPR_4`/`OMISSION`),
  `mutant_vta_05_validation_off_by_one` (`RIPR_3`/`BOUNDARY`); all `expectedKillMode: ASSERTION_ONLY`.
- Authoring fixture `backend/tests/fixtures/kata_authoring_gates/kata_test_vthread_aggregator_bulkhead.json`
  with golden witness proof, five weak subsumption suites, ARID node review, and dedup note versus TST-28.
- Representation/golden/task-code/contract tests generalized to derive counts from manifests instead of hardcoding 42/162.
  Baseline snapshots intentionally remain at 42 katas during T28 (T39 #331 updates them); the baseline guard reports
  `ADDED (1): kata_test_vthread_aggregator_bulkhead`.
- Legacy 42 golden and baseline results remain unchanged.

## Verification

- Golden suite: 7 JUnit 5 tests; baseline pass, 5/5 explicit kills, 0 crash kills, 0 stillborn/ERROR,
  `mutationScore: 100`, oracle diversity 1.0, no scoring findings.
- Starter suite: baseline passes (19-line skeleton) with 0 kills, `mutationScore: 20`, `passedThreshold: false`.
- Weak suites: each single-test weak suite kills only its intended mutant.
- Authoring gates: 10/10 fixtures and negative controls PASS (including TST-43 fixture).
- Golden gate: 43/43 katas PASS; legacy 42 baseline matched exactly; TST-43 starter 20% / golden 100%.
- Catalog guards: 9 shards / 43 katas / 167 mutants, contiguous `TST-01..TST-43` and `curriculumOrder 1..43`,
  100% self-contained full units.
- Representation gate on remote CI passed all proofs (`Measure Mutant Representation` success in run
  `51362071721`); local latency measurements on the development workstation were near the 0.5 ms bound
  (0.51–0.54 ms for 167 mutants) while CI clears it, with no threshold or methodology change.
- Remote `ai-verify.yml` run `51362071721` on commit `701c1d3` is GREEN (job `Quality Gate & Invariant Tests` success).

## Notes / Invariants

- JFR pinning recording is JVM-wide per session: in all-tests golden/witness runs, pin events recorded while one mutant
  evaluation is in flight may be observed by another concurrent mutant session. Each mutant remains deterministically
  killed `EXPLICIT` by its own dedicated test, and each requires all five to be explicit with zero crash kills; the
  single-test weak suites use a JVM-wide guard lock so pin kills stay attributed only to the pin mutant.
- No production platform changes to Spec 74/75/76/77, no scoring/threshold modifications, no new JARs/flags/Docker/heap
  changes, no fabricated fallbacks, and no hardcoded catalog counts.
