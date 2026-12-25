'use strict';

/**
 * Spec 81 §4.4 / §6.2: temporary, fail-closed transition allowlist consumed by
 * golden_gate_baseline.js and mutation_catalog_baseline.js. Absence of the
 * allowlist file means zero exceptions (pre-phase fail-closed behavior).
 * Never used by runtime scoring or seeding code. Cognitive limit: <= 350 lines.
 */

const fs = require('fs');
const path = require('path');

const ALLOWLIST_PATH = path.resolve(__dirname, 'fixtures/legacy_migration_allowlist.json');
const ALLOWLIST_SCHEMA_VERSION = 1;
const ALLOWLIST_PHASE = 'legacy_cohort_semantic_v2_migration';
const ALLOWED_S3_LEGACY_UPGRADE_IDS = new Set([
  'kata_test_spring_webmvc_problem_detail',
  'kata_test_jackson_financial_pan_masking'
]);
const GOLDEN_SCORE = 100;

function allowlistError(code, detail) {
  const err = new Error(`${code}: ${detail}`);
  err.code = code;
  return err;
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function validateAllowlistShape(raw) {
  const problems = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return ['allowlist root must be a JSON object'];
  }
  if (raw.schemaVersion !== ALLOWLIST_SCHEMA_VERSION) {
    problems.push(`schemaVersion must be ${ALLOWLIST_SCHEMA_VERSION}`);
  }
  if (raw.phase !== ALLOWLIST_PHASE) {
    problems.push(`phase must be '${ALLOWLIST_PHASE}'`);
  }
  if (!isNonEmptyString(raw.batch)) {
    problems.push('batch must be a non-empty string');
  }
  if (!Array.isArray(raw.allowedKataIds) || raw.allowedKataIds.some((id) => !isNonEmptyString(id))) {
    problems.push('allowedKataIds must be an array of non-empty strings');
  } else {
    const unique = new Set(raw.allowedKataIds);
    if (unique.size !== raw.allowedKataIds.length) problems.push('allowedKataIds must not contain duplicates');
  }
  const changes = raw.allowedSnapshotChanges;
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) {
    problems.push('allowedSnapshotChanges must be an object with catalog and evaluation arrays');
  } else {
    for (const key of ['catalog', 'evaluation']) {
      if (!Array.isArray(changes[key]) || changes[key].some((id) => !isNonEmptyString(id))) {
        problems.push(`allowedSnapshotChanges.${key} must be an array of non-empty strings`);
      }
    }
    if (Array.isArray(changes.catalog) && changes.catalog.length > 0) {
      problems.push('allowedSnapshotChanges.catalog must stay empty (thresholds/identity are frozen)');
    }
    if (Array.isArray(changes.evaluation) && Array.isArray(raw.allowedKataIds)) {
      const allowed = new Set(raw.allowedKataIds);
      for (const id of changes.evaluation) {
        if (!allowed.has(id)) {
          problems.push(`allowedSnapshotChanges.evaluation names '${id}' which is not in allowedKataIds`);
        }
      }
    }
  }
  if (raw.expiresWhenPhaseCloses !== true) {
    problems.push('expiresWhenPhaseCloses must be true');
  }
  return problems;
}

/**
 * Loads and validates the allowlist. Returns null when the file is absent and
 * `required` is false. Malformed files and missing-when-required files throw
 * MIGRATION_ALLOWLIST_MISSING.
 */
function loadAllowlist(allowlistPath = ALLOWLIST_PATH, options = {}) {
  const required = options.required === true;
  if (!fs.existsSync(allowlistPath)) {
    if (required) {
      throw allowlistError('MIGRATION_ALLOWLIST_MISSING', `allowlist file is missing: ${allowlistPath}`);
    }
    return null;
  }
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(allowlistPath, 'utf8'));
  } catch (err) {
    throw allowlistError('MIGRATION_ALLOWLIST_MISSING', `allowlist is not valid JSON (${allowlistPath}): ${err.message}`);
  }
  const problems = validateAllowlistShape(raw);
  if (problems.length > 0) {
    throw allowlistError('MIGRATION_ALLOWLIST_MISSING', `malformed allowlist (${allowlistPath}): ${problems.join('; ')}`);
  }
  return {
    schemaVersion: raw.schemaVersion,
    phase: raw.phase,
    batch: raw.batch,
    allowedKataIds: [...raw.allowedKataIds],
    allowedSnapshotChanges: {
      catalog: [...raw.allowedSnapshotChanges.catalog],
      evaluation: [...raw.allowedSnapshotChanges.evaluation]
    },
    expiresWhenPhaseCloses: true
  };
}

/**
 * Validates that every allowlist entry names a known legacy-cohort candidate:
 * present in the live catalog and baseline snapshot, and never one of the
 * protected non-cohort IDs (U1/U2 handled by Spec 79, or caller-supplied IDs).
 * Returns an array of failure strings prefixed with MIGRATION_ALLOWLIST_UNKNOWN_ID.
 */
