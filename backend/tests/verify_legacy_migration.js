#!/usr/bin/env node
'use strict';

/**
 * Spec 81 §3 / §4.5: Single Migration Verifier for the legacy cohort migration.
 * Derives cohort membership from loaded manifests (`gradingContract !== 'semantic_v2'`),
 * reads the transition allowlist, and DELEGATES every obligation to existing seams.
 * CLI: `--mode=batch|closure` (default batch), `--json`.
 * Exit: 0 all checks PASS + mode invariants hold; 1 any FAIL/invariant violation;
 * 2 malformed allowlist or unexpected CLI args. `--json` writes the §4.5 report to
 * stdout; human table goes to stderr. Cognitive limit: <= 350 lines.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const {
  ALLOWLIST_PATH,
  ALLOWLIST_PHASE,
  loadAllowlist,
  validateAllowlistEntries
} = require('./legacy_migration_allowlist');
const { runGoldenGateSeam } = require('./legacy_migration_golden_seam');

const BACKEND_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(__dirname, '../..');
const SHARDS_DIR = path.join(REPO_ROOT, 'json/mutation_challenges');
const AUTHORING_FIXTURES_DIR = path.resolve(__dirname, 'fixtures/kata_authoring_gates');
const CATALOG_BASELINE_PATH = path.resolve(__dirname, 'fixtures/mutation_catalog_baseline.json');
const REPORT_SCHEMA_VERSION = 1;
const VALID_MODES = ['batch', 'closure'];
const MAX_DETAIL_CHARS = 1500;

const DELEGATED_SEAMS = [
  { seam: 'verify_all_mutation_challenges', kind: 'node', target: 'tests/verify_all_mutation_challenges.js' },
  { seam: 'verify_kata_authoring_gates', kind: 'node', target: 'tests/verify_kata_authoring_gates.js' },
  { seam: 'verify_mutation_golden_gate', kind: 'node', target: 'tests/verify_mutation_golden_gate.js' },
  { seam: 'verify_mutation_baselines', kind: 'node', target: 'tests/verify_mutation_baselines.js' },
  { seam: 'verify_starter_workspaces_integrity', kind: 'node', target: 'tests/verify_starter_workspaces_integrity.js' },
  { seam: 'test_practice_scanner', kind: 'npm', target: 'test:practice:scanner' },
  { seam: 'test_prompts', kind: 'npm', target: 'test:prompts' }
];

function parseArgs(argv) {
  const parsed = { mode: 'batch', json: false, errors: [] };
  for (const arg of argv) {
    if (arg === '--json') {
      parsed.json = true;
      continue;
    }
    if (arg.startsWith('--mode=')) {
      const value = arg.slice('--mode='.length);
      if (VALID_MODES.includes(value)) parsed.mode = value;
      else parsed.errors.push(`invalid --mode value '${value}' (expected batch|closure)`);
      continue;
    }
    parsed.errors.push(`unexpected argument '${arg}'`);
  }
  return parsed;
}

function loadManifestsFromShards() {
  if (!fs.existsSync(SHARDS_DIR) || !fs.statSync(SHARDS_DIR).isDirectory()) {
    throw new Error(`Missing mutation shard directory: ${SHARDS_DIR}`);
  }
  const files = fs.readdirSync(SHARDS_DIR).filter((name) => name.endsWith('.json')).sort();
  const manifests = [];
  for (const file of files) {
    const parsed = JSON.parse(fs.readFileSync(path.join(SHARDS_DIR, file), 'utf8'));
    if (!Array.isArray(parsed)) throw new Error(`mutation_challenges/${file} must be a JSON array`);
    manifests.push(...parsed);
  }
  return manifests;
}

/** Loads live manifests via ChallengeCatalogLoader when built, else raw shards. */
function loadManifests() {
  const distLoaderPath = path.resolve(__dirname, '../dist/services/db/ChallengeCatalogLoader.js');
  if (fs.existsSync(distLoaderPath)) {
    try {
      const { ChallengeCatalogLoader } = require(distLoaderPath);
      const loaded = ChallengeCatalogLoader.loadMutationChallenges();
      if (Array.isArray(loaded)) return loaded;
    } catch {
      // Delegated schema seam reports load-boundary failures; cohort derivation falls back to raw shards.
    }
  }
  return loadManifestsFromShards();
}

/** Cohort membership derives only from loaded manifests, ordered deterministically. */
function deriveLegacyCohort(manifests) {
  return manifests
    .filter((challenge) => challenge && challenge.gradingContract !== 'semantic_v2')
    .slice()
    .sort(
      (a, b) =>
        (a.curriculumOrder ?? Number.MAX_SAFE_INTEGER) - (b.curriculumOrder ?? Number.MAX_SAFE_INTEGER) ||
        String(a.id).localeCompare(String(b.id))
    );
}

function loadBaselineKataIds(baselinePath = CATALOG_BASELINE_PATH) {
  try {
    const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
    if (!Array.isArray(baseline.katas)) return null;
    return new Set(baseline.katas.map((kata) => kata.id));
  } catch {
    return null;
  }
}

