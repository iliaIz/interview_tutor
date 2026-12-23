/**
 * Spec 80 T45 acceptance tests: profile mapping vs ai-verify.yml, CLI aliases,
 * failure propagation, --skip-build freshness rejection, daemon cleanup, and a
 * real mutation-profile smoke run on a freshly rebuilt sandbox bin.
 */
const assert = require('assert');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawnSync } = require('child_process');

const profiles = require('../src/services/verification/LocalVerifyProfiles');
const runner = require('../src/scripts/verifyLocal');
const buildManifest = require('../src/services/sandbox/SandboxBuildManifest');
const { JvmDaemonClient } = require('../dist/services/sandbox/JvmDaemonClient');
const lifecycle = require('../dist/services/sandbox/SandboxDaemonLifecycle');

const BACKEND_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(BACKEND_DIR, '..');
const VERIFY_LOCAL = path.join(BACKEND_DIR, 'src', 'scripts', 'verifyLocal.js');
const BIN_DIR = path.join(BACKEND_DIR, 'bin');
const MANIFEST_PATH = path.join(BIN_DIR, 'sandbox-build.json');
const HOST = '127.0.0.1';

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

function runVerifyCli(args, envOverrides = {}, timeoutMs = 180000) {
  const env = { ...process.env, ...envOverrides };
  delete env.SANDBOX_DAEMON_HOST;
  return spawnSync(process.execPath, [VERIFY_LOCAL, ...args], {
    cwd: BACKEND_DIR,
    env,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 16 * 1024 * 1024
  });
}

