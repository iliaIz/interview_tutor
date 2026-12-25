'use strict';

/**
 * Spec 81 T59 acceptance tests: transition allowlist fail-closed guards,
 * permitted evaluation-row transition predicate, and cohort derivation.
 * Uses real committed fixtures plus real catalog/snapshots.
 * Cognitive limit: <= 350 lines.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  ALLOWLIST_PATH,
  ALLOWLIST_PHASE,
  loadAllowlist,
  validateAllowlistEntries,
  compareAllowlistedEvaluationRow
} = require('./legacy_migration_allowlist');
const { compareGoldenGateResultsToBaseline } = require('./golden_gate_baseline');
const {
  loadMutationCatalogBaseline,
  compareMutationCatalogToBaseline
} = require('./mutation_catalog_baseline');
const verifier = require('./verify_legacy_migration');

const PROTECTED_ID = 'kata_test_spring_webmvc_problem_detail';

function makeAllowlist(ids, evaluation = ids) {
  return {
    schemaVersion: 1,
    phase: ALLOWLIST_PHASE,
    batch: 'test-batch',
    allowedKataIds: [...ids],
    allowedSnapshotChanges: { catalog: [], evaluation: [...evaluation] },
    expiresWhenPhaseCloses: true
  };
}

function tempFile(name, content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spec81-verifier-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, content, 'utf8');
  return { dir, file };
}

function expectAllowlistError(fn, code) {
  assert.throws(fn, (err) => err && err.code === code && String(err.message).includes(code));
}

function testAllowlistParserAndEntries() {
  const committed = loadAllowlist(ALLOWLIST_PATH);
  assert.ok(committed && Array.isArray(committed.allowedKataIds), 'committed allowlist scaffold must load');
  assert.deepStrictEqual(committed.allowedSnapshotChanges.catalog, [], 'catalog changes must stay empty');
  assert.strictEqual(loadAllowlist(path.join(__dirname, 'fixtures', 'no_such_allowlist.json')), null, 'absent allowlist => null');
  expectAllowlistError(
    () => loadAllowlist(path.join(__dirname, 'fixtures', 'no_such_allowlist.json'), { required: true }),
    'MIGRATION_ALLOWLIST_MISSING'
  );
  const badJson = tempFile('bad.json', '{ not json');
  const badShape = tempFile(
    'shape.json',
    JSON.stringify({ ...makeAllowlist([], []), allowedSnapshotChanges: { catalog: ['kata_x'], evaluation: [] } })
  );
  const badEval = tempFile('eval.json', JSON.stringify({ ...makeAllowlist([], ['kata_y']) }));
  const noExpire = tempFile('expire.json', JSON.stringify({ ...makeAllowlist([], []), expiresWhenPhaseCloses: false }));
  try {
    expectAllowlistError(() => loadAllowlist(badJson.file), 'MIGRATION_ALLOWLIST_MISSING');
    expectAllowlistError(() => loadAllowlist(badShape.file), 'MIGRATION_ALLOWLIST_MISSING');
    expectAllowlistError(() => loadAllowlist(badEval.file), 'MIGRATION_ALLOWLIST_MISSING');
    expectAllowlistError(() => loadAllowlist(noExpire.file), 'MIGRATION_ALLOWLIST_MISSING');
  } finally {
    for (const t of [badJson, badShape, badEval, noExpire]) fs.rmSync(t.dir, { recursive: true, force: true });
  }

  const known = new Set(['kata_known', PROTECTED_ID]);
  const baseline = new Set(['kata_known', PROTECTED_ID]);
  const unknown = validateAllowlistEntries(makeAllowlist(['kata_missing'], ['kata_missing']), {
    knownKataIds: known,
    baselineKataIds: baseline
  });
  assert.ok(unknown.length > 0 && unknown[0].includes('MIGRATION_ALLOWLIST_UNKNOWN_ID'));
  const notBaseline = validateAllowlistEntries(makeAllowlist(['kata_new'], ['kata_new']), {
    knownKataIds: new Set(['kata_new']),
    baselineKataIds: baseline
  });
  assert.ok(notBaseline.some((f) => f.includes('MIGRATION_ALLOWLIST_UNKNOWN_ID')));
  const protectedFail = validateAllowlistEntries(makeAllowlist([PROTECTED_ID], [PROTECTED_ID]), {
    knownKataIds: known,
    baselineKataIds: baseline
  });
  assert.ok(protectedFail.some((f) => f.includes('MIGRATION_ALLOWLIST_UNKNOWN_ID')));
  assert.deepStrictEqual(
    validateAllowlistEntries(makeAllowlist(['kata_known'], ['kata_known']), { knownKataIds: known, baselineKataIds: baseline }),
    [],
    'known non-protected allowlisted id must pass'
  );
  const evalOutside = validateAllowlistEntries(
    { ...makeAllowlist(['kata_known'], ['kata_known']), allowedSnapshotChanges: { catalog: [], evaluation: ['kata_other'] } },
    { knownKataIds: known, baselineKataIds: baseline }
  );
  assert.ok(evalOutside.some((f) => f.includes('MIGRATION_ALLOWLIST_UNKNOWN_ID')));
}

function testPermittedTransitionPredicate() {
  const expected = { id: 'kata_a', requiredMutationScore: 100 };
  const goodRow = {
    id: 'kata_a',
    status: 'PASS',
    starterScore: 55,
    goldenScore: 100,
    goldenKilled: 3,
    goldenStillborn: 0,
    starterStillborn: 0,
    scannerVerdict: 'VALID',
    requiredMutationScore: 100
  };
  assert.deepStrictEqual(compareAllowlistedEvaluationRow(goodRow, expected, 3), []);
  const cases = [
    [{ ...goodRow, requiredMutationScore: 90 }, 3, /requiredMutationScore/],
    [{ ...goodRow, status: 'FAIL' }, 3, /status/],
    [{ ...goodRow, goldenScore: 90 }, 3, /goldenScore/],
    [{ ...goodRow, goldenKilled: 2 }, 3, /goldenKilled/],
    [{ ...goodRow, goldenStillborn: 1 }, 3, /goldenStillborn/],
    [{ ...goodRow, starterStillborn: 1 }, 3, /starterStillborn/],
    [{ ...goodRow, scannerVerdict: 'INVALID' }, 3, /scannerVerdict/],
    [{ ...goodRow, starterScore: 100 }, 3, /starterScore/],
    [goodRow, null, /mutantsCount/]
  ];
  for (const [row, mutantsCount, pattern] of cases) {
    const diffs = compareAllowlistedEvaluationRow(row, expected, mutantsCount);
    assert.ok(diffs.some((d) => pattern.test(d)), `expected diff matching ${pattern} for ${JSON.stringify(row)}`);
  }
}

function testCohortDerivation() {
  const manifests = [
    { id: 'kata_sem', curriculumOrder: 1, gradingContract: 'semantic_v2' },
    { id: 'kata_legacy_b', curriculumOrder: 3 },
    { id: 'kata_legacy_a', curriculumOrder: 2, gradingContract: 'legacy_percentage' }
  ];
  const legacy = verifier.deriveLegacyCohort(manifests);
  assert.deepStrictEqual(legacy.map((k) => k.id), ['kata_legacy_a', 'kata_legacy_b'], 'legacy cohort ordered by curriculumOrder');
}

function goldenResult(overrides = {}) {
  const base = {
    id: 'kata_a',
    order: 1,
    status: 'PASS',
    requiredMutationScore: 100,
    mutantsCount: 2,
    starterScore: 50,
    goldenScore: 100,
    starterKilled: 1,
    goldenKilled: 2,
    starterStillborn: 0,
    goldenStillborn: 0,
    starterScanner: 'VALID',
    goldenScanner: 'VALID',
    ...overrides
  };
  return {
    id: base.id,
    order: base.order,
    status: base.status,
    requiredMutationScore: base.requiredMutationScore,
    mutantsCount: base.mutantsCount,
    passes: [
      { pass: 'starter', score: base.starterScore, killed: base.starterKilled, stillborn: base.starterStillborn, scannerVerdict: base.starterScanner, latencyMs: 1 },
      { pass: 'golden', score: base.goldenScore, killed: base.goldenKilled, stillborn: base.goldenStillborn, scannerVerdict: base.goldenScanner, latencyMs: 1 }
    ]
  };
}

function expectedRow(id, order = 1, overrides = {}) {
  return {
    id,
    curriculumOrder: order,
    starterScore: 50,
    goldenScore: 100,
    starterKilled: 1,
    goldenKilled: 2,
    starterStillborn: 0,
    goldenStillborn: 0,
    scannerVerdict: 'VALID',
    requiredMutationScore: 100,
    ...overrides
  };
}

function testGoldenGateGuard() {
  const baseline = { capturedFromCommit: 'test', katas: [expectedRow('kata_a'), expectedRow('kata_b', 2)] };
  const results = [goldenResult({ id: 'kata_a' }), goldenResult({ id: 'kata_b', order: 2 })];

  assert.strictEqual(compareGoldenGateResultsToBaseline(results, baseline, { allowlist: null }).ok, true, 'no allowlist + identical rows passes');
  const changed = compareGoldenGateResultsToBaseline(
    [goldenResult({ id: 'kata_a', starterScore: 55 }), results[1]],
    baseline,
    { allowlist: null }
  );
  assert.strictEqual(changed.ok, false, 'non-allowlisted diff fails');
  assert.ok(changed.failures.some((f) => f.includes('kata_a') && f.includes('starterScore=55 expected 50')));

  const allowA = makeAllowlist(['kata_a']);
  const permitted = compareGoldenGateResultsToBaseline(
    [goldenResult({ id: 'kata_a', starterScore: 55 }), results[1]],
    baseline,
    { allowlist: allowA }
  );
  assert.strictEqual(permitted.ok, true, 'allowlisted permitted transition passes');
  const outside = compareGoldenGateResultsToBaseline(
    [results[0], goldenResult({ id: 'kata_b', order: 2, starterScore: 60 })],
    baseline,
    { allowlist: allowA }
  );
  assert.strictEqual(outside.ok, false, 'diff on a non-allowlisted row still fails');
  assert.ok(outside.failures.some((f) => f.startsWith('kata_b:')));
  const badTransition = compareGoldenGateResultsToBaseline(
    [goldenResult({ id: 'kata_a', mutantsCount: 3, goldenKilled: 2 }), results[1]],
    baseline,
    { allowlist: allowA }
  );
  assert.strictEqual(badTransition.ok, false, 'allowlisted row violating permitted predicate fails');
  assert.ok(badTransition.failures.some((f) => f.includes('goldenKilled=2 expected 3')));
  const noCount = compareGoldenGateResultsToBaseline(
    [goldenResult({ id: 'kata_a', starterScore: 55, mutantsCount: undefined }), results[1]],
    baseline,
    { allowlist: allowA }
  );
  assert.strictEqual(noCount.ok, false, 'allowlisted row without mutantsCount fails closed');
  const unknown = compareGoldenGateResultsToBaseline(results, baseline, {
    allowlist: makeAllowlist(['kata_missing'], [])
  });
  assert.ok(unknown.failures.some((f) => f.includes('MIGRATION_ALLOWLIST_UNKNOWN_ID')));
  const protectedBaseline = { capturedFromCommit: 'test', katas: [expectedRow(PROTECTED_ID)] };
  const protectedResult = compareGoldenGateResultsToBaseline(
    [goldenResult({ id: PROTECTED_ID })],
    protectedBaseline,
    { allowlist: makeAllowlist([PROTECTED_ID]) }
  );
  assert.ok(protectedResult.failures.some((f) => f.includes('MIGRATION_ALLOWLIST_UNKNOWN_ID')));
  const temp = tempFile('bad.json', 'nope');
  try {
    const missing = compareGoldenGateResultsToBaseline(results, baseline, { allowlistPath: temp.file });
    assert.ok(missing.failures.some((f) => f.includes('MIGRATION_ALLOWLIST_MISSING')));
  } finally {
    fs.rmSync(temp.dir, { recursive: true, force: true });
  }
}

function testCatalogGuard() {
  const distLoaderPath = path.resolve(__dirname, '../dist/services/db/ChallengeCatalogLoader.js');
  const { ChallengeCatalogLoader } = require(distLoaderPath);
  const catalog = ChallengeCatalogLoader.loadMutationChallenges();
  const baseline = loadMutationCatalogBaseline();
  assert.deepStrictEqual(compareMutationCatalogToBaseline(catalog, baseline, { allowlist: null }).failures, []);
  const committed = compareMutationCatalogToBaseline(catalog, baseline);
  assert.deepStrictEqual(committed.failures, [], 'committed scaffold allowlist must not weaken catalog guard');

  const unknown = compareMutationCatalogToBaseline(catalog, baseline, {
    allowlist: makeAllowlist(['kata_missing_not_in_catalog'], [])
  });
  assert.ok(unknown.failures.some((f) => f.includes('MIGRATION_ALLOWLIST_UNKNOWN_ID')));
  const temp = tempFile('bad.json', JSON.stringify({ schemaVersion: 1 }));
  try {
    const malformed = compareMutationCatalogToBaseline(catalog, baseline, { allowlistPath: temp.file });
    assert.ok(malformed.failures.some((f) => f.includes('MIGRATION_ALLOWLIST_MISSING')));
  } finally {
    fs.rmSync(temp.dir, { recursive: true, force: true });
  }
  const target = catalog[0];
  const changedScore = target.requiredMutationScore === 42 ? 43 : 42;
  const changedCatalog = catalog.map((k) => (k.id === target.id ? { ...k, requiredMutationScore: changedScore } : k));
  const changed = compareMutationCatalogToBaseline(changedCatalog, baseline, { allowlist: null });
  assert.ok(
    changed.failures.some((f) => f.includes(target.id) && f.includes('requiredMutationScore changed')),
    'any catalog-row change must fail even with an allowlist'
  );
}

testAllowlistParserAndEntries();
testPermittedTransitionPredicate();
testCohortDerivation();
testGoldenGateGuard();
testCatalogGuard();
console.log('✅ Spec 81 legacy migration allowlist, guard, and predicate tests passed.');

module.exports = { makeAllowlist };
