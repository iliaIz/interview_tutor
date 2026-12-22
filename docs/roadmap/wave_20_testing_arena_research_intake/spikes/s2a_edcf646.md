# Spike Report — S2a (commit `edcf646`)

- **Schema:** SpikeReportV1 (schemaVersion 1)
- **Bundle:** S2a — Mockito 5.25.0 mockito-proxy (interfaces only, no ByteBuddy instrumentation/agent)
- **Commit:** `edcf646dbbc3262446bf7d8c1cdf54ea8be30484`
- **GitHub Actions run ID:** `51056146073`
- **Verdict:** **FAIL**
- **Soak iterations:** 100

## Canonical Envelope

| Dimension | Measured contract |
| :--- | :--- |
| Container memory | --memory=384m |
| PIDs limit | --pids-limit=512 |
| /tmp tmpfs | 32 MB |
| Network | none |
| JVM flags | `-Xms16m -Xmx128m -XX:+UseSerialGC` |

## Metrics

| Metric | Value | Threshold |
| :--- | :--- | :--- |
| Peak container RSS (cgroup memory.peak) | 268.64 MB | <= 320 MB |
| Heap used after GC (max) | 30.35 MB | informational (-Xmx128m) |
| Metaspace delta (iter 20 -> final) | 15.41 MB | <= +/-5 MB |
| Loaded-class delta (iter 20 -> final) | 4348 | <= +/-200 |
| Peak threads | 9 | < 100 |
| Peak child PIDs | 16 | <= 512 |
| Cold-start first test run | 461 ms | <= 2000 ms |
| Per-test p50 | 0.71 ms | - |
| Per-test p95 | 1.69 ms | <= 1000 ms |
| Per-test p99 | 2.94 ms | - |
| Per-test max | 37.99 ms | <= 2500 ms |
| Submission wall p50 | 429.21 ms | informational |
| OOM kills | 0 | 0 |
| Timeout failures | 0 | 0 |
| GC pause total | 0 ms | informational |

## Threshold Checklist (Spec 76 §4.3)

| Check | Group | Result | Evidence |
| :--- | :--- | :--- | :--- |
| envelope.identity | envelope | PASS | memory=384m pids=512 tmpfs=32m net=none jvm=-Xms16m -Xmx128m -XX:+UseSerialGC soak=100 agents=[] |
| memory.peakRssMb | memory | PASS | peakRssMb=268.64 <= 320 |
| memory.oomKills | memory | PASS | oomKills=0 |
| latency.perTestP95 | latency | PASS | perTestMs.p95=1.69 <= 1000 |
| latency.coldStart | latency | PASS | coldStartMs=461 <= 2000 |
| latency.perTestMax | latency | PASS | perTestMs.max=37.99 <= 2500 |
| latency.timeoutFailures | latency | PASS | timeoutFailures=0 |
| stability.metaspaceDelta | stability | FAIL | metaspaceDeltaMb=15.41 \|delta\| <= 5 |
| stability.classCountDelta | stability | FAIL | classCountDelta=4348 \|delta\| <= 200 |
| stability.loaderRelease | stability | FAIL | classloaderReleased=false stillReachable=606 |
| threads.peak | threads | PASS | peakThreads=9 < 100 |
| threads.leaked | threads | PASS | leakedThreads=0 nonDaemon=0 |
| cleanup.tccl | cleanup | PASS | tcclRestored=true |
| cleanup.nativeBuffers | cleanup | PASS | nativeBufferGrowthBytes=0 |
| cleanup.inlineMocksCleared | cleanup | PASS | inlineMocksCleared=true |
| cleanup.threadLocals | cleanup | PASS | threadLocalsClean=true |
| cleanup.tcclEveryVariant | cleanup | PASS | tcclRestoredAfterEveryVariant=true variantsObserved=606 |
| cleanup.failures | cleanup | PASS | cleanupFailureCount=0 cleanupCount=606 |
| s2a.applicable | s2aControls | PASS | applicable=true |
| s2a.proxyMockMaker | s2aControls | PASS | activeMockMaker=org.mockito.internal.creation.proxy.ProxyMockMaker proxy=true |
| s2a.noJavaAgent | s2aControls | PASS | noJavaAgent=true javaAgentArgs=[] |
| s2a.noByteBuddyInstrumentation | s2aControls | PASS | noByteBuddyInstrumentation=true startupViolations=[] |
| s2a.noMockitobootTempJar | s2aControls | PASS | noMockitobootTempJar=true tempJars=[] |
| s2a.finalCheck | s2aControls | PASS | finalCheckPassed=true finalViolations=[] |
| s2a.zeroRetransforms | retransform | PASS | applicable=false totalRetransforms=0 withinBudget=true |
| fixture.baseline | fixture | PASS | baselineFailures=0 |
| semantic.passed | semantic | PASS | passedRuns=3/3 cleanupObserved=true eventsComplete=true |
| semantic.deterministic | semantic | PASS | deterministicRuns=true |
| semantic.stubBaselineFails | semantic | PASS | stubBaselineFails=true |

## Semantic Gate

