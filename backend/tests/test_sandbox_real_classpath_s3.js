/**
 * Spec 79 T52 real-wire S3 acceptance tests:
 * 1. S3 single variant runs standalone Spring WebMvc 7.1.1 + Jackson 2.22.1 + Hibernate
 *    Validator ParameterMessageInterpolator + offline networknt Draft 2020-12 schema from
 *    classpath IRI in the real daemon; same sources fail on legacy stub classpath.
 * 2. S1/S3 loader isolation and S1 legacy behavior (runtimeProfile/cleanupAudit unchanged).
 * 3. Forbidden child bytecode (java/net, ApplicationContext) fails closed with S3_CONTROL_VIOLATION.
 * 4. S3 mutation attribution (baseline, explicit, crash, timeout, stillborn) + cleanup audit.
 * 5. Fail-closed missing/corrupt S3 lock/jar/bridge and unknown/unmapped profiles.
 * 6. Manifest-driven resolver discrimination (s1 vs s3 vs U1/U2 vs legacy vs unmapped).
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { JvmExecutionService } = require('../dist/services/sandbox/JvmExecutionService');
const { JvmMutationEngine } = require('../dist/services/sandbox/JvmMutationEngine');
const { JvmDaemonClient } = require('../dist/services/sandbox/JvmDaemonClient');
const { resolveRealClasspathPaths, resolveRealClasspathEnv } = require('../dist/services/sandbox/SandboxRealClasspathRuntime');
const {
  resolveCapabilityProfile,
  UNMAPPED_REAL_CLASSPATH_PROFILE
} = require('../dist/services/sandbox/CapabilityProfileResolver');
const {
  BACKEND_DIR,
  s3Files,
  s1ProbeFiles,
  s3MutationFiles,
  s3Mutants,
  getFreePort,
  withDaemon,
  assertCleanS3Audit,
  assertResolverDiscrimination
} = require('./helpers/s3_realclasspath_harness');

async function testSingleVariantIsolationAndForbidden() {
  const port = await getFreePort();
  await withDaemon(port, {}, async () => {
    const s3 = await JvmExecutionService.execute({
      files: s3Files(),
      skipPreScan: true,
      capabilityProfile: 's3',
      timeoutMs: 30000
    });
    assert.strictEqual(s3.runtimeProfile, 's3', `runtimeProfile=${s3.runtimeProfile}`);
    assert.strictEqual(s3.isCompilable, true, `S3 compile failed: ${JSON.stringify(s3.syntaxErrors)}`);
    assert.strictEqual(s3.success, true, `S3 failed: ${s3.error}`);
    assert.strictEqual(s3.failedCount, 0, `S3 failed tests: ${JSON.stringify(s3.testResults.filter((t) => t.status !== 'PASSED'))}`);
    assert.strictEqual(s3.passedCount, 8, `expected 8 passed tests, got ${s3.passedCount}`);
    assert.strictEqual(s3.executedTestCount, 8);
    assertCleanS3Audit(s3.cleanupAudit, 'single');
    const names = s3.testResults.map((r) => r.testName);
    for (const expected of [
      'standaloneMockMvcValidatesAndPreservesBigDecimalScale',
      'parameterMessageInterpolatorKeepsElTemplateLiteral',
      'singleJacksonGenerationAndPolymorphism',
      'offlineNetworkntSchemaFromClasspathIri',
      'loaderIsolationFromStubsAndS1OnlyClasses',
      'vipGetsTenPercentDiscount',
      'nonVipPaysExactSubtotal',
      'nullSubtotalIsZero'
    ]) {
      assert.ok(names.some((n) => n.includes(expected)), `missing test result ${expected}; got ${names.join(' | ')}`);
    }

    // Manifest-driven daemon discrimination: boundary_slices + real_classpath_spike -> s3.
    const manifestRouted = await JvmDaemonClient.runCompiler(JSON.stringify({
      files: s3Files(),
      capabilityTier: 'real_classpath_spike',
      archetype: 'boundary_slices'
    }), 30000);
    assert.strictEqual(manifestRouted.error, undefined, `manifest-routed error: ${manifestRouted.error}`);
    const manifestParsed = JSON.parse(manifestRouted.output);
    assert.strictEqual(manifestParsed.runtimeProfile, 's3');
    assert.strictEqual(manifestParsed.passedCount, 8);

    // Stub-baseline negative control: same sources without any profile fail compile on stubs.
    const legacySame = await JvmExecutionService.execute({
      files: s3Files(),
      skipPreScan: true,
      timeoutMs: 15000
    });
    assert.strictEqual(legacySame.isCompilable, false, 'S3 sources must not compile on legacy stub classpath');
    assert.ok(Array.isArray(legacySame.syntaxErrors) && legacySame.syntaxErrors.length > 0, 'expected syntax errors');
    assert.strictEqual(legacySame.runtimeProfile, undefined);
    assert.strictEqual(legacySame.cleanupAudit, undefined);

    // Unknown explicit profile fails closed before compile/tests.
    const unknown = await JvmExecutionService.execute({
      files: s3Files(),
      skipPreScan: true,
      capabilityProfile: 's2b',
      timeoutMs: 15000
    });
    assert.strictEqual(unknown.errorCode, 'REAL_CLASSPATH_PROFILE_UNKNOWN');
    assert.strictEqual(unknown.isCompilable, false);
    assert.strictEqual(unknown.passedCount, 0);
    assert.strictEqual(unknown.testResults.length, 0);
    assert.strictEqual(unknown.runtimeProfile, 's1');

    // Unmapped real_classpath_spike manifest (resolver sentinel) fails closed, never stub fallback.
    const unmappedProfile = resolveCapabilityProfile({
      manifest: { capabilityTier: 'real_classpath_spike', archetype: 'some_unmapped_archetype' }
    });
    assert.strictEqual(unmappedProfile, UNMAPPED_REAL_CLASSPATH_PROFILE);
    const unmapped = await JvmExecutionService.execute({
      files: s3Files(),
      skipPreScan: true,
      capabilityProfile: unmappedProfile,
      timeoutMs: 15000
    });
    assert.strictEqual(unmapped.errorCode, 'REAL_CLASSPATH_PROFILE_UNKNOWN');
    assert.strictEqual(unmapped.isCompilable, false);
    assert.strictEqual(unmapped.testResults.length, 0);

    // Forbidden child bytecode tokens: java.net and Spring ApplicationContext fail closed.
    const forbiddenNet = await JvmExecutionService.execute({
      files: [{
        path: 'src/test/java/com/acme/s3/ForbiddenSocketTest.java',
        content: 'package com.acme.s3; import java.net.Socket; import org.junit.jupiter.api.Test; public class ForbiddenSocketTest { @Test void touchesNetwork() { if (Socket.class == null) throw new AssertionError(); } }'
      }],
      skipPreScan: true,
      capabilityProfile: 's3',
      timeoutMs: 15000
    });
    assert.strictEqual(forbiddenNet.runtimeProfile, 's3');
    assert.strictEqual(forbiddenNet.isCompilable, false);
    assert.strictEqual(forbiddenNet.errorCode, 'S3_CONTROL_VIOLATION');
    assert.ok(/forbidden token/i.test(String(forbiddenNet.error)), `error=${forbiddenNet.error}`);
    assert.strictEqual(forbiddenNet.passedCount, 0);

    const forbiddenContext = await JvmExecutionService.execute({
      files: [{
        path: 'src/test/java/com/acme/s3/ForbiddenContextTest.java',
        content: 'package com.acme.s3; import org.springframework.context.ApplicationContext; import org.junit.jupiter.api.Test; public class ForbiddenContextTest { @Test void touchesContext() { if (ApplicationContext.class == null) throw new AssertionError(); } }'
      }],
      skipPreScan: true,
      capabilityProfile: 's3',
      timeoutMs: 15000
    });
    assert.strictEqual(forbiddenContext.isCompilable, false);
    assert.strictEqual(forbiddenContext.errorCode, 'S3_CONTROL_VIOLATION');

    // S1 isolation probe + legacy backward compatibility on the same daemon.
    const s1Probe = await JvmExecutionService.execute({
      files: s1ProbeFiles(),
      skipPreScan: true,
      capabilityProfile: 's1',
      timeoutMs: 30000
    });
    assert.strictEqual(s1Probe.runtimeProfile, 's1');
    assert.strictEqual(s1Probe.isCompilable, true, `S1 probe compile failed: ${JSON.stringify(s1Probe.syntaxErrors)}`);
    assert.strictEqual(s1Probe.passedCount, 1, `S1 probe failed: ${JSON.stringify(s1Probe.testResults)}`);
    assert.strictEqual(s1Probe.cleanupAudit.cachesCleared, undefined, 'S1 audit must stay byte-identical (assertjCleaned only)');
    assert.strictEqual(s1Probe.cleanupAudit.assertjCleaned, true);
    assert.strictEqual(s1Probe.cleanupAudit.classloaderReleased, true);

    const s1BackwardCompat = await JvmDaemonClient.runCompiler(JSON.stringify({
      files: s1ProbeFiles(),
      capabilityTier: 'real_classpath_spike'
    }), 30000);
    assert.strictEqual(s1BackwardCompat.error, undefined, `S1 compat error: ${s1BackwardCompat.error}`);
    const s1Parsed = JSON.parse(s1BackwardCompat.output);
    assert.strictEqual(s1Parsed.runtimeProfile, 's1');
    assert.strictEqual(s1Parsed.passedCount, 1);
    assert.strictEqual(s1Parsed.cleanupAudit.assertjCleaned, true);

    // Separate profile directories/loaders in the shared registry.
    const s1Paths = resolveRealClasspathPaths('s1', { backendDir: BACKEND_DIR });
    const s3Paths = resolveRealClasspathPaths('s3', { backendDir: BACKEND_DIR });
    assert.notStrictEqual(s1Paths.libsDir, s3Paths.libsDir);
    assert.notStrictEqual(s1Paths.bridgeDir, s3Paths.bridgeDir);
    const env = resolveRealClasspathEnv(BACKEND_DIR, {});
    assert.ok(env.SANDBOX_S1_LIBS_DIR && env.SANDBOX_S3_LIBS_DIR);
    assert.ok(env.SANDBOX_S1_BRIDGE_DIR && env.SANDBOX_S3_BRIDGE_DIR);
  });
}

async function testS3MutationAttribution() {
  const port = await getFreePort();
  await withDaemon(port, {}, async () => {
    const result = await JvmMutationEngine.execute({
      files: s3MutationFiles(),
      mutants: s3Mutants(),
      gradingContract: 'legacy_percentage',
      skipPreScan: true,
      capabilityProfile: 's3',
      timeoutMs: 90000
    });
    assert.strictEqual(result.error, undefined, `mutation error: ${result.error}`);
    assert.strictEqual(result.runtimeProfile, 's3');
    assertCleanS3Audit(result.cleanupAudit, 'mutation');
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
    assert.strictEqual(byId.m_vip.killAttribution, 'EXPLICIT');
    assert.strictEqual(byId.m_nonvip.killAttribution, 'EXPLICIT');
    assert.strictEqual(byId.m_null.killAttribution, 'CRASH');
    assert.strictEqual(byId.m_null.killWeight, 0.5);
    assert.strictEqual(byId.m_slow.status, 'SURVIVED');
    assert.strictEqual(byId.m_slow.timedOut, true);
    assert.strictEqual(byId.m_slow.killWeight, 0);
    assert.strictEqual(byId.m_broken.status, 'STILLBORN');
    assert.strictEqual(byId.m_broken.stillbornReason, 'COMPILATION_ERROR');
  });
}

async function testMissingAndCorruptS3ArtifactsFailClosed() {
  const s3Paths = resolveRealClasspathPaths('s3', { backendDir: BACKEND_DIR });
  const emptyLibs = fs.mkdtempSync(path.join(os.tmpdir(), 's3-empty-libs-'));
  const corruptLibs = fs.mkdtempSync(path.join(os.tmpdir(), 's3-corrupt-libs-'));
  const badLockLibs = fs.mkdtempSync(path.join(os.tmpdir(), 's3-bad-lock-'));
  const emptyBridge = fs.mkdtempSync(path.join(os.tmpdir(), 's3-empty-bridge-'));
  try {
    const portMissing = await getFreePort();
    await withDaemon(portMissing, { SANDBOX_S3_LIBS_DIR: emptyLibs }, async () => {
      const missing = await JvmExecutionService.execute({
        files: s3Files(),
        skipPreScan: true,
        capabilityProfile: 's3',
        timeoutMs: 15000
      });
      assert.strictEqual(missing.errorCode, 'REAL_CLASSPATH_LIBS_UNAVAILABLE');
      assert.ok(String(missing.error).includes('REAL_CLASSPATH_LIBS_UNAVAILABLE'), `error=${missing.error}`);
      assert.strictEqual(missing.isCompilable, false);
      assert.strictEqual(missing.runtimeProfile, 's3');
      assert.strictEqual(missing.testResults.length, 0);
      assert.strictEqual(missing.cleanupAudit, undefined);

      // Non-S3 request remains unaffected.
      const s1StillWorks = await JvmExecutionService.execute({
        files: s1ProbeFiles(),
        skipPreScan: true,
        capabilityProfile: 's1',
        timeoutMs: 30000
      });
      assert.strictEqual(s1StillWorks.runtimeProfile, 's1');
      assert.strictEqual(s1StillWorks.passedCount, 1, `S1 must work without S3 libs: ${s1StillWorks.error}`);
    });

    // Corrupt lock (SHA mismatch).
    fs.writeFileSync(path.join(badLockLibs, 's3-jars.lock.json'), '{}\n', 'utf8');
    const portBadLock = await getFreePort();
    await withDaemon(portBadLock, { SANDBOX_S3_LIBS_DIR: badLockLibs }, async () => {
      const badLock = await JvmExecutionService.execute({
        files: s3Files(),
        skipPreScan: true,
        capabilityProfile: 's3',
        timeoutMs: 15000
      });
      assert.strictEqual(badLock.errorCode, 'REAL_CLASSPATH_LIBS_UNAVAILABLE');
      assert.ok(/manifest lock SHA mismatch/i.test(String(badLock.error)), `error=${badLock.error}`);
      assert.strictEqual(badLock.isCompilable, false);
      assert.strictEqual(badLock.testResults.length, 0);
    });

    // Missing S3 bridge while libs are intact.
    const portNoBridge = await getFreePort();
    await withDaemon(portNoBridge, { SANDBOX_S3_BRIDGE_DIR: emptyBridge }, async () => {
      const noBridge = await JvmExecutionService.execute({
        files: s3Files(),
        skipPreScan: true,
        capabilityProfile: 's3',
        timeoutMs: 15000
      });
      assert.strictEqual(noBridge.errorCode, 'REAL_CLASSPATH_LIBS_UNAVAILABLE');
      assert.ok(/Missing S3 bridge class/i.test(String(noBridge.error)), `error=${noBridge.error}`);
      assert.strictEqual(noBridge.isCompilable, false);
    });

    // Corrupt pinned jar (SHA-256 mismatch).
    for (const entry of fs.readdirSync(s3Paths.libsDir)) {
      fs.copyFileSync(path.join(s3Paths.libsDir, entry), path.join(corruptLibs, entry));
    }
    const victim = path.join(corruptLibs, 'jackson-databind-2.22.1.jar');
    assert.ok(fs.existsSync(victim), 'precondition: pinned jackson-databind jar in S3 libs dir');
    const bytes = fs.readFileSync(victim);
    bytes[0] ^= 0xff;
    fs.writeFileSync(victim, bytes);
    const portCorrupt = await getFreePort();
    await withDaemon(portCorrupt, { SANDBOX_S3_LIBS_DIR: corruptLibs }, async () => {
      const corrupt = await JvmExecutionService.execute({
        files: s3Files(),
        skipPreScan: true,
        capabilityProfile: 's3',
        timeoutMs: 15000
      });
      assert.strictEqual(corrupt.errorCode, 'REAL_CLASSPATH_LIBS_UNAVAILABLE');
      assert.ok(/SHA-256 mismatch/i.test(String(corrupt.error)), `expected SHA mismatch error, got: ${corrupt.error}`);
      assert.strictEqual(corrupt.isCompilable, false);
      assert.strictEqual(corrupt.testResults.length, 0);
    });
  } finally {
    for (const dir of [emptyLibs, corruptLibs, badLockLibs, emptyBridge]) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
}

async function main() {
  console.log('=== Spec 79 T52 S3 Real-Classpath Capability Profile ===');
  const paths = resolveRealClasspathPaths('s3', { backendDir: BACKEND_DIR });
  assert.ok(fs.existsSync(paths.lockPath), `precondition: missing S3 lock ${paths.lockPath} (run npm run build:s3-runtime)`);
  assert.ok(fs.existsSync(paths.bridgeClassPath), `precondition: missing S3 bridge ${paths.bridgeClassPath} (run npm run build:s3-runtime)`);
  assert.ok(fs.existsSync(path.join(BACKEND_DIR, 'bin', 'sandbox-build.json')), 'precondition: run npm run build:sandbox');

  assertResolverDiscrimination();
  console.log('  + resolver discrimination (s1 / s3 / U1-U2 ids / legacy undefined / unmapped sentinel)');
  await testSingleVariantIsolationAndForbidden();
  console.log('  + S3 single variant success, clean audit, manifest routing, stub negative control, S1 isolation, forbidden bytecode');
  await testS3MutationAttribution();
  console.log('  + S3 mutation attribution (baseline/explicit/crash/timeout/stillborn) with runtimeProfile + cleanupAudit echo');
  await testMissingAndCorruptS3ArtifactsFailClosed();
  console.log('  + missing/corrupt S3 lock/jar/bridge fail closed with REAL_CLASSPATH_LIBS_UNAVAILABLE while S1 unaffected');
  console.log('OK T52 S3 real-classpath capability profile tests PASSED');
}

main().catch((err) => {
  console.error('FAIL T52 S3 suite failed:', err);
  process.exit(1);
});
