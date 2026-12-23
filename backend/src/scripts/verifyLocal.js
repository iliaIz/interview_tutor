#!/usr/bin/env node
'use strict';

/**
 * Spec 80 §6: cross-platform local verification runner.
 * Mirrors backend ai-verify.yml steps via LocalVerifyProfiles.js.
 * Sequential by default; --jobs N requests parallel workers with distinct
 * SANDBOX_DAEMON_PORT values. Always cleans up owned local daemons in finally.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { PROFILES, FRONTEND_STEPS, DEFAULT_PROFILE, getProfile, selectSteps } = require(
  '../services/verification/LocalVerifyProfiles'
);
const { checkBuildFreshness, resolveBuildPaths } = require('../services/sandbox/SandboxBuildManifest');

const BACKEND_DIR = path.resolve(__dirname, '../..');
const REPO_ROOT = path.resolve(BACKEND_DIR, '..');
const TAIL_LINES = 40;
const MAX_SUMMARY_FAILURE_LINES = 60;

function parseArgs(argv) {
  const opts = { profile: DEFAULT_PROFILE, skipBuild: false, withFrontend: false, jobs: 1, only: null, help: false, list: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--list') opts.list = true;
    else if (arg === '--skip-build') opts.skipBuild = true;
    else if (arg === '--with-frontend') opts.withFrontend = true;
    else if (arg === '--profile' || arg.startsWith('--profile=')) {
      const value = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[++i];
      if (!value) throw new Error('--profile requires a value');
      opts.profile = value;
    } else if (arg === '--only' || arg.startsWith('--only=')) {
      const value = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[++i];
      if (!value) throw new Error('--only requires a comma-separated step id list');
      opts.only = value.split(',').map((s) => s.trim()).filter(Boolean);
    } else if (arg === '--jobs' || arg.startsWith('--jobs=')) {
      const value = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[++i];
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 4) throw new Error('--jobs must be an integer between 1 and 4');
      opts.jobs = parsed;
    } else if (!arg.startsWith('-')) {
      opts.profile = arg;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return opts;
}

function printHelp() {
  console.log(`Usage: node src/scripts/verifyLocal.js [options]

Profiles:
${Object.values(PROFILES)
  .map((p) => `  ${p.name.padEnd(9)} ${p.description}`)
  .join('\n')}

Options:
  --profile <name>     voice | mutation | catalog | full (default: ${DEFAULT_PROFILE})
  --skip-build         reuse artifacts; validate sandbox freshness before JVM steps
  --with-frontend      (full only) append frontend steps when frontend/node_modules exists
  --jobs <1..4>        parallel workers with distinct SANDBOX_DAEMON_PORT (default: 1)
  --only <ids>         run only listed step ids from the selected profile (comma-separated)
  --list               list profile steps and exit
  --help               show this help

Requires existing node_modules; never runs npm ci or installs browsers.
Local checks never replace the remote ai-verify.yml gate.`);
}

function listProfiles(opts) {
  const profile = getProfile(opts.profile);
  const steps = [...profile.steps];
  if (opts.withFrontend && profile.name === 'full') steps.push(...FRONTEND_STEPS);
  console.log(`Profile: ${profile.name}`);
  for (const item of steps) {
    const tags = [item.build ? 'build' : '', item.failFast ? 'fail-fast' : '', item.exclusive ? 'exclusive' : '']
      .filter(Boolean)
      .join(',');
    console.log(`  ${item.id.padEnd(46)} ${item.cmd}${tags ? ` [${tags}]` : ''}`);
  }
}

function cwdFor(step) {
  if (step.cwd === 'repo') return REPO_ROOT;
  if (step.cwd === 'frontend') return path.join(REPO_ROOT, 'frontend');
  return BACKEND_DIR;
}

function runCommand(step, extraEnv = {}) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const tail = [];
    const append = (chunk) => {
      const text = chunk.toString('utf8');
      for (const line of text.split(/\r?\n/)) {
        if (!line.trim()) continue;
        tail.push(line);
        if (tail.length > TAIL_LINES) tail.shift();
      }
    };
    let child;
    try {
      child = spawn(step.cmd, {
        cwd: cwdFor(step),
        env: { ...process.env, ...extraEnv },
        shell: true,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (err) {
      resolve({ status: 1, durationMs: Date.now() - startedAt, tail: [err.message] });
      return;
    }
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    child.on('error', (err) => resolve({ status: 1, durationMs: Date.now() - startedAt, tail: [err.message] }));
    child.on('close', (code) => resolve({ status: code === null ? 1 : code, durationMs: Date.now() - startedAt, tail }));
  });
}

async function executeStep(step, extraEnv, results, total) {
  const index = results.length;
  console.log(`\n▶ [${index + 1}/${total}] ${step.id}: ${step.cmd}`);
  const outcome = await runCommand(step, extraEnv);
  const ok = outcome.status === 0;
  console.log(`${ok ? '✅' : '❌'} ${step.id} (${(outcome.durationMs / 1000).toFixed(1)}s)`);
  if (!ok) {
    if (outcome.tail.length > 0) {
      console.log(`--- last output of ${step.id} ---`);
      for (const line of outcome.tail) console.log(`  ${line}`);
      console.log(`--- end ${step.id} ---`);
    } else {
      console.log(`  (no output captured, exit code ${outcome.status})`);
    }
  }
  results.push({ ...step, status: outcome.status, ok, durationMs: outcome.durationMs, tail: outcome.tail });
  return ok;
}

function validateSandboxFreshness() {
  const paths = resolveBuildPaths({ backendDir: BACKEND_DIR });
  const freshness = checkBuildFreshness(paths);
  if (!freshness.fresh) {
    throw new Error(
      `--skip-build rejected: sandbox bin is not fresh (${freshness.reason}); run \`npm run build:sandbox\` or omit --skip-build`
    );
  }
  return freshness;
}

function shouldSkipBuildStep(step, skipBuild) {
  if (!skipBuild || !step.build) return false;
  console.log(`\n⏭  [skip-build] ${step.id} ${step.cmd}`);
  return true;
}

function frontendAvailable() {
  return fs.existsSync(path.join(REPO_ROOT, 'frontend', 'node_modules'));
}

async function runSequential(steps, opts, results, extraEnv) {
  const total = steps.length;
  for (const step of steps) {
    if (shouldSkipBuildStep(step, opts.skipBuild)) continue;
    const ok = await executeStep(step, extraEnv, results, total);
    if (!ok && (step.build || step.failFast)) {
      console.log(`\n⛔ Stopping immediately after ${step.build ? 'build' : 'hygiene'} failure: ${step.id}`);
      break;
    }
  }
}

async function runParallel(steps, opts, results, basePort) {
  const prelude = steps.filter((s) => s.build || s.failFast || s.exclusive);
  const poolSteps = steps.filter((s) => !(s.build || s.failFast || s.exclusive));
  const total = steps.length;
  for (const step of prelude) {
    if (shouldSkipBuildStep(step, opts.skipBuild)) continue;
    const ok = await executeStep(step, {}, results, total);
    if (!ok && (step.build || step.failFast)) {
      console.log(`\n⛔ Stopping immediately after ${step.build ? 'build' : 'hygiene'} failure: ${step.id}`);
      return;
    }
  }
  if (poolSteps.length === 0) return;
  let cursor = 0;
  const worker = async (slot) => {
    const workerPort = basePort + 1 + slot;
    while (true) {
      const myIndex = cursor++;
      if (myIndex >= poolSteps.length) return;
      const step = poolSteps[myIndex];
      if (shouldSkipBuildStep(step, opts.skipBuild)) continue;
      await executeStep(step, { SANDBOX_DAEMON_PORT: String(workerPort) }, results, total);
    }
  };
  await Promise.all(Array.from({ length: opts.jobs }, (_, slot) => worker(slot)));
}

function loadStopLocalDaemon() {
  const distClientPath = path.join(BACKEND_DIR, 'dist', 'services', 'sandbox', 'JvmDaemonClient.js');
  try {
    const mod = require(distClientPath);
    if (mod && mod.JvmDaemonClient && typeof mod.JvmDaemonClient.stopLocalDaemon === 'function') {
      return mod.JvmDaemonClient.stopLocalDaemon.bind(mod.JvmDaemonClient);
    }
  } catch {}
  try {
    require('ts-node').register({ transpileOnly: true, project: path.join(BACKEND_DIR, 'tsconfig.json') });
    const mod = require('../services/sandbox/JvmDaemonClient');
    if (mod && mod.JvmDaemonClient) return mod.JvmDaemonClient.stopLocalDaemon.bind(mod.JvmDaemonClient);
  } catch {}
  return null;
}

async function cleanupDaemons(ports) {
  const stopLocalDaemon = loadStopLocalDaemon();
  let stoppedCount = 0;
  const lingering = [];
  for (const port of ports) {
    try {
      if (stopLocalDaemon && (await stopLocalDaemon(port))) stoppedCount++;
    } catch (err) {
      console.log(`⚠️  daemon cleanup failed on port ${port}: ${err.message}`);
    }
    const pidFile = path.join(os.tmpdir(), `interview-sandbox-daemon-${port}.json`);
    if (fs.existsSync(pidFile)) lingering.push(pidFile);
  }
  console.log(`\n🧹 Daemon cleanup: stopped ${stoppedCount} owned local daemon(s) on ports ${[...ports].join(', ')}`);
  if (!stopLocalDaemon) {
    console.log('⚠️  stopLocalDaemon was unavailable (dist not built and ts-node unavailable); skipped process termination');
  }
  for (const pidFile of lingering) console.log(`⚠️  Lingering daemon PID file: ${pidFile}`);
  return lingering;
}

function buildStepsForProfile(profile, opts) {
  const steps = [...profile.steps];
  if (opts.withFrontend && profile.name === 'full') {
    if (frontendAvailable()) {
      steps.push(...FRONTEND_STEPS);
    } else {
      console.log('⏭  [frontend] explicit skip: frontend/node_modules is not present');
    }
  }
  return steps;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`verifyLocal: ${err.message}`);
    process.exitCode = 1;
    return;
  }
  if (opts.help) {
    printHelp();
    return;
  }
  if (opts.list) {
    listProfiles(opts);
    return;
  }
  let profile;
  try {
    profile = getProfile(opts.profile);
  } catch (err) {
    console.error(`verifyLocal: ${err.message}`);
    process.exitCode = 1;
    return;
  }
  if (opts.withFrontend && profile.name !== 'full') {
    console.error('verifyLocal: --with-frontend is only supported with the full profile');
    process.exitCode = 1;
    return;
  }

  const parsedBasePort = parseInt(process.env.SANDBOX_DAEMON_PORT || '8099', 10);
  const basePort = Number.isFinite(parsedBasePort) && parsedBasePort > 0 ? parsedBasePort : 8099;
  const usedPorts = new Set([basePort]);
  if (opts.jobs > 1) {
    for (let slot = 0; slot < opts.jobs; slot++) usedPorts.add(basePort + 1 + slot);
  }

  const results = [];
  const startedAt = Date.now();
  let fatalError = null;
  try {
    const steps = selectSteps(buildStepsForProfile(profile, opts), opts.only);
    console.log(
      `=== verifyLocal profile=${profile.name} jobs=${opts.jobs} skipBuild=${opts.skipBuild} steps=${steps.length} ===`
    );
    if (opts.skipBuild && steps.some((s) => s.jvm)) {
      const freshness = validateSandboxFreshness();
      console.log(`⏭  [skip-build] validated fresh sandbox buildId=${freshness.buildId}`);
    }
    if (opts.jobs > 1) await runParallel(steps, opts, results, basePort);
    else await runSequential(steps, opts, results, {});
  } catch (err) {
    fatalError = err;
    console.log(`\n❌ verifyLocal fatal error: ${err.message}`);
  } finally {
    await cleanupDaemons(usedPorts);
  }

  const failed = results.filter((r) => !r.ok);
  const totalMs = Date.now() - startedAt;
  console.log('\n=== Summary ===');
  for (const r of results) {
    const icon = r.ok ? 'PASS' : 'FAIL';
    console.log(`  ${icon} ${r.id.padEnd(44)} ${(r.durationMs / 1000).toFixed(1)}s`);
  }
  if (failed.length > 0) {
    console.log(`\nFailed steps (${failed.length}): ${failed.map((f) => f.id).join(', ')}`);
    for (const f of failed.slice(0, 3)) {
      console.log(`\nFailure output tail for ${f.id}:`);
      for (const line of f.tail.slice(-MAX_SUMMARY_FAILURE_LINES)) console.log(`  ${line}`);
    }
  }
  console.log(
    `\n${failed.length === 0 && !fatalError ? '✅ PASS' : '❌ FAIL'} profile=${profile.name} passed=${results.filter((r) => r.ok).length} failed=${failed.length} total=${(totalMs / 1000).toFixed(1)}s`
  );
  if (failed.length > 0 || fatalError) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`verifyLocal crashed: ${err && err.stack ? err.stack : String(err)}`);
    process.exitCode = 1;
  });
}

module.exports = { parseArgs, validateSandboxFreshness, runSequential, cleanupDaemons };