- **Verdict:** PASS
- **Demonstrated capability:** Mockito 5.25.0 mockito-proxy interfaces-only dynamic proxy stubbing, ArgumentCaptor.captor and concrete-class rejection (no ByteBuddy instrumentation)
- **Repeated runs:** 3/3 passed
- **Deterministic repeated runs:** true
- **Cleanup callbacks observed:** true
- **Lifecycle events complete:** true
- **Observed events:** `proxy:jdk-proxy-class, proxy:interface-stub, proxy:argument-captor, proxy:concrete-rejected, proxy:framework-noop`
- **Cleanup callbacks:** `proxy:cleanup`

## Stub Baseline Negative Control

- **Fixture:** `fixtures/spike/semantic/SpikeS2aSemanticFixture.java` compiled against the Wave A stub baseline.
- **javac exit code:** `1`
- **Failed as required (semantic gate cannot be satisfied by stubs):** `true`

```text
/home/runner/work/interview_tutor/interview_tutor/backend/tests/spikes/fixtures/spike/semantic/SpikeS2aSemanticFixture.java:53: error: cannot find symbol
        ArgumentCaptor<String> payloadCaptor = ArgumentCaptor.captor();
                                                             ^
  symbol:   method captor()
  location: class ArgumentCaptor
/home/runner/work/interview_tutor/interview_tutor/backend/tests/spikes/fixtures/spike/semantic/SpikeS2aSemanticFixture.java:63: error: cannot find symbol
        Mockito.framework().clearInlineMocks();
               ^
  symbol:   method framework()
  location: class Mockito
/home/runner/work/interview_tutor/interview_tutor/backend/tests/spikes/fixtures/spike/semantic/SpikeS2aSemanticFixture.java:64: error: cannot find symbol
        Mockito.clearAllCaches();
               ^
  symbol:   method clearAllCaches()
  location: class Mockito
/home/runner/work/interview_tutor/interview_tutor/backend/tests/spikes/fixtures/spike/semantic/SpikeS2aSemanticFixture.java:71: error: cannot find symbol
        Mockito.framework().clearInlineMocks();
               ^
  symbol:   method framework()
  location: class Mockito
/home/runner/work/interview_tutor/interview_tutor/backend/tests/spikes/fixtures/spike/semantic/SpikeS2aSemanticFixture.java:72: error: cannot find symbol
        Mockito.clearAllCaches();
               ^
  symbol:   method clearAllCaches()
  location: class Mockito
5 errors
```

## Cleanup Proof

| Proof | Measured result |
| :--- | :--- |
| Classloader released (zero reachable weak refs) | false (606 reachable of 606) |
| TCCL restored | true |
| TCCL restored after every variant | true (606 variants observed) |
| Inline mocks cleared after every variant | true |
| Thread locals clean after every variant | true |
| Cleanup failures | 0 across 606 cleanup passes |
| Leaked threads | 0 (non-daemon: 0) |
| Native buffer growth (iteration 20 -> final) | 0 bytes |
| GC pause count | 0 |

## Bundle Controls & Retransform Budget

| Control | Measured |
| :--- | :--- |
| S2a applicable | true |
| Active MockMaker | org.mockito.internal.creation.proxy.ProxyMockMaker (proxy: true) |
| No JVM -javaagent | true [] |
| No ByteBuddy instrumentation | true (PremainAttach=false, PremainAttachAccess=false, Installer=false) |
| No mockitoboot temp jar | true [] |
| Final control validation | true violations=[] |
| Retransform budget applicable | false |
| Retransform budget limit (per submission) | 0 |
| Submissions measured | 100 |
| Max retransforms per submission (variant / cleanup / total) | 0 / 0 / 0 |
| Within retransform budget | true |
| Total retransforms (variant / cleanup / semantic / warmup / other) | 0 / 0 / 0 / 0 / 0 |
| Total retransformed classes | 0 |

## Soak Samples

| Iteration | Submission ms | Baseline | Mutants killed | Heap MB | Metaspace MB | Classes | Threads | cgroup current MB | cgroup peak MB |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | 1378.4 | pass | 5/5 | 14.93 | 21.90 | 5078 | 9 | 149.62 | 149.62 |
| 5 | 737.1 | pass | 5/5 | 12.06 | 23.95 | 5300 | 9 | 184.69 | 184.96 |
| 10 | 561.0 | pass | 5/5 | 20.44 | 25.44 | 5572 | 9 | 196.88 | 199.55 |
| 20 | 541.4 | pass | 5/5 | 21.71 | 27.86 | 6112 | 9 | 206.48 | 211.05 |
| 50 | 428.1 | pass | 5/5 | 24.83 | 33.98 | 7745 | 9 | 235.45 | 237.73 |
| 100 | 411.0 | pass | 5/5 | 27.81 | 43.22 | 10445 | 9 | 258.55 | 268.64 |

## Diagnostic Raised-Heap Run (Conditional-Fail Evidence)

_Not run: the canonical envelope either passed or failed outside the memory/latency groups._

## Recommendation & Fallback Mapping (Spec 76 §4.4)

S2a FAIL: keep Wave A Proxy-stub parity only; S2a never opens Wave B. No production, catalog or Wave A stub changes.

> S2a FAIL: keep Wave A Proxy-stub parity only; Wave B stays closed.

> Evidence only: production flags, sandbox image, catalogs, and the legacy 42 remain untouched unless a separate post-spike ADR/spec approves a diff.