function collectFixtureKataIds(fixturesDir = AUTHORING_FIXTURES_DIR) {
  const ids = new Set();
  if (!fs.existsSync(fixturesDir)) return ids;
  const files = fs.readdirSync(fixturesDir).filter((name) => name.endsWith('.json')).sort();
  for (const file of files) {
    try {
      const fixture = JSON.parse(fs.readFileSync(path.join(fixturesDir, file), 'utf8'));
      if (fixture && typeof fixture.kataId === 'string') ids.add(fixture.kataId);
    } catch {
      // Malformed fixtures are reported by verify_kata_authoring_gates; coverage skips them.
    }
  }
  return ids;
}

function summarizeOutput(stdout, stderr) {
  const lines = `${stderr || ''}\n${stdout || ''}`
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const interesting = lines.filter((line) =>
    /FAIL|ERROR|Error|not ok|violation|missing|invalid|CATALOG_SCHEMA_ERROR|MIGRATION_ALLOWLIST|ASSERTION/i.test(line)
  );
  const chosen = (interesting.length > 0 ? interesting : lines).slice(-8);
  return chosen.join(' | ').slice(0, MAX_DETAIL_CHARS);
}

function defaultRunSeam(seamSpec) {
  if (seamSpec.seam === 'verify_mutation_golden_gate') {
    return runGoldenGateSeam(seamSpec, () => spawnSeam(seamSpec));
  }
  return spawnSeam(seamSpec);
}

function spawnSeam(seamSpec) {
  const isWin = process.platform === 'win32';
  const command = seamSpec.kind === 'node' ? process.execPath : isWin ? 'npm.cmd' : 'npm';
  const args = seamSpec.kind === 'node' ? [path.resolve(BACKEND_DIR, seamSpec.target)] : ['run', seamSpec.target];
  const result = spawnSync(command, args, {
    cwd: BACKEND_DIR,
    env: process.env,
    shell: seamSpec.kind === 'npm' && isWin,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  });
  if (result.error) {
    return { seam: seamSpec.seam, status: 'FAIL', detail: `spawn failed: ${result.error.message}` };
  }
  if (result.status === 0) return { seam: seamSpec.seam, status: 'PASS', detail: '' };
  const detail =
    summarizeOutput(result.stdout, result.stderr) ||
    `exit code ${result.status === null ? `signal ${result.signal}` : result.status}`;
  return { seam: seamSpec.seam, status: 'FAIL', detail };
}

function checkAuthoringFixtureCoverage(manifests, fixtureKataIds, mode) {
  const requiredIds =
    mode === 'closure'
      ? manifests.map((challenge) => challenge.id)
      : manifests.filter((challenge) => challenge.gradingContract === 'semantic_v2').map((challenge) => challenge.id);
  const missing = [...new Set(requiredIds.filter((id) => !fixtureKataIds.has(id)))].sort();
  if (missing.length === 0) return { seam: 'authoring_fixture_coverage', status: 'PASS', detail: '' };
  return {
    seam: 'authoring_fixture_coverage',
    status: 'FAIL',
    detail: `missing positive authoring fixture whose kataId matches: ${missing.join(', ')}`
  };
}

function checkAllowlistEntries(allowlist, manifests, baselineKataIds) {
  if (!allowlist) return { seam: 'allowlist_entries', status: 'PASS', detail: '' };
  const failures = validateAllowlistEntries(allowlist, {
    knownKataIds: new Set(manifests.map((challenge) => challenge.id)),
    baselineKataIds
  });
  return { seam: 'allowlist_entries', status: failures.length === 0 ? 'PASS' : 'FAIL', detail: failures.join('; ') };
}

function checkModeInvariants({ mode, allowlist, legacyKataIds }) {
  const problems = [];
  if (mode === 'batch') {
    const allowed = new Set(allowlist ? allowlist.allowedKataIds : []);
    const legacyInsideAllowlist = legacyKataIds.filter((id) => allowed.has(id));
    if (legacyInsideAllowlist.length > 0) {
      problems.push(`legacy kata(s) remain inside the allowlist: ${legacyInsideAllowlist.join(', ')}`);
    }
    return { seam: 'batch_allowlist_migrated', status: problems.length === 0 ? 'PASS' : 'FAIL', detail: problems.join('; ') };
  }
  if (legacyKataIds.length > 0) {
    problems.push(`legacyRemaining.count=${legacyKataIds.length} must be 0 at closure: ${legacyKataIds.join(', ')}`);
  }
  if (allowlist !== null) problems.push('transition allowlist file must be absent at closure');
  return { seam: 'closure_zero_legacy', status: problems.length === 0 ? 'PASS' : 'FAIL', detail: problems.join('; ') };
}

/**
 * Evaluates the full migration contract. Pure control flow over injectable deps so
 * the exit/report contract can be unit-tested; CLI defaults use real seams only.
 */
