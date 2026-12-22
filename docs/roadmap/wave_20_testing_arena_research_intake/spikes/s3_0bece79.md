# Spike Report — S3 (commit `0bece79`)

- **Schema:** SpikeReportV1 (schemaVersion 1)
- **Bundle:** S3 — Standalone Spring WebMvc 7.1.1 + single Jackson 2.22.1 generation + Hibernate Validator 9.2.0.Final (ParameterMessageInterpolator) + JSONAssert/json-path/networknt 2.0.8 offline
- **Commit:** `0bece79e183b3e472c6c87de8134414c962db966`
- **GitHub Actions run ID:** `51126641477`
- **Verdict:** **PASS**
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
| Peak container RSS (cgroup memory.peak) | 292.77 MB | <= 320 MB |
| Heap used after GC (max) | 28.69 MB | informational (-Xmx128m) |
| Metaspace delta (iter 20 -> final) | 2.86 MB | <= +/-5 MB |
| Loaded-class delta (iter 20 -> final) | 16 | <= +/-200 |
| Peak threads | 9 | < 100 |
| Peak child PIDs | 16 | <= 512 |
| Cold-start first test run | 960 ms | <= 2000 ms |
| Per-test p50 | 2.68 ms | - |
| Per-test p95 | 10.28 ms | <= 1000 ms |
| Per-test p99 | 13.44 ms | - |
| Per-test max | 21.20 ms | <= 2500 ms |
| Submission wall p50 | 546.94 ms | informational |
| OOM kills | 0 | 0 |
| Timeout failures | 0 | 0 |
| GC pause total | 0 ms | informational |

## Threshold Checklist (Spec 76 §4.3)

| Check | Group | Result | Evidence |
| :--- | :--- | :--- | :--- |
| envelope.identity | envelope | PASS | memory=384m pids=512 tmpfs=32m net=none jvm=-Xms16m -Xmx128m -XX:+UseSerialGC soak=100 agents=[] |
| memory.peakRssMb | memory | PASS | peakRssMb=292.77 <= 320 |
| memory.oomKills | memory | PASS | oomKills=0 |
| latency.perTestP95 | latency | PASS | perTestMs.p95=10.28 <= 1000 |
| latency.coldStart | latency | PASS | coldStartMs=960 <= 2000 |
| latency.perTestMax | latency | PASS | perTestMs.max=21.2 <= 2500 |
| latency.timeoutFailures | latency | PASS | timeoutFailures=0 |
| stability.metaspaceDelta | stability | PASS | metaspaceDeltaMb=2.86 \|delta\| <= 5 |
| stability.classCountDelta | stability | PASS | classCountDelta=16 \|delta\| <= 200 |
| stability.loaderRelease | stability | PASS | classloaderReleased=true stillReachable=0 |
| threads.peak | threads | PASS | peakThreads=9 < 100 |
| threads.leaked | threads | PASS | leakedThreads=0 nonDaemon=0 |
| cleanup.tccl | cleanup | PASS | tcclRestored=true |
| cleanup.nativeBuffers | cleanup | PASS | nativeBufferGrowthBytes=0 |
| cleanup.failures | cleanup | PASS | cleanupFailureCount=0 cleanupCount=618 |
| s3.applicable | s3Controls | PASS | applicable=true |
| s3.jacksonSingleGeneration | s3Controls | PASS | single=true gen2=true gen3=false gen=2 version=2.22.1 min=2.21.10 jar=jackson-databind-2.22.1.jar |
| s3.springWebMvc | s3Controls | PASS | springWebMvcPresent=true |
| s3.validatorFactory | s3Controls | PASS | present=true closeable=true |
| s3.parameterInterpolator | s3Controls | PASS | present=true unifiedElAbsent=true |
| s3.offlineLibraries | s3Controls | PASS | networknt=true jsonAssert=true jsonPath=true |
| s3.mapperLifecycle | s3Controls | PASS | objectMapperCloseable=false mapperPerTestCreatedAndReleased=true |
| s3.validatorLifecycle | s3Controls | PASS | validatorPerTestCreatedAndClosed=true interpolatorConfigured=true instances=1106 validators=1106 |
| s3.lifecycleTotals | s3Controls | PASS | perTestLifecycleOk=true runs=602 counterReadFailures=0 mappers=1106/1106 validators=1106/1106 |
| s3.standaloneMockMvc | s3Controls | PASS | standaloneMockMvcOnly=true noFullApplicationContext=true applicationContextUsed=false |
| s3.bytecodeControls | s3Controls | PASS | bytecodeScanCompleted=true violations=[] startup=[] |
| s3.offlineSchemaClasspathIri | s3Controls | PASS | offlineSchemaClasspathIri=true |
| s3.zeroRetransforms | retransform | PASS | applicable=false totalRetransforms=0 withinBudget=true |
| semantic.fixturesComplete | semantic | PASS | fixtures=spike.semantic.SpikeS3U1AdviceFixture:3/3, spike.semantic.SpikeS3ValidationFixture:3/3, spike.semantic.SpikeS3JacksonMoneyFixture:3/3, spike.semantic.SpikeS3SchemaFixture:3/3 |
| fixture.baseline | fixture | PASS | baselineFailures=0 |
| semantic.passed | semantic | PASS | passedRuns=12/12 cleanupObserved=true eventsComplete=true |
| semantic.deterministic | semantic | PASS | deterministicRuns=true |
| semantic.stubBaselineFails | semantic | PASS | stubBaselineFails=true |

