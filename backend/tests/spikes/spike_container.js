/**
 * Builds and executes the canonical-container JVM command for a spike bundle (S1/S2a/S2b/S3).
 * Container limits mirror docker-compose.prod.yml sandbox: 384m memory, 512 pids,
 * read-only rootfs, 32 MB /tmp tmpfs (exec), no network. JVM flags start from the
 * production flags and add only NativeMemoryTracking for the required jcmd summary.
 * S2b additionally passes the single static -javaagent:mockito-core-5.25.0.jar.
 */

const { spawn } = require('child_process');
const path = require('path');
const { getBundle } = require('./spike_bundles');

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
  const bundle = getBundle(opts.bundle || 'S1');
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
    '-Djava.io.tmpdir=/tmp'
  ];
  if (bundle.staticAgentJar) {
    args.push(`-javaagent:/spike/.libs/${bundle.staticAgentJar}`);
  }
  args.push(
    '-cp', '/spike/.build/driver:/spike/.libs/*',
    'spike.SpikeDriver',
    workDir,
    '/spike/fixtures',
    String(opts.soak || bundle.soak),
    String(opts.timeoutMs || 2500),
    rawOutput,
    bundle.id
  );
  if (opts.diagnostic) {
    args.push('diagnostic');
  }
  return { args, rawOutput, workDir };
}

/**
 * Streams container stdout/stderr live to the CI log (so SPIKE_PROGRESS heartbeat lines and
 * SPIKE_STALL diagnostics are observable during the run) while still capturing them for the
 * SPIKE_DRIVER_DONE marker check. Resolves with { status, stdout, stderr }.
 */
function runContainer(opts) {
  const { args } = buildDockerRunArgs(opts);
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => {
      stdout += chunk.toString('utf8');
      process.stdout.write(chunk);
    });
    child.stderr.on('data', chunk => {
      stderr += chunk.toString('utf8');
      process.stderr.write(chunk);
    });
    child.on('error', err => reject(new Error(`docker run failed to start: ${err.message}`)));
    child.on('close', code => {
      try {
        if (code !== 0) {
          throw new Error(`Container spike driver exited with code ${code}`);
        }
        if (!stdout.includes('SPIKE_DRIVER_DONE')) {
          throw new Error('Container spike driver did not emit SPIKE_DRIVER_DONE marker');
        }
        resolve({ status: code, stdout, stderr });
      } catch (err) {
        reject(err);
      }
    });
  });
}

module.exports = {
  CANONICAL_JVM_FLAGS,
  DIAGNOSTIC_RAISED_HEAP,
  buildDockerRunArgs,
  runContainer
};