function evaluateMigration({ mode, allowlist, deps = {} }) {
  const manifests = (deps.loadManifests || loadManifests)();
  const baselineKataIds =
    deps.baselineKataIds !== undefined ? deps.baselineKataIds : loadBaselineKataIds();
  const legacy = deriveLegacyCohort(manifests);
  const legacyKataIds = legacy.map((challenge) => challenge.id);
  const runSeam = deps.runSeam || defaultRunSeam;
  const fixtureKataIds = (deps.collectFixtureKataIds || collectFixtureKataIds)();

  const delegatedChecks = DELEGATED_SEAMS.map((seamSpec) => {
    const outcome = runSeam(seamSpec);
    if (!outcome || (outcome.status !== 'PASS' && outcome.status !== 'FAIL')) {
      return { seam: seamSpec.seam, status: 'FAIL', detail: 'seam runner returned no valid status' };
    }
    return {
      seam: seamSpec.seam,
      status: outcome.status,
      detail: outcome.status === 'PASS' ? '' : String(outcome.detail || '').slice(0, MAX_DETAIL_CHARS)
    };
  });

  const checks = [
    delegatedChecks[0],
    checkAuthoringFixtureCoverage(manifests, fixtureKataIds, mode),
    ...delegatedChecks.slice(1),
    checkAllowlistEntries(allowlist, manifests, baselineKataIds),
    checkModeInvariants({ mode, allowlist, legacyKataIds })
  ];

  const report = {
    schemaVersion: REPORT_SCHEMA_VERSION,
    phase: ALLOWLIST_PHASE,
    mode,
    legacyRemaining: { count: legacyKataIds.length, kataIds: legacyKataIds },
    allowlist: {
      present: allowlist !== null,
      batch: allowlist ? allowlist.batch : null,
      allowedKataIds: allowlist ? [...allowlist.allowedKataIds] : []
    },
    checks
  };
  return { report, ok: checks.every((check) => check.status === 'PASS') };
}

function formatHumanTable(report) {
  const lines = [
    'Migration Verifier (Spec 81)',
    `  phase=${report.phase} mode=${report.mode} legacyRemaining=${report.legacyRemaining.count}`,
    `  allowlist: present=${report.allowlist.present} batch=${report.allowlist.batch ?? 'none'} ids=${report.allowlist.allowedKataIds.join(', ') || 'none'}`
  ];
  for (const check of report.checks) {
    lines.push(`  [${check.status}] ${check.seam}${check.detail ? `: ${check.detail}` : ''}`);
  }
  return lines.join('\n');
}

function emitError({ json, mode, code, message, io }) {
  if (json) {
    const payload = {
      schemaVersion: REPORT_SCHEMA_VERSION,
      phase: ALLOWLIST_PHASE,
      mode,
      legacyRemaining: { count: null, kataIds: [] },
      allowlist: { present: false, batch: null, allowedKataIds: [] },
      checks: [],
      error: { code, message }
    };
    io.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  }
  io.stderr.write(`Migration Verifier error [${code}]: ${message}\n`);
}

function runCli(argv = process.argv.slice(2), io = { stdout: process.stdout, stderr: process.stderr }, deps = {}) {
  const parsed = parseArgs(argv);
  if (parsed.errors.length > 0) {
    emitError({
      json: parsed.json,
      mode: parsed.mode,
      code: 'MIGRATION_CLI_ARGS_INVALID',
      message: parsed.errors.join('; '),
      io
    });
    return 2;
  }

  let allowlist;
  try {
    const allowlistPath = deps.allowlistPath || ALLOWLIST_PATH;
    allowlist = (deps.loadAllowlist || ((p) => loadAllowlist(p, { required: false })))(allowlistPath);
  } catch (err) {
    emitError({
      json: parsed.json,
      mode: parsed.mode,
      code: err && err.code ? err.code : 'MIGRATION_ALLOWLIST_MISSING',
      message: err && err.message ? err.message : String(err),
      io
    });
    return 2;
  }

  let result;
  try {
    result = evaluateMigration({ mode: parsed.mode, allowlist, deps });
  } catch (err) {
    emitError({
      json: parsed.json,
      mode: parsed.mode,
      code: 'MIGRATION_VERIFIER_CRASHED',
      message: err && err.message ? err.message : String(err),
      io
    });
    return 1;
  }

  io.stderr.write(`${formatHumanTable(result.report)}\n`);
  if (parsed.json) io.stdout.write(`${JSON.stringify(result.report, null, 2)}\n`);
  return result.ok ? 0 : 1;
}

if (require.main === module) {
  const code = runCli();
  process.exitCode = code;
}

module.exports = {
  DELEGATED_SEAMS,
  parseArgs,
  loadManifestsFromShards,
  deriveLegacyCohort,
  collectFixtureKataIds,
  checkAuthoringFixtureCoverage,
  checkAllowlistEntries,
  checkModeInvariants,
  evaluateMigration,
  defaultRunSeam,
  formatHumanTable,
  runCli
};