## Semantic Gate

- **Verdict:** PASS
- **Demonstrated capability:** Standalone Spring WebMvc 7.1.1 + single Jackson 2.22.1 + Hibernate Validator 9.2.0.Final with ParameterMessageInterpolator + JSONAssert/json-path/networknt 2.0.8 offline (no full ApplicationContext, no network)
- **Repeated runs:** 12/12 passed
- **Deterministic repeated runs:** true
- **Per-test mapper/validator cleanup callbacks observed:** true
- **Lifecycle events complete:** true
- **Observed events:** `u1:idempotency-first, u1:idempotency-replay, u1:etag-if-match, u1:weak-etag-412, u1:problem-detail-media-type, u1:strict-media-type, u1:scrubbed-500, validation:group-sequence-short-circuit, validation:el-literal, validation:cross-field, validation:indexed-paths, validation:query-param-422, validation:malformed-json-400, jackson:polymorphic-type, jackson:money-scale, jackson:offset-preserved, jackson:type-reference, jackson:trailing-rejected, jackson:pii-masked, jackson:non-extensible, schema:classpath-loaded, schema:v1-valid, schema:closed-v2-rejected, schema:tolerant-reader, schema:format-assertion, schema:unsupported-version-400, schema:headers`
- **Cleanup callbacks:** `u1:advice-cleanup, validation:validator-closed, jackson:cleanup, schema:cleanup`

| Fixture | Runs | Passed | Deterministic | Cleanup | Events complete | Events | Closed |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| spike.semantic.SpikeS3U1AdviceFixture | 3 | 3 | true | true | true | u1:idempotency-first, u1:idempotency-replay, u1:etag-if-match, u1:weak-etag-412, u1:problem-detail-media-type, u1:strict-media-type, u1:scrubbed-500 | u1:advice-cleanup |
| spike.semantic.SpikeS3ValidationFixture | 3 | 3 | true | true | true | validation:group-sequence-short-circuit, validation:el-literal, validation:cross-field, validation:indexed-paths, validation:query-param-422, validation:malformed-json-400 | validation:validator-closed |
| spike.semantic.SpikeS3JacksonMoneyFixture | 3 | 3 | true | true | true | jackson:polymorphic-type, jackson:money-scale, jackson:offset-preserved, jackson:type-reference, jackson:trailing-rejected, jackson:pii-masked, jackson:non-extensible | jackson:cleanup |
| spike.semantic.SpikeS3SchemaFixture | 3 | 3 | true | true | true | schema:classpath-loaded, schema:v1-valid, schema:closed-v2-rejected, schema:tolerant-reader, schema:format-assertion, schema:unsupported-version-400, schema:headers | schema:cleanup |

## Stub Baseline Negative Control

- **Fixtures (4) compiled against the Wave A stub baseline:**
  - `fixtures/spike/semantic/SpikeS3U1AdviceFixture.java`: javac exit `1`, failed as required `true`
  - `fixtures/spike/semantic/SpikeS3ValidationFixture.java`: javac exit `1`, failed as required `true`
  - `fixtures/spike/semantic/SpikeS3JacksonMoneyFixture.java`: javac exit `1`, failed as required `true`
  - `fixtures/spike/semantic/SpikeS3SchemaFixture.java`: javac exit `1`, failed as required `true`
- **All fixtures failed as required (semantic gate cannot be satisfied by stubs):** `true`

