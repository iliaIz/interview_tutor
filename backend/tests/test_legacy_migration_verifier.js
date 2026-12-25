'use strict';

/**
 * Spec 81 T59 acceptance: Migration Verifier exit/output contract (Spec 81 §4.5).
 * Runs the guard/predicate/cohort tests first, then verifies CLI args, malformed
 * allowlist exit-2, JSON-only stdout, report shape, batch/closure invariants and
 * delegated seam failure propagation. Seam execution is injected only here.
 * Cognitive limit: <= 350 lines.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { ALLOWLIST_PHASE } = require('./legacy_migration_allowlist');
const { makeAllowlist } = require('./test_legacy_migration_guards');
const verifier = require('./verify_legacy_migration');

function captureIo() {
  const out = [];
  const err = [];
  return {
    io: { stdout: { write: (s) => out.push(String(s)) }, stderr: { write: (s) => err.push(String(s)) } },
    stdout: () => out.join(''),
    stderr: () => err.join('')
  };
}

function passSeam(spec) {
  return { seam: spec.seam, status: 'PASS', detail: '' };
}

function runJson(argv, deps) {
  const cap = captureIo();
  const code = verifier.runCli(argv, cap.io, deps);
  let report = null;
  const raw = cap.stdout();
  if (raw.trim().length > 0) report = JSON.parse(raw);
  return { code, report, raw, stderr: cap.stderr() };
}

function testCliParsing() {
  const parsed = verifier.parseArgs(['--mode=closure', '--json']);
  assert.strictEqual(parsed.mode, 'closure');
  assert.strictEqual(parsed.json, true);
  assert.deepStrictEqual(parsed.errors, []);
  assert.strictEqual(verifier.parseArgs([]).mode, 'batch', 'default mode is batch');
  assert.ok(verifier.parseArgs(['--mode=wrong']).errors.length > 0);
  assert.ok(verifier.parseArgs(['--wat']).errors.length > 0);

  const cap = captureIo();
  assert.strictEqual(verifier.runCli(['--wat'], cap.io), 2);
  assert.strictEqual(cap.stdout(), '', 'no JSON on stdout without --json');
  assert.ok(cap.stderr().includes('MIGRATION_CLI_ARGS_INVALID'));
  const capJson = captureIo();
  assert.strictEqual(verifier.runCli(['--mode=wrong', '--json'], capJson.io), 2);
  assert.strictEqual(JSON.parse(capJson.stdout()).error.code, 'MIGRATION_CLI_ARGS_INVALID');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spec81-cli-'));
  const badAllow = path.join(dir, 'bad.json');
  fs.writeFileSync(badAllow, '{oops', 'utf8');
  try {
    const bad = runJson(['--mode=batch', '--json'], { allowlistPath: badAllow });
    assert.strictEqual(bad.code, 2, 'malformed allowlist exits 2');
    assert.strictEqual(bad.report.error.code, 'MIGRATION_ALLOWLIST_MISSING');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function testVerifierContract() {
  const manifests = [
    { id: 'kata_sem', curriculumOrder: 1, gradingContract: 'semantic_v2' },
    { id: 'kata_legacy', curriculumOrder: 2 }
  ];
  const baseDeps = {
    loadManifests: () => manifests,
    baselineKataIds: new Set(manifests.map((k) => k.id)),
    collectFixtureKataIds: () => new Set(['kata_sem']),
    runSeam: passSeam,
    loadAllowlist: () => makeAllowlist([], [])
  };

  const ok = runJson(['--mode=batch', '--json'], baseDeps);
  assert.strictEqual(ok.code, 0, `batch run expected exit 0, stderr=${ok.stderr}`);
  const report = ok.report;
  assert.deepStrictEqual(Object.keys(report).sort(), ['allowlist', 'checks', 'legacyRemaining', 'mode', 'phase', 'schemaVersion'].sort());
  assert.strictEqual(report.schemaVersion, 1);
  assert.strictEqual(report.phase, ALLOWLIST_PHASE);
  assert.strictEqual(report.mode, 'batch');
  assert.deepStrictEqual(report.legacyRemaining, { count: 1, kataIds: ['kata_legacy'] });
  assert.deepStrictEqual(report.allowlist, { present: true, batch: 'test-batch', allowedKataIds: [] });
  for (const check of report.checks) {
    assert.deepStrictEqual(Object.keys(check).sort(), ['detail', 'seam', 'status']);
  }
  for (const seam of [
    'verify_all_mutation_challenges',
    'authoring_fixture_coverage',
    'verify_kata_authoring_gates',
    'verify_mutation_golden_gate',
    'verify_mutation_baselines',
    'verify_starter_workspaces_integrity',
    'test_practice_scanner',
    'test_prompts'
  ]) {
    assert.ok(report.checks.some((c) => c.seam === seam), `report must include delegated seam ${seam}`);
  }
  assert.ok(report.checks.every((c) => c.status === 'PASS'));
  assert.ok(ok.stderr.includes('Migration Verifier (Spec 81)'), 'human table goes to stderr');

  const legacyInAllow = runJson(
    ['--mode=batch', '--json'],
    { ...baseDeps, loadAllowlist: () => makeAllowlist(['kata_legacy'], ['kata_legacy']) }
  );
  assert.strictEqual(legacyInAllow.code, 1, 'legacy kata inside allowlist fails batch mode');
  assert.strictEqual(legacyInAllow.report.checks.find((c) => c.seam === 'batch_allowlist_migrated').status, 'FAIL');

  const unknownAllow = runJson(
    ['--mode=batch', '--json'],
    { ...baseDeps, loadAllowlist: () => makeAllowlist(['kata_missing'], []) }
  );
  assert.strictEqual(unknownAllow.code, 1, 'unknown allowlist id fails with exit 1');
  assert.ok(unknownAllow.report.checks.find((c) => c.seam === 'allowlist_entries').detail.includes('MIGRATION_ALLOWLIST_UNKNOWN_ID'));

  const missingFixture = runJson(
    ['--mode=batch', '--json'],
    { ...baseDeps, collectFixtureKataIds: () => new Set() }
  );
  assert.strictEqual(missingFixture.code, 1, 'missing authoring fixture fails');
  assert.strictEqual(missingFixture.report.checks.find((c) => c.seam === 'authoring_fixture_coverage').status, 'FAIL');

  const seamFail = runJson(
    ['--mode=batch', '--json'],
    {
      ...baseDeps,
      runSeam: (spec) =>
        spec.seam === 'verify_mutation_golden_gate'
          ? { seam: spec.seam, status: 'FAIL', detail: 'kata_a goldenScore=90 expected 100' }
          : passSeam(spec)
    }
  );
  assert.strictEqual(seamFail.code, 1, 'delegated seam failure fails');
  assert.ok(seamFail.report.checks.find((c) => c.seam === 'verify_mutation_golden_gate').detail.includes('kata_a'));

  const closureLegacy = runJson(['--mode=closure', '--json'], baseDeps);
  assert.strictEqual(closureLegacy.code, 1, 'closure fails while legacy katas remain');
  assert.strictEqual(closureLegacy.report.checks.find((c) => c.seam === 'closure_zero_legacy').status, 'FAIL');

  const closureAllowlist = runJson(
    ['--mode=closure', '--json'],
    {
      ...baseDeps,
      loadManifests: () => [manifests[0]],
      baselineKataIds: new Set(['kata_sem']),
      loadAllowlist: () => makeAllowlist([], [])
    }
  );
  assert.strictEqual(closureAllowlist.code, 1, 'closure fails while allowlist is present');

  const closureOk = runJson(
    ['--mode=closure', '--json'],
    {
      ...baseDeps,
      loadManifests: () => [manifests[0]],
      baselineKataIds: new Set(['kata_sem']),
      loadAllowlist: () => null
    }
  );
  assert.strictEqual(closureOk.code, 0, `closure expected exit 0, stderr=${closureOk.stderr}`);
  assert.strictEqual(closureOk.report.legacyRemaining.count, 0);
  assert.strictEqual(closureOk.report.allowlist.present, false);
  assert.strictEqual(closureOk.report.checks.find((c) => c.seam === 'closure_zero_legacy').status, 'PASS');
}

testCliParsing();
testVerifierContract();
console.log('✅ Spec 81 legacy migration verifier contract tests passed.');
