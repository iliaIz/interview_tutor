# Spec 76: Real-Classpath Spike Harness & Gates (P7)

> **Governing Glossary:** `Evaluation Core v2`, `Analysis Unavailable`, `Stillborn Mutant` ([GLOSSARY.md](../../../GLOSSARY.md))  
> **Governing ADR:** [ADR 0007](../../adr/0007-hybrid-runtime-and-evaluation-core-v2.md)  
> **Companion Specs:** [Spec 72](72_EVALUATION_CORE_V2.md), [Spec 75](75_WAVE_A_STUB_PARITY.md), [Spec 79](79_WAVE_B_KATAS_AND_IN_PLACE_UPGRADES.md)  
> **Domain Classification:** `Shared-Multi-Tenant` · `Internal` · GitHub Actions spike harness · `<= 350L` new files

---

## 1. Intent & Workload Envelope

Deliver **P7 — Real-Classpath Spike Harness**: a remote-CI-only, measured harness that decides whether real-library bundles fit the production sandbox envelope before any Wave B kata or in-place upgrade is promised:

- **S1:** JUnit `6.1.3` + AssertJ `3.27.7` (parent-loader design);
- **S2a:** Mockito `5.25.0` interfaces-only `mockito-proxy` (optional fidelity path; does **not** open Wave B);
- **S2b:** Mockito `5.25.0` inline ByteBuddy + static `-javaagent:mockito-core-5.25.0.jar` (gates #12 only);
- **S3:** standalone Spring WebMvc + single Jackson generation (`2.21.10+` or `3.1.10+`) + Hibernate Validator `9.x` with `ParameterMessageInterpolator` + JSONAssert/json-path/networknt offline (gates #28–#30 and U1/U2);
- optional **S4:** ArchUnit `1.5.1` JAR only if the Spec 75 bytecode classifier is proven insufficient; never a Wave B gate.

The harness measures real memory/latency/classloader behavior inside the canonical sandbox-like container envelope and persists evidence reports. Passing a spike is necessary but not sufficient to ship production: production parent-loader integration, catalog content, and any flag change require follow-up ADR/spec approval.

### Operating Envelope (must mirror production)

| Dimension | Spike contract |
| :--- | :--- |
| Container | `--memory=384m`, `--pids-limit=512`, read-only rootfs, `32 MB` `/tmp` tmpfs, no network |
| JVM | `-Xms16m -Xmx128m -XX:+UseSerialGC` (production flags first; no spike-time raise) |
| Load | N sequential submissions over compile + baseline + 5 mutants (6 isolated classloaders/submission), representative 1–3 source classes, 5 mutants |
| Soak counts | `100` iterations for S1/S2a/S3; `1000` iterations for S2b |
| Cold/warm | measure cold daemon start and warm steady-state; report worst-case peaks, not averages |
| Isolation | shared resident parent ClassLoader pre-warmed once for the bundle; SUT/test classes remain in disposable child loaders; no per-mutant framework reload |
| Tenancy / data | `Internal`; synthetic fixtures only; no candidate or production data |
| Persistence | no production DB/catalog writes; reports stored under `docs/roadmap/wave_20_testing_arena_research_intake/spikes/` |

---

## 2. Explicit Non-Goals (Blast-Radius Protection)

The implementation agent is physically forbidden from:

- **Production integration:** no production parent-loader code, `ResidentSandboxDaemon` classloading changes, or runtime bundle activation in this spec.
- **Catalog/content:** no new kata JSON/shards, no Wave B katas, no U1/U2 JSON edits; #12, #23–#30, U1/U2 are delivered by Spec 79 only after PASS.
- **Production flags/Docker:** no edits to `sandbox/Dockerfile`, `docker-compose.prod.yml`, heap, GC, PIDs, tmpfs, network; no dependency added to production `package.json`/runner build.
- **Stub parity:** no Wave A stub changes; that is Spec 75.
- **P3/P8/compact:** no starter-mode, rubric/UI, or compact-mutant changes.
- **Legacy 42 migration:** all 42 stay `legacy_percentage`; migration to `semantic_v2` is a separate final phase after all remaining Wave 20 work (Specs 74–79), never started by spike branches.
- **Local execution:** no local builds, tests, or Docker builds on the VPS; spikes run only in GitHub Actions on feature branches via `remote-verify`/workflow dispatch.

---

## 3. Pre-Agreed Verification Seams

### Primary Seam

A dedicated remote-CI spike workflow job on a feature branch (GitHub Actions, invoked via `remote-verify` / workflow dispatch) running `backend/tests/spikes/run_bundle_spike.js` inside the canonical container envelope. The job is the single harness seam for bundle measurement and verdict emission.

### Real-Wire Dependencies

- real container runtime memory/PID controls and production JVM flags;
- real candidate bundles resolved and pinned by exact version in the spike branch only;
- real classloader lifecycle instrumentation (`ClassLoader` reachability, TCCL restore, `Mockito.framework().clearInlineMocks()`/`clearAllCaches()` for S2b, per-test mapper/validator `close()` for S3);
- real `jcmd VM.native_memory summary`, cgroup `memory.peak`/`memory.current`, GC pause collection;
- no mocks of metrics, JVM, or classloading.

### Verification Commands (Remote CI Only)

The harness script and workflow are added in the spike branch and triggered by pushing the feature branch and dispatching the spike job (`spike-bundle-s1 | s2a | s2b | s3 | optional s4`) via GitHub Actions on `remote-verify`; no local command is used. The harness is never merged into the production evaluation path; only the generated PASS/FAIL evidence report (and harness itself if approved as test-only) may be merged under `docs/roadmap/wave_20_testing_arena_research_intake/spikes/` and `backend/tests/spikes/`.

---

## 4. Formal Wire & Messaging Contracts

### 4.1 Bundle Matrix & Required Controls

| Bundle | Pinned inputs | Required controls | Soak | Opens |
| :--- | :--- | :--- | ---: | :--- |
| **S1** | JUnit `6.1.3`, AssertJ `3.27.7` | `LauncherConfig` auto-registration disabled; direct `selectClass` discovery; `CancellationToken` wired to `2500 ms` watchdog + fail-fast listener; `junit.platform.execution.memory.cleanup.enabled=true`; AssertJ ByteBuddy loading measured | 100 | #23–#27 (Spec 79) |
| **S2a** | Mockito `5.25.0` `mockito-proxy` (interfaces only) | verify no ByteBuddy instrumentation/agent triggered; classloader cleanup; thread-local cleanup | 100 | nothing (optional Plane 3 fidelity comparison) |
| **S2b** | Mockito `5.25.0` inline + static `-javaagent:mockito-core-5.25.0.jar` | never `ByteBuddyAgent.install()` self-attach; `-Xmx128m` first; `Mockito.framework().clearInlineMocks()`, `clearAllCaches()`, thread-local cleanup, TCCL restore after every variant; `24`-retransform budget; explicit agent-failure handling | 1000 | #12 `kata_test_sealed_mocked_construction` (Spec 79) |
| **S3** | Spring WebMvc standalone, one Jackson generation (`2.21.10+` or `3.1.10+`), Hibernate Validator `9.x`, JSONAssert/json-path/networknt | `ParameterMessageInterpolator` (no Unified EL); per-test `ObjectMapper`/`ValidatorFactory` created and `close()`d in teardown; no shared caches retaining mutant `Class<?>` keys; offline classpath schema IRI | 100 | #28–#30 + U1/U2 (Spec 79) |
| **S4** (optional) | ArchUnit `1.5.1` JAR | only if Spec 75 bytecode classifier cannot meet Plane 1 #3 fidelity; same controls as bundle baseline | 100 | nothing; decision input only |

Semantic gate fixtures (each bundle must demonstrate at least one behavior impossible in current stubs):

- **S1:** extension ordering onion / `@SentenceFragment` + `IndicativeSentences`/`AllOf` / `TypedArgumentConverter` + `SimpleArgumentsAggregator` / `@RegisterExtension` explicit ordering + `ExtensionContext.Store` + `AutoCloseable` cleanup / non-swallowing `TestExecutionExceptionHandler` / `@ParameterizedClass` matrix / `@TempDir` lifecycle;
- **S2a:** interfaces-only proxy fidelity comparison;
- **S2b:** `MockedConstruction<LegacyComplianceClient>` try-with-resources construction counting and cleanup;
- **S3:** RFC 9457 advice/media type + idempotency/ETag/`If-Match`/weak-`412`/scrubbed-`500` headers (U1 fixture), `@GroupSequence` validation with cross-field and indexed `List<@Valid>` container paths + EL-safety (`${1+1}`/`$\A{1+1}`) + query-param→422/malformed-JSON→400 (#28), sealed polymorphic `BigDecimal` scale/`OffsetDateTime` + `TypeReference`/trailing-token rejection + PII modifier (#29/U2), offline Draft 2020-12 schema validation with `formatAssertionsEnabled(true)` + v1/closed-v2/tolerant-reader/`Deprecation`/`Sunset`/`Link`/unsupported-version→400 (#30).

### 4.2 Metrics & Report Schema

Every iteration records: cgroup `memory.peak`/`memory.current`, JVM heap used after GC, Metaspace committed/used, loaded class count, thread count, child PIDs, wall time p50/p95/p99 per submission and per test, GC pauses, OOM/timeout failures, and `jcmd VM.native_memory summary` at start/end. Cleanup checks: classloader reachability/unreachability after release, TCCL restored, `clearInlineMocks` called, no leftover JFR/agent threads, no `Unlinked` native buffer growth.

The harness emits one machine-readable line and persists a report:

```ts
export interface SpikeReportV1 {
  schemaVersion: 1;
  bundle: 'S1' | 'S2a' | 'S2b' | 'S3' | 'S4';
  commit: string;
  runId: string;
  verdict: 'PASS' | 'FAIL' | 'CONDITIONAL_FAIL';
  envelope: {
    memoryMb: 384; pidsLimit: 512; tmpFsMb: 32; network: 'none';
    jvmFlags: '-Xms16m -Xmx128m -XX:+UseSerialGC';
  };
  soakIterations: number;
  metrics: {
    peakRssMb: number;
    heapAfterGcMaxMb: number;
    metaspaceDeltaMb: number;      // iteration 20 -> final
    classCountDelta: number;       // iteration 20 -> final
    peakThreads: number;
    coldStartMs: number;
    perTestMs: { p50: number; p95: number; p99: number; max: number };
    submissionP50Ms: number;
    oomKills: number;
    timeoutFailures: number;
    gcPauseMsTotal: number;
  };
  semanticGate: { demonstratedCapability: string; deterministicRuns: boolean; passed: boolean };
  cleanup: {
    classloaderReleased: boolean; tcclRestored: boolean;
    inlineMocksCleared?: boolean; leakedThreads: number;
  };
  recommendation: string;
}
```

Log line format: `SPIKE_REPORT_JSON={...}`. Reports persist as
`docs/roadmap/wave_20_testing_arena_research_intake/spikes/<bundle>_<shortCommit>.md` (human narrative + tables) and `.json` (schema above); reports are immutable evidence and never auto-regenerated by production runtime.

### 4.3 Acceptance Thresholds

A bundle is **PASS** only when all hold:

- **Peak container RSS `<= 320 MB`** on the `384 MB` cgroup with zero OOM kills across all soak iterations;
- **Per-test p95 `<= 1000 ms`**, cold-start test `<= 2000 ms`, every individual test `<= 2500 ms`, no client-visible timeout inflation;
- **Stability after warm-up:** Metaspace delta `<= ±5 MB` and loaded-class delta `<= ±200` between iteration 20 and the final iteration; zero leaked framework loaders;
- **Threads/PIDs bounded:** peak threads target `< 100` including daemon pool; no non-daemon consumer threads left behind;
- **Cleanup complete:** classloader release proof, TCCL restored, inline mocks cleared where applicable, zero leaked threads;
- **Semantic gate passed** with deterministic repeated runs;
- **Envelope unchanged:** the spike never raises memory/timeouts; if a bundle passes only with more heap, verdict is **CONDITIONAL_FAIL**, recorded with a proposed production-config diff for a follow-up ADR.

### 4.4 Kill / Fallback Rules and Post-Spike Decision Gate

- S1 FAIL → #23–#27 stay deferred; no simulator-heavy substitute under real JUnit 6 names; a minimal stub subset requires a new spec and cannot claim JUnit 6 parity.
- S2b FAIL (including 1000-iteration soak or cleanup failure) → #12 stays deferred; no fake `MockedConstruction` approximation.
- S3 FAIL or classloader leak → #28–#30 and U1/U2 stay deferred; no partial fake Spring/Jackson/Validation semantics under real library names.
- S2a FAIL/conditional → keep Wave A Proxy-stub parity only; no Wave B opened by S2a.
- S4 does not gate any kata; its result feeds the ArchUnit decision only.
- Any production heap/flag change or timeout reconciliation is a **separate post-spike ADR decision gate**. Until that ADR, production stays `-Xmx128m` and `2500 ms`; Spec 72's timeout authority remains unchanged.
- A PASS report authorizes Spec 79 content planning for the mapped katas only; it does not edit production files automatically.

---

## 5. Storage & Zero-Downtime Migration Contract

### Rollout Strategy

Spike-only expansion; production runtime is untouched.

1. **Expand:** add spike-only workflow/harness and pinned bundle fetch inside CI (not production dependencies); add report schema and persisted spike directories.
2. **Migrate:** run S1 → S2a/S2b → S3 (S4 optional) in order; publish reports; record PASS/FAIL/CONDITIONAL_FAIL per bundle; if any PASS requires production integration or flag changes, write a follow-up ADR/spec before touching production.
3. **Contract:** spike code/CI jobs stay isolated from production grading and may be removed/archived after decisions; reports remain as immutable decision evidence.

### Schema and Storage Diff

- **SQL DDL / production persistence:** none.
- **Catalog JSON:** untouched.
- **New files:** `backend/tests/spikes/**`, spike workflow (e.g. `.github/workflows/spike-runtime.yml`), reports under `docs/roadmap/wave_20_testing_arena_research_intake/spikes/`.
- **Production Docker/Compose/JVM flags:** unchanged.
- **Functional registry:** record spike decisions and follow-up ADR links in `docs/architecture/functional_registry/11_testing_and_mutation_arena.md` by append only.

### Lock Safety and Compatibility

- No production locks, no data migration, no deployment impact.
- Spike dependencies are test-branch scoped and never enter production images.
- Rollback is branch deletion; reports remain for audit.
- Legacy 42 katas and Wave A behavior are unaffected; their `legacy_percentage`/`semantic_v2` contracts are untouched, and legacy-42 `semantic_v2` migration remains a separate final phase after all Specs 74–79 work.

---

## 6. Hoare-Logic Behavioral Contracts ({P} C {Q})

### 6.1 Isolated Envelope & Measurement Fidelity

**{P}** A spike bundle is selected on a feature branch; the CI runner can enforce the canonical container limits and production JVM flags.

**C** Launch the harness inside `384 MB`/`512` PIDs/read-only FS/`32 MB` tmpfs/no-network with `-Xms16m -Xmx128m -XX:+UseSerialGC`; run cold start then the configured soak count; sample metrics every iteration.

**{Q}** Every iteration runs inside the declared envelope; metrics include peak/current memory, heap after GC, Metaspace, class count, threads/PIDs, latency percentiles, GC pauses, OOM/timeout failures, and native-memory summaries; cold and warm worst-case peaks are reported; no metric sampling failure is silently replaced by a default.

**Orthogonal invariants:** Harness never edits production sources, catalog, or flags; the same bundle/commit/run ID appears in log line and persisted report; measurement is read-only with respect to the application database.

### 6.2 Soak & Cleanup Proof

**{P}** Bundle classes are loaded once in a shared resident parent loader; SUT/test classes run in isolated disposable child loaders per submission.

**C** Repeat submissions; enforce bundle-specific controls (JUnit cleanup, Mockito clearInlineMocks/clearAllCaches/TCCL, S3 mapper/validator close); after each release, check loader reachability, threads, TCCL, native buffers; compare iteration 20 to final.

**{Q}** Metaspace/class deltas stay within `±5 MB`/`±200 classes` and zero framework loaders leak; no non-daemon threads remain; TCCL is restored; S2b runs 1000 iterations and S1/S2a/S3 run 100 without OOM/timeout regressions; any leak marks the bundle FAIL even if latency passes.

**Orthogonal invariants:** Cleanup proof is measured, not asserted by convention; child loaders are the only disposable unit; no per-mutant framework reload occurs.

### 6.3 Semantic Gate & Deterministic Fixture

**{P}** A fixture demonstrates at least one capability impossible in current stubs for the bundle; the fixture compiles and runs against the real pinned libraries.

**C** Execute the semantic fixture repeatedly under the envelope; compare deterministic outcomes; confirm the demonstrated capability is real library behavior, not a stub shim.

**{Q}** The fixture passes deterministically and its capability cannot be satisfied by the existing stub baseline; if the fixture passes on stubs or is flaky, the bundle verdict is FAIL; fixture evidence names the exact behavior and API.

**Orthogonal invariants:** Fixture is offline and network-free; test runner classes are isolated from production code; no stub shim is loaded on the real-classpath path.

### 6.4 Verdict, Report & Gate Enforcement

**{P}** All iterations and cleanup checks for a bundle completed (or the harness aborted due to envelope failure).

**C** Evaluate all thresholds strictly; set `verdict` to `PASS` only if every threshold holds, `CONDITIONAL_FAIL` if it only passes with raised heap/flag changes, otherwise `FAIL`; emit `SPIKE_REPORT_JSON` and persist markdown+JSON report; apply kill/fallback mapping.

**{Q}** A PASS report carries all measured metrics, envelope identity, soak count, semantic gate, and cleanup proof; FAIL/CONDITIONAL_FAIL blocks the mapped Spec 79 katas with no surrogate replacement; report files are committed before any content ticket starts; production flags remain unchanged unless a separate ADR approves a diff.

**Orthogonal invariants:** Verdict is reproducible from the raw report; no report field is hand-filled; a missing bundle report means "not passed" (fail-closed for Wave B gating).

### 6.5 Production Non-Interference & Legacy Compatibility

**{P}** Spike work runs on a feature branch; production mainline, sandbox image, and catalog remain unchanged.

**C** Run spike verification; merge only evidence/harness files approved as test-only; record findings in the functional registry.

**{Q}** Production evaluation path, 42 legacy katas, and Wave A platform contracts are behaviorally unchanged; no JAR, agent, parent-loader, or flag reaches production without a follow-up ADR/spec; legacy-42 `semantic_v2` migration is still not started by this work.

**Orthogonal invariants:** Spike dependency graph is disjoint from production images; rollback deletes branch/workflow without data impact; reports remain available for audits and Spec 79 gate checks.
