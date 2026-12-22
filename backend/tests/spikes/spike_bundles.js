'use strict';

/**
 * Spec 76 spike bundle registry: pinned jars, fixtures, soak counts, control
 * summaries and verdict/fallback wording for S1, S2a, S2b and S3.
 */

const S1 = Object.freeze({
  id: 'S1',
  label: 'JUnit 6.1.3 + AssertJ 3.27.7 (parent-loader design)',
  soak: 100,
  expectedJars: Object.freeze([
    'junit-platform-launcher-6.1.3.jar',
    'junit-jupiter-engine-6.1.3.jar',
    'junit-jupiter-api-6.1.3.jar',
    'assertj-core-3.27.7.jar'
  ]),
  forbiddenJars: Object.freeze([]),
  requireAnyByteBuddy: true,
  fixtures: Object.freeze([
    'fixtures/spike/SpikeFixtureModel.java',
    'fixtures/spike/SpikeFixtureSut.java',
    'fixtures/spike/SpikeFixtureTest.java',
    'fixtures/spike/semantic/SpikeSemanticFixture.java'
  ]),
  semanticFixture: 'fixtures/spike/semantic/SpikeSemanticFixture.java',
  stubBaselineClasses: Object.freeze([
    'org/junit/jupiter/api/extension/ExtensionContext.class'
  ]),
  inlineMocksApplicable: false,
  staticAgentJar: null,
  controls: 'LauncherConfig auto-registration disabled; direct selectClass discovery; '
    + 'CancellationToken wired to 2500 ms watchdog + fail-fast listener; '
    + 'junit.platform.execution.memory.cleanup.enabled=true; AssertJ ByteBuddy loading measured',
  recommendations: Object.freeze({
    PASS: 'S1 PASS under the unchanged production envelope: Spec 79 may plan content for #23-#27 only. Any production parent-loader integration, heap or flag change still requires a separate post-spike ADR/spec; legacy 42 stay legacy_percentage.',
    CONDITIONAL_FAIL: 'S1 CONDITIONAL_FAIL: the bundle only passes with a raised heap/envelope (proposed post-spike ADR diff: cgroup --memory=768m, JVM -Xmx256m, -Xms16m/-XX:+UseSerialGC unchanged). #23-#27 stay deferred until that follow-up ADR is approved; no simulator-heavy substitute under real JUnit 6 names.',
    FAIL: 'S1 FAIL: #23-#27 stay deferred; no simulator-heavy substitute under real JUnit 6 names; a minimal stub subset requires a new spec and cannot claim JUnit 6 parity.'
  }),
  fallbacks: Object.freeze({
    PASS: 'S1 PASS authorizes Spec 79 content planning for #23-#27 only; production integration, heap or flag changes require a separate post-spike ADR/spec; legacy 42 remain legacy_percentage.',
    CONDITIONAL_FAIL: 'S1 CONDITIONAL_FAIL: #23-#27 stay deferred until a follow-up ADR approves a production-config diff; no simulator-heavy substitute under real JUnit 6 names.',
    FAIL: 'S1 FAIL: #23-#27 stay deferred; no simulator-heavy substitute under real JUnit 6 names; a minimal stub subset requires a new spec and cannot claim JUnit 6 parity.'
  })
});

const MOJI_JUNIT_ASSERTJ_JARS = Object.freeze([
  'junit-platform-launcher-6.1.3.jar',
  'junit-jupiter-engine-6.1.3.jar',
  'junit-jupiter-api-6.1.3.jar',
  'assertj-core-3.27.7.jar'
]);

