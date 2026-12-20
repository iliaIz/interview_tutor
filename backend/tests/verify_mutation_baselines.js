/**
 * Deterministic Golden Baseline Fixture Verifier (Spec 73 T01 / #286).
 *
 * Purely deterministic: validates the two committed baseline fixtures WITHOUT running the
 * golden gate or any sandbox daemon:
 *
 *   1. backend/tests/fixtures/mutation_catalog_baseline.json    — Spec 73 §4.6 shape + exact 42 IDs
 *   2. backend/tests/fixtures/mutation_evaluation_baseline.json — Spec 72 §3 per-kata fields
 *
 * It also cross-checks that every baseline kata still exists in the current mutation catalog with
 * the same curriculumOrder and requiredMutationScore (added katas are reported as `ADDED`, never
 * silently ignored). Shape + coverage only; produced from untouched `main @ fcdc269`.
 *
 * Cognitive limit: <= 350 lines.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const {
  CAPTURED_FROM_COMMIT,
  CATALOG_BASELINE_FILE,
  EVALUATION_BASELINE_FILE,
  EXPECTED_KATA_COUNT: EXPECTED_BASELINE_KATAS,
  EXPECTED_SHARD_COUNT: EXPECTED_BASELINE_SHARDS,
  TESTING_L3_ARCHETYPES,
  VALID_TIERS
} = require('./mutationBaselineSupport');

const ROOT_DIR = path.resolve(__dirname, '../..');
const FIXTURES_DIR = path.resolve(__dirname, 'fixtures');
const CATALOG_BASELINE_PATH = path.join(FIXTURES_DIR, CATALOG_BASELINE_FILE);
const EVALUATION_BASELINE_PATH = path.join(FIXTURES_DIR, EVALUATION_BASELINE_FILE);
const SHARDS_DIR = path.join(ROOT_DIR, 'json/mutation_challenges');

const L3_ARCHETYPES = TESTING_L3_ARCHETYPES.map((rule) => rule.id);
const EXPECTED_TIER_COUNTS = { L0: 6, L1: 6, L3: 30 };
const EXPECTED_ARCHETYPE_COUNTS = {
  l0_primitives: 6,
  l1_reverse: 6,
  legacy: 5,
  junit5: 5,
  mockito: 5,
  fsm: 5,
  concurrency: 5,
  archunit: 5
};
const CATALOG_ENTRY_KEYS = ['id', 'taskCode', 'curriculumOrder', 'catalogTier', 'archetype', 'requiredMutationScore'];
const EVALUATION_ENTRY_KEYS = [
  'id',
  'starterScore',
  'goldenScore',
  'starterKilled',
  'starterStillborn',
  'goldenKilled',
  'goldenStillborn',
  'scannerVerdict',
  'requiredMutationScore'
];

function readJsonFixture(filePath, label) {
  assert.ok(fs.existsSync(filePath), `${label} fixture is missing: ${filePath}`);
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch (err) {
    assert.fail(`${label} fixture is not valid JSON (${filePath}): ${err.message}`);
  }
}

function loadCurrentMutationCatalog() {
  const distLoaderPath = path.resolve(__dirname, '../dist/services/db/ChallengeCatalogLoader.js');
  if (fs.existsSync(distLoaderPath)) {
    const { ChallengeCatalogLoader } = require(distLoaderPath);
    return ChallengeCatalogLoader.loadMutationChallenges();
  }
  assert.ok(
    fs.existsSync(SHARDS_DIR) && fs.statSync(SHARDS_DIR).isDirectory(),
    `Missing mutation shard directory: ${SHARDS_DIR}`
  );
  const shardFiles = fs
    .readdirSync(SHARDS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  assert.ok(shardFiles.length > 0, `No mutation shard JSON files found in ${SHARDS_DIR}`);
  return shardFiles.flatMap((shard) => {
    const items = JSON.parse(fs.readFileSync(path.join(SHARDS_DIR, shard), 'utf-8'));
    assert.ok(Array.isArray(items), `mutation_challenges/${shard} must be a JSON array`);
    return items;
  });
}

function assertNonNegativeInteger(value, label) {
  assert.ok(
    Number.isInteger(value) && value >= 0,
    `${label} must be a non-negative integer (got ${JSON.stringify(value)})`
  );
}

function assertScore(value, label) {
  assert.ok(
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100,
    `${label} must be a finite number in [0, 100] (got ${JSON.stringify(value)})`
  );
}

function verifyCatalogBaseline(baseline) {
  assert.ok(baseline && typeof baseline === 'object' && !Array.isArray(baseline), 'catalog baseline must be a JSON object');
  assert.strictEqual(baseline.schemaVersion, 1, 'catalog baseline schemaVersion must be 1');
  assert.strictEqual(baseline.capturedFromCommit, CAPTURED_FROM_COMMIT, `catalog baseline capturedFromCommit must be '${CAPTURED_FROM_COMMIT}'`);
  assert.strictEqual(baseline.shardCount, EXPECTED_BASELINE_SHARDS, `catalog baseline shardCount must be ${EXPECTED_BASELINE_SHARDS}`);
  assert.strictEqual(baseline.totalChallenges, EXPECTED_BASELINE_KATAS, `catalog baseline totalChallenges must be ${EXPECTED_BASELINE_KATAS}`);
  assert.ok(Array.isArray(baseline.katas), 'catalog baseline katas must be an array');
  assert.strictEqual(baseline.katas.length, EXPECTED_BASELINE_KATAS, `catalog baseline must contain exactly ${EXPECTED_BASELINE_KATAS} katas`);

  const seenIds = new Set();
  const tierCounts = {};
  const archetypeCounts = {};

  baseline.katas.forEach((entry, index) => {
    const label = `catalog baseline katas[${index}] (${entry && entry.id})`;
    assert.ok(entry && typeof entry === 'object' && !Array.isArray(entry), `${label} must be an object`);
    assert.deepStrictEqual(
      Object.keys(entry).sort(),
      [...CATALOG_ENTRY_KEYS].sort(),
      `${label} fields must match Spec 73 §4.6 exactly`
    );
    assert.ok(typeof entry.id === 'string' && entry.id.startsWith('kata_'), `${label} id must be a kata_* string`);
    assert.ok(!seenIds.has(entry.id), `${label} duplicate id`);
    seenIds.add(entry.id);

    assert.strictEqual(
      entry.curriculumOrder,
      index + 1,
      `${label} curriculumOrder must be contiguous 1..${EXPECTED_BASELINE_KATAS} at index ${index}`
    );
    assert.strictEqual(
      entry.taskCode,
      `TST-${String(entry.curriculumOrder).padStart(2, '0')}`,
      `${label} taskCode must equal TST-${String(entry.curriculumOrder).padStart(2, '0')}`
    );
    assert.ok(VALID_TIERS.includes(entry.catalogTier), `${label} invalid catalogTier ${JSON.stringify(entry.catalogTier)}`);
    assert.ok(
      typeof entry.archetype === 'string' && entry.archetype.length > 0 && entry.archetype !== 'all',
      `${label} must resolve a concrete (non-'all') archetype`
    );
    assert.ok(
      typeof entry.requiredMutationScore === 'number' && entry.requiredMutationScore > 0 && entry.requiredMutationScore <= 100,
      `${label} requiredMutationScore must be in (0, 100] (got ${JSON.stringify(entry.requiredMutationScore)})`
    );

    if (entry.id.startsWith('kata_prim_')) {
      assert.strictEqual(entry.catalogTier, 'L0', `${label} legacy kata_prim_* must resolve catalogTier L0`);
      assert.strictEqual(entry.archetype, 'l0_primitives', `${label} legacy kata_prim_* must resolve archetype l0_primitives`);
    } else if (entry.id.startsWith('kata_rev_')) {
      assert.strictEqual(entry.catalogTier, 'L1', `${label} legacy kata_rev_* must resolve catalogTier L1`);
      assert.strictEqual(entry.archetype, 'l1_reverse', `${label} legacy kata_rev_* must resolve archetype l1_reverse`);
    } else if (entry.id.startsWith('kata_test_')) {
      assert.strictEqual(entry.catalogTier, 'L3', `${label} legacy kata_test_* must resolve catalogTier L3`);
      assert.ok(L3_ARCHETYPES.includes(entry.archetype), `${label} legacy kata_test_* must resolve one of ${L3_ARCHETYPES.join(', ')} (got ${entry.archetype})`);
    } else {
      assert.fail(`${label} has an unknown legacy ID prefix`);
    }

    tierCounts[entry.catalogTier] = (tierCounts[entry.catalogTier] || 0) + 1;
    archetypeCounts[entry.archetype] = (archetypeCounts[entry.archetype] || 0) + 1;
  });

  assert.deepStrictEqual(tierCounts, EXPECTED_TIER_COUNTS, 'catalog baseline tier distribution must be 6 L0 + 6 L1 + 30 L3');
  assert.deepStrictEqual(
    archetypeCounts,
    EXPECTED_ARCHETYPE_COUNTS,
    'catalog baseline archetype distribution must be 6 l0_primitives + 6 l1_reverse + 5 per L3 archetype'
  );

  return { seenIds, tierCounts, archetypeCounts };
}

function verifyEvaluationBaseline(baseline, catalogBaseline) {
  assert.ok(baseline && typeof baseline === 'object' && !Array.isArray(baseline), 'evaluation baseline must be a JSON object');
  assert.strictEqual(baseline.schemaVersion, 1, 'evaluation baseline schemaVersion must be 1');
  assert.strictEqual(baseline.capturedFromCommit, CAPTURED_FROM_COMMIT, `evaluation baseline capturedFromCommit must be '${CAPTURED_FROM_COMMIT}'`);
  assert.strictEqual(baseline.totalKatas, EXPECTED_BASELINE_KATAS, `evaluation baseline totalKatas must be ${EXPECTED_BASELINE_KATAS}`);
  assert.ok(Array.isArray(baseline.katas), 'evaluation baseline katas must be an array');
  assert.strictEqual(baseline.katas.length, EXPECTED_BASELINE_KATAS, `evaluation baseline must contain exactly ${EXPECTED_BASELINE_KATAS} katas`);

  const catalogIds = catalogBaseline.katas.map((k) => k.id);
  const evaluationIds = baseline.katas.map((k) => k && k.id);
  assert.deepStrictEqual(evaluationIds, catalogIds, 'evaluation baseline IDs and order must equal catalog baseline IDs and order');

  baseline.katas.forEach((entry, index) => {
    const catalogEntry = catalogBaseline.katas[index];
    const label = `evaluation baseline katas[${index}] (${entry && entry.id})`;
    assert.ok(entry && typeof entry === 'object' && !Array.isArray(entry), `${label} must be an object`);
    assert.deepStrictEqual(
      Object.keys(entry).sort(),
      [...EVALUATION_ENTRY_KEYS].sort(),
      `${label} fields must match Spec 72 §3 exactly`
    );
    assert.strictEqual(entry.id, catalogEntry.id, `${label} id must match catalog baseline`);

    assertScore(entry.starterScore, `${label}.starterScore`);
    assertScore(entry.goldenScore, `${label}.goldenScore`);
    assertNonNegativeInteger(entry.starterKilled, `${label}.starterKilled`);
    assertNonNegativeInteger(entry.starterStillborn, `${label}.starterStillborn`);
    assertNonNegativeInteger(entry.goldenKilled, `${label}.goldenKilled`);
    assertNonNegativeInteger(entry.goldenStillborn, `${label}.goldenStillborn`);

    assert.strictEqual(entry.goldenScore, 100, `${label}.goldenScore must be 100 at ${CAPTURED_FROM_COMMIT}`);
    assert.strictEqual(entry.starterStillborn, 0, `${label}.starterStillborn must be 0 at ${CAPTURED_FROM_COMMIT}`);
    assert.strictEqual(entry.goldenStillborn, 0, `${label}.goldenStillborn must be 0 at ${CAPTURED_FROM_COMMIT}`);
    assert.ok(
      entry.scannerVerdict === 'VALID' || entry.scannerVerdict === 'INVALID',
      `${label}.scannerVerdict must be VALID or INVALID (got ${JSON.stringify(entry.scannerVerdict)})`
    );
    assert.strictEqual(entry.scannerVerdict, 'VALID', `${label}.scannerVerdict must be VALID at ${CAPTURED_FROM_COMMIT}`);
    assert.strictEqual(
      entry.requiredMutationScore,
      catalogEntry.requiredMutationScore,
      `${label}.requiredMutationScore must match catalog baseline`
    );
    assert.ok(
      entry.starterScore < entry.requiredMutationScore,
      `${label}.starterScore (${entry.starterScore}) must be < requiredMutationScore (${entry.requiredMutationScore})`
    );
    assert.ok(entry.goldenKilled >= 1, `${label}.goldenKilled must be >= 1`);
    assert.ok(
      entry.starterKilled <= entry.goldenKilled,
      `${label}.starterKilled (${entry.starterKilled}) must be <= goldenKilled (${entry.goldenKilled})`
    );
  });
}

function verifyAgainstCurrentCatalog(catalogBaseline) {
  const current = loadCurrentMutationCatalog();
  const currentById = new Map(current.map((c) => [c.id, c]));
  const baselineIds = new Set(catalogBaseline.katas.map((k) => k.id));

  for (const entry of catalogBaseline.katas) {
    const live = currentById.get(entry.id);
    assert.ok(live, `Baseline kata '${entry.id}' is missing from the current mutation catalog`);
    assert.strictEqual(
      live.curriculumOrder,
      entry.curriculumOrder,
      `Baseline kata '${entry.id}' curriculumOrder drifted: baseline=${entry.curriculumOrder}, current=${live.curriculumOrder}`
    );
    assert.strictEqual(
      live.requiredMutationScore,
      entry.requiredMutationScore,
      `Baseline kata '${entry.id}' requiredMutationScore drifted: baseline=${entry.requiredMutationScore}, current=${live.requiredMutationScore}`
    );
  }

  const added = current.filter((c) => !baselineIds.has(c.id)).map((c) => c.id);
  assert.ok(
    current.length >= EXPECTED_BASELINE_KATAS,
    `Current mutation catalog has ${current.length} katas, below baseline ${EXPECTED_BASELINE_KATAS}`
  );
  return { currentCount: current.length, added };
}

function main() {
  console.log('========================================================================');
  console.log('🧪 VERIFY GOLDEN BASELINE FIXTURES (Spec 73 T01 / Spec 72 §3)');
  console.log('========================================================================');

  const catalogBaseline = readJsonFixture(CATALOG_BASELINE_PATH, 'catalog baseline');
  const evaluationBaseline = readJsonFixture(EVALUATION_BASELINE_PATH, 'evaluation baseline');

  const { tierCounts, archetypeCounts } = verifyCatalogBaseline(catalogBaseline);
  verifyEvaluationBaseline(evaluationBaseline, catalogBaseline);
  const { currentCount, added } = verifyAgainstCurrentCatalog(catalogBaseline);

  console.log(`✅ Catalog baseline: ${catalogBaseline.katas.length} katas, ${catalogBaseline.shardCount} shards, capturedFromCommit=${catalogBaseline.capturedFromCommit}`);
  console.log(`   Tiers: ${Object.entries(tierCounts).map(([k, v]) => `${k}=${v}`).join(', ')}`);
  console.log(`   Archetypes: ${Object.entries(archetypeCounts).map(([k, v]) => `${k}=${v}`).join(', ')}`);
  console.log(`✅ Evaluation baseline: ${evaluationBaseline.katas.length} katas shaped per Spec 72 §3 (golden=100, stillborn=0, scannerVerdict=VALID)`);
  console.log(`✅ Current catalog: ${currentCount} katas; ${added.length} ADDED vs baseline${added.length ? `: ${added.join(', ')}` : ''}`);
  console.log('🎉 GOLDEN BASELINE FIXTURES VERIFIED SUCCESSFULLY!');
}

try {
  main();
} catch (err) {
  console.error(`❌ GOLDEN BASELINE VERIFICATION FAILED: ${err && err.message ? err.message : err}`);
  process.exit(1);
}
