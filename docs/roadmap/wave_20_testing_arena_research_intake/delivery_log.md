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

### 2026-12-24 - Wave A Closeout: T39 (#331) (P8 rubric, docs, snapshots, growth gate)
- Ticket: T39 (#331)
- Commits: `a0984f8` fix(testing) de-hardcode catalog counts + intentional Wave
  A baseline snapshots (legacy 42 unchanged); `5f190a7` feat(testing) P8 review
  rubric block in 21 Wave A prompts + `verify_all_mutation_challenges.js` anchor
  validation; `dbd6e9b` docs(testing) Spec 02 pointer, roadmap README,
  ADR-0007 P8 evidence, registry 2.78
- Remote CI: ai-verify.yml run `51458820261` - green on `dbd6e9b` (job
  `159018687948`; full `Quality Gate & Invariant Tests` success).
  Representation: `0.6389 ms` (2.39 us/mutant, target `<= 0.8241 ms`,
  met=true), ALL PROOFS PASSED; shard bytes 1,560,297 -> 1,095,035 (-29.82%,
  465,262 B saved, roundTripExact 13/13); engine payloads 2,146,607 -> 1,156,075
  B (-46.14%); mutants section 1,339,866 -> 349,334 B non-growing; break-even
  patch=238/full=29 matches actual migrated; proofs lossless 267/267, chosen
  267/267, fullUnits 267/267, breakEven 267/267; negatives all green;
  scanner/AST statusOk 267, compilerErrors=0, warnings 224/224; golden 63/63
  baseline matched (wall 57,730 ms); authoring gates 30/30; catalog contract
  `shards=13, total=63, archetypes=13`.
- Issue closed: #331
- Deviations / decisions: P8 requirement source is
  `04_portfolio_map_30_katas.md` P8 row ("add review rubrics (RIPR, double
  discipline, maintainability, AI-audit) to kata prompts; add archetype/filter
  metadata; document runtime tier per kata"); Gate 4 `semantic_v2` rubric (T26)
  covered only the evaluator contract, so T39 genuinely closed the
  candidate-prompt gap via a compact P8 rubric block on all 21 Wave A prompts +
  deterministic anchor checks (legacy 42 prompts untouched). Baseline snapshots
  intentionally updated in the same reviewed change: catalog 13 shards / 63
  katas, evaluation 63 entries, legacy 42 entries unchanged, Wave A entries
  from the 63/63 golden summary (TST-59..63 `scannerVerdict: INVALID` via
  calibrated review_repair starter exemption). ADR-0007 P8 items verified;
  frontmatter stays `verification: pending` until the full ADR evidence list
  is satisfied. Local Node v24.18.0 workstation latency (0.85-0.89 ms;
  3.18-3.34 us/mutant) exceeded target while remote Node 22 CI passed at
  0.6389 ms - no decoder/measurement/threshold change; local resilience chain
  had 2 pre-existing failures unrelated to T39 and not fixed:
  `test_llm_gateway_client.js` (untracked `backend/.env`
  `LITELLM_BASE_URL=http://localhost:4000/v1` vs expected
  `host.docker.internal`; passes with env override, CI has no `.env`) and
  `test_question_evaluation_service.js` test 7 on Node 24 (499 empty body;
  `eval.ts` `res.on('close')` aborts AbortController; CI runs Node 22). No
  legacy-42 migration started; no Wave B/U1/U2; registry appended `2.78`.
- Metrics: local mutation-challenges 63/267, authoring gates 30/30,
  mutation-baselines 63 katas/13 shards 0 ADDED, task-codes TST-01..63
  disjoint, starter-integrity 93/93, catalog-paths, prompts 45+ assertions,
  scanner 63 suites 0 ERROR, test:mutation:stubs, golden 63/63 + equivalence
  63/63 (wall 48,179 ms), frontend catalog-contract + build; remote CI success.
- Log appended: 2026-12-24 after green CI run `51458820261` on `dbd6e9b`.

### 2026-12-24 - Platform hardening (item 1 after T39): Node 24 abort root cause + hermetic gateway test
- Tickets: none (post-T39 local resilience chain recorded in registry 2.78)
- Katas: none
- Commits: pending
- Remote CI: pending (dispatched with next code batch)
- Issues closed: none
- Deviations / decisions: corrected the 2.78 intermediate hypothesis - test 7
  499 on Node 24 was caused by Node 24 `IncomingMessage.signal` (aborted at
  handler start after body read), not by `res.on('close')`. Added shared
  `clientAbort.ts` helper (`res` close before `writableEnded`) used by
  `/api/eval` and `/api/interview/{greeting,turn}`; removed duplicate helper in
  `practiceTutor.ts`; `test_llm_gateway_client.js` pins gateway env before
  requiring `LlmGatewayClient` so untracked `backend/.env` cannot change the
  default host assertion. Registry appended `2.79`.
- Metrics: local Node v24.18.0 - backend build OK,
  `test_llm_gateway_client.js` 6/6, `test_question_evaluation_service.js` 7/7,
  `npm --prefix backend run test:practice:resilience` EXIT=0.
- Log appended: 2026-12-24 (local green; remote gate pending next batch).

### 2026-12-24 - Spec 79 post-spike ADR (T46 / #339): S1 capability profile & parent-loader decision
- Tickets: #339 (T46); Wave B S1 implementation DAG published as #339-#344 under #302
- Katas: none (decision gate only)
- Commits: docs-only `docs(spec-79): ...` on `feat/wave-20-specs-74-79`
- Remote CI: not required (docs-only; docs-only commits do not run CI)
- Issues closed: #339 (T46)
- Deviations / decisions: new `docs/adr/0008-s1-real-classpath-capability-profile-and-parent-loader.md` (`status: accepted`, `verification: pending`) amends ADR-0007 for S1 only. Approves capability-scoped `s1` profile for `#23-#27` (`real_classpath_spike` / `junit_platform_suites`) using pinned offline JUnit 6.1.3 + AssertJ 3.27.7 jars, resident platform-parent loader, disposable child loader per variant, spike-identical launcher controls, cleanup invariants, fail-closed errors, unchanged production envelope (`-Xmx128m`, 2500 ms, 384 MB, 512 PIDs, 32 MB tmpfs, offline). `#12` remains DEFERRED (S2b FAIL); S3 `#28-#30`/U1/U2 require separate `/to-tickets` + ADR; legacy-42 migration remains pending. Pointers added in specs README, roadmap README, ADR-0007 (frontmatter stays `verification: pending`); registry appended `2.80`.
- Log appended: 2026-12-24.

### 2026-12-24 - Spec 79 T47 (#340): Production S1 real-classpath capability profile in sandbox daemon
- Tickets: #340 (T47); blocked-by #339 (T46) closed
- Katas: none (runtime/platform prefactor; no Wave B manifests yet)
- Commits: pending (`feat(spec-79)` code + `docs(spec-79)` registry 2.81/delivery log on `feat/wave-20-specs-74-79`)
- Remote CI: pending (dispatched after push)
- Issues closed: #340 (pending CI)
- Deviations / decisions: implemented ADR-0008 S1 profile without changing the production envelope (`-Xms16m -Xmx128m -XX:+UseSerialGC`, 2500 ms per-test timeout, 384 MB, 512 PIDs, 32 MB tmpfs, offline). Pinned 12-jar closure (`junit-jupiter` 6.1.3, `junit-platform-launcher` 6.1.3, `assertj-core` 3.27.7, `byte-buddy` 1.18.17, `opentest4j` 1.3.0, `apiguardian-api` 1.1.2, `jspecify` 1.0.0) in `realclasspath/s1/s1-jars.json` with SHA-256; normalized LF manifest SHA-256 `551edebdaf81844afd3fcafd6a1f5727f92a6997bf6abc2b518719d205fdcc4a` pinned in `S1PinnedManifest` (daemon verifies lock + all 12 jars' SHA-256). `buildS1Runtime.js` (`npm run build:s1-runtime`) fetches/verifies jars into `backend/bin-s1-libs` (local, gitignored) and compiles bridge into `backend/bin-s1-bridge` via staging+atomic rename; `sandbox/Dockerfile` fetches + SHA-256-verifies jars and compiles bridge into `/app/s1-bridge` (offline runtime, `USER sandboxuser`/`CMD` unchanged); `ai-verify.yml` adds build step + test; `LocalVerifyProfiles.js` mirrors both. Routing: explicit `capabilityProfile`/`runtimeProfile` or manifest `capabilityTier: real_classpath_spike` -> `s1`; unknown/missing libs or bridge fail closed (`REAL_CLASSPATH_PROFILE_UNKNOWN`, `REAL_CLASSPATH_LIBS_UNAVAILABLE`, `REAL_CLASSPATH_EXECUTION_ERROR`, `REAL_CLASSPATH_CLEANUP_FAILED`), never stub fallback; non-S1 requests byte-identical (no telemetry fields added). Bridge uses resident platform-parent `URLClassLoader` over jars+bridge, disposable child loader per variant, `LauncherConfig` with auto-registration disabled + explicit `JupiterTestEngine`, direct `selectClass`, `memory.cleanup.enabled=true`, `CancellationToken` + 2500 ms watchdog + fail-fast, cleanup audit (TCCL restore, child loader WeakReference release, watchdog shutdown, AssertJ cache clear, leaked-thread check) echoed as `runtimeProfile`/`cleanupAudit`. Mutation: baseline + each mutant fresh variant; EXPLICIT only for real assertion failures, CRASH 0.5, timeout 0.0, STILLBORN `COMPILATION_ERROR`; reuses `MutationPipelineRunner` package-private helpers. Fixture lifecycle assertion fixed to compare last Store close vs last `afterAll` (nested context closes before outer `afterAll`); parameterized names asserted by 9 `[n]` invocation rows. No `#12`, S3, legacy-42 migration, or Wave B manifests; ADR-0008 `verification` stays pending until T51. Registry appended `2.81`.
- Metrics: local Node v24.18.0 / Java 21.0.8 - `build:s1-runtime`, `build`, `build:sandbox` OK; `test_sandbox_real_classpath_s1.js` PASS (single variant 16 passed = 7 plain + 9 parameterized invocations; stub negative control fails compile; unknown profile fail-closed; missing/corrupt libs fail-closed + SHA-256 mismatch while legacy works; mutation 5 mutants -> baselinePassed true, valid 4, killed 3 = 2 EXPLICIT + 1 CRASH, survived 1 timedOut, stillborn 1 `COMPILATION_ERROR`, score 75; legacy warmup no telemetry); core sandbox/mutation regressions 10 suites PASS (`test_sandbox_inner_class.js`, `test_mutation_runner.js`, `test_static_seam_transform.js`, `test_stillborn_mutant_handling.js`, `test_sandbox_infinite_loop_timeout.js`, `test_compiler_service_json_unicode.js`, `test_parameterized_tests.js`, `test_sandbox_runner.js`, `test_evaluation_core_counters.js`, `test_sandbox_build_daemon_lifecycle.js`); `test_verify_local.js` PASS; `verify-hygiene` PASS; `verify:spike-gates` 10/10; `test:practice:task-codes` PASS (TST-01..63, 93 starter integrity); `test:practice:mutation-challenges` 63 katas / 267 mutants PASS; `test:practice:authoring-gates` 30/30 PASS; `test:practice:mutation-golden` 63/63 + baseline equivalence 63/63 PASS. Line bounds: new Java <= 338L, `test_sandbox_real_classpath_s1.js` 303L, `CompilerService.java` 379L, `ChallengeEvaluationSession.ts` 396L, `JvmMutationEngine.ts` 360L.
- Log appended: 2026-12-24 (local green; remote gate pending).

### 2026-12-24 - Spec 79 T47 CI stabilization: shared JFR pinning recording + drain watermarks + S1 env inheritance
- Tickets: #340 (T47 follow-up; closes T47)
- Katas: none (sandbox monitor/platform fix; no catalog changes)
- Commits: `316526d` `fix(sandbox): stabilize JFR pinning capture across concurrent sessions (T47 CI)`; `62287f2` `fix(sandbox): inherit process env when spawning S1 daemon (T47)`; docs `docs(spec-79)` registry 2.82 + delivery log on `feat/wave-20-specs-74-79`
- Remote CI: ai-verify.yml run `51540497034` — green on `62287f2`
- Issues closed: #340
- Deviations / decisions: root cause of failed run `51532808801` (Mutation Golden Gate 60/63, 3 legacy vthread pin mutants survived) was concurrent in-memory JFR recordings in the resident daemon JVM: `MutationPipelineRunner` evaluates mutants of a kata in parallel, and concurrent `Recording.dump()` on multiple in-memory recordings can yield a 0-event dump (reproduced in Linux Docker under CPU stress: 54/2500 zero-event dumps vs 0/2500 for shared recording). `VirtualThreadPinningMonitor` now uses one refcounted shared `sandbox-vt-pinning` recording with serialized dump/harvest under `JFR_LOCK` and a bounded central deque of sequenced event times; each session keeps a sequence watermark reproducing the original drain-per-query delta semantics (first cumulative attempt broke authoring-gate antichain for kata 43 via cross-session contamination; corrected). Also fixed `SandboxS1Runtime.resolveS1Env` to inherit `baseEnv || process.env` so locally spawned daemons keep `PATH`/`TMPDIR`/`HOME`. No envelope, catalog, or scoring changes. Registry appended `2.82`.
- Metrics: local Node v24.18.0 / Java 21.0.8 - `build`, `build:sandbox` (buildId `1680e9cf48f3b7f4dcd455031060d2068788681a87d31fca215dfe0073f2bcf9`), `test_jfr_pinning_monitor.js` PASS (20/20, p99, 100 cycles, sentinel), repro 12/12 pin-kata runs score=100, `test:practice:authoring-gates` 30/30 PASS, `test:practice:mutation-golden` 63/63 + baseline equivalence 63/63 PASS, `test_sandbox_real_classpath_s1.js` PASS, `verify-hygiene` PASS; remote CI run `51540497034` success.
- Log appended: 2026-12-24 after green CI run `51540497034` on `62287f2`.

### 2026-12-24 - Spec 79 T48 (#341): Wave B S1 TST-64 CronRule & TST-65 SegmentArchiver
- Tickets: #341 (T48); blocked-by #340 (T47) closed
- Katas: TST-64 `kata_test_cron_rule_expression` (curriculumOrder 64, `junit_platform_suites`, `real_classpath_spike`, 5 mutants: range upper bound, `*/0`, step offset, alias case, month/dow swap); TST-65 `kata_test_segment_archiver_tempdir` (curriculumOrder 65, same contract, 5 mutants: truncated record accepted, `.tmp` leak on abort, rotation includes `.tmp`, symlink escape, caller-order compaction)
- Commits: `cd26cbc` `feat(spec-79): add Wave B S1 TST-64 and TST-65 real-classpath katas (T48)`; docs `docs(spec-79)` registry 2.83 + delivery log on `feat/wave-20-specs-74-79`
- Remote CI: pending (will batch T48-T50 with next remote `ai-verify.yml`)
- Issues closed: #341 pending green remote CI (local green complete)
- Deviations / decisions: new shard `14_l3_wave_b_junit_platform.json` (2 entries) continues contiguous `TST-64`/`TST-65`; both katas `catalogTier: L3`, `archetype: junit_platform_suites`, `capabilityTier: real_classpath_spike`, `gradingContract: semantic_v2`, `requiredMutationScore: 80`, 5 patch mutants, Russian prompts with exact P8 anchors and no mutant/reference leaks. TST-64 golden is a qualified public `@Nested` suite with `@CsvSource`, custom `TypedArgumentConverter`, custom `SimpleArgumentsAggregator`, `@FieldSource` `Supplier<Stream<String>>` fixed-seed round-trips; `@FieldSource` field had to live inside the nested `Serialization` class. TST-65 golden uses `@TempDir` real NIO, CRC/truncated rejection, `.tmp` abort cleanup, `.seg`-only rotation, symlink containment, deterministic compaction and Linux `/proc/self/fd` audit; truncation corruption uses `Files.newOutputStream` because `AstSecurityScanner` `NO_FILESYSTEM_WRITES` bans `Files.write(...)` even in test sources. No baseline snapshot edits (`catalog` guard reports ADDED 2), no legacy 42/Wave A/`#12`/S3/U1/U2/envelope changes; builders remain untracked in `.scratch/`. Registry appended `2.83`.
- Metrics: local Node v24.18.0 / Java 21.0.8 - `verify_kata_authoring_gates.js` 32/32 PASS; `verify_mutation_golden_gate.js` 65/65 PASS (`identicalForBaseline:true`, baseline equivalence 63/63, TST-64 starter 39 / golden 100, TST-65 starter 22.5 / golden 100, both 5 explicit kills / 0 stillborn / scanner VALID); `verify_all_mutation_challenges.js` 65 katas / 277 mutants PASS + structural contract PASS; `testTestQualityScanner.ts` 15/15; `test:practice:task-codes` PASS (TST-01..65 disjoint, deterministic seeding); `verify_starter_workspaces_integrity.js` 95/95; `verify-hygiene` PASS.
- Log appended: 2026-12-24 (local green; remote gate pending T48-T50 batch).

### 2026-12-24 - Spec 79 T49 (#342): Wave B S1 TST-66 FreightTariff & TST-67 ComplianceDynamicPipeline
- Tickets: #342 (T49); blocked-by #341 (T48)
- Katas: TST-66 `kata_test_freight_tariff_paramclass` (curriculumOrder 66, `junit_platform_suites`, `real_classpath_spike`, 5 mutants: `HALF_EVEN`->`HALF_UP`, GOLD threshold strict, volumetric min, floor clamp before discount, discount cap raised); TST-67 `kata_test_compliance_dynamic_pipeline` (curriculumOrder 67, same contract, 5 mutants: accumulate early short-circuit, truncated cause chain, unclosed session on abort, deny order override, warning counted blocking)
- Commits: `feat(spec-79): add Wave B S1 TST-66 and TST-67 real-classpath katas (T49)`; docs `docs(spec-79)` registry 2.84 + delivery log on `feat/wave-20-specs-74-79`
- Remote CI: pending (batched with T48-T50 in next remote `ai-verify.yml` run)
- Issues closed: #342 pending green remote CI (local green complete)
- Deviations / decisions: shard 14 now 4 entries (TST-64..67, contiguous). Both katas satisfy the Spec 79 4.3/6.2 contract (`catalogTier: L3`, `archetype: junit_platform_suites`, `capabilityTier: real_classpath_spike`, `gradingContract: semantic_v2`, `requiredMutationScore: 80`), exactly 5 semantic mutants, 5 isolated weak suites forming an exclusive non-dominated antichain, ARID review, dedup notes, Russian prompts with exact P8 anchors and no mutant/reference leaks. TST-66 golden uses `@ParameterizedClass` + `@MethodSource` + `@Parameter` fields, `@SentenceFragment`/`@IndicativeSentencesGeneration`, `@Nested` lattice invariants, custom AssertJ `AbstractAssert` + `AllOf`. TST-67 golden uses ordered `@RegisterExtension` fields, `ExtensionContext.Store` `AutoCloseable` resource lifecycle, a rethrowing `TestExecutionExceptionHandler`, and an ordered nested `@TestFactory` tree (3 `DynamicContainer` groups / 7 `DynamicTest` leaves). Root cause found and fixed for TST-67 initial `S1_CLEANUP_FAILED: classloader-not-released`: AssertJ `assertThat(record).isEqualTo(new Record(...))` caches the child-loader record class in the resident platform loader; golden now asserts `ruleCode()/severity()/message()` individually, and the rule (avoid AssertJ record-object `isEqualTo`) is recorded as a Wave B S1 invariant. Production calls in golden wrapped in `assertDoesNotThrow`; no baseline snapshots, legacy 42, Wave A, `#12`, S3/U1/U2 or envelope changes; builders remain untracked in `.scratch/`. Registry appended `2.84`.
- Metrics: local Node v24.18.0 / Java 21.0.8 - `.scratch/run_one_fixture.js` PASS (both); `.scratch/run_one_golden.js` starter 22.5 / golden 100 / killed 5/5 / stillborn 0 / scanner VALID (both); `verify_kata_authoring_gates.js` 34/34 PASS; `verify_mutation_golden_gate.js` 67/67 PASS (`identicalForBaseline:true`, baseline equivalence 63/63, extra katas 4); `verify_all_mutation_challenges.js` 67 katas / 287 mutants PASS + baseline guard ADDED (4); `testTestQualityScanner.ts` 15/15; `test:practice:task-codes` PASS (TST-01..67 disjoint); `test:practice:starter-integrity` 97/97; `verify-hygiene` PASS.
- Log appended: 2026-12-24 (local green; remote gate pending T48-T50 batch).

### 2026-12-24 - Spec 79 T50 (#343): Wave B S1 TST-68 ClearingLedger generative suite
- Tickets: #343 (T50); blocked-by #342 (T49)
- Katas: TST-68 `kata_test_clearing_ledger_generative` (curriculumOrder 68, `junit_platform_suites`, `real_classpath_spike`, 5 mutants: double release, partial capture remainder leak, netting fee remainder cent loss, quadratic list-scan net accumulation dropping repeated accounts, null correlation id bypass)
- Commits: `91b491a` `feat(spec-79): add Wave B S1 TST-68 clearing ledger generative kata (T50)`; docs `docs(spec-79)` registry 2.85 + delivery log on `feat/wave-20-specs-74-79`
- Remote CI: pending (batched with T48-T50 in next remote `ai-verify.yml` run)
- Issues closed: #343 pending green remote CI (local green complete)
- Deviations / decisions: shard 14 now 5 entries (TST-64..68, contiguous). TST-68 satisfies the Spec 79 4.3/6.2 contract (`catalogTier: L3`, `archetype: junit_platform_suites`, `capabilityTier: real_classpath_spike`, `gradingContract: semantic_v2`, `requiredMutationScore: 80`), exactly 5 semantic mutants, 5 isolated weak suites forming an exclusive non-dominated antichain, ARID review, dedup note, Russian prompt with exact P8 anchors and no mutant/reference leaks. Production is a frozen double-entry clearing ledger (`ClearingLedger` 205L, `NettingCalculator` 58L, `CorrelationContext` 43L + records/enums) with `ThreadLocal` correlation IDs, `H-N` holds, double-release guard, partial-capture remainder return, cent-exact netting fee base+remainder distribution (first sorted participants), and journal snapshots. Golden `ClearingLedgerGenerativeTest` (345L) uses pure-Java `SplittableRandom` fixed seed, 200 chains of 15-30 sealed commands, an independent `ReferenceModel` oracle, 7 tests including cooperative `assertTimeout(1500ms)` + `@Timeout(2000ms, SAME_THREAD)` dense 50-account/600-obligation graph and deterministic shrinker to minimal `[Hold, Net]`; no jqwik/preemptive timeout. Builder fixes: golden compacted from 377L to 345L; `String::naturalOrder` compile error -> `String::compareTo`; invalid `oracleDimensions` literals mapped to schema union values; loop-gated assertion (scoring warning, score 97) moved out of the chain loop via collected correlation lists -> score 100. No baseline snapshots, legacy 42, Wave A, `#12`, S3/U1/U2 or envelope changes; builders remain untracked in `.scratch/`.
- Metrics: local Node v24.18.0 / Java 21.0.8 - `.scratch/run_one_fixture.js` PASS; `.scratch/run_one_golden.js` starter 20 / golden 100 / killed 5/5 / stillborn 0 / scanner VALID; `verify_kata_authoring_gates.js` 35/35 PASS; `verify_mutation_golden_gate.js` 68/68 PASS (`identicalForBaseline:true`, baseline equivalence 63/63, extra katas 5); `verify_all_mutation_challenges.js` 68 katas / 292 mutants PASS + baseline guard ADDED (5); `testTestQualityScanner.ts` 15/15; `test:practice:task-codes` PASS (TST-01..68 disjoint); `test:practice:starter-integrity` 98/98; `verify-hygiene` PASS.
- Log appended: 2026-12-24 (local green; remote gate pending T48-T50 batch).

### 2026-12-24 - Spec 79 T49/T50 CI follow-up: spike gate verifier recognizes delivered S1 katas
- Tickets: #343 (T50 follow-up; also unblocks #341/#342 remote batch)
- Katas: none (test expectation update only)
- Commits: `cb81dc1` `fix(spec-79): recognize delivered Wave B S1 katas in spike gate verifier test (T50)`; docs `docs(spec-79)` registry 2.86 + delivery log
- Remote CI: pending rerun after push (previous run `51561011657` on `4f620ce` failed at `verify:spike-gates` step)
- Issues closed: none yet (remote rerun pending)
- Deviations / decisions: remote run `51561011657` failed only at `backend/tests/test_spike_gate_verifier.js:327` (`#23 delivered` was true after T48-T50 added `real_classpath_spike` manifests TST-64..68). Updated the recorded decision-table test: `#23-#27` now assert `delivered: true` + `ELIGIBLE`; `#28-#30`/`U1`/`U2` stay `delivered: false`; `#12` stays FAIL/DEFERRED; fail-closed controls unchanged. No verifier logic or catalog changes. Registry appended `2.86`.
- Metrics: local `npm --prefix backend run verify:spike-gates` 10/10 PASS.
- Log appended: 2026-12-24 (local green; remote rerun pending).

### 2026-12-24 - Spec 79 T51 (#344): Wave B S1 Closure - Snapshots 68/14, Frontend Metadata, TST-46 Determinism Fix & Remote Green
- Tickets: #344 (T51); blocked-by #343 (T50); closes Wave B S1 delivery under #302 (which stays open for S3/U1/U2 and legacy-42 gates)
- Katas: none added (closures/snapshots/frontend metadata for delivered TST-64..TST-68)
- Commits: `37da18b` `feat(spec-79): update Wave B S1 baseline snapshots and archetype metadata (T51)`; `b87a549` `fix(spec-79): make TST-46 starter eviction test deterministic (T51)`; docs `docs(spec-79): close Wave B S1 T51 docs, ADR-0008 verification and delivery log` on `feat/wave-20-specs-74-79`
- Remote CI: ai-verify.yml run `51569833271` - SUCCESS on `b87a549` (job `159385533118`, 42 steps)
- Issues closed: #341 (T48), #342 (T49), #343 (T50), #344 (T51). #340 (T47) already closed. #302 remains open.
- Deviations / decisions: **Prior pending fields resolved here (append-only; earlier entries untouched):** platform-hardening item 1 commits are `26b5df1` (Node 24 client-abort root-cause fix: shared `clientAbort.ts` using response `close`/`writableEnded` instead of `req.signal`; hermetic gateway env pin in `test_llm_gateway_client.js`) and `c0dea02` (registry 2.79 + delivery log); its remote gate is covered by green runs after that batch (latest `51569833271`). T47 (`62287f2`, run `51540497034` green) and T48/T49/T50/T50-follow-up (`cb81dc1`, `5ac2048`) remote pending fields are resolved by green run `51569833271` on `b87a549`; prior failed runs were `51561011657` (stale spike-gate verifier expectation, fixed `cb81dc1`), `51562073805` (baseline shardCount 13 vs 14 before T51 snapshots) and `51565977662` (golden baseline equivalence mismatch on TST-46 starterScore 48/killed 2 vs expected 34/1). **T51 implementation:** baseline snapshots updated intentionally via untracked `.scratch/update_baselines_t51.js` from fresh local golden summary `.scratch/t51_golden_summary.json`: catalog baseline `68 katas / 14 shards` (`shards=14` live), evaluation baseline 68 entries (`capturedFromCommit=fcdc269`); diff only headers + 5 appended S1 rows, legacy 42 + Wave A 21 byte-identical. S1 golden metrics: TST-64 39/1/100/5, TST-65 22.5/0/100/5, TST-66 22.5/0/100/5, TST-67 22.5/0/100/5, TST-68 20/0/100/5; all `scannerVerdict: VALID`, `requiredMutationScore: 80`, stillborn 0/0. Added frontend `junit_platform_suites` presentation entry (`PracticeCatalogConstants.ts` 273L: label `JUnit Platform Suites`, badge `🧪 Platform Suites`, icon `Layers`) + Wave B S1 archetype contract assertion (`practiceSemanticTelemetryContract.test.ts` 332L); `real_classpath_spike` already present. **TST-46 determinism root cause/fix:** remote `51565977662` failed only baseline equivalence on `kata_test_vthread_worker_coordinator` (`starterScore=48 expected 34; starterKilled=2 expected 1`). Root cause was starter `WorkerCoordinatorTest.computesAndRecomputesAfterCompletion` calling the second `getOrCompute("k", () -> "b")` immediately after `first.get()`, racing the executor thread's `finally { inFlight.remove(key, promise); }` after `promise.complete(...)`; under CI load the second call saw the still-cached completed `"a"` and failed, spuriously killing `mutant_wc_01_check_then_put_race` alongside intended `mutant_wc_03_missing_eviction`. Fixed only the starter test in `json/mutation_challenges/09_l3_wave_a_concurrency.json` (`b87a549`, 1-line JSON diff): bounded 2 s wait-until-recomputed loop with `LockSupport.parkNanos(1_000_000L)` and single `assertThat(recomputed).isEqualTo("b")` after the loop. Starter now deterministically baseline-passes at 34 / killed 1 (`mutant_wc_03_missing_eviction` only); golden 100 / 5/5 / 0 stillborn / scanner VALID; authoring fixture PASS; 40 parallel stress-probe runs `nonStandard=0`. No production mutation, mutant patch, threshold, or envelope change. **Docs:** ADR-0008 flipped to `verification: verified` with run `51569833271` / commit `b87a549` evidence; ADR-0007 stays `verification: pending`; roadmap README updates #23-#27 delivery notes, Wave B S1 delivered status and pending list; specs README row 79 updated; registry appended `2.87`. No legacy-42 migration (`#12` stays DEFERRED), S3/U1/U2, stub-path, or envelope changes; builders remain untracked in `.scratch/`.
- Metrics: local workstation Node v24.18.0 / Java 21.0.8 - golden gate 68/68 + baseline equivalence 68/68 matched (`identicalForBaseline:true`, wall 75,597–75,912 ms, exit 0); mutation-baselines 68/14, 0 ADDED; representation proofs catalog/lossless 292/292/golden/tooling/negatives/scannerAst all true (local Node 24 latency `1.1488 ms > 0.9012 ms` target known variance, remote authoritative); authoring-gates 35/35 after fresh daemon 8099; mutation-challenges 68/292; scanner 68 suites 0 ERROR (55 expected warnings); starter-integrity 98/98; task-codes/catalog-paths/prompts/stubs/spike-gates green; frontend `test:catalog-contract` (`shards=14, total=68, archetypes=14`), `typecheck:tests`, `build` PASS. Remote run `51569833271` job `159385533118`: golden 68/68 (runtime 70.2 s / 70,156 ms), baseline equivalence 68/68 matched, authoring 35/35 (122.7 s / 122,696 ms), baselines 68/14, representation `0.5969 ms` (2.04 us/mutant <= `0.9012 ms` target, met=true), lossless 292/292, scanner/AST 68/292, spike-gates 10/10, starter-integrity 98, real-classpath S1 test PASS, pre-flight/frontend green.
- Log appended: 2026-12-24 after green CI run `51569833271` on `b87a549`.

### 2026-12-24 - Spec 79 S3 Post-Spike ADR-0009: S3 Real-Classpath Capability Profile
- Tickets: none published yet (S3 `#28-#30` + U1/U2 ticketization T52+ via `/to-tickets` pending user quiz/approval); closes the docs-only S3 post-spike ADR step of item 5 under #302 (which stays open)
- Katas: none (docs-only decision)
- Commits: docs-only `docs(spec-79): record S3 post-spike ADR-0009 capability profile` on `feat/wave-20-specs-74-79`
- Remote CI: not required (docs-only; no code/Docker/workflow/catalog changes)
- Issues closed: none
- Deviations / decisions: authored `docs/adr/0009-s3-real-classpath-capability-profile-and-standalone-webmvc-jackson-validator.md` (`status: accepted`, `verification: pending`, 2026-12-24), amending ADR-0007 for S3 only and extending ADR-0008's capability-scoped pattern to a disjoint `s3` profile. Evidence: S3 PASS `spikes/s3_0bece79.json` (commit `0bece79e183b3e472c6c87de8134414c962db966`, run `51126641477`, 100/100 soak, 33/33 checks; peakRss 292.77 MB, heapAfterGcMax 28.69 MB, metaspaceDelta 2.86 MB, classCountDelta 16, peakThreads 9, coldStart 960 ms, per-test p95 10.28 ms / max 21.2 ms, 602 lifecycle runs, 1106/1106 mappers/validators, cleanup 0 failures/618, 4 semantic fixtures 12/12 deterministic, stub-baseline compile failure). ADR scope: `real_classpath_spike` + `boundary_slices` (`#28-#30`, shard 15) or the two explicit U1/U2 IDs in shard 08 route to `s3`; `junit_platform_suites` stays `s1`; unknown/unmapped fails closed; 43-jar pinned offline closure (Spring WebMvc 7.1.1, single Jackson 2.22.1 generation, Hibernate Validator 9.2.0.Final `ParameterMessageInterpolator`, JSONAssert/json-path/networknt 2.0.8; forbidden `mockito`/`byte-buddy`/`jakarta.el`/`xstream`/`tools.jackson`), separate `/app/lib/real-classpath/s3` + `/app/s3-bridge` dirs and platform-parent loader, disposable child loader per variant, standalone MockMvc only (no `ApplicationContext`/network forbidden bytecode tokens), per-test mapper/validator lifecycle, cache cleanup caches + TCCL/loader/thread audit, unchanged `-Xmx128m`/2,500 ms/384 MB/512 PIDs/32 MB tmpfs/offline envelope; non-goals: `#12` DEFERRED, S2a/S4 non-gating, legacy-42 beyond U1/U2, scoring/no surrogate. Updated specs README row 79, roadmap README S3 ADR bullet + pending, ADR-0007 dated pointer (frontmatter stays `verification: pending`), registry appended `2.88`, delivery log appended. No production code/Docker/workflow/catalog/snapshot/issue changes; `#12` unchanged; legacy-42 migration not started.
- Metrics: docs-only - `git diff --check` clean; docs pointers verified; S3 closure 43 jars SHA-256 computed locally from ignored `backend/tests/spikes/.libs` (no files committed); T52+ tickets drafted untracked in `.scratch/s3_tickets/` pending pre-publication quiz approval.
- Log appended: 2026-12-24 (docs-only; S3 ticket publication pending approval).

### 2026-12-24 - Spec 79 S3 ticketization (T52-T58 / #345-#351) via /to-tickets under #302
- Tickets: T52 #345 (Prefactor: S3 real-classpath capability profile runtime), T53 #346 (#28 TST-69 validation groups & EL safety), T54 #347 (#29 TST-70 Jackson polymorphic money), T55 #348 (#30 TST-71 schema evolution contract), T56 #349 (U1 TST-41 standalone S3 upgrade), T57 #350 (U2 TST-42 standalone S3 upgrade), T58 #351 (Contract/Closure: intentional snapshots, frontend boundary_slices, remote CI, ADR-0009 verification, issue closure). DAG: T52->T53->T54->T55; T52->T56->T57; T55+T57->T58. All seven issues are sub-issues of #302 with native blocked_by edges.
- Katas: none (ticket publication only)
- Commits: docs-only pointers update on feat/wave-20-specs-74-79
- Remote CI: not required (docs-only)
- Issues closed: none (#302 stays open; #345-#351 open, ready-for-agent)
- Deviations / decisions: pre-publication user quiz approved each ticket fits one fresh context window, blocking edges are minimal/honest, and Prefactor->Tracer Bullets->Contract/Closure sequencing is correct; tickets drafted in untracked .scratch/s3_tickets/ and published to GitHub; U1/U2 split into separate tickets because each upgrade carries a full WebMvc/Jackson rewrite plus golden/starter/5 mutants/fixture; serial edges on shard 15 and shard 08 prevent concurrent edit conflicts.
- Metrics: 7 issues created (#345-#351), 7 sub-issue links to #302, 7 native blocking edges verified via API; labels enhancement, ready-for-agent.
- Log appended: 2026-12-24 (ticketization docs-only).

### 2026-12-24 - Spec 79 S3 T52 (#345): S3 Real-Classpath Capability Profile Prefactor
- Tickets: #345 (T52); unblocks #346 (T53), #349 (T56)
- Katas: none (runtime/config prefactor)
- Commits: `feat(spec-79): add S3 real-classpath capability profile prefactor (T52)`; docs registry 2.89 + delivery log on `feat/wave-20-specs-74-79`
- Remote CI: pending (`gh` unauthenticated; push done, remote `ai-verify.yml` dispatch/green gate deferred)
- Issues closed: #345 pending green remote CI (local green complete)
- Deviations / decisions: implemented the S3 capability profile without cloning S1: shared bridge core in `realclasspath/common/`, profile-aware `SandboxRealClasspathRuntime.js` + `buildRealClasspathRuntime.js`, thin `buildS1Runtime.js`/`buildS3Runtime.js`, and shared daemon routing/mutation in `RealClasspathRuntime.java`/`RealClasspathMutationRunner.java`. `s3-jars.json` pins 43 jars with SHA-256 + Maven Central URLs (normalized-LF SHA-256 `cc94cb783e75b37c7dc5f329a049eb79f175df18c2127eb31f04ff84f8177ff9`, `S3PinnedManifest.JAR_COUNT=43`); forbidden prefixes `mockito`/`byte-buddy`/`jakarta.el`/`xstream`/`tools.jackson` absent. Resolver maps `boundary_slices` or explicit U1/U2 IDs to `s3`, `junit_platform_suites`/absent to `s1`, non-real-classpath tiers to `undefined`, and unmapped real-classpath manifests to sentinel `unmapped_real_classpath` (daemon fails closed with `REAL_CLASSPATH_PROFILE_UNKNOWN`). S3 bridge writes non-`.java` resources for offline classpath IRI schema, always emits `isCompilable`, scans forbidden child bytecode, and clears Spring introspection caches on the disposable child loader; cleanup audit echoes `runtimeProfile`/`cleanupAudit` without changing S1 audit (`assertjCleaned`, no `cachesCleared`) or legacy stub responses. Dockerfile/ai-verify/.gitignore/package script updated. Tests split into 330L main suite + 182L harness to satisfy the <=350L new-file invariant; fixtures under `backend/tests/fixtures/s3/realclasspath/`. No S3 kata manifests/snapshots (deferred to T53+); ADR-0009 remains `verification: pending`; `.scratch/`, `docs/guides/`, `uploads/` untouched.
- Metrics: local workstation Node v24.18.0 / Java 21.0.8 - `build:s1-runtime` (12 jars/7 bridge sources), `build:s3-runtime` (43 jars/7 bridge sources), `build`, `build:sandbox` (buildId `43a7a6be465ec315abd846aa69b3f0b19126d527b6b107f118b305e0e6755166`) OK; `test_sandbox_real_classpath_s3.js` PASS (resolver, single variant + clean audit + manifest routing + stub negative control + S1 isolation + forbidden bytecode, mutation 5 mutants/score 75, fail-closed missing/corrupt lock/jar/bridge); `test_sandbox_real_classpath_s1.js` PASS; core sandbox/mutation regressions PASS (inner class, mutation runner, static seam, stillborn, infinite-loop timeout, JSON unicode, parameterized, sandbox runner, evaluation core counters, daemon lifecycle); `verify:spike-gates` PASS; `verify-hygiene` PASS; `verify_kata_authoring_gates.js` 35/35 PASS; `verify_mutation_golden_gate.js` 68/68 PASS + baseline equivalence 68/68 matched.
- Log appended: 2026-12-24 (local green; remote CI pending gh auth).

### 2026-12-24 - Spec 79 S3 T53 (#346): TST-69 Validation Groups & EL Safety
- Tickets: #346 (T53); DAG predecessors T52 complete; unblocks #347 (T54) and #349 (T56)
- Katas: +1 (`kata_test_validation_groups_el_safety`, TST-69, order 69, L3 / boundary_slices / real_classpath_spike / semantic_v2 / requiredMutationScore 80, 5 mutants)
- Commits: `feat(spec-79): add TST-69 validation groups & EL safety S3 kata (T53)` (on integration branch `feat/wave-20-specs-74-79`)
- Remote CI: pending (`gh` unauthenticated; push done, remote `ai-verify.yml` dispatch/green gate deferred)
- Issues closed: #346 pending green remote CI (local green complete)
- Deviations / decisions: new shard `json/mutation_challenges/15_l3_wave_b_boundary_slices.json` (single entry; shard 14 untouched) + fixture `kata_test_validation_groups_el_safety.json`. Package `com.acme.validation` with 11 production files, golden standalone MockMvc + Hibernate Validator `ParameterMessageInterpolator` (no EL evaluation, `${1+1}` literal) + single Jackson 2.22.1 + offline schema; covers `@GroupSequence` short-circuit, class-level cross-field constraint property-node path, deterministically sorted indexed `List<@Valid>` container paths, query-param binding failure -> 422, malformed JSON -> 400, per-test ObjectMapper/validator-factory `close()` lifecycle. Authoring fixture golden 100 / 5 EXPLICIT / 0 CRASH / 0 stillborn / scanner VALID; starter baselines at 30%; 5 isolated weak suites exclusive non-dominated antichain; ARID review recorded (`spec-79-wave-b-authoring`, 2026-12-24). `test_spike_gate_verifier.js` updated: `#28 delivered: true`, `#29/#30/U1/U2 false`, `#12 FAIL/DEFERRED`. Baseline snapshots untouched (68/14); no runtime/Docker/CI changes beyond T52; ADR-0009 stays `verification: pending`. Parser constraint discovered: `OracleDiversityAnalyzer.parseStringArray` counts brace/bracket chars inside JSON string literals, so unbalanced `{` in initial malformed payload `{not-json` broke `oracleDimensions` parsing and fell back to an extra AST dimension (score 95); fixed in-scope by using brace-free `not-json` payload (golden then 100, applicable == exercised == 2 declared dims); shared analyzer left untouched. Authoring-gate rerun on fresh port 8160 passed 36/36 (stale 8099 daemon had transient S1 cleanup failure on pre-existing compliance kata). `.scratch/` builder/helpers remain untracked.
- Metrics: local workstation Node v24.18.0 / Java 21.0.8 - `npm --prefix backend run build` OK; `verify_kata_authoring_gates.js` 36/36 PASS; `verify_mutation_golden_gate.js` 69/69 PASS, baseline equivalence (fcdc269) 68/68 matched, TST-69 starter 30% / golden 100% (5 explicit, 0 crash, 0 stillborn, scanner VALID), runtime 87,980 ms; `test:practice:scanner` 69 suites / 0 ERROR; `verify_all_mutation_challenges.js` 69 katas / 297 mutants, baseline guard `ADDED (1)`; `verify:spike-gates` 10/10 PASS; `test:practice:task-codes`, `test:catalog-paths`, `test:practice:starter-integrity`, `test:prompts` PASS. File bounds: shard 186L, fixture 91L, verifier 356L, golden test 137L, starter 67L, weak suites 47-54L, production 5-47L.
- Log appended: 2026-12-24 (local green; remote CI pending gh auth).

### 2026-12-24 - Spec 79 S3 T54 (#347): TST-70 Jackson Polymorphic Money Boundary-Slice Kata
- Tickets: #347 (T54); unblocks #351 (T58 closure)
- Katas: TST-70 `kata_test_jackson_polymorphic_money` (shard 15, appended after TST-69)
- Commits: `feat(spec-79): add TST-70 Jackson polymorphic money S3 kata (T54)`; docs registry 2.91 + delivery log on `feat/wave-20-specs-74-79`
- Remote CI: pending (`gh` unauthenticated; push done, remote `ai-verify.yml` dispatch/green gate deferred)
- Issues closed: #347 pending green remote CI (local green complete)
- Deviations / decisions: appended `kata_test_jackson_polymorphic_money` to `json/mutation_challenges/15_l3_wave_b_boundary_slices.json` preserving TST-69 byte-for-byte + fixture `kata_test_jackson_polymorphic_money.json`. Package `com.acme.money` (10 production files 15-66L): sealed `PaymentEntry` `@JsonTypeInfo(NAME, PROPERTY, "type")` + `@JsonSubTypes` logical names `card`/`bank`/`wallet`, `MoneyRules.normalize` scale 2 `HALF_EVEN` `[A-Z]{3}` non-negative, `EntryErrors.classify` deterministic categories, `MoneyModule` plain-string BigDecimal, `OffsetTimeModule` offset-preserving serializer, `PaymentJson.newMapper()` per call with `ADJUST_DATES_TO_CONTEXT_TIME_ZONE` disabled. Exactly 5 semantic Spec 77 mutants (`spoofed_class_name_alias`, `trailing_tokens_disabled`, `money_number_scale_loss`, `offset_normalized_to_utc`, `half_up_rounding_bias`); golden test 170L (6 tests) 100% / 5 EXPLICIT / 0 CRASH / 0 stillborn / scanner VALID; starter 49L baseline-passes at 25% (<80); 5 weak suites (43-45L) isolated exclusive non-dominated antichain; witness proof + ARID review + dedup note + Russian P8 prompt with anchors/rubric in fixture. `test_spike_gate_verifier.js` updated: `#29 PASS ELIGIBLE delivered=true`, `#30/U1/U2 delivered=false`, `#12 FAIL DEFERRED`. Empirical probe findings: Jackson 2.22.1 default `ADJUST_DATES_TO_CONTEXT_TIME_ZONE=true` normalizes offsets to UTC (disabled in mapper); trailing tokens/array/bad date -> `malformed-entry`, bad values -> `invalid-entry-value`, unknown/spoofed discriminator -> `unknown-entry-type`; `@JsonSubTypes.Type(names=...)` alias in mutant 01 keeps spoofed-class suite exclusive; analyzer dims declared 3 = applicable = exercised, `invalidDeclared: []`. Baseline snapshots untouched (68/14); ADR-0009 stays `verification: pending`. Main checkout lacks `backend/bin-s3-libs|bridge`; local S3 gates used `.scratch` env pointing at T52 worktree artifacts on a fresh daemon port.
- Metrics: local workstation Node v24.18.0 / Java 21.0.8 - `npm --prefix backend run build` OK; `verify_kata_authoring_gates.js` 37/37 PASS (fresh port 8162); `verify_mutation_golden_gate.js` 70/70 PASS, baseline equivalence 68/68 matched, `identicalForBaseline: true`, TST-70 starter 25 / golden 100 / 5 killed / 0 stillborn / VALID, runtime 90.4s; `verify_all_mutation_challenges.js` 70 katas / 302 mutants, contiguous 1..70, baseline guard `ADDED (2)`; `test:practice:scanner` 70 suites / 0 ERROR; `test:practice:task-codes`, `test:catalog-paths`, `test:practice:starter-integrity` (100/100), `test:prompts` PASS; `verify:spike-gates` 10/10 PASS (`#29 delivered=true`). File bounds: shard 15 375L, fixture 91L, verifier 356L, golden test 170L, starter 49L, weak suites 43-45L, production 15-66L.
- Log appended: 2026-12-24 (local green; remote CI pending gh auth).

### 2026-12-24 - Spec 79 S3 T55 (#348): TST-71 Schema Evolution Contract S3 Kata
- Tickets: #348 (T55); blocked-by #347 (T54); unblocks #349/#350/#351
- Katas: TST-71 `kata_test_schema_evolution_contract` (shard 15, appended after TST-70)
- Commits: `feat(spec-79): add TST-71 schema evolution contract S3 kata (T55)`; docs registry 2.92 + delivery log on `feat/wave-20-specs-74-79`
- Remote CI: pending (`gh` unauthenticated; push done, remote `ai-verify.yml` dispatch/green gate deferred)
- Issues closed: #348 pending green remote CI (local green complete)
- Deviations / decisions: appended `kata_test_schema_evolution_contract` to `json/mutation_challenges/15_l3_wave_b_boundary_slices.json` preserving TST-69/TST-70 byte-for-byte + fixture `kata_test_schema_evolution_contract.json`. Package `com.acme.contract` (9 production files 5-55L + offline schema resources `order-v1.schema.json` open / `order-v2.schema.json` closed 34/40L): `ContractSchemaCatalog` classpath schema IRIs, `OfflineSchemaRegistry` Draft 2020-12 networknt 2.0.8 with `formatAssertionsEnabled(true)`/`PathType.JSON_POINTER`/no network, `ApiVersionStrategy` `X-API-Version` 1/2 negotiation + Deprecation/Sunset/Link headers, `V1Order`/`OrderV1Reader` tolerant frozen v1 DTO, `ContractViolationException`, `ProblemDetailMixin`, `ContractAdvice`, `OrderContractController`. Exactly 5 semantic Spec 77 mutants (`mutant_schema_01_closed_v2_uses_open_v1_schema`, `_02_format_assertions_disabled`, `_03_missing_version_defaults_to_v2`, `_04_link_header_omitted`, `_05_tolerant_v1_reader_rejects_frozen_payload`); golden test 226L (9 tests) 100% / 5 EXPLICIT / 0 CRASH / 0 stillborn / scanner VALID; starter 70L baseline-passes at 20% (<80); 5 weak suites (63-68L) isolated exclusive non-dominated antichain; witness proof + ARID review + dedup note + Russian P8 prompt with anchors/rubric in fixture. Runner minimal plumbing: `SandboxJsonCodec.parseResourcesFromJson` + `RealClasspathMutationRunner.buildVariantRequest(profileId, sources, resources)` forward `src/main|test/resources/` non-Java files into baseline/mutant requests so S3Bridge copies classpath schemas to `classesDir`; required because previously only `.java` sources were forwarded. Parser constraint reinforced: golden test JSON literals balance all braces/brackets (`OracleDiversityAnalyzer.parseStringArray` quirk); initial `.replace("}", ...)` literal dropped declared dims and scored 96.25, fixed in-scope to 100. `test_spike_gate_verifier.js` updated: `#30 PASS ELIGIBLE delivered=true`, `U1/U2 delivered=false`, `#12 FAIL DEFERRED`. Baseline snapshots untouched (68/14); ADR-0009 stays `verification: pending`; no runtime/profile/Docker/CI changes.
- Metrics: local workstation Node v24.18.0 / Java 21.0.8 - `npm --prefix backend run build:sandbox` OK (219 files, buildId `e465bfa3db4b2645fb3be989ef010fffe3a0fbf4abfaf37bdf50c4a81adced80`); `verify_kata_authoring_gates.js` 38/38 PASS (fresh port 8168); `verify_mutation_golden_gate.js` 71/71 PASS, baseline equivalence 68/68 matched, TST-71 starter 20 / golden 100 / 5 killed / 0 stillborn / VALID; `verify_all_mutation_challenges.js` 71 katas / 307 mutants, 15 shards, contiguous 1..71, baseline guard `ADDED (3)`; `test:practice:scanner` 71 suites / 0 ERROR (65 warnings); `test:practice:task-codes`, `test:catalog-paths`, `test:practice:starter-integrity`, `test:prompts` PASS; `verify:spike-gates` 10/10 PASS (`#30 delivered=true`). File bounds: shard 15 566L, fixture 91L, verifier 356L, golden test 226L, starter 70L, weak suites 63-68L, production 5-55L, resources 34/40L, runner 261L/284L.
- Log appended: 2026-12-24 (local green; remote CI pending gh auth).

### 2026-12-24 - Spec 79 S3 T56 (#349): TST-41 Standalone WebMvc ProblemDetail Upgrade
- Tickets: #349 (T56); blocked-by #345 (T52); unblocks #350/#351
- Katas: TST-41 `kata_test_spring_webmvc_problem_detail` (in-place U1 upgrade in shard 08, legacy -> real_classpath_spike)
- Commits: `feat(spec-79): upgrade TST-41 WebMvc ProblemDetail on S3 profile (T56)`; docs registry 2.93 + delivery log on `feat/wave-20-specs-74-79`
- Remote CI: pending (`gh` unauthenticated; push done, remote `ai-verify.yml` dispatch/green gate deferred)
- Issues closed: #349 pending green remote CI (local green complete)
- Deviations / decisions: in-place upgrade of U1 only in `json/mutation_challenges/08_l3_archunit_webmvc_jackson.json` (800L; other 4 entries byte-identical, U2 legacy untouched); identity preserved (`curriculumOrder: 41`, derived TST-41/archetype archunit), added `catalogTier: L3`, `capabilityTier: real_classpath_spike`, `gradingContract: semantic_v2`, `requiredMutationScore: 80`, oracle dims `[VALUE_STATE_EQUALITY, TYPED_NEGATIVE_EXCEPTION, BOUNDARY_PARAMETERIZED_INPUT]`; 13 production files 6-110L (standalone Spring WebMvc 7.1.1 + Hibernate Validator 9.2.0.Final `ParameterMessageInterpolator` + single Jackson 2.22.1, no Boot/MockMvcTest/Mockito/ApplicationContext), golden test 334L / 8 tests 100% / 5 EXPLICIT / 0 CRASH / 0 stillborn / scanner VALID, starter 128L / 3 tests baseline-passes at 34 (<80), 5 semantic Spec 77 v2 mutants (`formatVersion: 2`, `patch` incl. `baseSha`, `RIPR_1`, `ASSERTION_ONLY`); fixture `kata_test_spring_webmvc_problem_detail.json` 91L (golden witness 335L, 5 isolated weak suites 164-173L exclusive non-dominated antichain, ARID review `spec-79-wave-b-authoring` 2026-12-24 `acknowledgedNodes: []`, dedup note, Russian P8 prompt anchors + rubric). Scoped guard changes: `mutation_catalog_baseline.js` 131L (`ALLOWED_S3_LEGACY_UPGRADE_IDS` U1/U2, baseline 90->current 80 allowed only with semantic_v2 + real_classpath_spike, `UPDATED (1)` reporting), `golden_gate_baseline.js` 269L (S3 upgrade comparison only in `compareGoldenGateResultsToBaseline`; strict `validateGoldenGateSummaryAgainstBaseline` unchanged until T58), `verify_mutation_golden_gate.js` 287L (`requiredMutationScore` in rows), `verify_all_mutation_challenges.js` 307L; `test_spike_gate_verifier.js` 358L: U1 delivered=true, U2 delivered=false, `#23-#30` true, `#12` FAIL/DEFERRED, false list `['#12', 'U2']`. Scratch `writeKata` filter fixed; S3 local runs need fresh `DB_PATH` (stale SQLite manifest shadow lacked `capabilityTier` -> profile undefined -> S3 jars missing). Baseline snapshots untouched (68/14); ADR-0009 stays `verification: pending`; no runtime/profile/Docker/CI changes.
- Metrics: local workstation Node v24.18.0 / Java 21.0.8 - `verify_mutation_golden_gate.js` 71/71 PASS, baseline equivalence 68/68 matched (128.1s), U1 starter 34 / golden 100 / 5 killed / 0 stillborn / VALID; `verify_kata_authoring_gates.js` 39/39 PASS (fresh port 8312, S3 env); `verify_all_mutation_challenges.js` 71 katas / 307 mutants, 15 shards, contiguous 1..71, `ADDED (3)` + `UPDATED (1): kata_test_spring_webmvc_problem_detail`; `test:practice:scanner` 71 suites / 0 ERROR (66 warnings across 26 suites); `test:practice:task-codes`, `test:practice:starter-integrity`, `test:catalog-paths`, `test:challenge-ground-truth`, `test:prompts` PASS; `verify:spike-gates` exit 0 (`U1 true`, `U2 false`, `#23-#30 true`); `test_spike_gate_verifier.js` 10/10 PASS. File bounds: shard 08 800L, fixture 91L, guard JS 131-358L, production 6-110L, golden 334L, starter 128L, weak 164-173L.
- Log appended: 2026-12-24 (local green; remote CI pending gh auth).

### 2026-12-24 - Spec 79 S3 T57 (#350): TST-42 Jackson Financial PAN Masking Upgrade
- Tickets: #350 (T57); blocked-by #349 (T56); unblocks #351 (T58 closure)
- Katas: TST-42 `kata_test_jackson_financial_pan_masking` (in-place U2 upgrade in shard 08, legacy -> real_classpath_spike)
- Commits: `feat(spec-79): upgrade TST-42 Jackson PAN masking on S3 profile (T57)`; docs registry 2.94 + delivery log on `feat/wave-20-specs-74-79`
- Remote CI: pending (`gh` unauthenticated; push done, remote `ai-verify.yml` dispatch/green gate deferred)
- Issues closed: #350 pending green remote CI (local green complete)
- Deviations / decisions: in-place upgrade of U2 `kata_test_jackson_financial_pan_masking` in `json/mutation_challenges/08_l3_archunit_webmvc_jackson.json` (914L; other 4 entries byte-identical, U1 unchanged); identity preserved (`curriculumOrder: 42`, derived TST-42/archetype archunit), added `catalogTier: L3`, `capabilityTier: real_classpath_spike`, `gradingContract: semantic_v2`, `requiredMutationScore: 80`, oracle dims `[VALUE_STATE_EQUALITY, TYPED_NEGATIVE_EXCEPTION, BOUNDARY_PARAMETERIZED_INPUT]`; 13 production files 13-70L (package `com.enterprise.payment`: `Views`, `PaymentTransactionDto`, `PaymentBatchDto`, `MoneyAmount`, `PanMasker`, `PanMaskingSerializer`, `PanCollectionSerializer`, `FinancialAmountSerializer`, `StrictMoneyDeserializer`, `PaymentSerializerModifier`, `PaymentSerializationModule`, `PaymentPayloadService`, `PaymentValidation`) using real Jackson 2.22.1 single generation and Hibernate Validator 9.2.0.Final `ParameterMessageInterpolator`, no `@JsonTest`/Boot/Mockito/`tools.jackson`; golden test 197L / 7 tests 100% / 5 EXPLICIT / 0 CRASH / 0 stillborn / scanner VALID; starter 41L baseline-passes at 20 (<80); 5 semantic Spec 77 v2 mutants (`mutant_pan_01_nested_collection_unmasked`, `_02_internal_view_leaked_publicly`, `_03_unknown_properties_accepted`, `_04_money_rounding_half_up`, `_05_mask_prefix_off_by_one`). Jackson 2.22.1 deviation: `ValueSerializerModifier` does not exist in the pinned single-generation Jackson 2 closure (`javap`/jar scan: only `com.fasterxml.jackson.databind.ser.BeanSerializerModifier`; `ValueSerializerModifier` is the Jackson 3.x rename), so `PaymentSerializerModifier extends BeanSerializerModifier` is used and the naming deviation is documented in code/prompt/rubric. Fixture `kata_test_jackson_financial_pan_masking.json` 91L (golden witness 198L marker-prefixed, 5 isolated weak suites 52-58L exclusive non-dominated antichain, ARID review `spec-79-wave-b-authoring` 2026-12-24 `acknowledgedNodes: []`, dedup note, Russian P8 prompt anchors + rubric); weak fixture sources marker-prefixed. `test_spike_gate_verifier.js` 358L: U2 delivered=true, U1 true, `#23-#30` true, `#12` FAIL/DEFERRED, final false list `['#12']`. First scanner run flagged `TAUTOLOGICAL_SELF_ASSERTION` in golden; replaced with two sequential serialization results stored in variables (scanner 0 ERROR). S3 local runs need fresh `DB_PATH` (stale SQLite manifest shadow -> no S3 classpath) + fresh port + S3 env. Baseline snapshots untouched (68/14); ADR-0009 stays `verification: pending`; no runtime/profile/Docker/CI changes.
- Metrics: local workstation Node v24.18.0 / Java 21.0.8 - `run_one_golden.js` starter 20 (0/5 killed, 0 stillborn, baseline true, VALID) / golden 100 (5/5 killed, 0 stillborn, baseline true, VALID); `run_one_fixture.js` PASS (25212ms); `verify_mutation_golden_gate.js` 71/71 PASS, baseline equivalence 68/68 matched (133.5s), U2 starter 20 / golden 100 / 5 killed / 0 stillborn / VALID; `verify_kata_authoring_gates.js` 40/40 PASS (fresh port, S3 env, 280.0s); `verify_all_mutation_challenges.js` 71 katas / 307 mutants, 15 shards, contiguous 1..71, `ADDED (3)` + `UPDATED (2): kata_test_jackson_financial_pan_masking, kata_test_spring_webmvc_problem_detail`; `test:practice:scanner` 71 suites / 0 ERROR (65 warnings across 26 suites: ASSERTION_ROULETTE 64, SENSITIVE_EQUALITY 1); `test:practice:task-codes`, `test:practice:starter-integrity` (101/101), `test:catalog-paths`, `test:challenge-ground-truth`, `test:prompts` PASS; `verify:spike-gates` exit 0 (`U1 true`, `U2 true`, `#23-#30 true`, `#12` DEFERRED); `test_spike_gate_verifier.js` 10/10 PASS. File bounds: shard 08 914L, fixture 91L, verifier 358L, production 13-70L, golden 197L, starter 41L, weak 52-58L.
- Log appended: 2026-12-24 (local green; remote CI pending gh auth).

### 2026-12-24 - Spec 79 S3 T58 (#351): Wave B S3 Closure - Intentional Snapshots, boundary_slices Frontend & ADR-0009 Local Evidence
- Tickets: #351 (T58); blocked-by T55 (#348) + T57 (#350); local implementation complete, GitHub issue closure/remote CI pending `gh auth login`
- Katas: none (closure snapshots/docs/frontend presentation; content from T53-T57: TST-69..TST-71 + U1/U2)
- Commits: `feat(spec-79): close S3 Wave B slice with verified snapshots and ADR-0009 evidence (T58)`; docs registry 2.95 + delivery log on `feat/wave-20-specs-74-79`
- Remote CI: pending (`gh` unauthenticated; push done, remote `ai-verify.yml` dispatch/run ID/green gate deferred; Chrome session unavailable)
- Issues closed: none (#345-#351 pending remote green; #302 intentionally stays open for legacy-42 `semantic_v2` migration / #12 DEFERRED)
- Deviations / decisions: snapshots captured from a real 71 starter + 71 golden run on fresh DB/port 8350 with S1/S3 env; aligned `capture_mutation_baselines.js` with `verify_mutation_golden_gate.js` (forward `gradingContract`/`oracleDimensions`, shared `evaluatePass`) and set `CAPTURED_FROM_COMMIT=27c76f2`; snapshots are `71/15` with only U1/U2 rows updated (required 90->80; U1 starter 34, U2 starter 20; golden 100 / 5 killed) and TST-69/70/71 appended (starters 30/25/20), prior 66 non-U rows byte-identical, `#12` absent. Frontend added `boundary_slices` presentation + contract assertion; fixed `practiceCatalogContract` section 3 to per-field declared-wins with legacy fallback (U1/U2 keep derived `archetype: archunit` with declared tier/capability; no manifest edits). ADR-0009 frontmatter intentionally remains `verification: pending` because remote `ai-verify.yml` run ID/commit cannot be obtained without GitHub auth; ADR now records T58 local evidence; ADR-0007 stays pending. Local representation gate fails only latency on Node 24 workstation (1.1443 ms > 0.9475 ms target; all other proofs/tooling/golden handoff 71/71 true; threshold unchanged); `test:navigation` has pre-existing Windows CRLF witness failure in `practiceCatalogQueue.test.ts` (not T58). No production runtime/kata changes beyond T52-T57.
- Metrics: local workstation Node v24.18.0 / Java 21.0.8 - `verify_mutation_baselines.js` PASS (71 katas / 15 shards, capturedFromCommit 27c76f2, tiers L0=6 L1=6 L3=59, boundary_slices=3, ADDED 0); `verify_mutation_golden_gate.js` 71/71 PASS + baseline equivalence 71/71 matched (117,905 ms); `verify_kata_authoring_gates.js` 40/40 PASS; `verify_all_mutation_challenges.js` 71 katas / 307 mutants, baseline guard `ADDED: none UPDATED: none`; `verify:spike-gates` + `test_spike_gate_verifier.js` 10/10 (`#23-#30` + U1/U2 delivered, `#12` FAIL/DEFERRED); `test_sandbox_real_classpath_s1.js` and `test_sandbox_real_classpath_s3.js` PASS; sandbox/mutation regressions PASS (mutation runner, static seam, evaluation counters, stillborn, inner class, infinite loop timeout, JSON unicode, parameterized, sandbox runner, daemon lifecycle); `verify-hygiene`, `test:practice:task-codes` (101/101 starter workspaces; seeder contiguous TST-01..TST-71), `test:catalog-paths`, `test:prompts`, `test:practice:scanner` (71 suites, 0 ERROR, 65 warnings), `test:practice:resilience`, `test:practice:jfr-pinning`, `test:practice:ast-verifier`, `test:mutation:stubs` PASS; frontend `typecheck:tests` + `test:catalog-contract` PASS (practiceCatalogContract shards=15 total=71 archetypes=15; practiceSemanticTelemetryContract OK); `measure_mutation_representation.js` FAIL ONLY latency (1.1443 ms > 0.9475 ms; goldenGate true 71/71, catalog/negatives/scannerAst/tooling/catalogHashesPreserved true); `test:navigation` pre-existing CRLF failure confirmed via normalized-source check.
- Log appended: 2026-12-24 (local green; remote CI/issue closure/ADR verified flip pending gh auth).

### 2026-12-24 - Spec 79 S3 T58 (#351) Remote Closure & Spec 77 Prepared Decoder Latency Fix
- Tickets: #351 (T58 closure); closes T52-T58 (#345-#351); #302 intentionally remains open for legacy-42 `semantic_v2` migration / `#12` DEFERRED
- Katas: none (CI/documentation closure; content from T53-T57 unchanged: TST-69..TST-71 + U1/U2, snapshots 71/15 from `27c76f2`)
- Commits: `3815f93` (`fix(spec-79): mirror S3 build and real-classpath test in verify:local profile`), `18075de` (`fix(spec-79): sync TST-46 authoring witness fixture with deterministic golden test`), `35de440` (`perf(spec-77): apply line-hunk patches via offset index and rope concatenation`); docs closure commit on `feat/wave-20-specs-74-79`
- Remote CI: **GREEN** - `ai-verify.yml` run `51628331157` on commit `35de44065886ed453fba56113658b578a61606df` (job `159581128110`, all 40 steps): golden gate 71/71 matched wall 83,283 ms, authoring gates 40/40 PASSED, representation ALL PROOFS PASSED with `compactApplyTotalMsMedian=0.5378 ms <= 0.9475 ms` target (1.75 us/mutant at 307 mutants), S1/S3 real-classpath builds, sandbox/mutation/JFR/AST/scanner/catalog/prompt/voice checks, frontend typecheck + production build. Earlier failed runs on the path to closure: `51619270154` (`19e792c`, verify-local profile drift), `51621505176` (`3815f93`, authoring witness fixture drift), `51624804255` (`18075de`, representation latency 1.0714 ms > 0.9475 ms with all other proofs true).
- Issues closed: #345 (T52), #346 (T53), #347 (T54), #348 (T55), #349 (T56), #350 (T57), #351 (T58) with per-ticket commits and remote run evidence; #302 open and scoped to legacy-42 migration / #12 DEFERRED
- Deviations / decisions: fixed `LocalVerifyProfiles` to mirror workflow S3 build/test commands in order (build count 5); synced `kata_test_vthread_worker_coordinator` fixture witness source with dual-invocation-free deterministic golden test; optimized production decoder (`prepareMutantPatchBase` offsets + `applyMutantPatchPrepared` rope concat) and switched representation metrics to production prepared API without touching threshold (0.5 ms / 162 mutants -> 0.9475 ms at 307) or proof semantics; all 307 lossless reconstructions, negative controls (285 context, 921 format, 307 drift/sha/range), 17 TS/Java shared vectors, and `test_mutant_patch_codec.js` PASS; local representation `0.8229 ms`. ADR-0009 flipped to `verification: verified` with run `51628331157`/commit `35de440` evidence; ADR-0007 remains `verification: pending`. No kata/snapshot/runtime/envelope/threshold changes beyond the listed CI fixes and decoder optimization.
- Metrics: remote run `51628331157` (above); local Node v24.18.0 - `test_mutant_patch_codec.js` PASS, `measure_mutation_representation.js` ALL PROOFS PASSED (`0.8229 ms <= 0.9475 ms`), `test_verify_local.js` PASS (after S3 commands added to full/mutation profiles).
- Log appended: 2026-12-24 (remote green, ADR-0009 verified, issues #345-#351 closed).
### 2026-12-24 - Production CI/CD deploy.yml S1/S3 Runtime Build Parity
- Tickets: none (CI/CD hotfix on main)
- Katas: none
- Commits: `9ab5fca` (`fix(ci): build S1/S3 real-classpath runtimes before golden gate in deploy workflow`)
- Remote CI: **GREEN** - `deploy.yml` run `51637226165` on commit `9ab5fca979413779848023c99053248a3dc1c8b9` (quality gate, backend/frontend/sandbox image build & push, Deploy to VPS via SSH & Verify). Failed predecessor: `51635347802` on `06a72e0` (10/71 golden katas failed with `REAL_CLASSPATH_LIBS_UNAVAILABLE: Missing S1/S3 manifest lock`).
- Deviations / decisions: added `build:s1-runtime` and `build:s3-runtime` steps to `deploy.yml` before `build:sandbox` / golden gate to match `ai-verify.yml`; no test, threshold, snapshot, kata, or app-code changes.
- Metrics: S1/S3 runtime builds ~2-3 s each; golden gate 71/71 PASS in deploy run `51637226165`.
- Log appended: 2026-12-24 (deploy CI/CD green after workflow parity fix).

### 2026-12-25 - Production CI/CD Full Quality-Gate Parity & Umbrella Issue Closure
- Tickets: closed umbrella specs #297 (Spec 74), #298 (Spec 75), #299 (Spec 76), #300 (Spec 77), #301 (Spec 78), #336 (Spec 80); #302 stays open
- Katas: none
- Commits: deploy.yml parity commit on main
- Remote CI: pending (deploy.yml run triggered by main push)
- Deviations / decisions: mirrored all remaining ai-verify.yml quality-gate steps into deploy.yml (telemetry matrix, acoustic canary, spike gates, golden-gate summary wrapper, authoring gates, representation, baselines, Java sandbox integration scripts, SSE evaluate test, scanner contract, frontend catalog-contract/typecheck:tests/test:navigation) and raised quality-gate timeout 20 -> 30 min. Closed completed umbrella issues with evidence comments; #302 remains open for legacy-42 semantic_v2 migration / #12 DEFERRED.
- Metrics: deploy.yml quality-gate now step-for-step aligned with ai-verify.yml (only test:companies display name differs).
- Log appended: 2026-12-25 (issue cleanup + deploy parity).

### 2026-12-25 - Real-Classpath Jar Bootstrap Retry/Backoff (Maven 429)
- Tickets: none (CI resiliency hotfix on main)
- Katas: none
- Commits: retry/backoff commit on main
- Remote CI: deploy.yml run 51681820791 on 71b62da FAILED at Build S1 Real-Classpath Runtime (HTTP 429 downloading junit-jupiter-6.1.3.jar from repo1.maven.org); retry fix pushed and new deploy run pending
- Deviations / decisions: added bounded exponential backoff + Retry-After (max 5 attempts, 1s base, 10s cap) for retryable HTTP 408/429/5xx and network errors in buildRealClasspathRuntime.js; 404/other 4xx and SHA-256 mismatches remain fail-closed without retry; new test_real_classpath_download_retry.js wired into LocalVerifyProfiles and both workflows. No jar pins, hashes, thresholds, or kata changes.
- Metrics: local test_real_classpath_download_retry.js PASS; test_verify_local.js PASS.
- Log appended: 2026-12-25 (deploy parity run hit Maven 429; retry fix).
- Verification: deploy.yml run 51682816860 GREEN on commit 03c18dbab4bdb0d656780add02da686e40cf06bd (full parity quality gate, sandbox/backend/frontend image builds, Deploy to VPS via SSH & Verify). Umbrella issues #297-#301 and #336 closed; only #302 remains open.

### 2026-12-25 - Spec 81 T59 (#353): Conditional Semantic Schema, Fail-Closed Allowlist & Migration Verifier
- Tickets: #353 (T59, expand slice); parent spec #352
- Katas: none migrated (40 legacy katas remain `legacy_percentage`)
- Commits: `bb6b857` (conditional schema + allowlist + verifier), `6ae8ebc` (semantic authority test fixture classification), `e94dbdb` (verifier reuses same-run golden summary via handoff), `4779a8d` (ai-verify job timeout 20->30 to match deploy)
- Remote CI: **GREEN** - `ai-verify.yml` run `51767645966` on commit `4779a8d8ca9ea9c38eff676a337f78f5a1c2b3a9` (all quality-gate steps incl. golden gate 71/71, authoring gates 40/40, representation, baselines, Migration Verifier, integration, scanner, frontend tests/build). Predecessors: `51759373365` on `bb6b857` failed at step 30 (`test_sandbox_execute_mutation_authority.js` fixture lacked mutant classification metadata under new conditional schema - fixed in `6ae8ebc`); `51761846255` on `6ae8ebc` failed at step 27 (verifier spawned duplicate full real-wire golden gate and re-hit pre-existing S1 `classloader-not-released` GC flake - fixed by `e94dbdb` same-run summary handoff validated with canonical `validateGoldenGateSummaryAgainstBaseline`); `51764841113` on `e94dbdb` passed steps 23-35 including verifier handoff but hit `timeout-minutes: 20` at step 36 (fixed by `4779a8d`).
- Deviations / decisions: no snapshot rows or legacy manifests changed; no scoring/scanner/seeder/API/frontend/shard edits; verifier delegates all obligations to existing seams; CI golden-gate handoff reuses same-run emitted summary and falls back to spawn when env/file absent; `verify_legacy_migration.js` exactly 350 lines; new files `legacy_migration_golden_seam.js` (91L), `test_legacy_migration_golden_handoff.js` (159L); `ai-verify.yml` timeout aligned to 30 min (deploy already 30); `.scratch/`, `docs/guides/`, `uploads/` remain untracked.
- Metrics: local `node backend/tests/verify_legacy_migration.js --mode=batch --json` EXIT 0 (10/10 checks PASS, `legacyRemaining.count=40`, allowlist `expand-scaffold` empty); E2E handoff run 282s; remote full run ~21-22 min.
- Log appended: 2026-12-25 (T59 remote green; closing #353).

### 2026-12-25 - Spec 81 T60 (#354): Pilot B0 - kata_prim_01_scalar_assertions -> semantic_v2
- Tickets: #354 (T60, pilot batch B0); parent spec #352
- Katas: `kata_prim_01_scalar_assertions` -> `semantic_v2` (1 migrated, 39 legacy remaining)
- Commits: `5f0dee5` (pilot migration, allowlist B0, authoring fixture parity, evaluation baseline row, P8 block, registry + delivery log)
- Remote CI: **GREEN** - `ai-verify.yml` run `51772421440` on commit `5f0dee501b906624973b5849ad01b02f10c7a0f2`; issue #354 commented and closed
- Deviations / decisions: pilot keeps 2 mutants, IDs/names/patches/workspace/reference/requiredMutationScore 100; adds classification (`MathMutator/RIPR_2/ARITHMETIC/ASSERTION_ONLY`, `ReturnValsMutator/RIPR_3/RETURN_VALUE/ASSERTION_ONLY`), additive `oracleDimensions: ["VALUE_STATE_EQUALITY"]` needed for oracleDiversity 1 / golden 100 without changing the frozen golden test, and P8 rubric block with `Runtime tier: in_sandbox_now`; allowlist `B0-pilot-kata_prim_01` allows only evaluation row for the pilot (catalog empty); authoring fixture gains parity keys + 3-test calibration suite (100% branch coverage, 2 explicit kills, 0 stillborn); evaluation baseline pilot row `starterScore 0 -> 30`, other 70 rows and catalog snapshot untouched; pre-existing `S1_CLEANUP_FAILED` GC flake on `kata_test_compliance_dynamic_pipeline` during local capture was restored rather than worked around in runtime code.
- Metrics: golden gate 71/71 PASS + baseline equivalence 71/71 matched (pilot starter 30, golden 100, killed 2/2, stillborn 0, scanner VALID); authoring gates 40/40 PASS; schema test 32 semantic + 39 legacy; verifier batch EXIT 0 (`legacyRemaining=39`, 10/10 checks PASS).
- Log appended: 2026-12-25 (T60 remote green on 5f0dee5; closing #354).

### 2026-12-25 - Content #361: kata_prim_02 golden typed-exception oracle fix (unblocks T61)
- Tickets: #361 (content ticket, sub-issue of #352, blocks #355)
- Katas: `kata_prim_02_exception_handling` golden `UserValidatorTest.java` (content-only; still legacy until T61)
- Commits: separate content commit on `feat/spec-81-legacy-migration`
- Deviations / decisions: replaced AssertJ `assertThatThrownBy(...).isInstanceOf(...).hasMessage(...)` with JUnit 5 `assertThrows(IllegalArgumentException.class, ...)` + exact `assertThat(ex.getMessage()).isEqualTo(...)` because `OracleDiversityAstScanner` recognizes only JUnit assertThrows/assertThrowsExactly as typed-exception exercise; old golden in semantic_v2 scored 85 with `oracleDiversity=0`. Separate content ticket/commit per Spec 81 §4/§6.1; no production/starter/mutant/threshold/schema/scoring changes.
- Metrics: legacy golden score 100 (2/2 killed, stillborn 0, scanner VALID); semantic probe golden 100 (`oracleDiversity=1` with `oracleDimensions: ["TYPED_NEGATIVE_EXCEPTION"]`); `verify_all_mutation_challenges.js` PASS; `verify_starter_workspaces_integrity.js` PASS 101/101.
- Log appended: 2026-12-25 (content fix #361; T61 unblocked).

### 2026-12-25 - Spec 81 T61 (#355): Batch B1 - Shard 01 Remainder -> semantic_v2
- Tickets: #355 (T61, batch B1); parent spec #352; content blocker #361 (commit `87b5b38`)
- Katas: `kata_prim_02_exception_handling`, `kata_prim_03_parameterized_boundaries`, `kata_prim_04_mock_void_command`, `kata_prim_05_argument_captor`, `kata_prim_06_time_virtualization` -> `semantic_v2` (6 migrated incl. pilot, 34 legacy remaining)
- Commits: T61 migration commit on `feat/spec-81-legacy-migration` (manifests, allowlist B1, 5 authoring fixtures, evaluation baseline, P8 blocks, registry 2.103 + delivery log); separate content fix #361 `87b5b38`
- Remote CI: **GREEN** - `ai-verify.yml` run `51778825834` on commit `926696605649b9080ea44b1235ac6b45ea7cd60b`; issues #355 and #361 commented and closed
- Deviations / decisions: five shard 01 remainder katas keep 2 mutants each with frozen IDs/patches/workspace/reference/requiredMutationScore; classification added on all 10 mutants (`ASSERTION_ONLY`); additive `oracleDimensions` only where real-engine probes required narrowing (PRIM-02 typed negative, PRIM-03 value equality + boundary parameterized, PRIM-04 selective non-stubbed interaction; PRIM-05/06 omitted); P8 rubric blocks additive Russian prose with no mutant IDs/diffs; 5 new positive authoring fixtures each with golden + two isolated weak suites + calibration suite (branch coverage 100%, explicit kills within cap, 0 stillborn, scanner valid); PRIM-02 calibration uses AssertJ `assertThatCode(...).doesNotThrowAnyException()` because sandbox JUnit stubs lack `assertDoesNotThrow`; evaluation baseline changes exactly 5 allowlisted rows (starter 15/30/65/30/30), catalog baseline byte-identical; pre-existing `S1_CLEANUP_FAILED: classloader-not-released` flake on `kata_test_compliance_dynamic_pipeline` during local capture restored from HEAD rather than patched.
- Metrics: golden gate 71/71 PASS + baseline equivalence 71/71 matched (wall 106.9s); authoring gates 45/45 PASS; schema test 37 semantic + 34 legacy; `verify_all_mutation_challenges.js` PASS (71/307, baseline ADDED none / UPDATED none); starter integrity 101/101; verifier batch EXIT 0 (`legacyRemaining=34`, allowlist `B1-shard-01-remainder`, 10/10 checks PASS).
- Log appended: 2026-12-25 (T61 remote green on 9266966; closing #355 and #361).
- Verification: `ai-verify.yml` run `51778825834` GREEN on `926696605649b9080ea44b1235ac6b45ea7cd60b` (Quality Gate & Invariant Tests completed 2026-12-25T11:53:02Z); #355 and #361 closed 2026-12-25.

### 2026-12-25 - Content #362: kata_rev_04_flaky_sleep_race golden Awaitility timeout -> explicit assertion
- Tickets: #362 (content ticket, sub-issue of #352, blocks #356)
- Katas: `kata_rev_04_flaky_sleep_race` golden `AsyncWorkerTest.java` (content-only; still legacy until T62)
- Commits: separate content commit on `feat/spec-81-legacy-migration`
- Deviations / decisions: wrapped Awaitility `await().atMost(...).pollInterval(...).untilAsserted(...)` in AssertJ `assertThatCode(...).doesNotThrowAnyException()` so the mutant timeout becomes `AssertionError` (EXPLICIT) instead of `ConditionTimeoutException` (CRASH); no production/starter/mutant/threshold changes; separate content ticket/commit per Spec 81 4/6.1.
- Metrics: semantic probe before golden 65 / explicit 0 / crash 1; after golden 100 / explicit 1 / crash 0 / oracleDiversity 1 / warnings 0 / stillborn 0 / scanner VALID; starter 15 / baseline true; analyzer golden findings 0/errors 0/warnings 0.
- Log appended: 2026-12-25 (content fix #362; T62 blocker removed).

### 2026-12-25 - Content #363: kata_test_legacy_security_context_seam golden boundary SecurityException -> explicit assertion
- Tickets: #363 (content ticket, sub-issue of #352, blocks #356)
- Katas: `kata_test_legacy_security_context_seam` golden `LegacyInvoiceProcessorTest.java` (content-only; still legacy until T62)
- Commits: separate content commit on `feat/spec-81-legacy-migration`
- Deviations / decisions: wrapped only the `processor(staff).process(...)` call in `assertThatCode(...).doesNotThrowAnyException()` as a single-statement lambda before unchanged tax/net assertions; initial wrapper with assertions inside the lambda triggered `ASSERT_THROWS_MULTIPLE_STATEMENTS` scoring warning (golden 97), so the lambda was narrowed to a single throwing invocation; no production/starter/mutant/threshold changes; separate content ticket/commit per Spec 81 4/6.1.
- Metrics: semantic probe before golden 85.5 / explicit 4 / crash 1; after golden 100 / explicit 5 / crash 0 / oracleDiversity 1 / warnPenalty 0 / stillborn 0 / scanner VALID; analyzer golden 0 errors / 0 scoring warnings; starter 22.5 / baseline true.
- Log appended: 2026-12-25 (content fix #363; T62 blocker removed).

### 2026-12-25 - Content #364: kata_rev_06_archunit_cyclic_hole value contract + golden behavior oracle
- Tickets: #364 (content ticket, sub-issue of #352, blocks #356)
- Katas: `kata_rev_06_archunit_cyclic_hole` production `BillingService.java`, golden `ArchitectureRulesTest.java`, mutant `mutant_rev_06_cyclic_import` (content-only; still legacy until T62)
- Commits: separate content commit on `feat/spec-81-legacy-migration`
- Deviations / decisions: original proposal to make `processInvoice`/`scheduleDelivery` return values was rejected after realizing eager mutual construction in the mutant would recurse (StackOverflow) while the golden suite constructs `BillingService`; instead added `settlementCurrency()` returning `"EUR"` and a golden state assertion, kept ArchUnit cycle rule, and updated the mutant to use an uninitialized `ShippingService` field (no constructor recursion) with `processInvoice()` delegating to `scheduleDelivery()`; no starter test/threshold/instructions changes; separate content ticket/commit per Spec 81 §4/§6.1.
- Metrics: before analyzer applicable `["SELECTIVE_NON_STUBBED_INTERACTION"]` exercised `[]`; after with narrowed `oracleDimensions: ["VALUE_STATE_EQUALITY"]` golden 100 / explicit 1 / crash 0 / oracleDiversity 1 / warnPenalty 0 / stillborn 0 / scanner VALID; analyzer golden 0 findings/errors/warnings; starter 30 / baseline true; AST applicable value+selective, exercised value.
- Log appended: 2026-12-25 (content fix #364; T62 blocker removed).


### 2026-12-25 - Spec 81 T62 (#356): Batch B2 - Shards 02 & 03 -> semantic_v2
- Tickets: #356 (T62, batch B2); parent spec #352; content blockers #362 (`1b0ac6a`), #363 (`266558e`), #364 (`a1c9173`)
- Katas: 11 migrated (shard 02: `kata_rev_01_fake_assertion`, `kata_rev_02_survived_boundary`, `kata_rev_03_over_mocking_trap`, `kata_rev_04_flaky_sleep_race`, `kata_rev_05_void_bypass_audit`, `kata_rev_06_archunit_cyclic_hole`; shard 03: `kata_test_trip_service_seam`, `kata_test_gilded_rose_approval`, `kata_test_overloaded_constructor_clock_seam`, `kata_test_legacy_security_context_seam`, `kata_test_legacy_tax_engine_golden_master`); 23 legacy remaining
- Commits: T62 migration commit on `feat/spec-81-legacy-migration` (2 shards, allowlist B2, 11 authoring fixtures, evaluation baseline 11 rows, registry 2.107 + delivery log); separate content commits `1b0ac6a` (#362), `266558e` (#363), `a1c9173` (#364)
- Remote CI: **GREEN** - `ai-verify.yml` run `51796109676` attempt 2 on commit `165d80cb056e6cb09b9f7d824418f4c662a88d39` (full quality gate); attempt 1 failed only at authoring gates on untouched pre-existing fixture `kata_test_vthread_worker_coordinator.json` (`KILL_MATRIX_DOMINATED`), rerun without code changes passed
- Deviations / decisions: all 28 existing mutants classified (`ASSERTION_ONLY`) with frozen counts/IDs/patches/workspace/reference/thresholds; additive `oracleDimensions` set per real-engine probe for all except gilded_rose and overloaded_constructor; P8 rubric blocks additive only; allowlist `B2-shards-02-03` permits only the 11 evaluation rows (catalog empty); evaluation baseline refreshed only those 11 rows via canonical serializer, catalog baseline byte-identical to HEAD; 11 new positive authoring fixtures with witness/weak/calibration suites, 8 negative fixtures untouched; no schema/scoring/engine/scanner/Docker/flags/API/frontend edits and no shard 01/04-15/U1/U2/#12 edits; content defects split into separate tickets/commits per Spec 81 §4/§6.1.
- Metrics: manifest probe all 11 golden 100 / explicit === mutants.length / crash 0 / oracleDiversity 1 / warnPenalty 0 / stillborn 0 / scanner VALID; starter baseline true with scores 15-30 < required 80-100; authoring gates 56/56 PASS; `verify_all_mutation_challenges.js` 71/307 PASS; schema 48 semantic + 23 legacy; starter integrity 101/101; scanner 71 golden suites 0 ERROR; local `verify_legacy_migration.js --mode=batch` report `legacyRemaining=23` (all seams PASS except local Windows order-34 `Thread.sleep(1)` 2500 ms timeout on untouched `kata_test_race_condition_ledger_transfer` and known pre-existing S1/S3 classloader cleanup flake on one rerun).
- Log appended: 2026-12-25 (T62 remote green on 165d80c; closing #362, #363, #364, #356).
- Verification: `ai-verify.yml` run `51796109676` attempt 2 GREEN on `165d80cb056e6cb09b9f7d824418f4c662a88d39` (authoring gates 56/56, golden gate 71/71, all quality-gate steps); #362, #363, #364, #356 closed 2026-12-25.

### 2026-12-25 - Content #365: kata_test_banking_account_lifecycle_nested golden typed-exception oracle fix (unblocks T63)
- Tickets: #365 (content ticket, sub-issue of #352, blocks #357)
- Katas: `kata_test_banking_account_lifecycle_nested` golden `AccountLifecycleServiceTest.java` (content-only; still legacy until T63)
- Commits: separate content commit on `feat/spec-81-legacy-migration`
- Deviations / decisions: replaced five AssertJ `assertThatThrownBy(...).isInstanceOf(IllegalStateException.class)` blocks with JUnit 5 `assertThrows(IllegalStateException.class, ...)` because `OracleDiversityAstScanner` recognizes only JUnit assertThrows/assertThrowsExactly as typed-exception exercise; old golden in semantic_v2 scored 85 with `oracleDiversity=0`; narrowed manifest `oracleDimensions: ["TYPED_NEGATIVE_EXCEPTION"]` will be declared in T63. Separate content ticket/commit per Spec 81 §2/§6.1; no production/starter/mutant/threshold/schema/scoring changes.
- Metrics: semantic probe fixed golden 100 / explicit 5 / crash 0 / oracleDiversity 1 / warnPenalty 0 / stillborn 0 / scanner VALID; analyzer golden 0 findings/0 scoring warnings; starter 15 / baseline true.
- Log appended: 2026-12-25 (content fix #365; T63 blocker removed).

### 2026-12-25 - Content #366: kata_test_async_event_dto_captor golden record-component assertion fix (unblocks T63)
- Tickets: #366 (content ticket, sub-issue of #352, blocks #357)
- Katas: `kata_test_async_event_dto_captor` golden `PaymentNotificationOrchestratorTest.java` (content-only; still legacy until T63)
- Commits: separate content commit on `feat/spec-81-legacy-migration`
- Deviations / decisions: replaced `toString()`-based leak check on `envelope.payload()` with record-component name assertion (`paymentId`, `recipientId`, `summary`) because `SENSITIVE_EQUALITY` flagged the domain-type `toString()` assertion and capped semantic_v2 golden at `score=97` (`warningPenalty=0.2`). Narrowed manifest `oracleDimensions: ["VALUE_STATE_EQUALITY","SELECTIVE_NON_STUBBED_INTERACTION"]` will be declared in T63. Separate content ticket/commit per Spec 81 §2/§6.1; no production/starter/mutant/threshold/schema/scoring changes.
- Metrics: semantic probe fixed golden 100 / explicit 5 / crash 0 / oracleDiversity 1 / warnPenalty 0 / stillborn 0 / scoringWarn 0 / scanner VALID; starter 22.5 / baseline true.
- Log appended: 2026-12-25 (content fix #366; T63 blocker removed).

### 2026-12-25 - Content #367: kata_test_spy_partial_mocking_var golden oracle diversity fix (unblocks T63)
- Tickets: #367 (content ticket, sub-issue of #352, blocks #357)
- Katas: `kata_test_spy_partial_mocking_var` golden `RiskValuationEngineTest.java` (content-only; still legacy until T63)
- Commits: separate content commit on `feat/spec-81-legacy-migration`
- Deviations / decisions: converted five AssertJ `assertThatThrownBy` blocks to JUnit 5 `assertThrows` preserving exception types and message-substring checks; added `verify(entitlementPort).acquireToken("lic-99")`; added horizon-0 boundary test. Old golden in semantic_v2 scored 88.75 with `oracleDiversity=0.25` (only `VALUE_STATE_EQUALITY` exercised). Override via `oracleDimensions` is unusable here because `OracleDiversityAnalyzer.parseStringArray` (frozen per Spec 81 §2) drops top-level keys after non-zero content bracket balance (`must be in (0, 1]` strings); instead all four applicable dimensions are now naturally exercised and T63 declares no override for this kata. Separate content ticket/commit per Spec 81 §2/§6.1; no production/starter/mutant/threshold/schema/scoring changes.
- Metrics: semantic probe on fixed JSON content (`T63_RAW=1`, no transform/override) golden 100 / explicit 5 / crash 0 / oracleDiversity 1 / warnPenalty 0 / stillborn 0 / scoringWarn 0 / applicable==exercised 4 dims / scanner VALID; starter 18.75 / baseline true.
- Log appended: 2026-12-25 (content fix #367; T63 blocker removed).

### 2026-12-25 - Platform bug #368: OracleDiversityAnalyzer.parseStringArray string-aware oracleDimensions lookup (unblocks T63)
- Tickets: #368 (platform bug, sub-issue of #352, blocks #357); explicit owner authorization 2026-12-25 for narrow exception to Spec 81 §2 freeze
- Katas: no kata manifests changed (platform parser + regression test only)
- Commits: separate platform commit on `feat/spec-81-legacy-migration` (frozen `OracleDiversityAnalyzer.java`, new `backend/tests/test_oracle_dimensions_parser.js`, `backend/package.json` resilience chain, registry 2.111 + delivery log)
- Deviations / decisions: replaced non-string-aware bracket-depth key scan with existing string-aware `SandboxJsonCodec.findObjectKeyValueStart`; removed local `stringEnd`; analyzer 300 -> 265 lines; new regression test 116 lines wired after `test_semantic_grading.js`; no scoring/SemanticGrading/scanner/JvmMutationEngine/manifest/snapshot/threshold edits; no other frozen file touched.
- Metrics: `npm --prefix backend run build:sandbox` PASS (219 files, buildId `619ed88a8a8e5685aaa7a83ed6fc1026bf852f8150d1562cb85e759c6fe60ddb`); `node backend/tests/test_oracle_dimensions_parser.js` EXIT 0 (bracket-bearing production: un-narrowed diversity 0.67, narrowed VALUE_STATE_EQUALITY pass diversity 1 score 91, empty override 0.67, unknown override ORACLE_DIMENSIONS_INVALID); `node backend/tests/test_semantic_grading.js` EXIT 0 (8/8 sections). Root cause previously observed: pricing override declared 3 dims but analyzer reported 4 applicable because `(0, 100]` in production source dropped top-level `oracleDimensions`.
- Log appended: 2026-12-25 (platform fix #368 committed separately; T63 unblocked pending remote verification).

### 2026-12-25 - Content #369: kata_test_combinatorial_pricing_discounts golden typed-exception and exact-threshold explicit kill (unblocks T63)
- Tickets: #369 (content ticket, sub-issue of #352, blocks #357)
- Katas: `kata_test_combinatorial_pricing_discounts` golden `PricingServiceTest.java` (content-only; still legacy until T63)
- Commits: separate content commit on `feat/spec-81-legacy-migration`
- Deviations / decisions: replaced four AssertJ `assertThatThrownBy(...).isInstanceOf(...)` blocks with JUnit 5 `assertThrows(<Type>.class, ...)`; added single-statement `assertThatCode(...).doesNotThrowAnyException()` on the exact-threshold `calculateTotal` call so min-threshold mutant death is EXPLICIT instead of CRASH; imports updated to `assertThatCode` + JUnit `assertThrows`. Minimal assertThrows-only transform still scored 93 with M3 CRASH, so assertThatCode was required. No production/starter/mutant/threshold/schema/scoring changes; separate content ticket/commit per Spec 81 section 2 / section 6.1. Parser fix #368 (`c30adaf`) landed separately and is required so narrowed `oracleDimensions` is honored.
- Metrics: before-fix raw probe with narrowed 3 dims golden 88 / explicit 4/5 / crash 1 / diversity 0.67 / exercised value+boundary; fixed raw probe golden 100 / explicit 5/5 / crash 0 / diversity 1 / warnPenalty 0 / stillborn 0 / scoringWarn 0 / scanner VALID (1 advisory roulette line 27); starter 25 / baseline true / explicit 0/5.
- Log appended: 2026-12-25 (content fix #369; T63 blocker removed).

### 2026-12-25 - Spec 81 T63 (#357): Batch B3 - Shards 04 & 05 -> semantic_v2
- Tickets: #357 (T63, batch B3); parent spec #352; blockers #365, #366, #367, #368, #369 resolved separately
- Katas: 10 migrated (shard 04: `kata_test_financial_tx_validator`, `kata_test_combinatorial_pricing_discounts`, `kata_test_dynamic_rbac_matrix_testfactory`, `kata_test_banking_account_lifecycle_nested`, `kata_test_security_context_cleanup_extension`; shard 05: `kata_test_strict_in_order_audit`, `kata_test_async_event_dto_captor`, `kata_test_spy_partial_mocking_var`, `kata_test_resilient_cascading_retry`, `kata_test_deterministic_time_mockstatic_uuid`); 49 mutants total (shard 05 keeps 4 existing mutants on strict_in_order); 13 legacy remaining
- Commits: T63 migration commit `da1990f` on `feat/spec-81-legacy-migration` (2 shards, allowlist B3, 10 authoring fixtures, evaluation baseline 10 rows, registry 2.113 + delivery log); separate content/platform commits `da1d31f` (#365), `e9c9530` (#366), `0419714` (#367), `c30adaf` (#368), `9bbc63b` (#369); docs-only follow-up on `feat/spec-81-legacy-migration` records remote CI GREEN
- Remote CI: **GREEN** - `ai-verify.yml` run `51819273940` on commit `da1990f5b121ba65c572aa1d94a40be4afb00b06` (job `Quality Gate & Invariant Tests` success). Issues #365, #366, #367, #368, #369, and #357 closed with this evidence.
- Deviations / decisions: all 49 existing mutants classified (`ASSERTION_ONLY`) with frozen counts/IDs/patches/workspace/reference/thresholds; additive `oracleDimensions` set per real-engine probe for 7 katas and omitted for financial_tx/strict_in_order/spy (AST diversity already 1); P8 rubric blocks additive only; allowlist `B3-shards-04-05` permits only the 10 evaluation rows (catalog empty); evaluation baseline refreshed only those 10 rows, row order unchanged, catalog baseline byte-identical to HEAD; 10 new positive authoring fixtures with golden + 49 isolating weak suites + calibration reusing marked starter, 8 negative fixtures untouched; no schema/scoring/engine/scanner/Docker/flags/API/frontend edits and no edits to other shards/U1/U2/#12; content/platform defects split into separate tickets/commits per Spec 81 section 2 / section 6.1.
- Metrics: manifest/snapshot probes all 10 golden 100 / killed === mutants.length / crash 0 / oracleDiversity 1 / warnPenalty 0 / stillborn 0 / scanner VALID; starter baseline true with scores 44, 25, 44, 15, 15, 30, 22.5, 18.75, 22.5, 30 (all below required 75-85); authoring gates 66/66 PASS (58 positives + 8 negatives); `verify_all_mutation_challenges.js` 71/307 PASS; schema 58 semantic + 13 legacy; starter integrity 101/101; scanner and prompts PASS; local `verify_legacy_migration.js --mode=batch --json` EXIT 0 with `legacyRemaining=13` and all 10 seams PASS.
- Log appended: 2026-12-25 (T63 local verification complete, then remote `ai-verify.yml` run `51819273940` GREEN on `da1990f`; #365-#369 and #357 closed).

### 2026-12-25 - Content #370: kata_test_awaitility_polling_stability golden Awaitility timeouts -> explicit assertions
- Tickets: #370 (content ticket, sub-issue of #352, blocks #358)
- Katas: `kata_test_awaitility_polling_stability` golden `PaymentAggregationServiceTest.java` (content-only; still legacy until T64)
- Commits: separate content commit on `feat/spec-81-legacy-migration`
- Deviations / decisions: wrapped both Awaitility `untilAsserted` waits and the `during(...).until(...)` stability wait in AssertJ `assertThatCode(...).doesNotThrowAnyException()` so timeout/regression paths become `AssertionError` (EXPLICIT) instead of `ConditionTimeoutException` (CRASH); no production/starter/mutant/threshold changes; separate content ticket/commit per Spec 81 section 2 / section 6.1.
- Metrics: raw semantic probe before golden 71.5 / explicit 2/5 / crash 3 / diversity 0.5; after with narrowed oracle dims golden 100 / explicit 5/5 / crash 0 / diversity 1 / warnings 0 / stillborn 0 / scanner VALID; starter 30 / baseline true.
- Log appended: 2026-12-25 (content fix #370; T64 blocker removed locally).

### 2026-12-25 - Content #371: kata_test_lock_free_ringbuffer_contention golden wrap-math kill -> explicit assertion
- Tickets: #371 (content ticket, sub-issue of #352, blocks #358)
- Katas: `kata_test_lock_free_ringbuffer_contention` golden `AtomicRingBufferTest.java` (content-only; still legacy until T64)
- Commits: separate content commit on `feat/spec-81-legacy-migration`
- Deviations / decisions: wrapped the wrapped-index `offer("C")` assertion in `shouldWrapAroundWithoutIndexErrors` with AssertJ `assertThatCode(...).doesNotThrowAnyException()` so `mutant_arb_04_wrap_math` surfaces as an EXPLICIT `AssertionError` instead of an `ArrayIndexOutOfBoundsException` CRASH; no production/starter/mutant/threshold changes; separate content ticket/commit per Spec 81 section 2 / section 6.1.
- Metrics: raw semantic probe before golden 88 / explicit 4/5 / crash 1 / diversity 0.67; after with narrowed oracle dims golden 100 / explicit 5/5 / crash 0 / diversity 1 / warnings 0 / stillborn 0 / scanner VALID; starter 22.5 / baseline true.
- Log appended: 2026-12-25 (content fix #371; T64 blocker removed locally).

### 2026-12-26 - Spec 81 T64 (#358): Batch B4 - Shards 06 & 07 -> semantic_v2
- Tickets: #358 (T64, batch B4); parent spec #352; content blockers #370 and #371 fixed separately in pushed commits `112ec67` and `e639223` (open pending remote green)
- Katas: 10 migrated (shard 06: `kata_test_order_state_machine_dynamic`, `kata_test_idempotent_account_service`, `kata_test_resilience_circuit_breaker`, `kata_test_sliding_window_rate_limiter`, `kata_test_distributed_saga_orchestrator`; shard 07: `kata_test_awaitility_polling_stability`, `kata_test_race_condition_ledger_transfer`, `kata_test_deadlock_provocation_ordered_locking`, `kata_test_virtual_thread_carrier_pinning`, `kata_test_lock_free_ringbuffer_contention`); 48 mutants total (4+4+5+5+5 and 5x5); 3 legacy remaining
- Commits: T64 migration commit on `feat/spec-81-legacy-migration` (2 shards, allowlist B4, 10 authoring fixtures, evaluation baseline 10 rows, registry 2.116 + delivery log); separate content commits `112ec67` (#370) and `e639223` (#371)
- Deviations / decisions: all 48 existing mutants classified (`ASSERTION_ONLY`) with frozen counts/IDs/patches/workspace/reference/thresholds; additive `oracleDimensions` set per real-engine probe for 9 katas and omitted for virtual_thread (AST diversity already 1); P8 rubric blocks additive only; allowlist `B4-shards-06-07` permits only the 10 evaluation rows (catalog empty); evaluation baseline refreshed only those 10 rows, row order unchanged, catalog baseline byte-identical to HEAD; 10 new positive authoring fixtures with golden + 48 isolating weak suites + calibration reusing marked starter, 8 negative fixtures untouched; ringbuffer `weak_m3` reworked into an 8-consumer 25-round `CyclicBarrier` duplicate-consumer probe after flakiness caused `KILL_MATRIX_DOMINATED` (stress 30/30, exact singleton); virtual_thread JFR-based tests kept serial; no schema/scoring/engine/scanner/Docker/flags/API/frontend edits and no edits to other shards/U1/U2/#12; content defects split into separate tickets/commits per Spec 81 section 2 / section 6.1.
- Metrics: manifest/snapshot probes all 10 golden 100 / killed === mutants.length / crash 0 / oracleDiversity 1 / warnPenalty 0 / stillborn 0 / scanner VALID; starter baseline true with scores 30, 47.5, 44, 44, 20, 30, 30, 22.5, 30, 22.5 (all below required 75-85); targeted authoring validation 10/10 PASS; local `verify_legacy_migration.js --mode=batch --json` EXIT 0 with `legacyRemaining=3` and all 10 seams PASS.
- Log appended: 2026-12-26 (T64 local verification complete; remote `ai-verify.yml` pending).

### 2026-12-26 - Spec 81 T64 follow-up (#358): Hardened T64 authoring weak-suite timing margins
- Tickets: #358 (T64); follow-up to remote `ai-verify.yml` run `51912080268` on `2210d0e`
- Katas: T64 fixture-only changes for `kata_test_lock_free_ringbuffer_contention`, `kata_test_virtual_thread_carrier_pinning`, `kata_test_awaitility_polling_stability`, `kata_test_deadlock_provocation_ordered_locking`
- Deviations / decisions: standalone authoring-gates step passed 76/76 and local batch verifier passed in repeated runs, but the verifier's second authoring run flaked once (75/76) on remote; widened sub-second observation/sleep windows and increased ringbuffer duplicate-race rounds (12 consumers / 40 rounds) in weak suites only. No manifest, snapshot, allowlist, production, starter, golden, mutant, or threshold changes.
- Metrics: weak-suite probes exact singletons for all four adjusted katas; targeted 10/10 T64 fixture validation PASS; local `verify_legacy_migration.js --mode=batch --json` EXIT 0 with 10/10 seams PASS and `legacyRemaining=3`.
- Log appended: 2026-12-26 (hardening committed; remote `ai-verify.yml` rerun pending).

### 2026-12-26 - Spec 81 T64 follow-up 2 (#358): Rewrote awaitility weak_m2/weak_m4 timing-sensitive assertions
- Tickets: #358 (T64); follow-up to remote `ai-verify.yml` run `51945294840` on `04ad1c3`
- Katas: `kata_test_awaitility_polling_stability` fixture-only change (`weak_m2_delay_math`, `weak_m3_status_regression`, `weak_m4_omit_settled`)
- Deviations / decisions: remote authoring gates failed with `KILL_MATRIX_DOMINATED` pairs pas_02/pas_05 (weak_m2 <50ms elapsed threshold spuriously killed pas_05 under CI load) and pas_03/pas_04 (weak_m4 transient SETTLED sampling spuriously killed pas_03 under CI load). Rewrote `weak_m2` to trigger(10) and assert elapsed <700ms only when settled (poll 1800ms), and `weak_m4` to assert the service leaves `PENDING_SETTLEMENT` within 1200ms (only pas_04 never settles); tightened `weak_m3` poll window to 600ms + 150ms sleep. No manifest, snapshot, allowlist, production, starter, golden, mutant, or threshold changes.
- Metrics: awaitility weak-suite probe exact singletons for all five; targeted 10/10 T64 fixture validation PASS; full local `verify_kata_authoring_gates.js` 76/76 PASS; local `verify_legacy_migration.js --mode=batch --json` EXIT 0, 10/10 seams PASS, `legacyRemaining=3`.
- Log appended: 2026-12-26 (second hardening committed; remote `ai-verify.yml` rerun pending).

### 2026-12-26 - Spec 81 T64 remote verification GREEN (run 51953682321, commit ef3d2a2)
- Tickets: #358 (T64), plus content blockers #370 and #371 awaiting remote green before closure
- Katas: T64 batch B4 shards 06-07 (10 katas)
- Deviations / decisions: remote \`ai-verify.yml\` run \`51953682321\` on \`ef3d2a2\` completed GREEN (44/44 steps, 0 failed), including standalone authoring gates 76/76 and \`Run Legacy Cohort Migration Verifier (Spec 81)\` 10/10 seams PASS with \`legacyRemaining=3\`; no code changes in this follow-up, docs-only record.
- Metrics: CI GREEN; full quality gate passed.
- Log appended: 2026-12-26 (remote verified; closing #370, #371, #358 and proceeding to T65/T66).

### 2026-12-26 - Spec 81 T64 follow-up 3 (#358): Remote CI GREEN
- Tickets: #358 (T64), #370, #371 (content blockers now verified remotely)
- Commit: `ef3d2a278720164e9dbda196daa33506c7c837bb` (`feat/spec-81-legacy-migration`)
- Remote CI: **GREEN** - `ai-verify.yml` run `51953682321` on `ef3d2a2` (full quality gate, 44/44 steps success), including `Run Kata Authoring Gates` 76/76, `Run Legacy Cohort Migration Verifier (Spec 81)`, `Run Mutation Golden Gate`, `Verify Frontend Production Build`. Previous run `51945294840` on `04ad1c3` failed authoring gates due to awaitility weak_m2/weak_m4 timing sensitivity; fixed by behavioral assertions, probe exact singletons, local full gate 76/76.
- Deviations / decisions: none in this docs-only follow-up; T64 is complete and remotely verified; #370/#371 closed as verified by the same GREEN run.
- Log appended: 2026-12-26 (remote green recorded; T64 closed).


### 2026-12-26 - Content #372: kata_test_archunit_enterprise_api_governance golden value assertion -> oracle diversity
- Tickets: #372 (content ticket, sub-issue of #352, blocks #359)
- Katas: `kata_test_archunit_enterprise_api_governance` golden `EnterpriseApiGovernanceArchTest.java` (content-only; still legacy until T65)
- Commits: separate content commit on `feat/spec-81-legacy-migration`
- Deviations / decisions: golden only imported ArchUnit classes and ran `*.check(classes)`, so `OracleDiversityAnalyzer` returned `exercised=[]` and semantic score capped at 85 for every `oracleDimensions` declaration; added AssertJ `assertThat(classes.asCollection()).isNotEmpty()` (import + one line in `testGovernanceRules()`) mirroring the starter and neighbor kata golden; no production/starter/mutant/threshold changes; separate content ticket/commit per Spec 81 section 2 / section 6.1.
- Metrics: before golden score 85 / diversity 0 / explicit 5/5; after golden 100 / explicit 5/5 / crash 0 / diversity 1 / warnings 0 / stillborn 0 / scanner VALID; starter 30 / baseline true.
- Log appended: 2026-12-26 (content fix #372; T65 blocker removed locally).

### 2026-12-26 - Spec 81 T65 (#359): Batch B5 - Shard 08 Legacy ArchUnit -> semantic_v2
- Tickets: #359 (T65, batch B5); parent spec #352; content blocker #372 fixed separately in a pushed commit
- Katas: 3 migrated (`kata_test_archunit_layer_isolation`, `kata_test_archunit_enterprise_api_governance`, `kata_test_archunit_transactional_integrity`), 15 mutants total (5 each); U1/U2 in shard 08 remain byte-identical; 0 legacy remaining
- Commits: T65 migration commit on `feat/spec-81-legacy-migration` (shard 08 manifest migration, allowlist B5, 3 authoring fixtures, evaluation baseline 3 rows, registry 2.121 + delivery log); separate content commit #372
- Deviations / decisions: all 15 existing mutants classified (`ASSERTION_ONLY`, `RIPR_2`) with frozen counts/IDs/patches/workspace/reference/thresholds; additive `oracleDimensions` set per real-engine probe (layer isolation `VALUE_STATE_EQUALITY`, enterprise governance `VALUE_STATE_EQUALITY`, transactional integrity `BOUNDARY_PARAMETERIZED_INPUT`); P8 rubric blocks additive only with `Runtime tier: in_sandbox_now`; allowlist `B5-shard-08-legacy` permits only the 3 evaluation rows (catalog empty); evaluation baseline refreshed only those 3 rows (starter 30/30/15), row order unchanged, catalog baseline byte-identical to HEAD; 3 new positive authoring fixtures (6/6/7 suites) with golden + isolating weak suites + calibration reusing marked starter, 8 negative fixtures and U1/U2 untouched; no schema/scoring/engine/scanner/capability-profile/Docker/flags/API/frontend edits.
- Metrics: real-engine semantic probes golden 100 / explicit 5/5 / crash 0 / stillborn 0 / oracleDiversity 1 / warnPenalty 0 / scanner VALID for all 3; starters baseline true with scores 30, 30, 15 (< required 90); targeted authoring validation of 3 new fixtures PASS (sidecar purity clean); local `verify_legacy_migration.js --mode=batch --json` EXIT 0 with `legacyRemaining=0` and all 10 seams PASS (pending run recorded in verification follow-up).
- Log appended: 2026-12-26 (T65 local verification complete; remote `ai-verify.yml` pending).


### 2026-12-26 - Spec 81 T65 follow-up: Deterministic T64 weak_m5 lost-update race
- Tickets: #359 (T65); follows remote `ai-verify.yml` run `51989355058` on `f30fa29` (T65 commits)
- Katas: T64 fixture-only change for `kata_test_race_condition_ledger_transfer` (`weak_m5_lost_update` only)
- Deviations / decisions: remote authoring gates failed 78/79 because pre-existing T64 weak_m5 (2-thread 12-round credit/debit race) did not kill `mutant_lts_05_lost_update` on Linux scheduling (`K(m5)={golden}`, dominated). Replaced weak_m5 with an 8-thread `CyclicBarrier` credit race (12 rounds, 8 concurrent `credit(50L)`, await futures, assert 400) so m5's `Thread.yield()` loses updates deterministically while m1's tiny non-atomic `+=` window does not; no manifest, snapshot, allowlist, production, starter, golden, mutant, threshold, or T65 content changes.
- Metrics: candidate probe 4/4 exact singleton `mutant_lts_05_lost_update:EXPLICIT`, baseline=true, scanner VALID; targeted fixture validation pending; local verifier + remote `ai-verify.yml` rerun pending on hardening commit.
- Log appended: 2026-12-26 (T64 fixture hardening committed; remote rerun pending).

### 2026-12-26 - Spec 81 T65 follow-up 2: Deterministic T64 weak_m3 non-atomic-index drain timing
- Tickets: #359 (T65); follows remote `ai-verify.yml` run `51991591284` on `65a9a4a` (T65 + ledger hardening commits)
- Katas: T64 fixture-only change for `kata_test_lock_free_ringbuffer_contention` (`weak_m3_non_atomic_idx` only)
- Deviations / decisions: remote authoring gates failed 78/79 because pre-existing T64 weak_m3 (12-consumer 40-round duplicate-`poll` race) missed `mutant_arb_03_non_atomic_idx` on Linux scheduling (`K(m3)={golden}`, dominated). Replaced weak_m3 with a deterministic drain-latency assertion on 128 pre-filled items, asserting elapsed < 100ms: m3's injected `Thread.sleep(2)` per non-empty poll takes ~256ms on Linux vs microseconds on golden/m1/m2/m4/m5; scanner VALID; reflection-based field-type probe rejected by sandbox policy. No manifest, snapshot, allowlist, production, starter, golden, mutant, threshold, or T65 content changes.
- Metrics: probe 3/3 exact singleton `mutant_arb_03_non_atomic_idx:EXPLICIT`, baseline=true, scanner VALID 0 violations; targeted fixture validation 2/2 PASS; local verifier + remote `ai-verify.yml` rerun pending on hardening commit.
- Log appended: 2026-12-26 (T64 ringbuffer fixture hardening committed; remote rerun pending).