const S2A = Object.freeze({
  id: 'S2a',
  label: 'Mockito 5.25.0 mockito-proxy (interfaces only, no ByteBuddy instrumentation/agent)',
  soak: 100,
  expectedJars: Object.freeze([
    ...MOJI_JUNIT_ASSERTJ_JARS,
    'mockito-proxy-5.25.0.jar',
    'mockito-core-5.25.0.jar',
    'byte-buddy-1.18.17.jar',
    'byte-buddy-agent-1.18.17.jar'
  ]),
  forbiddenJars: Object.freeze([]),
  requireAnyByteBuddy: true,
  fixtures: Object.freeze([
    'fixtures/spike/SpikeFixtureModel.java',
    'fixtures/spike/SpikeFixtureSut.java',
    'fixtures/spike/s2a/SpikeFixtureTest.java',
    'fixtures/spike/semantic/SpikeS2aSemanticFixture.java'
  ]),
  semanticFixture: 'fixtures/spike/semantic/SpikeS2aSemanticFixture.java',
  stubBaselineClasses: Object.freeze(['org/mockito/Mockito.class']),
  inlineMocksApplicable: false,
  staticAgentJar: null,
  controls: 'Active MockMaker is ProxyMockMaker; no JVM -javaagent; no PremainAttach/PremainAttachAccess/'
    + 'ByteBuddy Agent Installer instrumentation; no mockitoboot temp jar; zero retransforms; '
    + 'classloader release; thread-local cleanup',
  recommendations: Object.freeze({
    PASS: 'S2a PASS: Mockito 5.25.0 mockito-proxy passes under the unchanged production envelope. S2a opens nothing (optional Plane 3 proxy-stub fidelity comparison only); Wave B remains closed. No production, catalog or Wave A stub changes.',
    CONDITIONAL_FAIL: 'S2a CONDITIONAL_FAIL: keep Wave A Proxy-stub parity only; S2a never opens Wave B, even with a raised-heap diagnostic. No production, catalog or Wave A stub changes.',
    FAIL: 'S2a FAIL: keep Wave A Proxy-stub parity only; S2a never opens Wave B. No production, catalog or Wave A stub changes.'
  }),
  fallbacks: Object.freeze({
    PASS: 'S2a PASS opens nothing beyond optional Plane 3 proxy-stub fidelity comparison; Wave A Proxy-stub parity stays as-is and Wave B is not opened by S2a.',
    CONDITIONAL_FAIL: 'S2a CONDITIONAL_FAIL: keep Wave A Proxy-stub parity only; Wave B stays closed.',
    FAIL: 'S2a FAIL: keep Wave A Proxy-stub parity only; Wave B stays closed.'
  })
});

const S2B = Object.freeze({
  id: 'S2b',
  label: 'Mockito 5.25.0 inline ByteBuddy + static -javaagent:mockito-core-5.25.0.jar',
  soak: 1000,
  expectedJars: Object.freeze([
    ...MOJI_JUNIT_ASSERTJ_JARS,
    'mockito-core-5.25.0.jar',
    'byte-buddy-1.18.17.jar',
    'byte-buddy-agent-1.18.17.jar'
  ]),
  forbiddenJars: Object.freeze(['mockito-proxy-5.25.0.jar']),
  requireAnyByteBuddy: true,
  fixtures: Object.freeze([
    'fixtures/spike/SpikeFixtureModel.java',
    'fixtures/spike/SpikeFixtureSut.java',
    'fixtures/spike/s2b/SpikeFixtureTest.java',
    'fixtures/spike/semantic/SpikeS2bSemanticFixture.java'
  ]),
  semanticFixture: 'fixtures/spike/semantic/SpikeS2bSemanticFixture.java',
  stubBaselineClasses: Object.freeze(['org/mockito/Mockito.class']),
  inlineMocksApplicable: true,
  staticAgentJar: 'mockito-core-5.25.0.jar',
  controls: 'Static -javaagent:mockito-core-5.25.0.jar only (no ByteBuddyAgent.install() self-attach); '
    + '-Xmx128m first; Mockito.framework().clearInlineMocks() + clearAllCaches() + thread-local cleanup + '
    + 'TCCL restore after every variant; 24-retransform per-submission budget; explicit agent-failure handling',
  recommendations: Object.freeze({
    PASS: 'S2b PASS: Mockito 5.25.0 inline ByteBuddy with static -javaagent opens Spec 79 content planning for #12 kata_test_sealed_mocked_construction only. No production integration, heap or flag change without a separate post-spike ADR/spec.',
    CONDITIONAL_FAIL: 'S2b CONDITIONAL_FAIL: #12 stays deferred until a follow-up ADR approves a production-config diff; no fake MockedConstruction approximation.',
    FAIL: 'S2b FAIL: #12 stays deferred; no fake MockedConstruction approximation.'
  }),
  fallbacks: Object.freeze({
    PASS: 'S2b PASS authorizes Spec 79 content planning for #12 kata_test_sealed_mocked_construction only; production integration, heap or flag changes require a separate post-spike ADR/spec.',
    CONDITIONAL_FAIL: 'S2b CONDITIONAL_FAIL: #12 stays deferred until a follow-up ADR approves a production-config diff; no fake MockedConstruction approximation.',
    FAIL: 'S2b FAIL: #12 stays deferred; no fake MockedConstruction approximation.'
  })
});

