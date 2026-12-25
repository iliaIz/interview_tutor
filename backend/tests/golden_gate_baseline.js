/**
 * Spec 77 §4.6 / T24 (#316): golden-gate equivalence against the committed
 * committed evaluation baseline snapshot (all snapshot katas).
 *
 * Shared by verify_mutation_golden_gate.js (self-check + summary emission) and
 * measure_mutation_representation.js (CI handoff validation). Verification only;
 * runtime code never reads this module or the baseline fixture.
 *
 * Cognitive limit: <= 350 lines.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const {
  resolveGuardAllowlist,
  validateAllowlistEntries,
  compareAllowlistedEvaluationRow,
  isAllowlistedId
} = require('./legacy_migration_allowlist');

const EVALUATION_BASELINE_PATH = path.resolve(__dirname, 'fixtures/mutation_evaluation_baseline.json');
const GOLDEN_SCORE = 100;
const ALLOWED_S3_LEGACY_UPGRADE_IDS = new Set([
  'kata_test_spring_webmvc_problem_detail',
  'kata_test_jackson_financial_pan_masking'
]);

function loadEvaluationBaseline(baselinePath = EVALUATION_BASELINE_PATH) {
  assert.ok(fs.existsSync(baselinePath), `Missing mutation evaluation baseline snapshot: ${baselinePath}`);
  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  assert.strictEqual(baseline.schemaVersion, 1, 'Evaluation baseline schemaVersion must be 1');
  assert.strictEqual(typeof baseline.capturedFromCommit, 'string', 'Evaluation baseline must record capturedFromCommit');
  assert.ok(Array.isArray(baseline.katas) && baseline.katas.length > 0, 'Evaluation baseline katas must be non-empty');
  assert.strictEqual(baseline.totalKatas, baseline.katas.length, 'Evaluation baseline totalKatas must equal katas.length');
  const ids = new Set();
  for (const kata of baseline.katas) {
    assert.strictEqual(typeof kata.id, 'string', 'Baseline kata id must be a string');
    assert.ok(!ids.has(kata.id), `Duplicate baseline kata id: ${kata.id}`);
    ids.add(kata.id);
    for (const field of [
      'starterScore',
      'goldenScore',
      'starterKilled',
      'starterStillborn',
      'goldenKilled',
      'goldenStillborn',
      'requiredMutationScore'
    ]) {
      assert.strictEqual(typeof kata[field], 'number', `Baseline field ${field} must be numeric for ${kata.id}`);
    }
  }
  return baseline;
}

function combinedScannerVerdict(starter, golden) {
  const starterValid = starter && starter.scannerVerdict === 'VALID';
  const goldenValid = golden && golden.scannerVerdict === 'VALID';
  return starterValid && goldenValid ? 'VALID' : 'INVALID';
}

function rowFromResult(result) {
  const passes = result.passes || [];
  const starter = passes.find((p) => p.pass === 'starter') || null;
  const golden = passes.find((p) => p.pass === 'golden') || null;
  return {
    id: result.id,
    order: result.order,
    status: result.status,
    requiredMutationScore: typeof result.requiredMutationScore === 'number' ? result.requiredMutationScore : null,
    starterScore: starter ? starter.score : null,
    goldenScore: golden ? golden.score : null,
    starterKilled: starter ? starter.killed : null,
    goldenKilled: golden ? golden.killed : null,
    starterStillborn: starter ? starter.stillborn : null,
    goldenStillborn: golden ? golden.stillborn : null,
    scannerVerdict: combinedScannerVerdict(starter, golden),
    mutantsCount: typeof result.mutantsCount === 'number' ? result.mutantsCount : null,
    starterLatencyMs: starter ? starter.latencyMs : null,
    goldenLatencyMs: golden ? golden.latencyMs : null
  };
}

function compareRowToExpected(row, expected) {
  const diffs = [];
  if (!row) return ['missing result'];
  if (row.status !== 'PASS') diffs.push(`status=${row.status} expected PASS`);
  const checks = [
    ['starterScore', expected.starterScore],
    ['goldenScore', expected.goldenScore],
    ['starterKilled', expected.starterKilled],
    ['goldenKilled', expected.goldenKilled],
    ['starterStillborn', expected.starterStillborn],
    ['goldenStillborn', expected.goldenStillborn],
    ['scannerVerdict', expected.scannerVerdict]
  ];
  for (const [field, want] of checks) {
    if (row[field] !== want) diffs.push(`${field}=${row[field]} expected ${want}`);
  }
  if (row.goldenScore !== GOLDEN_SCORE) diffs.push(`goldenScore must equal ${GOLDEN_SCORE}`);
  if (row.starterStillborn !== 0) diffs.push(`starterStillborn must be 0`);
  if (row.goldenStillborn !== 0) diffs.push(`goldenStillborn must be 0`);
  return diffs;
}

/**
 * Scoped Spec 79 U1/U2 legacy -> S3 upgrade transition, valid only while the
 * committed evaluation snapshot still holds the legacy rows (T58 refreshes it).
 */