function validateAllowlistEntries(allowlist, context = {}) {
  if (!allowlist) return [];
  const knownKataIds = context.knownKataIds instanceof Set ? context.knownKataIds : new Set(context.knownKataIds || []);
  const baselineKataIds = context.baselineKataIds
    ? context.baselineKataIds instanceof Set
      ? context.baselineKataIds
      : new Set(context.baselineKataIds)
    : null;
  const protectedKataIds = context.protectedKataIds
    ? context.protectedKataIds instanceof Set
      ? context.protectedKataIds
      : new Set(context.protectedKataIds)
    : ALLOWED_S3_LEGACY_UPGRADE_IDS;
  const failures = [];
  const allowed = new Set(allowlist.allowedKataIds);
  for (const id of allowlist.allowedKataIds) {
    if (!knownKataIds.has(id)) {
      failures.push(`MIGRATION_ALLOWLIST_UNKNOWN_ID: '${id}' is not present in the loaded catalog`);
    } else if (baselineKataIds && !baselineKataIds.has(id)) {
      failures.push(`MIGRATION_ALLOWLIST_UNKNOWN_ID: '${id}' is not present in the committed baseline snapshot`);
    } else if (protectedKataIds.has(id)) {
      failures.push(`MIGRATION_ALLOWLIST_UNKNOWN_ID: '${id}' is a protected non-cohort kata and can never be allowlisted`);
    }
  }
  for (const id of allowlist.allowedSnapshotChanges.evaluation) {
    if (!allowed.has(id)) {
      failures.push(`MIGRATION_ALLOWLIST_UNKNOWN_ID: allowedSnapshotChanges.evaluation names '${id}' not in allowedKataIds`);
    }
  }
  return failures;
}

/**
 * Spec 81 §4.4 permitted evaluation-row transition for an allowlisted kata.
 * Returns a diffs array (empty means the transition is permitted).
 */
function compareAllowlistedEvaluationRow(row, expected, mutantsCount, goldenScore = GOLDEN_SCORE) {
  if (!row) return ['missing result'];
  const diffs = [];
  if (row.requiredMutationScore !== expected.requiredMutationScore) {
    diffs.push(`requiredMutationScore=${row.requiredMutationScore} expected ${expected.requiredMutationScore}`);
  }
  if (row.status !== 'PASS') diffs.push(`status=${row.status} expected PASS`);
  if (row.goldenScore !== goldenScore) diffs.push(`goldenScore=${row.goldenScore} expected ${goldenScore}`);
  if (typeof mutantsCount !== 'number' || mutantsCount < 1) {
    diffs.push(`mutantsCount=${mutantsCount} must identify the manifest mutant count`);
  } else if (row.goldenKilled !== mutantsCount) {
    diffs.push(`goldenKilled=${row.goldenKilled} expected ${mutantsCount} (mutants.length)`);
  }
  if (row.goldenStillborn !== 0) diffs.push(`goldenStillborn=${row.goldenStillborn} expected 0`);
  if (row.starterStillborn !== 0) diffs.push(`starterStillborn=${row.starterStillborn} expected 0`);
  if (row.scannerVerdict !== 'VALID') diffs.push(`scannerVerdict=${row.scannerVerdict} expected VALID`);
  if (typeof row.starterScore !== 'number' || !(row.starterScore < expected.requiredMutationScore)) {
    diffs.push(`starterScore=${row.starterScore} must be < ${expected.requiredMutationScore}`);
  }
  return diffs;
}

function isAllowlistedId(allowlist, id) {
  return Boolean(allowlist && Array.isArray(allowlist.allowedKataIds) && allowlist.allowedKataIds.includes(id));
}

/**
 * Shared guard helper: resolves the allowlist for a baseline guard call.
 * `options.allowlist` (object|null) wins; otherwise `options.allowlistPath` or
 * the default committed path is loaded. Malformed allowlists become failures.
 */
function resolveGuardAllowlist(options = {}) {
  if (Object.prototype.hasOwnProperty.call(options, 'allowlist')) {
    return { allowlist: options.allowlist || null, failures: [] };
  }
  try {
    const allowlist = loadAllowlist(options.allowlistPath || ALLOWLIST_PATH);
    return { allowlist, failures: [] };
  } catch (err) {
    return { allowlist: null, failures: [err.message] };
  }
}

module.exports = {
  ALLOWLIST_PATH,
  ALLOWLIST_PHASE,
  ALLOWLIST_SCHEMA_VERSION,
  ALLOWED_S3_LEGACY_UPGRADE_IDS,
  loadAllowlist,
  validateAllowlistShape,
  validateAllowlistEntries,
  compareAllowlistedEvaluationRow,
  isAllowlistedId,
  resolveGuardAllowlist
};
