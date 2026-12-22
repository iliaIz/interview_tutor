/**
 * Builds and executes the canonical-container JVM command for the S1 spike.
 * Container limits mirror docker-compose.prod.yml sandbox: 384m memory, 512 pids,
 * read-only rootfs, 32 MB /tmp tmpfs (exec), no network. JVM flags start from the
 * production flags and add only NativeMemoryTracking for the required jcmd summary.
 */

const { spawnSync } = require('child_process');
const path = require('path');

const CANONICAL_JVM_FLAGS = ['-Xms16m', '-Xmx128m', '-XX:+UseSerialGC'];
const DIAGNOSTIC_RAISED_HEAP = Object.freeze({
  memoryMb: 768,
  xmx: '256m',
  jvmFlags: ['-Xms16m', '-Xmx256m', '-XX:+UseSerialGC']
});

function toPosix(p) {
  return p.replace(/\\/g, '/');
}

function buildDockerRunArgs(opts) {
  const memoryMb = opts.memoryMb || 384;
  const jvmFlags = opts.jvmFlags || CANONICAL_JVM_FLAGS;
  const spikeRoot = toPosix(path.resolve(opts.spikeRoot));
  const outDir = toPosix(path.resolve(opts.outDir));
  const workDir = '/tmp/spike-work';
  const rawOutput = '/out/raw_report.json';

  const args = [
    'run', '--rm',
    `--memory=${memoryMb}m`,
    '--pids-limit=512',
    '--read-only',
    '--tmpfs', '/tmp:exec,size=32m',
    '--network', 'none',
    '--security-opt', 'no-new-privileges:true',
    '--cap-drop', 'ALL',
    '-v', `${spikeRoot}:/spike:ro`,
    '-v', `${outDir}:/out:rw`,
    '--entrypoint', 'java',
    opts.image || 'eclipse-temurin:21-jdk',
    ...jvmFlags,
    '-XX:NativeMemoryTracking=summary',
    '-Djava.io.tmpdir=/tmp',
    '-cp', '/spike/.build/driver:/spike/.libs/*',
    'spike.SpikeDriver',
    workDir,
    '/spike/fixtures',
    String(opts.soak || 100),
    String(opts.timeoutMs || 2500),
    rawOutput
  ];
  if (opts.diagnostic) {
    args.push('diagnostic');
  }
  return { args, rawOutput, workDir };
}

function runContainer(opts) {
  const { args } = buildDockerRunArgs(opts);
  const result = spawnSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.error) {
    throw new Error(`docker run failed to start: ${result.error.message}`);
  }
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) {
    throw new Error(`Container spike driver exited with code ${result.status}`);
  }
  if (!String(result.stdout || '').includes('SPIKE_DRIVER_DONE')) {
    throw new Error('Container spike driver did not emit SPIKE_DRIVER_DONE marker');
  }
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

module.exports = {
  CANONICAL_JVM_FLAGS,
  DIAGNOSTIC_RAISED_HEAP,
  buildDockerRunArgs,
  runContainer
};
