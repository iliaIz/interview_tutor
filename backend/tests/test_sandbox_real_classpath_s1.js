/**
 * Spec 79 T47 real-wire S1 acceptance tests:
 * 1. S1 single variant runs real JUnit 6 + AssertJ closure through the resident daemon
 *    with cleanup audit and no stub-class visibility; same sources on the legacy stub path fail compile.
 * 2. Fail-closed profile handling: unknown profile, missing libs, corrupt pinned jar.
 * 3. S1 mutation attribution: explicit/crash/timeout/stillborn + cleanup audit echo.
 * 4. Legacy stub path stays unchanged (no runtimeProfile/cleanupAudit telemetry).
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');

const { JvmExecutionService } = require('../dist/services/sandbox/JvmExecutionService');
const { JvmMutationEngine } = require('../dist/services/sandbox/JvmMutationEngine');
const { JvmDaemonClient } = require('../dist/services/sandbox/JvmDaemonClient');
const lifecycle = require('../dist/services/sandbox/SandboxDaemonLifecycle');
const { resolveS1Paths } = require('../dist/services/sandbox/SandboxS1Runtime');

const BACKEND_DIR = path.resolve(__dirname, '..');
const FIXTURE_DIR = path.join(__dirname, 'fixtures', 's1', 'realclasspath');
const HOST = '127.0.0.1';

function fixture(name) {
  return fs.readFileSync(path.join(FIXTURE_DIR, name), 'utf8');
}

function s1Files() {
  return [
    { path: 'src/main/java/com/assessment/pricing/OrderPricing.java', content: fixture('OrderPricing.java') },
    { path: 'src/test/java/com/assessment/pricing/OrderPricingFeatureTest.java', content: fixture('OrderPricingFeatureTest.java') },
    { path: 'src/test/java/com/assessment/pricing/OrderPricingParameterizedTest.java', content: fixture('OrderPricingParameterizedTest.java') }
  ];
}

function s1Mutants() {
  const source = fixture('OrderPricing.java');
  const vip = source.replace('new BigDecimal("0.90")', 'new BigDecimal("0.80")');
  const nonVip = source.replace('return base;', 'return base.add(BigDecimal.ONE);');
  const nullGuard = source.replace('BigDecimal base = subtotal == null ? BigDecimal.ZERO : subtotal;', 'BigDecimal base = subtotal;');
  const slow = source.replace(
    'public BigDecimal total(BigDecimal subtotal, boolean vip) {',
    'public BigDecimal total(BigDecimal subtotal, boolean vip) {\n        long end = System.nanoTime() + 2_800_000_000L;\n        while (System.nanoTime() < end) { }'
  );
  for (const [label, mutated] of [['vip', vip], ['nonVip', nonVip], ['nullGuard', nullGuard], ['slow', slow]]) {
    assert.notStrictEqual(mutated, source, `mutant ${label} must change source`);
  }
  const file = 'src/main/java/com/assessment/pricing/OrderPricing.java';
  return [
    { id: 'm_vip', name: 'VipRateMutant', file, line: 9, mutatedContent: vip },
    { id: 'm_nonvip', name: 'NonVipMutant', file, line: 11, mutatedContent: nonVip },
    { id: 'm_null', name: 'NullGuardMutant', file, line: 6, mutatedContent: nullGuard },
    { id: 'm_slow', name: 'SlowMutant', file, line: 5, mutatedContent: slow },
    { id: 'm_broken', name: 'BrokenSyntaxMutant', file, line: 1, mutatedContent: 'package com.assessment.pricing; public class OrderPricing { broken' }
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

function assertCleanAudit(audit, label) {
  assert.ok(audit && typeof audit === 'object', `${label}: cleanupAudit must be present`);
  assert.strictEqual(audit.classloaderReleased, true, `${label}: classloaderReleased`);
  assert.strictEqual(audit.tcclRestored, true, `${label}: tcclRestored`);
  assert.deepStrictEqual(audit.leakedThreads, [], `${label}: leakedThreads`);
  assert.deepStrictEqual(audit.cleanupFailures, [], `${label}: cleanupFailures`);
  assert.strictEqual(audit.assertjCleaned, true, `${label}: assertjCleaned`);
}

async function testSingleVariantAndLegacyIsolation() {
  const port = await getFreePort();
  await withDaemon(port, {}, async () => {
    const s1 = await JvmExecutionService.execute({
      files: s1Files(),
      skipPreScan: true,
      capabilityProfile: 's1',
      timeoutMs: 30000
    });
    assert.strictEqual(s1.runtimeProfile, 's1', `runtimeProfile=${s1.runtimeProfile}`);
    assert.strictEqual(s1.isCompilable, true, `S1 compile failed: ${JSON.stringify(s1.syntaxErrors)}`);
    assert.strictEqual(s1.success, true, `S1 failed: ${s1.error}`);
    assert.strictEqual(s1.failedCount, 0, `S1 failed tests: ${JSON.stringify(s1.testResults.filter((t) => t.status !== 'PASSED'))}`);
    assert.strictEqual(s1.error, undefined);
    assert.strictEqual(s1.executedTestCount, s1.passedCount, 'executedTestCount must equal passedCount');
    assert.strictEqual(s1.passedCount, 16, `expected 16 passed tests, got ${s1.passedCount}`);
    assertCleanAudit(s1.cleanupAudit, 'single');

    const names = s1.testResults.map((r) => r.testName);
    for (const expected of [
      'customAssertAndOrderedExtensionsRun',
      'softAssertionsAggregateVipDiscount',
      'nonVipPaysExactSubtotal',
      'nullSubtotalIsZero',
      'stubClassesAreNotVisibleFromS1Subtree',
      'nestedRejectsNonPositiveQuantity',
      'storeResourcesClosedAfterFeatureClass'
    ]) {
      assert.ok(names.some((n) => n.includes(expected)), `missing test result ${expected}; got ${names.join(' | ')}`);
    }
    // 3 aggregated + 2 typed-converter + 2 field-source + 2 nested-csv invocations.
    const parameterizedRows = names.filter((n) => /^\[\d+\]/.test(n));
    assert.strictEqual(parameterizedRows.length, 9, `expected 9 parameterized invocations, got ${parameterizedRows.join(' | ')}`);

    // Same sources without a profile stay on the legacy stub path and fail compile against stub-only APIs.
    const legacySame = await JvmExecutionService.execute({
      files: s1Files(),
      skipPreScan: true,
      timeoutMs: 15000
    });
    assert.strictEqual(legacySame.isCompilable, false, 'S1 sources must not compile on legacy stub classpath');
    assert.ok(Array.isArray(legacySame.syntaxErrors) && legacySame.syntaxErrors.length > 0, 'expected syntax errors');
    assert.strictEqual(legacySame.runtimeProfile, undefined);
    assert.strictEqual(legacySame.cleanupAudit, undefined);

    // Unknown profile fails closed before any compilation/tests.
    const unknown = await JvmExecutionService.execute({
      files: s1Files(),
      skipPreScan: true,
      capabilityProfile: 's2b',
      timeoutMs: 15000
    });
    assert.strictEqual(unknown.errorCode, 'REAL_CLASSPATH_PROFILE_UNKNOWN');
    assert.ok(String(unknown.error).includes('REAL_CLASSPATH_PROFILE_UNKNOWN'), `error=${unknown.error}`);
    assert.strictEqual(unknown.isCompilable, false);
    assert.strictEqual(unknown.passedCount, 0);
    assert.strictEqual(unknown.testResults.length, 0);
    assert.strictEqual(unknown.runtimeProfile, 's1');

    // Legacy stub regression on the same daemon has no S1 telemetry.
    const warm = await JvmExecutionService.execute({
      files: [{
        path: 'src/test/java/com/acme/WarmTest.java',
        content: 'package com.acme; public class WarmTest { public void testOk() { if (2 + 2 != 4) throw new AssertionError("math"); } }'
      }],
      skipPreScan: true,
      timeoutMs: 15000
    });
    assert.strictEqual(warm.isCompilable, true, `legacy warmup failed: ${warm.error}`);
    assert.strictEqual(warm.failedCount, 0);
    assert.ok(warm.passedCount >= 1);
    assert.strictEqual(warm.runtimeProfile, undefined);
    assert.strictEqual(warm.cleanupAudit, undefined);
  });
}

async function testMissingAndCorruptLibsFailClosed() {
  const paths = resolveS1Paths({ backendDir: BACKEND_DIR });
  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 's1-empty-libs-'));
  const corruptDir = fs.mkdtempSync(path.join(os.tmpdir(), 's1-corrupt-libs-'));
  try {
    const portMissing = await getFreePort();
    await withDaemon(portMissing, { SANDBOX_S1_LIBS_DIR: emptyDir }, async () => {
      const missing = await JvmExecutionService.execute({
        files: s1Files(),
        skipPreScan: true,
        capabilityProfile: 's1',
        timeoutMs: 15000
      });
      assert.strictEqual(missing.errorCode, 'REAL_CLASSPATH_LIBS_UNAVAILABLE');
      assert.ok(String(missing.error).includes('REAL_CLASSPATH_LIBS_UNAVAILABLE'), `error=${missing.error}`);
      assert.strictEqual(missing.isCompilable, false);
      assert.strictEqual(missing.runtimeProfile, 's1');
      assert.strictEqual(missing.cleanupAudit, undefined);
      assert.strictEqual(missing.testResults.length, 0);

      const legacy = await JvmExecutionService.execute({
        files: [{ path: 'src/main/java/Warm.java', content: 'public class Warm {}' }],
        skipPreScan: true,
        timeoutMs: 15000
      });
      assert.strictEqual(legacy.isCompilable, true, `legacy must keep working without S1 libs: ${legacy.error}`);
      assert.strictEqual(legacy.runtimeProfile, undefined);
    });

    for (const entry of fs.readdirSync(paths.libsDir)) {
      fs.copyFileSync(path.join(paths.libsDir, entry), path.join(corruptDir, entry));
    }
    const victim = path.join(corruptDir, 'junit-jupiter-6.1.3.jar');
    assert.ok(fs.existsSync(victim), 'precondition: pinned junit-jupiter jar in libs dir');
    const bytes = fs.readFileSync(victim);
    bytes[0] ^= 0xff;
    fs.writeFileSync(victim, bytes);

    const portCorrupt = await getFreePort();
    await withDaemon(portCorrupt, { SANDBOX_S1_LIBS_DIR: corruptDir }, async () => {
      const corrupt = await JvmExecutionService.execute({
        files: s1Files(),
        skipPreScan: true,
        capabilityProfile: 's1',
        timeoutMs: 15000
      });
      assert.strictEqual(corrupt.errorCode, 'REAL_CLASSPATH_LIBS_UNAVAILABLE');
      assert.ok(/SHA-256 mismatch/i.test(String(corrupt.error)), `expected SHA mismatch error, got: ${corrupt.error}`);
      assert.strictEqual(corrupt.isCompilable, false);
      assert.strictEqual(corrupt.testResults.length, 0);
    });
  } finally {
    fs.rmSync(emptyDir, { recursive: true, force: true });
    fs.rmSync(corruptDir, { recursive: true, force: true });
  }
}

async function testS1MutationAttribution() {
  const port = await getFreePort();
  await withDaemon(port, {}, async () => {
    const result = await JvmMutationEngine.execute({
      files: s1Files(),
      mutants: s1Mutants(),
      gradingContract: 'legacy_percentage',
      skipPreScan: true,
      capabilityProfile: 's1',
      timeoutMs: 90000
    });
    assert.strictEqual(result.error, undefined, `mutation error: ${result.error}`);
    assert.strictEqual(result.runtimeProfile, 's1');
    assertCleanAudit(result.cleanupAudit, 'mutation');
    assert.strictEqual(result.baselinePassed, true);
    assert.strictEqual(result.totalMutants, 5);
    assert.strictEqual(result.validMutants, 4);
    assert.strictEqual(result.killedCount, 3);
    assert.strictEqual(result.survivedCount, 1);
    assert.strictEqual(result.stillbornCount, 1);
    assert.strictEqual(result.explicitKills, 2);
    assert.strictEqual(result.crashKills, 1);
    assert.strictEqual(result.timedOutCount, 1);
    assert.strictEqual(result.mutationScore, 75);

    const byId = Object.fromEntries(result.mutantResults.map((m) => [m.id, m]));
    assert.strictEqual(byId.m_vip.status, 'KILLED');
    assert.strictEqual(byId.m_vip.killAttribution, 'EXPLICIT');
    assert.strictEqual(byId.m_nonvip.status, 'KILLED');
    assert.strictEqual(byId.m_nonvip.killAttribution, 'EXPLICIT');
    assert.strictEqual(byId.m_null.status, 'KILLED');
    assert.strictEqual(byId.m_null.killAttribution, 'CRASH');
    assert.strictEqual(byId.m_null.killWeight, 0.5);
    assert.strictEqual(byId.m_slow.status, 'SURVIVED');
    assert.strictEqual(byId.m_slow.timedOut, true);
    assert.strictEqual(byId.m_slow.killWeight, 0);
    assert.strictEqual(byId.m_broken.status, 'STILLBORN');
    assert.strictEqual(byId.m_broken.stillbornReason, 'COMPILATION_ERROR');
    assert.ok(String(byId.m_broken.failureReason).includes('Stillborn Mutant'), `reason=${byId.m_broken.failureReason}`);
    assert.ok(byId.m_slow.file.endsWith('src/main/java/com/assessment/pricing/OrderPricing.java'));
  });
}

async function main() {
  console.log('=== Spec 79 T47 S1 Real-Classpath Capability Profile ===');
  const paths = resolveS1Paths({ backendDir: BACKEND_DIR });
  assert.ok(fs.existsSync(paths.lockPath), `precondition: missing S1 lock ${paths.lockPath} (run npm run build:s1-runtime)`);
  assert.ok(fs.existsSync(paths.bridgeClassPath), `precondition: missing S1 bridge ${paths.bridgeClassPath} (run npm run build:s1-runtime)`);
  assert.ok(fs.existsSync(path.join(BACKEND_DIR, 'bin', 'sandbox-build.json')), 'precondition: run npm run build:sandbox');

  await testSingleVariantAndLegacyIsolation();
  console.log('  ✓ S1 single variant success, cleanup audit, stub negative control, unknown profile fail-closed, legacy regression');
  await testMissingAndCorruptLibsFailClosed();
  console.log('  ✓ missing/corrupt S1 libs fail closed with REAL_CLASSPATH_LIBS_UNAVAILABLE while legacy daemon path works');
  await testS1MutationAttribution();
  console.log('  ✓ S1 mutation attribution (explicit/crash/timeout/stillborn) with runtimeProfile + cleanupAudit echo');
  console.log('🎉 T47 S1 real-classpath capability profile tests PASSED');
}

main().catch((err) => {
  console.error('❌ T47 S1 suite failed:', err);
  process.exit(1);
});