function compareS3UpgradeRowToExpected(row, expected) {
  if (
    !ALLOWED_S3_LEGACY_UPGRADE_IDS.has(expected.id) ||
    expected.requiredMutationScore !== 90 ||
    !row ||
    row.requiredMutationScore !== 80
  ) {
    return null;
  }
  const diffs = [];
  if (row.status !== 'PASS') diffs.push(`status=${row.status} expected PASS`);
  if (row.goldenScore !== GOLDEN_SCORE) diffs.push(`goldenScore=${row.goldenScore} expected ${GOLDEN_SCORE}`);
  if (row.goldenKilled !== 5) diffs.push(`goldenKilled=${row.goldenKilled} expected 5`);
  if (row.starterKilled !== expected.starterKilled) {
    diffs.push(`starterKilled=${row.starterKilled} expected ${expected.starterKilled}`);
  }
  if (row.starterStillborn !== 0) diffs.push(`starterStillborn must be 0`);
  if (row.goldenStillborn !== 0) diffs.push(`goldenStillborn must be 0`);
  if (row.scannerVerdict !== 'VALID') diffs.push(`scannerVerdict=${row.scannerVerdict} expected VALID`);
  if (typeof row.starterScore !== 'number' || !(row.starterScore < 80)) {
    diffs.push(`starterScore=${row.starterScore} must be < 80`);
  }
  return diffs;
}

/**
 * Compare real golden-gate per-kata results against the committed baseline snapshot.
 * `results` entries must expose `id`, `status`, and structured starter/golden pass fields
 * added by golden_gate_rules.evaluatePass (score, killed, stillborn, scannerVerdict) plus
 * `mutantsCount` (manifest mutants.length) for the Spec 81 transition predicate.
 * Spec 81 §4.4: allowlisted evaluation rows are evaluated against the permitted-transition
 * predicate instead of byte-equality; every other row stays byte-identical.
 */
function compareGoldenGateResultsToBaseline(results, baseline, options = {}) {
  const failures = [];
  const { allowlist, failures: allowlistFailures } = resolveGuardAllowlist(options);
  failures.push(...allowlistFailures);
  const resultById = new Map(results.map((r) => [r.id, r]));
  const baselineIds = new Set(baseline.katas.map((k) => k.id));
  const knownKataIds = new Set([...baselineIds, ...resultById.keys()]);
  if (allowlist && allowlistFailures.length === 0) {
    failures.push(...validateAllowlistEntries(allowlist, { knownKataIds, baselineKataIds: baselineIds }));
  }
  const perKata = [];

  for (const expected of baseline.katas) {
    const result = resultById.get(expected.id);
    const row = result ? rowFromResult(result) : null;
    const upgradeDiffs = compareS3UpgradeRowToExpected(row, expected);
    let diffs;
    if (upgradeDiffs !== null) {
      diffs = upgradeDiffs;
    } else if (allowlist && isAllowlistedId(allowlist, expected.id)) {
      diffs = compareAllowlistedEvaluationRow(row, expected, row ? row.mutantsCount : null);
    } else {
      diffs = compareRowToExpected(row, expected);
    }
    if (diffs.length > 0) failures.push(`${expected.id}: ${diffs.join('; ')}`);
    perKata.push({
      id: expected.id,
      order: result ? result.order : expected.curriculumOrder ?? null,
      status: row ? row.status : 'MISSING',
      starterScore: row ? row.starterScore : null,
      goldenScore: row ? row.goldenScore : null,
      starterKilled: row ? row.starterKilled : null,
      goldenKilled: row ? row.goldenKilled : null,
      starterStillborn: row ? row.starterStillborn : null,
      goldenStillborn: row ? row.goldenStillborn : null,
      scannerVerdict: row ? row.scannerVerdict : null,
      mutantsCount: row ? row.mutantsCount : null,
      starterLatencyMs: row ? row.starterLatencyMs : null,
      goldenLatencyMs: row ? row.goldenLatencyMs : null,
      matchesBaseline: diffs.length === 0,
      diffs
    });
  }

  const extraKataIds = results.filter((r) => !baselineIds.has(r.id)).map((r) => r.id);
  const extraKatas = [];
  for (const extraId of extraKataIds) {
    const extra = resultById.get(extraId);
    if (extra && extra.status !== 'PASS') {
      failures.push(`Added kata ${extraId} status=${extra.status} expected PASS`);
    }
    const extraRow = extra ? rowFromResult(extra) : null;
    extraKatas.push({
      id: extraId,
      order: extra ? extra.order : null,
      status: extraRow ? extraRow.status : 'MISSING',
      starterScore: extraRow ? extraRow.starterScore : null,
      goldenScore: extraRow ? extraRow.goldenScore : null,
      starterKilled: extraRow ? extraRow.starterKilled : null,
      goldenKilled: extraRow ? extraRow.goldenKilled : null,
      starterStillborn: extraRow ? extraRow.starterStillborn : null,
      goldenStillborn: extraRow ? extraRow.goldenStillborn : null,
      scannerVerdict: extraRow ? extraRow.scannerVerdict : null,
      mutantsCount: extraRow ? extraRow.mutantsCount : null
    });
  }

  const expectedPass = baseline.katas.map((k) => k.id);
  const actualPass = results.filter((r) => r.status === 'PASS').map((r) => r.id);
  const failed = results.filter((r) => r.status !== 'PASS').map((r) => r.id);
  const actualPassSet = new Set(actualPass);
  const allBaselinePass = expectedPass.every((id) => actualPassSet.has(id));
  if (!allBaselinePass && failures.length === 0) {
    failures.push('Pass/fail set differs from pre-cutover baseline snapshot');
  }

  return {
    ok: failures.length === 0,
    baselineCapturedFromCommit: baseline.capturedFromCommit,
    baselineKatas: baseline.katas.length,
    checkedKatas: perKata.filter((row) => row.status !== 'MISSING').length,
    matchedKatas: perKata.filter((row) => row.matchesBaseline).length,
    failures,
    extraKataIds,
    extraKatas,
    passFailSet: {
      expectedPass,
      actualPass,
      failed,
      identicalForBaseline: allBaselinePass && failed.length === 0
    },
    perKata
  };
}

