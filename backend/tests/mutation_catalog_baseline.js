/**
 * mutation_catalog_baseline.js
 * Shared baseline snapshot guard for Spec 73 T09 verification scripts.
 * Baseline: backend/tests/fixtures/mutation_catalog_baseline.json (captured from main @ fcdc269).
 * Runtime behavior never reads this snapshot; verification only.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

let sharedModule;
try {
  sharedModule = require('@interview-prep/shared');
} catch {
  sharedModule = require('../../shared/dist');
}
const { resolveCatalogMeta } = sharedModule;
const { resolveGuardAllowlist, validateAllowlistEntries } = require('./legacy_migration_allowlist');

const BASELINE_PATH = path.resolve(__dirname, 'fixtures/mutation_catalog_baseline.json');

function loadMutationCatalogBaseline(baselinePath = BASELINE_PATH) {
  assert.ok(fs.existsSync(baselinePath), `Missing mutation catalog baseline snapshot: ${baselinePath}`);
  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf-8'));
  assert.strictEqual(baseline.schemaVersion, 1, 'Baseline snapshot schemaVersion must be 1');
  assert.strictEqual(typeof baseline.capturedFromCommit, 'string', 'Baseline snapshot must record capturedFromCommit');
  assert.ok(Number.isInteger(baseline.shardCount) && baseline.shardCount >= 1, 'Baseline snapshot must record shardCount');
  assert.ok(Array.isArray(baseline.katas), 'Baseline snapshot katas must be an array');
  assert.strictEqual(
    baseline.totalChallenges,
    baseline.katas.length,
    'Baseline snapshot totalChallenges must equal katas.length'
  );
  const ids = new Set(baseline.katas.map((k) => k.id));
  assert.strictEqual(ids.size, baseline.katas.length, 'Baseline snapshot kata ids must be unique');
  return baseline;
}

const ALLOWED_S3_LEGACY_UPGRADE_IDS = new Set([
  'kata_test_spring_webmvc_problem_detail',
  'kata_test_jackson_financial_pan_masking'
]);

function isAllowedS3LegacyScoreUpgrade(expected, current, meta) {
  return (
    ALLOWED_S3_LEGACY_UPGRADE_IDS.has(expected.id) &&
    expected.requiredMutationScore === 90 &&
    current.requiredMutationScore === 80 &&
    current.gradingContract === 'semantic_v2' &&
    meta.capabilityTier === 'real_classpath_spike'
  );
}

/**
 * Compares the loaded catalog against every baseline entry by id and identity fields.
 * Spec 81 §4.4: the transition allowlist is consumed and validated fail-closed, but
 * catalog rows (thresholds/identity) stay frozen for the whole phase.
 * Returns per-kata failures (removals / identity changes), ADDED ids, and UPDATED ids
 * (only the approved Spec 79 U1/U2 legacy -> S3 real_classpath_spike transitions).
 */
function compareMutationCatalogToBaseline(challenges, baseline, options = {}) {
  const failures = [];
  const updatedIds = [];
  const { allowlist, failures: allowlistFailures } = resolveGuardAllowlist(options);
  failures.push(...allowlistFailures);
  const currentById = new Map(challenges.map((c) => [c.id, c]));
  if (allowlist && allowlistFailures.length === 0) {
    const baselineIds = new Set(baseline.katas.map((k) => k.id));
    failures.push(
      ...validateAllowlistEntries(allowlist, {
        knownKataIds: new Set(currentById.keys()),
        baselineKataIds: baselineIds
      })
    );
  }
  if (challenges.length < baseline.totalChallenges) {
    failures.push(`Loaded catalog count ${challenges.length} is below baseline snapshot count ${baseline.totalChallenges}`);
  }
  for (const expected of baseline.katas) {
    const current = currentById.get(expected.id);
    if (!current) {
      failures.push(`Missing baseline kata '${expected.id}' (${expected.taskCode})`);
      continue;
    }
    let meta;
    try {
      meta = resolveCatalogMeta(current);
    } catch (err) {
      failures.push(`Baseline kata '${expected.id}' cannot resolve catalog metadata: ${err.message}`);
      continue;
    }
    // Manifest shards do not embed taskCode; the seeded code is derived from curriculumOrder.
    const effectiveTaskCode =
      current.taskCode ||
      (typeof current.curriculumOrder === 'number'
        ? `TST-${String(current.curriculumOrder).padStart(2, '0')}`
        : undefined);
    if (effectiveTaskCode !== expected.taskCode) {
      failures.push(`Kata '${expected.id}' taskCode changed: expected '${expected.taskCode}', got '${effectiveTaskCode}'`);
    }
    if (current.curriculumOrder !== expected.curriculumOrder) {
      failures.push(`Kata '${expected.id}' curriculumOrder changed: expected ${expected.curriculumOrder}, got ${current.curriculumOrder}`);
    }
    if (meta.catalogTier !== expected.catalogTier) {
      failures.push(`Kata '${expected.id}' catalogTier changed: expected '${expected.catalogTier}', got '${meta.catalogTier}'`);
    }
    if (meta.archetype !== expected.archetype) {
      failures.push(`Kata '${expected.id}' archetype changed: expected '${expected.archetype}', got '${meta.archetype}'`);
    }
    if (current.requiredMutationScore !== expected.requiredMutationScore) {
      if (isAllowedS3LegacyScoreUpgrade(expected, current, meta)) {
        updatedIds.push(current.id);
      } else {
        failures.push(
          `Kata '${expected.id}' requiredMutationScore changed: expected ${expected.requiredMutationScore}, got ${current.requiredMutationScore}`
        );
      }
    }
  }
  const baselineIds = new Set(baseline.katas.map((k) => k.id));
  const addedIds = challenges
    .filter((c) => !baselineIds.has(c.id))
    .map((c) => c.id)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  updatedIds.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return { failures, addedIds, updatedIds };
}

function formatAddedIds(addedIds) {
  return addedIds.length > 0 ? `ADDED (${addedIds.length}): ${addedIds.join(', ')}` : 'ADDED: none';
}

function formatUpdatedIds(updatedIds) {
  return updatedIds.length > 0 ? `UPDATED (${updatedIds.length}): ${updatedIds.join(', ')}` : 'UPDATED: none';
}

module.exports = {
  BASELINE_PATH,
  loadMutationCatalogBaseline,
  compareMutationCatalogToBaseline,
  formatAddedIds,
  formatUpdatedIds
};
