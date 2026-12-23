/**
 * Spec 80 T44 real-wire tests: clean atomic build + manifest freshness,
 * daemon build identity/PID ownership, stale owned replacement, stopLocalDaemon,
 * dynamic port isolation, unknown-listener fail-closed, and client rebuild gate.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');

const buildManifest = require('../dist/services/sandbox/SandboxBuildManifest');
const lifecycle = require('../dist/services/sandbox/SandboxDaemonLifecycle');
const { JvmDaemonClient } = require('../dist/services/sandbox/JvmDaemonClient');

const BACKEND_DIR = path.resolve(__dirname, '..');
const BIN_DIR = path.join(BACKEND_DIR, 'bin');
const HOST = '127.0.0.1';

function miniCompilerSource(marker) {
  return `package com.assessment.sandbox;\npublic class CompilerService {\n    public static String marker() { return "${marker}"; }\n}\n`;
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function testCleanAtomicBuildAndFreshness() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-build-test-'));
  try {
    const runnerDir = path.join(tmp, 'src/services/sandbox/runner');
    fs.mkdirSync(runnerDir, { recursive: true });
    const sourcePath = path.join(runnerDir, 'CompilerService.java');
    fs.writeFileSync(sourcePath, miniCompilerSource('v1'), 'utf8');
    const binDir = path.join(tmp, 'bin');
    const opts = { backendDir: tmp, quiet: true };

    const first = buildManifest.buildSandbox(opts);
    assert(/^[0-9a-f]{64}$/.test(first.buildId), 'buildId must be 64 lowercase hex');
    const manifestPath = path.join(binDir, 'sandbox-build.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.strictEqual(manifest.schemaVersion, 1);
    assert.strictEqual(manifest.algorithm, 'sha256-paths-contents-v1');
    assert.strictEqual(manifest.buildId, first.buildId);
    assert.strictEqual(manifest.sourceCount, 1);
    assert.ok(manifest.javacVersion.startsWith('javac '), `javacVersion=${manifest.javacVersion}`);
    assert.ok(!Number.isNaN(Date.parse(manifest.builtAt)), 'builtAt must be ISO-8601');
    assert.ok(fs.existsSync(path.join(binDir, 'com/assessment/sandbox/CompilerService.class')));
    assert.ok(!fs.existsSync(path.join(binDir, 'sources.txt')));
    assert.ok(!fs.readdirSync(tmp).some((n) => n.includes('staging') || n.includes('backup') || n.includes('sources')));

    const second = buildManifest.buildSandbox(opts);
    assert.strictEqual(second.buildId, first.buildId, 'identical sources must yield stable buildId');

    fs.writeFileSync(path.join(binDir, 'Orphan.class'), Buffer.from([0xca, 0xfe, 0xba, 0xbe]));
    fs.writeFileSync(sourcePath, miniCompilerSource('v2'), 'utf8');
    const third = buildManifest.buildSandbox(opts);
    assert.notStrictEqual(third.buildId, first.buildId, 'source edit must change buildId');
    assert.ok(!fs.existsSync(path.join(binDir, 'Orphan.class')), 'clean build must remove orphan .class');

    const fresh = buildManifest.checkBuildFreshness({ runnerDir, binDir });
    assert.strictEqual(fresh.fresh, true);
    fs.writeFileSync(sourcePath, miniCompilerSource('v3'), 'utf8');
    const stale = buildManifest.checkBuildFreshness({ runnerDir, binDir });
    assert.strictEqual(stale.fresh, false);
    assert.strictEqual(stale.reason, 'build-id-mismatch');

    const beforeManifest = fs.readFileSync(manifestPath, 'utf8');
    fs.writeFileSync(sourcePath, 'package com.assessment.sandbox; public class CompilerService { broken }', 'utf8');
    assert.throws(() => buildManifest.buildSandbox(opts), /javac failed|SANDBOX_BUILD/);
    assert.strictEqual(fs.readFileSync(manifestPath, 'utf8'), beforeManifest, 'failed build must preserve bin manifest');
    assert.ok(fs.existsSync(path.join(binDir, 'com/assessment/sandbox/CompilerService.class')));
    assert.ok(!fs.readdirSync(tmp).some((n) => n.includes('staging') || n.includes('backup') || n.includes('sources')));
    console.log('  ✓ clean atomic build, manifest determinism/freshness, orphan removal, failed-build preservation');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function testClientFreshnessGate() {
  const manifestPath = path.join(BIN_DIR, 'sandbox-build.json');
  assert.ok(fs.existsSync(manifestPath), 'precondition: build:sandbox must exist before tests');
  const originalBinPath = JvmDaemonClient.binPath;
  const originalFresh = JvmDaemonClient.verifiedFresh;

  JvmDaemonClient.verifiedFresh = false;
  fs.rmSync(manifestPath, { force: true });
  JvmDaemonClient.ensureCompiled();
  const rebuilt = buildManifest.readBuildManifest(BIN_DIR);
  assert.ok(rebuilt && rebuilt.schemaVersion === 1, 'missing manifest must trigger a clean rebuild');
  assert.ok(fs.existsSync(path.join(BIN_DIR, 'com/assessment/sandbox/CompilerService.class')));
  JvmDaemonClient.ensureCompiled(); // cached per process

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-build-fail-'));
  try {
    const blockerFile = path.join(tmp, 'blocker');
    fs.writeFileSync(blockerFile, 'not a directory', 'utf8');
    JvmDaemonClient.binPath = path.join(blockerFile, 'bin');
    JvmDaemonClient.verifiedFresh = false;
    assert.throws(
      () => JvmDaemonClient.ensureCompiled(),
      (err) => String(err.message).includes('SANDBOX_BUILD') || String(err.message).includes('Fresh bin build failed'),
      'failed rebuild must surface an explicit error'
    );
    assert.strictEqual(JvmDaemonClient.verifiedFresh, false, 'failed rebuild must not cache freshness');
  } finally {
    JvmDaemonClient.binPath = originalBinPath;
    JvmDaemonClient.verifiedFresh = originalFresh;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log('  ✓ JvmDaemonClient ensureCompiled rebuilds missing manifest and surfaces explicit failure');
}

async function spawnDaemonWithBuildId(port, buildId) {
  const pidFile = lifecycle.getDaemonPidFilePath(port);
  const child = spawn(
    'java',
    [
      '-Xms32m', '-Xmx256m', '-XX:+UseSerialGC',
      '-cp', BIN_DIR,
      'com.assessment.sandbox.ResidentSandboxDaemon',
      String(port), '--build-id', buildId, '--pid-file', pidFile
    ],
    { stdio: 'ignore', detached: true }
  );
  child.unref();
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const probe = await lifecycle.probeDaemon(HOST, port, 500);
    if (probe.kind === 'daemon') return probe.info;
    await sleep(100);
  }
  throw new Error(`manually spawned daemon did not become ready on port ${port}`);
}

async function testDaemonIdentityIsolationAndStop() {
  const portA = await getFreePort();
  const portB = await getFreePort();
  const prevPort = process.env.SANDBOX_DAEMON_PORT;
  const prevHost = process.env.SANDBOX_DAEMON_HOST;
  delete process.env.SANDBOX_DAEMON_HOST;
  try {
    process.env.SANDBOX_DAEMON_PORT = String(portA);
    assert.strictEqual(await JvmDaemonClient.ensureDaemonRunning(), true);
    const manifest = buildManifest.readBuildManifest(BIN_DIR);
    const infoA = JSON.parse(await JvmDaemonClient.sendToDaemon(JSON.stringify({ operation: 'daemonInfo' }), 2000));
    assert.strictEqual(infoA.ok, true);
    assert.strictEqual(infoA.port, portA);
    assert.strictEqual(infoA.buildId, manifest.buildId);
    assert.ok(Number.isInteger(infoA.pid) && infoA.pid > 0);
    const pidFileA = lifecycle.readDaemonPidFile(portA);
    assert.ok(pidFileA, 'daemon must write its owned PID file after binding');
    assert.strictEqual(pidFileA.pid, infoA.pid);
    assert.strictEqual(pidFileA.port, portA);
    assert.strictEqual(pidFileA.buildId, manifest.buildId);
    assert.ok(!Number.isNaN(Date.parse(pidFileA.startedAt)));

    const compiled = await JvmDaemonClient.runCompiler(JSON.stringify({
      files: [{ path: 'src/main/java/Warm.java', content: 'public class Warm { public static int v() { return 1; } }' }]
    }), 8000);
    assert.ok(!compiled.error, `compile via daemon failed: ${compiled.error}`);
    assert.strictEqual(JSON.parse(compiled.output).isCompilable, true);

    process.env.SANDBOX_DAEMON_PORT = String(portB);
    assert.strictEqual(await JvmDaemonClient.ensureDaemonRunning(), true);
    const infoB = JSON.parse(await JvmDaemonClient.sendToDaemon(JSON.stringify({ operation: 'daemonInfo' }), 2000));
    assert.strictEqual(infoB.port, portB);
    assert.strictEqual(infoB.buildId, manifest.buildId);
    assert.notStrictEqual(infoB.pid, infoA.pid, 'dynamic env port must resolve an isolated daemon');
    assert.notStrictEqual(portA, portB);

    assert.strictEqual(await JvmDaemonClient.stopLocalDaemon(portA), true);
    assert.ok(!fs.existsSync(lifecycle.getDaemonPidFilePath(portA)), 'stop must remove owned PID file');
    assert.strictEqual(lifecycle.isProcessAlive(infoA.pid), false);
    assert.strictEqual(await JvmDaemonClient.stopLocalDaemon(portA), false);
    const infoBAfter = JSON.parse(await JvmDaemonClient.sendToDaemon(JSON.stringify({ operation: 'daemonInfo' }), 2000));
    assert.strictEqual(infoBAfter.pid, infoB.pid, 'stopping port A must not affect port B');
    console.log('  ✓ daemonInfo buildId/pid/port, PID file lifecycle, dynamic port isolation, stopLocalDaemon');
  } finally {
    await JvmDaemonClient.stopLocalDaemon(portA);
    await JvmDaemonClient.stopLocalDaemon(portB);
    lifecycle.removeDaemonPidFile(portA);
    lifecycle.removeDaemonPidFile(portB);
    if (prevPort === undefined) delete process.env.SANDBOX_DAEMON_PORT;
    else process.env.SANDBOX_DAEMON_PORT = prevPort;
    if (prevHost === undefined) delete process.env.SANDBOX_DAEMON_HOST;
    else process.env.SANDBOX_DAEMON_HOST = prevHost;
  }
}

async function testStaleOwnedDaemonReplaced() {
  const port = await getFreePort();
  const prevPort = process.env.SANDBOX_DAEMON_PORT;
  delete process.env.SANDBOX_DAEMON_HOST;
  lifecycle.removeDaemonPidFile(port);
  const staleBuildId = '0'.repeat(64);
  try {
    process.env.SANDBOX_DAEMON_PORT = String(port);
    const oldInfo = await spawnDaemonWithBuildId(port, staleBuildId);
    assert.strictEqual(oldInfo.buildId, staleBuildId);
    assert.ok(fs.existsSync(lifecycle.getDaemonPidFilePath(port)));
    JvmDaemonClient.verifiedFresh = true;
    assert.strictEqual(await JvmDaemonClient.ensureDaemonRunning(), true);
    const newInfo = JSON.parse(await JvmDaemonClient.sendToDaemon(JSON.stringify({ operation: 'daemonInfo' }), 2000));
    const manifest = buildManifest.readBuildManifest(BIN_DIR);
    assert.strictEqual(newInfo.buildId, manifest.buildId, 'stale owned daemon must be replaced with current build');
    assert.notStrictEqual(newInfo.pid, oldInfo.pid);
    assert.strictEqual(lifecycle.isProcessAlive(oldInfo.pid), false, 'old owned daemon must be stopped');
    const pidData = lifecycle.readDaemonPidFile(port);
    assert.ok(pidData);
    assert.strictEqual(pidData.pid, newInfo.pid);
    assert.strictEqual(pidData.buildId, manifest.buildId);
    console.log('  ✓ owned stale/legacy daemon is stopped and replaced with current buildId');
  } finally {
    await JvmDaemonClient.stopLocalDaemon(port);
    lifecycle.removeDaemonPidFile(port);
    if (prevPort === undefined) delete process.env.SANDBOX_DAEMON_PORT;
    else process.env.SANDBOX_DAEMON_PORT = prevPort;
  }
}

async function testUnknownListenerFailsClosed() {
  const port = await getFreePort();
  const prevPort = process.env.SANDBOX_DAEMON_PORT;
  delete process.env.SANDBOX_DAEMON_HOST;
  lifecycle.removeDaemonPidFile(port);
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    socket.on('data', () => { /* foreign listener never answers daemonInfo */ });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, resolve);
  });
  try {
    process.env.SANDBOX_DAEMON_PORT = String(port);
    await assert.rejects(
      () => JvmDaemonClient.ensureDaemonRunning(),
      (err) => {
        const msg = String(err && err.message);
        return msg.includes('Unknown listener') && msg.includes(HOST) && msg.includes(String(port)) && msg.includes('Refusing');
      }
    );
    const result = await JvmDaemonClient.runCompiler(JSON.stringify({ files: [] }), 5000);
    assert.strictEqual(result.output, '');
    assert.ok(String(result.error).includes('Unknown listener'), `expected actionable fail-closed error, got: ${result.error}`);
    assert.strictEqual(server.listening, true, 'foreign listener must not be killed');
    assert.strictEqual(server.address().port, port);
    assert.ok(!fs.existsSync(lifecycle.getDaemonPidFilePath(port)), 'client must not create an owned PID file');
    console.log('  ✓ unknown listener fails closed with diagnostic and is never killed');
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(() => resolve()));
    lifecycle.removeDaemonPidFile(port);
    if (prevPort === undefined) delete process.env.SANDBOX_DAEMON_PORT;
    else process.env.SANDBOX_DAEMON_PORT = prevPort;
  }
}

async function main() {
  console.log('=== Spec 80 T44 Sandbox Build Freshness & Daemon Lifecycle ===');
  testCleanAtomicBuildAndFreshness();
  testClientFreshnessGate();
  await testDaemonIdentityIsolationAndStop();
  await testStaleOwnedDaemonReplaced();
  await testUnknownListenerFailsClosed();
  console.log('🎉 T44 sandbox build freshness & daemon lifecycle tests PASSED');
}

main().catch((err) => {
  console.error('❌ T44 suite failed:', err);
  process.exit(1);
});
