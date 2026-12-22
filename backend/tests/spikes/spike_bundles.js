'use strict';

/**
 * Spec 76 spike bundle registry: pinned jars, fixtures, soak counts, control
 * summaries and verdict/fallback wording for S1, S2a and S2b.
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

const BUNDLES = Object.freeze({ S1, S2a: S2A, S2b: S2B });

function getBundle(id) {
  const bundle = BUNDLES[id];
  if (!bundle) {
    throw new Error(`Unsupported spike bundle: ${id} (supported: ${Object.keys(BUNDLES).join(', ')})`);
  }
  return bundle;
}

module.exports = { BUNDLES, getBundle };