const S3 = Object.freeze({
  id: 'S3',
  label: 'Standalone Spring WebMvc 7.1.1 + single Jackson 2.22.1 generation + Hibernate Validator '
    + '9.2.0.Final (ParameterMessageInterpolator) + JSONAssert/json-path/networknt 2.0.8 offline',
  soak: 100,
  expectedJars: Object.freeze([
    ...MOJI_JUNIT_ASSERTJ_JARS,
    'spring-webmvc-7.1.1.jar',
    'spring-web-7.1.1.jar',
    'spring-test-7.1.1.jar',
    'spring-context-7.1.1.jar',
    'spring-beans-7.1.1.jar',
    'spring-core-7.1.1.jar',
    'spring-expression-7.1.1.jar',
    'spring-aop-7.1.1.jar',
    'jakarta.servlet-api-6.1.0.jar',
    'micrometer-observation-1.18.1.jar',
    'commons-logging-1.3.5.jar',
    'jspecify-1.0.1.jar',
    'jackson-databind-2.22.1.jar',
    'jackson-core-2.22.1.jar',
    'jackson-annotations-2.22.jar',
    'jackson-datatype-jsr310-2.22.1.jar',
    'jackson-dataformat-yaml-2.22.1.jar',
    'snakeyaml-2.5.jar',
    'hibernate-validator-9.2.0.Final.jar',
    'jakarta.validation-api-3.1.1.jar',
    'jboss-logging-3.6.3.Final.jar',
    'classmate-1.8.0.jar',
    'hibernate-accessor-0.1.0.jar',
    'jsonassert-2.0-rc1.jar',
    'json-20240303.jar',
    'json-path-3.0.0.jar',
    'json-smart-2.6.0.jar',
    'accessors-smart-2.6.0.jar',
    'asm-9.7.1.jar',
    'json-schema-validator-2.0.8.jar',
    'itu-1.14.0.jar',
    'slf4j-api-2.0.17.jar'
  ]),
  forbiddenJars: Object.freeze([]),
  forbiddenJarPrefixes: Object.freeze(['mockito', 'byte-buddy', 'jakarta.el', 'xstream', 'tools.jackson']),
  requireAnyByteBuddy: false,
  singleArtifactPrefixes: Object.freeze([
    'jackson-databind-',
    'jackson-core-',
    'jackson-annotations-',
    'jackson-datatype-jsr310-',
    'jackson-dataformat-yaml-'
  ]),
  fixtures: Object.freeze([
    'fixtures/spike/SpikeFixtureModel.java',
    'fixtures/spike/SpikeFixtureSut.java',
    'fixtures/spike/s3/SpikeFixtureTest.java',
    'fixtures/spike/s3/schema/order-v1.schema.json',
    'fixtures/spike/s3/schema/order-v2-closed.schema.json',
    'fixtures/spike/semantic/SpikeS3U1AdviceFixture.java',
    'fixtures/spike/semantic/SpikeS3ValidationFixture.java',
    'fixtures/spike/semantic/SpikeS3JacksonMoneyFixture.java',
    'fixtures/spike/semantic/SpikeS3SchemaFixture.java'
  ]),
  semanticFixtures: Object.freeze([
    Object.freeze({
      relPath: 'fixtures/spike/semantic/SpikeS3U1AdviceFixture.java',
      className: 'spike.semantic.SpikeS3U1AdviceFixture',
      expectedEvents: Object.freeze([
        'u1:problem-detail-media-type', 'u1:idempotency-first', 'u1:idempotency-replay',
        'u1:etag-if-match', 'u1:weak-etag-412', 'u1:scrubbed-500', 'u1:strict-media-type'
      ]),
      expectedClosed: Object.freeze(['u1:advice-cleanup'])
    }),
    Object.freeze({
      relPath: 'fixtures/spike/semantic/SpikeS3ValidationFixture.java',
      className: 'spike.semantic.SpikeS3ValidationFixture',
      expectedEvents: Object.freeze([
        'validation:group-sequence-short-circuit', 'validation:el-literal', 'validation:cross-field',
        'validation:indexed-paths', 'validation:query-param-422', 'validation:malformed-json-400'
      ]),
      expectedClosed: Object.freeze(['validation:validator-closed'])
    }),
    Object.freeze({
      relPath: 'fixtures/spike/semantic/SpikeS3JacksonMoneyFixture.java',
      className: 'spike.semantic.SpikeS3JacksonMoneyFixture',
      expectedEvents: Object.freeze([
        'jackson:polymorphic-type', 'jackson:money-scale', 'jackson:offset-preserved',
        'jackson:type-reference', 'jackson:trailing-rejected', 'jackson:pii-masked',
        'jackson:non-extensible'
      ]),
      expectedClosed: Object.freeze(['jackson:cleanup'])
    }),
    Object.freeze({
      relPath: 'fixtures/spike/semantic/SpikeS3SchemaFixture.java',
      className: 'spike.semantic.SpikeS3SchemaFixture',
      expectedEvents: Object.freeze([
        'schema:classpath-loaded', 'schema:v1-valid', 'schema:closed-v2-rejected',
        'schema:tolerant-reader', 'schema:format-assertion', 'schema:unsupported-version-400',
        'schema:headers'
      ]),
      expectedClosed: Object.freeze(['schema:cleanup'])
    })
  ]),
  semanticFixture: 'fixtures/spike/semantic/SpikeS3U1AdviceFixture.java',
  stubBaselineClasses: Object.freeze([
    'org/springframework/web/servlet/mvc/method/annotation/ResponseEntityExceptionHandler.class'
  ]),
  inlineMocksApplicable: false,
  staticAgentJar: null,
  controls: 'Standalone MockMvc (no full Spring ApplicationContext, no Spring Boot context, no network/socket); '
    + 'exactly one Jackson generation (2.21.10+ or 3.1.10+, mixing fails); Hibernate Validator 9.x '
    + 'ParameterMessageInterpolator with Unified EL absent; per-test ObjectMapper/ValidatorFactory created and '
    + 'released/closed in teardown; no shared caches retaining mutant Class<?> keys; offline classpath schema IRI',
  recommendations: Object.freeze({
    PASS: 'S3 PASS: standalone Spring WebMvc 7.1.1 + single Jackson 2.22.1 generation + Hibernate Validator 9.2.0.Final with ParameterMessageInterpolator + JSONAssert/json-path/networknt 2.0.8 offline passes under the unchanged production envelope. S3 PASS authorizes Spec 79 content planning for #28-#30 and U1/U2 only. No production integration, heap or flag change without a separate post-spike ADR/spec.',
    CONDITIONAL_FAIL: 'S3 CONDITIONAL_FAIL: #28-#30 and U1/U2 stay deferred until a follow-up ADR approves a production-config diff; no partial fake Spring/Jackson/Validation semantics under real library names.',
    FAIL: 'S3 FAIL: #28-#30 and U1/U2 stay deferred; no partial fake Spring/Jackson/Validation semantics under real library names.'
  }),
  fallbacks: Object.freeze({
    PASS: 'S3 PASS authorizes Spec 79 content planning for #28-#30 and U1/U2 only; production integration, heap or flag changes require a separate post-spike ADR/spec.',
    CONDITIONAL_FAIL: 'S3 CONDITIONAL_FAIL: #28-#30 and U1/U2 stay deferred until a follow-up ADR approves a production-config diff; no partial fake Spring/Jackson/Validation semantics under real library names.',
    FAIL: 'S3 FAIL: #28-#30 and U1/U2 stay deferred; no partial fake Spring/Jackson/Validation semantics under real library names.'
  })
});

const BUNDLES = Object.freeze({ S1, S2a: S2A, S2b: S2B, S3 });

function getBundle(id) {
  const bundle = BUNDLES[id];
  if (!bundle) {
    throw new Error(`Unsupported spike bundle: ${id} (supported: ${Object.keys(BUNDLES).join(', ')})`);
  }
  return bundle;
}

module.exports = { BUNDLES, getBundle };