function testProfileMappingMatchesWorkflow() {
  const workflowPath = path.join(REPO_ROOT, '.github', 'workflows', 'ai-verify.yml');
  const workflowText = fs.readFileSync(workflowPath, 'utf8');
  const workflowCommands = profiles.extractBackendWorkflowCommands(workflowText);
  assert.ok(workflowCommands.length >= 40, `expected >=40 backend workflow commands, got ${workflowCommands.length}`);
  assert.ok(workflowCommands.includes('node tests/test_sandbox_build_daemon_lifecycle.js'));
  assert.ok(workflowCommands.includes('npm run build:sandbox'));

  const fullCommands = profiles.getProfile('full').steps.map((s) => s.cmd);
  assert.deepStrictEqual(fullCommands, workflowCommands, 'full profile must mirror every backend workflow command in order');
  assert.strictEqual(profiles.DEFAULT_PROFILE, 'full');
  assert.strictEqual(profiles.getProfile('full').steps.filter((s) => s.build).length, 3);

  const known = new Set(workflowCommands);
  for (const name of Object.keys(profiles.PROFILES)) {
    for (const step of profiles.getProfile(name).steps) {
      assert.ok(known.has(step.cmd), `profile ${name} command not in ai-verify.yml: ${step.cmd}`);
    }
  }

  const voiceCommands = profiles.getProfile('voice').steps.filter((s) => !s.build).map((s) => s.cmd);
  assert.deepStrictEqual(voiceCommands, [
    'npm run test:prompts',
    'npm run test:vad:unit',
    'npm run test:vad:pacer',
    'npm run test:vad:fault-injection',
    'npm run test:vad:loopback',
    'npm run test:telemetry:engine',
    'npm run test:telemetry:playout',
    'npm run test:telemetry:db',
    'npm run test:telemetry:router',
    'npm run test:telemetry:diagnostics',
    'npm run test:telemetry:matrix',
    'npm run test:vad:canary'
  ]);
  const mutationCommands = profiles.getProfile('mutation').steps.map((s) => s.cmd);
  for (const testPath of profiles.INTEGRATION_NODE_TESTS) {
    assert.ok(mutationCommands.includes(`node ${testPath}`), `mutation profile missing ${testPath}`);
  }
  assert.deepStrictEqual(
    profiles.getProfile('catalog').steps.map((s) => s.cmd),
    [
      'npm --prefix shared run build',
      'npm run build',
      'npm run verify-hygiene',
      'npm run verify:spike-gates',
      'npm run test:companies',
      'npm run test:practice:task-codes',
      'npm run test:practice:mutation-challenges'
    ]
  );

  const pkg = JSON.parse(fs.readFileSync(path.join(BACKEND_DIR, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.scripts['verify:local'], 'node src/scripts/verifyLocal.js');
  assert.strictEqual(pkg.scripts['verify:mutation:local'], 'node src/scripts/verifyLocal.js --profile mutation');
  assert.strictEqual(pkg.scripts['verify:voice:local'], 'node src/scripts/verifyLocal.js --profile voice');
  assert.strictEqual(pkg.scripts['verify:catalog:local'], 'node src/scripts/verifyLocal.js --profile catalog');

  const listed = runVerifyCli(['--profile', 'mutation', '--list'], {}, 30000);
  assert.strictEqual(listed.status, 0, listed.stderr);
  assert.ok(listed.stdout.includes('npm run test:practice:mutation-golden'));
  const unknownProfile = runVerifyCli(['--profile', 'nope'], {}, 30000);
  assert.notStrictEqual(unknownProfile.status, 0);
  assert.ok(unknownProfile.stderr.includes('Unknown profile'));
  const unknownOnly = runVerifyCli(['--profile', 'voice', '--only', 'does-not-exist'], {}, 30000);
  assert.notStrictEqual(unknownOnly.status, 0);
  assert.ok(`${unknownOnly.stdout}${unknownOnly.stderr}`.includes('Unknown --only step id'));
  console.log('  ✓ full profile matches ai-verify.yml backend commands 1:1; profile aliases and CLI validation');
}

async function testFailurePropagation() {
  const okCmd = `${JSON.stringify(process.execPath)} -e "process.exit(0)"`;
  const failCmd = `${JSON.stringify(process.execPath)} -e "process.exit(3)"`;
  const continuation = [];
  await runner.runSequential(
    [
      { id: 'fails', cmd: failCmd, cwd: 'backend' },
      { id: 'still-runs', cmd: okCmd, cwd: 'backend' }
    ],
    { skipBuild: false },
    continuation,
    {}
  );
  assert.strictEqual(continuation.length, 2, 'non-fail-fast failure must not stop remaining steps');
  assert.strictEqual(continuation[0].ok, false);
  assert.strictEqual(continuation[0].status, 3);
  assert.strictEqual(continuation[1].ok, true);

  const failFast = [];
  await runner.runSequential(
    [
      { id: 'verify-hygiene', cmd: failCmd, cwd: 'backend', failFast: true },
      { id: 'never-runs', cmd: okCmd, cwd: 'backend' }
    ],
    { skipBuild: false },
    failFast,
    {}
  );
  assert.strictEqual(failFast.length, 1, 'build/hygiene failure must stop immediately');
  assert.strictEqual(failFast[0].ok, false);
  assert.strictEqual(failFast[0].status, 3);
  console.log('  ✓ failure propagation: collected for tests, immediate stop for build/hygiene failures');
}

async function startOwnedDaemonOnPort(port) {
  const prevPort = process.env.SANDBOX_DAEMON_PORT;
  const prevHost = process.env.SANDBOX_DAEMON_HOST;
  delete process.env.SANDBOX_DAEMON_HOST;
  process.env.SANDBOX_DAEMON_PORT = String(port);
  try {
    assert.strictEqual(await JvmDaemonClient.ensureDaemonRunning(), true);
    const info = JSON.parse(await JvmDaemonClient.sendToDaemon(JSON.stringify({ operation: 'daemonInfo' }), 2000));
    return info;
  } finally {
    if (prevPort === undefined) delete process.env.SANDBOX_DAEMON_PORT;
    else process.env.SANDBOX_DAEMON_PORT = prevPort;
    if (prevHost === undefined) delete process.env.SANDBOX_DAEMON_HOST;
    else process.env.SANDBOX_DAEMON_HOST = prevHost;
  }
}

async function testFreshnessRejectionAndDaemonCleanup() {
  assert.ok(fs.existsSync(MANIFEST_PATH), 'precondition: sandbox manifest must exist (run build:sandbox)');
  const port = await getFreePort();
  const originalManifest = fs.readFileSync(MANIFEST_PATH, 'utf8');
  try {
    const info = await startOwnedDaemonOnPort(port);
    assert.ok(lifecycle.isProcessAlive(info.pid), 'owned daemon must be alive before CLI run');
    assert.ok(fs.existsSync(lifecycle.getDaemonPidFilePath(port)));
    const tampered = JSON.parse(originalManifest);
    tampered.buildId = '0'.repeat(64);
    fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(tampered, null, 2)}\n`, 'utf8');

    const stale = runVerifyCli(
      ['--profile', 'mutation', '--skip-build', '--only', 'node:test_mutation_runner'],
      { SANDBOX_DAEMON_PORT: String(port) },
      60000
    );
    assert.notStrictEqual(stale.status, 0, 'stale --skip-build must fail');
    assert.ok(stale.stdout.includes('not fresh'), `expected freshness rejection, got: ${stale.stdout}\n${stale.stderr}`);
    assert.ok(stale.stdout.includes('build-id-mismatch'));
    assert.ok(stale.stdout.includes('Daemon cleanup'), 'cleanup must run in finally');
    assert.strictEqual(lifecycle.isProcessAlive(info.pid), false, 'cleanup must stop the owned local daemon');
    assert.ok(!fs.existsSync(lifecycle.getDaemonPidFilePath(port)), 'cleanup must remove the owned PID file');
    console.log('  ✓ --skip-build rejects stale buildId before JVM work and finally stops owned daemon');
  } finally {
    fs.writeFileSync(MANIFEST_PATH, originalManifest, 'utf8');
    await JvmDaemonClient.stopLocalDaemon(port);
    lifecycle.removeDaemonPidFile(port);
  }
}

async function testRealMutationProfileSmokeOnFreshBuild() {
  const port = await getFreePort();
  const originalManifest = fs.existsSync(MANIFEST_PATH) ? fs.readFileSync(MANIFEST_PATH, 'utf8') : null;
  try {
    fs.rmSync(MANIFEST_PATH, { force: true });
    const res = runVerifyCli(
      [
        '--profile',
        'mutation',
        '--only',
        'build:shared,build:backend,build:sandbox,node:test_mutation_runner'
      ],
      { SANDBOX_DAEMON_PORT: String(port) },
      240000
    );
    assert.strictEqual(res.status, 0, `mutation smoke failed:\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`);
    assert.ok(res.stdout.includes('✅ PASS profile=mutation'), 'summary must report PASS');
    assert.ok(res.stdout.includes('Daemon cleanup'), 'summary must report daemon cleanup');
    const manifest = buildManifest.readBuildManifest(BIN_DIR);
    assert.ok(manifest && manifest.schemaVersion === 1, 'fresh sandbox manifest must exist after build');
    assert.ok(fs.existsSync(path.join(BIN_DIR, 'com/assessment/sandbox/CompilerService.class')));
    assert.ok(!fs.existsSync(lifecycle.getDaemonPidFilePath(port)), 'smoke run must not leave owned PID file');
    console.log(`  ✓ real mutation profile smoke on fresh build passed (buildId=${manifest.buildId.slice(0, 12)}…) with cleanup`);
  } finally {
    await JvmDaemonClient.stopLocalDaemon(port);
    lifecycle.removeDaemonPidFile(port);
    if (originalManifest !== null && !fs.existsSync(MANIFEST_PATH)) {
      fs.writeFileSync(MANIFEST_PATH, originalManifest, 'utf8');
    }
  }
}

async function main() {
  console.log('=== Spec 80 T45 Local Verification Runner ===');
  testProfileMappingMatchesWorkflow();
  await testFailurePropagation();
  await testFreshnessRejectionAndDaemonCleanup();
  await testRealMutationProfileSmokeOnFreshBuild();
  console.log('🎉 T45 verify:local tests PASSED');
}

main().catch((err) => {
  console.error('❌ T45 verifyLocal suite failed:', err);
  process.exit(1);
});