```text
=== SpikeS3U1AdviceFixture.java ===
/home/runner/work/interview_tutor/interview_tutor/backend/tests/spikes/fixtures/spike/semantic/SpikeS3U1AdviceFixture.java:7: error: package com.fasterxml.jackson.annotation does not exist
import com.fasterxml.jackson.annotation.JsonAnyGetter;
                                       ^
/home/runner/work/interview_tutor/interview_tutor/backend/tests/spikes/fixtures/spike/semantic/SpikeS3U1AdviceFixture.java:8: error: package com.fasterxml.jackson.annotation does not exist
import com.fasterxml.jackson.annotation.JsonAnySetter;
                                       ^
/home/runner/work/interview_tutor/interview_tutor/backend/tests/spikes/fixtures/spike/semantic/SpikeS3U1AdviceFixture.java:9: error: package com.fasterxml.jackson.annotation does not exist
import com.fasterxml.jackson.annotation.JsonInclude;
                                       ^
/home/runner/work/interview_tutor/interview_tutor/backend/tests/spikes/fixtures/spike/semantic/SpikeS3U1AdviceFixture.java:10: error: cannot find symbol
import com.fasterxml.jackson.databind.ObjectMapper;
                                     ^
  symbol:   class ObjectMapper
  location: package com.fasterxml.jackson.databind
/home/runner/work/int
=== SpikeS3ValidationFixture.java ===
/home/runner/work/interview_tutor/interview_tutor/backend/tests/spikes/fixtures/spike/semantic/SpikeS3ValidationFixture.java:12: error: package com.fasterxml.jackson.annotation does not exist
import com.fasterxml.jackson.annotation.JsonAnyGetter;
                                       ^
/home/runner/work/interview_tutor/interview_tutor/backend/tests/spikes/fixtures/spike/semantic/SpikeS3ValidationFixture.java:13: error: package com.fasterxml.jackson.annotation does not exist
import com.fasterxml.jackson.annotation.JsonAnySetter;
                                       ^
/home/runner/work/interview_tutor/interview_tutor/backend/tests/spikes/fixtures/spike/semantic/SpikeS3ValidationFixture.java:14: error: package com.fasterxml.jackson.annotation does not exist
import com.fasterxml.jackson.annotation.JsonInclude;
                                       ^
/home/runner/work/interview_tutor/interview_tutor/backend/tests/spikes/fixtures/spike/semantic/SpikeS3ValidationFixture.java:15: error: cannot find symbol
import com.fasterxml.jackson.databind.ObjectMapper;
                                     ^
  symbol:   class ObjectMapper
  location: package com.fasterxml.jackson.databind
/home/runn
=== SpikeS3JacksonMoneyFixture.java ===
/home/runner/work/interview_tutor/interview_tutor/backend/tests/spikes/fixtures/spike/semantic/SpikeS3JacksonMoneyFixture.java:12: error: package com.fasterxml.jackson.annotation does not exist
import com.fasterxml.jackson.annotation.JsonSubTypes;
                                       ^
/home/runner/work/interview_tutor/interview_tutor/backend/tests/spikes/fixtures/spike/semantic/SpikeS3JacksonMoneyFixture.java:13: error: package com.fasterxml.jackson.annotation does not exist
import com.fasterxml.jackson.annotation.JsonTypeInfo;
                                       ^
/home/runner/work/interview_tutor/interview_tutor/backend/tests/spikes/fixtures/spike/semantic/SpikeS3JacksonMoneyFixture.java:14: error: package com.fasterxml.jackson.annotation does not exist
import com.fasterxml.jackson.annotation.JsonView;
                                       ^
/home/runner/work/interview_tutor/interview_tutor/backend/tests/spikes/fixtures/spike/semantic/SpikeS3JacksonMoneyFixture.java:16: error: cannot find symbol
import com.fasterxml.jackson.core.JsonProcessingException;
                                 ^
  symbol:   class JsonProcessingException
  location: package com.fasterxml.jackson.co
=== SpikeS3SchemaFixture.java ===
/home/runner/work/interview_tutor/interview_tutor/backend/tests/spikes/fixtures/spike/semantic/SpikeS3SchemaFixture.java:8: error: package com.fasterxml.jackson.annotation does not exist
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
```

## Cleanup Proof