/**
 * Validates a golden-gate summary handed off to the representation gate.
 * Recomputes all 42 per-kata checks from the summary's structured rows.
 */
function validateGoldenGateSummaryAgainstBaseline(summary, baseline) {
  const failures = [];
  if (!summary || typeof summary !== 'object' || Array.isArray(summary)) {
    return { ok: false, failures: ['Golden-gate summary is not an object'], checkedKatas: 0, matchedKatas: 0, perKata: [] };
  }
  if (summary.schemaVersion !== 1) failures.push(`Unexpected golden-gate summary schemaVersion=${summary.schemaVersion}`);
  if (summary.aborted === true) failures.push('Golden-gate summary reports aborted=true');
  if (Array.isArray(summary.globalFailures) && summary.globalFailures.length > 0) {
    failures.push(`Golden-gate summary has globalFailures: ${summary.globalFailures.join('; ')}`);
  }
  if (!summary.baselineEquivalence || summary.baselineEquivalence.ok !== true) {
    failures.push('Golden-gate summary baselineEquivalence.ok !== true');
  }
  const rows = Array.isArray(summary.perKata) ? summary.perKata : [];
  const byId = new Map(rows.map((row) => [row.id, row]));
  const matched = [];
  for (const expected of baseline.katas) {
    const row = byId.get(expected.id);
    const diffs = compareRowToExpected(row, expected);
    if (row && row.matchesBaseline !== true && diffs.length === 0) diffs.push('summary row matchesBaseline !== true');
    if (diffs.length > 0) failures.push(`summary ${expected.id}: ${diffs.join('; ')}`);
    matched.push({ id: expected.id, matchesBaseline: diffs.length === 0 });
  }
  const passSet = summary.passFailSet || {};
  for (const expected of baseline.katas) {
    if (!Array.isArray(passSet.expectedPass) || !passSet.expectedPass.includes(expected.id)) {
      failures.push(`summary passFailSet missing expected baseline kata ${expected.id}`);
    }
  }
  if (Array.isArray(passSet.failed) && passSet.failed.length > 0) {
    failures.push(`summary passFailSet reports failed katas: ${passSet.failed.join(', ')}`);
  }
  return {
    ok: failures.length === 0,
    baselineCapturedFromCommit: baseline.capturedFromCommit,
    baselineKatas: baseline.katas.length,
    checkedKatas: rows.length,
    matchedKatas: matched.filter((m) => m.matchesBaseline).length,
    failures,
    summaryTotalLatencyMs: summary.totalLatencyMs ?? null,
    passFailSet: summary.passFailSet || null
  };
}

module.exports = {
  EVALUATION_BASELINE_PATH,
  GOLDEN_SCORE,
  loadEvaluationBaseline,
  compareGoldenGateResultsToBaseline,
  validateGoldenGateSummaryAgainstBaseline
};
