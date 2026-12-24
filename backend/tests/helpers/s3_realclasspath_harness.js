/**
 * Shared fixtures and daemon harness for Spec 79 T52 S3 real-classpath tests.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const net = require('net');

const { JvmDaemonClient } = require('../../dist/services/sandbox/JvmDaemonClient');
const lifecycle = require('../../dist/services/sandbox/SandboxDaemonLifecycle');
const {
  resolveCapabilityProfile,
  UNMAPPED_REAL_CLASSPATH_PROFILE,
  S3_EXPLICIT_PROFILE_IDS
} = require('../../dist/services/sandbox/CapabilityProfileResolver');

const BACKEND_DIR = path.resolve(__dirname, '..', '..');
const FIXTURE_DIR = path.join(__dirname, '..', 'fixtures', 's3', 'realclasspath');
const HOST = '127.0.0.1';

function fixture(name) {
  return fs.readFileSync(path.join(FIXTURE_DIR, name), 'utf8');
}

function s3Files() {
  return [
    { path: 'src/main/java/com/acme/s3/OrderService.java', content: fixture('OrderService.java') },
    { path: 'src/test/java/com/acme/s3/FrameworkSliceTest.java', content: fixture('FrameworkSliceTest.java') },
    { path: 'src/test/java/com/acme/s3/OrderTotalFeatureTest.java', content: fixture('OrderTotalFeatureTest.java') },
    { path: 'src/test/resources/s3/schema/order-v1.schema.json', content: fixture('s3/schema/order-v1.schema.json') }
  ];
}

function s1ProbeFiles() {
  const content = `package com.acme.probe;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.assertThrows;
public class S1IsolationProbeTest {
    private static void absent(String name) {
        assertThrows(ClassNotFoundException.class, () -> Class.forName(name));
    }
    @Test
    void s1LoaderDoesNotSeeS3JarsOrStubs() {
        absent("org.springframework.test.web.servlet.MockMvc");
        absent("com.fasterxml.jackson.databind.ObjectMapper");
        absent("com.networknt.schema.SchemaRegistry");
        absent("com.assessment.sandbox.realclasspath.s3.S3Bridge");
        absent("com.assessment.sandbox.CompilerService");
    }
}`;
  return [{ path: 'src/test/java/com/acme/probe/S1IsolationProbeTest.java', content }];
}

function s3MutationFiles() {
  return [
    { path: 'src/main/java/com/acme/s3/OrderService.java', content: fixture('OrderService.java') },
    { path: 'src/test/java/com/acme/s3/OrderTotalFeatureTest.java', content: fixture('OrderTotalFeatureTest.java') }
  ];
}

function s3Mutants() {
  const source = fixture('OrderService.java');
  const vip = source.replace('new BigDecimal("0.90")', 'new BigDecimal("0.80")');
  const nonVip = source.replace('return base;', 'return base.add(BigDecimal.ONE);');
  const nullGuard = source.replace('BigDecimal base = subtotal == null ? BigDecimal.ZERO : subtotal;', 'BigDecimal base = subtotal;');
  const slow = source.replace(
    'public BigDecimal total(BigDecimal subtotal, boolean vip) {',
    'public BigDecimal total(BigDecimal subtotal, boolean vip) {\n        long end = System.nanoTime() + 2_800_000_000L;\n        while (System.nanoTime() < end) { }'
  );
  const file = 'src/main/java/com/acme/s3/OrderService.java';
  const rows = [['vip', vip, 5], ['nonVip', nonVip, 8], ['nullGuard', nullGuard, 5], ['slow', slow, 5]];
  for (const [label, mutated] of rows) assert.notStrictEqual(mutated, source, `mutant ${label} must change source`);
  return [
    { id: 'm_vip', name: 'VipRateMutant', file, line: 5, mutatedContent: vip },
    { id: 'm_nonvip', name: 'NonVipMutant', file, line: 8, mutatedContent: nonVip },
    { id: 'm_null', name: 'NullGuardMutant', file, line: 5, mutatedContent: nullGuard },
    { id: 'm_slow', name: 'SlowMutant', file, line: 5, mutatedContent: slow },
    { id: 'm_broken', name: 'BrokenSyntaxMutant', file, line: 1, mutatedContent: 'package com.acme.s3; public class OrderService { broken' }
  ];
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, HOST, () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function withDaemon(port, envOverrides, fn) {
  const prevPort = process.env.SANDBOX_DAEMON_PORT;
  const prevHost = process.env.SANDBOX_DAEMON_HOST;
  const prevEnv = {};
  for (const key of Object.keys(envOverrides)) {
    prevEnv[key] = process.env[key];
    process.env[key] = envOverrides[key];
  }
  delete process.env.SANDBOX_DAEMON_HOST;
  process.env.SANDBOX_DAEMON_PORT = String(port);
  lifecycle.removeDaemonPidFile(port);
  try {
    return await fn();
  } finally {
    try {
      await JvmDaemonClient.stopLocalDaemon(port);
    } catch {}
    lifecycle.removeDaemonPidFile(port);
    for (const key of Object.keys(envOverrides)) {
      if (prevEnv[key] === undefined) delete process.env[key];
      else process.env[key] = prevEnv[key];
    }
    if (prevPort === undefined) delete process.env.SANDBOX_DAEMON_PORT;
    else process.env.SANDBOX_DAEMON_PORT = prevPort;
    if (prevHost === undefined) delete process.env.SANDBOX_DAEMON_HOST;
    else process.env.SANDBOX_DAEMON_HOST = prevHost;
  }
}

function assertCleanS3Audit(audit, label) {
  assert.ok(audit && typeof audit === 'object', `${label}: cleanupAudit must be present`);
  assert.strictEqual(audit.classloaderReleased, true, `${label}: classloaderReleased`);
  assert.strictEqual(audit.tcclRestored, true, `${label}: tcclRestored`);
  assert.deepStrictEqual(audit.leakedThreads, [], `${label}: leakedThreads`);
  assert.deepStrictEqual(audit.cleanupFailures, [], `${label}: cleanupFailures`);
  assert.strictEqual(audit.cachesCleared, true, `${label}: cachesCleared`);
  assert.strictEqual(audit.assertjCleaned, undefined, `${label}: S3 audit must not carry S1 assertjCleaned`);
}

function assertResolverDiscrimination() {
  assert.strictEqual(resolveCapabilityProfile({ capabilityProfile: 's3' }), 's3');
  assert.strictEqual(resolveCapabilityProfile({ capabilityProfile: 's1' }), 's1');
  assert.strictEqual(resolveCapabilityProfile({ capabilityProfile: 'bogus' }), 'bogus');
  assert.strictEqual(
    resolveCapabilityProfile({ manifest: { capabilityTier: 'real_classpath_spike', archetype: 'junit_platform_suites' } }),
    's1'
  );
  assert.strictEqual(
    resolveCapabilityProfile({ manifest: { capabilityTier: 'real_classpath_spike', archetype: 'boundary_slices' } }),
    's3'
  );
  for (const id of S3_EXPLICIT_PROFILE_IDS) {
    assert.strictEqual(
      resolveCapabilityProfile({ manifest: { id, capabilityTier: 'real_classpath_spike' } }),
      's3',
      `explicit S3 id ${id}`
    );
  }
  assert.strictEqual(
    resolveCapabilityProfile({
      challengeId: 'kata_test_spring_webmvc_problem_detail',
      manifest: { capabilityTier: 'real_classpath_spike' }
    }),
    's3'
  );
  assert.strictEqual(
    resolveCapabilityProfile({ manifest: { capabilityTier: 'real_classpath_spike', archetype: 'unknown' } }),
    UNMAPPED_REAL_CLASSPATH_PROFILE
  );
  assert.strictEqual(
    resolveCapabilityProfile({ manifest: { capabilityTier: 'real_classpath_spike' } }),
    UNMAPPED_REAL_CLASSPATH_PROFILE
  );
  assert.strictEqual(resolveCapabilityProfile({ manifest: { capabilityTier: 'legacy_java', archetype: 'boundary_slices' } }), undefined);
  assert.strictEqual(resolveCapabilityProfile({ manifest: { capabilityTier: 'stub_baseline' } }), undefined);
  assert.strictEqual(resolveCapabilityProfile({ manifest: null }), undefined);
  assert.strictEqual(resolveCapabilityProfile({}), undefined);
}

module.exports = {
  BACKEND_DIR,
  s3Files,
  s1ProbeFiles,
  s3MutationFiles,
  s3Mutants,
  getFreePort,
  withDaemon,
  assertCleanS3Audit,
  assertResolverDiscrimination
};