| Proof | Measured result |
| :--- | :--- |
| Classloader released (zero reachable weak refs) | true (0 reachable of 618) |
| TCCL restored | true |
| TCCL restored after every variant | true (0 variants observed) |
| Inline mocks cleared after every variant | true |
| Thread locals clean after every variant | true |
| Cleanup failures | 0 across 618 cleanup passes |
| Leaked threads | 0 (non-daemon: 0) |
| Native buffer growth (iteration 20 -> final) | 0 bytes |
| GC pause count | 0 |
| S3 per-test lifecycle runs | 602 |
| ObjectMapper created / released per test | 1106 / 1106 |
| ValidatorFactory created / closed per test | 1106 / 1106 |
| ParameterMessageInterpolator configured instances | 1106 (configured=true) |
| S3 lifecycle counter read failures | 0 |

## Bundle Controls & Retransform Budget

| Control | Measured |
| :--- | :--- |
| S3 applicable | true |
| Jackson generation / version / jar | 2 / 2.22.1 / jackson-databind-2.22.1.jar |
| Single Jackson generation | single=true, gen2=true, gen3=false, jackson3Absent=true |
| Spring WebMvc standalone only | springWebMvc=true, standaloneMockMvcOnly=true, noFullApplicationContext=true, applicationContextUsed=false |
| ValidatorFactory present / closeable | true / true |
| ParameterMessageInterpolator / Unified EL absent | true / true |
| Offline JSON/validation libraries | networknt=true, jsonAssert=true, jsonPath=true |
| Per-test ObjectMapper lifecycle | objectMapperCloseable=false, createdAndReleased=true, mappers=1106/1106 |
| Per-test ValidatorFactory lifecycle | createdAndClosed=true, validators=1106/1106, interpolatorInstances=1106, interpolatorConfigured=true |
| Lifecycle totals | perTestLifecycleOk=true, runs=602, counterReadFailures=0 |
| Offline classpath schema IRI | true |
| Child bytecode scan | completed=true violations=[] startupViolations=[] |
| Retransform budget applicable | false |
| Retransform budget limit (per submission) | 0 |
| Submissions measured | 0 |
| Max retransforms per submission (variant / cleanup / total) | 0 / 0 / 0 |
| Within retransform budget | true |
| Total retransforms (variant / cleanup / semantic / warmup / other) | 0 / 0 / 0 / 0 / 0 |
| Total retransformed classes | 0 |

## Optional S4 (ArchUnit 1.5.1) — Skipped

S4 was intentionally not run and no `s4_<shortCommit>` report exists. Spec 75 §4.6 plans the in-memory constant-pool/`Code` bytecode classifier (Wave A T21 #313 / T22 #314) with an explicit non-goal of an external ArchUnit JAR, so the classifier has not been proven insufficient for Plane 1 #3 fidelity. ArchUnit never gates any Wave B kata; if classifier insufficiency is later demonstrated, S4 can be dispatched separately.

## Soak Samples

| Iteration | Submission ms | Baseline | Mutants killed | Heap MB | Metaspace MB | Classes | Threads | cgroup current MB | cgroup peak MB |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | 1542.0 | pass | 5/5 | 23.69 | 40.51 | 8641 | 9 | 217.78 | 217.78 |
| 5 | 961.7 | pass | 5/5 | 22.42 | 42.06 | 8679 | 9 | 233.57 | 235.07 |
| 10 | 819.6 | pass | 5/5 | 18.02 | 42.83 | 8688 | 9 | 255.27 | 261.04 |
| 20 | 648.9 | pass | 5/5 | 25.38 | 43.82 | 8695 | 9 | 263.02 | 270.39 |
| 50 | 549.8 | pass | 5/5 | 25.44 | 45.46 | 8703 | 9 | 274.80 | 285.90 |
| 100 | 486.7 | pass | 5/5 | 25.53 | 46.45 | 8705 | 8 | 279.54 | 292.77 |

## Diagnostic Raised-Heap Run (Conditional-Fail Evidence)

_Not run: the canonical envelope either passed or failed outside the memory/latency groups._

## Recommendation & Fallback Mapping (Spec 76 §4.4)

S3 PASS: standalone Spring WebMvc 7.1.1 + single Jackson 2.22.1 generation + Hibernate Validator 9.2.0.Final with ParameterMessageInterpolator + JSONAssert/json-path/networknt 2.0.8 offline passes under the unchanged production envelope. S3 PASS authorizes Spec 79 content planning for #28-#30 and U1/U2 only. No production integration, heap or flag change without a separate post-spike ADR/spec.

> S3 PASS authorizes Spec 79 content planning for #28-#30 and U1/U2 only; production integration, heap or flag changes require a separate post-spike ADR/spec.

> Evidence only: production flags, sandbox image, catalogs, and the legacy 42 remain untouched unless a separate post-spike ADR/spec approves a diff.
