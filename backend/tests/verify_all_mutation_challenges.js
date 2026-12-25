/**
 * Pre-Flight Verification Test for All Mutation Challenges (Spec 57 + Spec 73 T09)
 * Manifest-driven: zero fixed shard/kata totals. Enforces Zero-Stillborn Mutants,
 * CodingChallengeSchema validation, contiguous order/task codes, resolved catalog
 * metadata, thresholds, golden overlays, and baseline snapshot subset guard.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const {
  loadMutationCatalogBaseline,
  compareMutationCatalogToBaseline,
  formatAddedIds,
  formatUpdatedIds
} = require('./mutation_catalog_baseline');

let sharedModule;
try {
  sharedModule = require('@interview-prep/shared');
} catch {
  sharedModule = require('../../shared/dist');
}
const {
  Value,
  CodingChallengeSchema,
  resolveCatalogMeta,
  CATALOG_TIERS,
  CATALOG_CAPABILITY_TIERS,
  findSemanticClassificationViolations
} = sharedModule;
const { applyMutantPatch } = require('../dist/services/sandbox/MutantPatchDecoder');

const SHARD_DIR = path.resolve(__dirname, '../../json/mutation_challenges');

function assertChallengeSchema(challenge) {
  const violations = findSemanticClassificationViolations(challenge);
  if (violations.length > 0) {
    const first = violations[0];
    assert.fail(
      `[CATALOG_SCHEMA_ERROR] SEMANTIC_CLASSIFICATION_INVALID: kata '${first.kataId}' mutant '${first.mutantId}' field '${first.field}' must be a non-empty string`
    );
  }
  assert.ok(
    Value.Check(CodingChallengeSchema, challenge),
    `Challenge '${challenge?.id ?? 'unknown'}' failed CodingChallengeSchema validation`
  );
}

function deriveSummaryFallback(challenges, shardCount) {
  const tiers = {};
  const capabilityTiers = {};
  const archetypeCounts = new Map();
  for (const c of challenges) {
    const meta = resolveCatalogMeta(c);
    tiers[meta.catalogTier] = (tiers[meta.catalogTier] || 0) + 1;
    capabilityTiers[meta.capabilityTier] = (capabilityTiers[meta.capabilityTier] || 0) + 1;
    archetypeCounts.set(meta.archetype, (archetypeCounts.get(meta.archetype) || 0) + 1);
  }
  const sorted = [...challenges].sort((a, b) => (a.curriculumOrder ?? Number.MAX_SAFE_INTEGER) - (b.curriculumOrder ?? Number.MAX_SAFE_INTEGER));
  const orders = sorted.map((c) => c.curriculumOrder);
  const orderContiguous = sorted.length > 0 && orders.every((o, i) => o === i + 1);
  const codes = sorted.map((c, i) => c.taskCode || `TST-${String(c.curriculumOrder ?? i + 1).padStart(2, '0')}`);
  const codesContiguous = sorted.length > 0 && codes.every((code, i) => code === `TST-${String(i + 1).padStart(2, '0')}`);
  return {
    totalChallenges: challenges.length,
    shardCount,
    tiers,
    archetypes: [...archetypeCounts.entries()].map(([id, count]) => ({ id, count })).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    capabilityTiers,
    taskCode: { prefix: 'TST', first: codes[0] || '', last: codes[codes.length - 1] || '', contiguous: codesContiguous && orderContiguous },
    curriculumOrder: { first: orders[0] ?? 0, last: orders[orders.length - 1] ?? 0, contiguous: orderContiguous }
  };
}

function loadCatalog() {
  assert.ok(fs.existsSync(SHARD_DIR) && fs.statSync(SHARD_DIR).isDirectory(), 'json/mutation_challenges directory must exist');
  const shardFiles = fs
    .readdirSync(SHARD_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  assert.ok(shardFiles.length >= 1, 'At least one mutation shard file must be parsed');
  const shardArrays = shardFiles.map((file) => {
    const parsed = JSON.parse(fs.readFileSync(path.join(SHARD_DIR, file), 'utf-8'));
    assert.ok(Array.isArray(parsed), `mutation_challenges/${file} must be a JSON array`);
    return parsed;
  });

  const distLoaderPath = path.resolve(__dirname, '../dist/services/db/ChallengeCatalogLoader.js');
  if (fs.existsSync(distLoaderPath)) {
    const { ChallengeCatalogLoader } = require(distLoaderPath);
    const challenges = ChallengeCatalogLoader.loadMutationChallenges();
    const summary = ChallengeCatalogLoader.loadMutationCatalogSummary();
    const parsedCount = shardArrays.reduce((sum, arr) => sum + arr.length, 0);
    assert.strictEqual(
      challenges.length,
      parsedCount,
      `Loader returned ${challenges.length} katas but shard arrays contain ${parsedCount}`
    );
    return { challenges, summary, shardFiles };
  }

  const challenges = shardArrays.flat();
  for (const challenge of challenges) {
    assertChallengeSchema(challenge);
  }
  return { challenges, summary: deriveSummaryFallback(challenges, shardFiles.length), shardFiles };
}

const { challenges: ALL_MUTATION_CHALLENGES, summary: SUMMARY, shardFiles: SHARD_FILES } = loadCatalog();
const baseline = loadMutationCatalogBaseline();

console.log('========================================================================');
console.log('?? PRE-FLIGHT VERIFICATION: ALL MUTATION CHALLENGES & ZERO-STILLBORN');
console.log('========================================================================\n');

// 1. Manifest-derived counts (no fixed totals)
console.log('Derived catalog summary:');
console.log(`  - Shards parsed: ${SHARD_FILES.length}`);
console.log(`  - Total Challenges: ${SUMMARY.totalChallenges}`);
console.log(`  - Tiers: ${JSON.stringify(SUMMARY.tiers)}`);
console.log(`  - Capability tiers: ${JSON.stringify(SUMMARY.capabilityTiers)}`);
for (const arch of SUMMARY.archetypes) {
  console.log(`  - Archetype ${arch.id}: ${arch.count}`);
}
assert.ok(ALL_MUTATION_CHALLENGES.length > 0, 'Mutation catalog must not be empty');
assert.strictEqual(SUMMARY.shardCount, SHARD_FILES.length, 'summary.shardCount must equal parsed shard count');
assert.strictEqual(SUMMARY.totalChallenges, ALL_MUTATION_CHALLENGES.length, 'summary.totalChallenges must equal loaded katas');
assert.ok(SUMMARY.archetypes.length > 0, 'At least one archetype must be declared');
assert.ok(SUMMARY.archetypes.every((a) => a.count >= 1), 'Every declared archetype must have at least one kata');
assert.strictEqual(SUMMARY.taskCode.contiguous, true, 'Task codes must be contiguous TST-01..TST-N');
assert.strictEqual(SUMMARY.curriculumOrder.contiguous, true, 'curriculumOrder must be contiguous 1..N');
assert.strictEqual(SUMMARY.taskCode.first, 'TST-01', 'First task code must be TST-01');
assert.strictEqual(
  SUMMARY.taskCode.last,
  `TST-${String(SUMMARY.totalChallenges).padStart(2, '0')}`,
  'Last task code must align with total challenge count'
);
assert.strictEqual(SUMMARY.curriculumOrder.first, 1, 'First curriculumOrder must be 1');
assert.strictEqual(SUMMARY.curriculumOrder.last, SUMMARY.totalChallenges, 'Last curriculumOrder must equal total count');

// 1.1 Unique ids/taskCodes, contiguous ordering and code alignment
const orderedChallenges = [...ALL_MUTATION_CHALLENGES].sort(
  (a, b) => (a.curriculumOrder ?? Number.MAX_SAFE_INTEGER) - (b.curriculumOrder ?? Number.MAX_SAFE_INTEGER)
);
const seenIds = new Set();
const seenTaskCodes = new Set();
orderedChallenges.forEach((challenge, index) => {
  assert.ok(challenge.id, `Challenge at order index ${index} must have an id`);
  assert.ok(!seenIds.has(challenge.id), `Duplicate challenge id '${challenge.id}'`);
  seenIds.add(challenge.id);
  assert.strictEqual(
    challenge.curriculumOrder,
    index + 1,
    `Challenge ${challenge.id} must have contiguous curriculumOrder ${index + 1} (got ${challenge.curriculumOrder})`
  );
  const expectedTaskCode = `TST-${String(index + 1).padStart(2, '0')}`;
  // Manifest shards may omit taskCode; the effective code is derived from curriculumOrder.
  const effectiveTaskCode = challenge.taskCode || `TST-${String(challenge.curriculumOrder).padStart(2, '0')}`;
  assert.strictEqual(
    typeof effectiveTaskCode,
    'string',
    `Challenge ${challenge.id} must resolve an explicit taskCode`
  );
  assert.strictEqual(
    effectiveTaskCode,
    expectedTaskCode,
    `Challenge ${challenge.id} taskCode '${effectiveTaskCode}' must align with curriculumOrder (${expectedTaskCode})`
  );
  assert.ok(!seenTaskCodes.has(effectiveTaskCode), `Duplicate taskCode '${effectiveTaskCode}'`);
  seenTaskCodes.add(effectiveTaskCode);

  const meta = resolveCatalogMeta(challenge);
  assert.ok(CATALOG_TIERS.includes(meta.catalogTier), `Challenge ${challenge.id} resolved invalid tier '${meta.catalogTier}'`);
  assert.ok(typeof meta.archetype === 'string' && meta.archetype.length > 0, `Challenge ${challenge.id} resolved empty archetype`);
  assert.ok(
    CATALOG_CAPABILITY_TIERS.includes(meta.capabilityTier),
    `Challenge ${challenge.id} resolved invalid capabilityTier '${meta.capabilityTier}'`
  );
  if (challenge.gradingContract === 'semantic_v2') {
    const instructions = challenge.instructionsMarkdown || '';
    for (const anchor of [
      `Runtime tier: ${meta.capabilityTier}`,
      'RIPR:',
      'Test-double discipline:',
      'Maintainability & determinism:',
      'AI-audit:'
    ]) {
      assert.ok(
        instructions.includes(anchor),
        `Challenge ${challenge.id} prompt must document P8 review rubric anchor '${anchor}'`
      );
    }
  }

  assert.strictEqual(
    typeof challenge.requiredMutationScore,
    'number',
    `Challenge ${challenge.id} must declare an explicit requiredMutationScore`
  );
  assert.ok(
    challenge.requiredMutationScore > 0 && challenge.requiredMutationScore <= 100,
    `Challenge ${challenge.id} requiredMutationScore ${challenge.requiredMutationScore} must be in (0, 100]`
  );
  assert.ok(
    Array.isArray(challenge.referenceSolutionFiles) && challenge.referenceSolutionFiles.length > 0,
    `Challenge ${challenge.id} must embed a non-empty referenceSolutionFiles golden overlay`
  );
  for (const golden of challenge.referenceSolutionFiles) {
    assert.ok(golden.path, `Challenge ${challenge.id} referenceSolutionFiles entry missing path`);
    assert.ok(
      typeof golden.content === 'string' && golden.content.trim().length > 0,
      `Challenge ${challenge.id} referenceSolutionFiles '${golden.path}' must have non-empty content`
    );
  }
});
console.log(`? Curriculum ordering contiguous 1..${orderedChallenges.length}; task codes and resolved metadata valid.`);

// 1.2 Baseline snapshot subset guard (removals/identity changes fail; additions pass and print ADDED)
const { failures: baselineFailures, addedIds, updatedIds } = compareMutationCatalogToBaseline(ALL_MUTATION_CHALLENGES, baseline);
if (baselineFailures.length > 0) {
  console.error('? BASELINE SNAPSHOT FAILURES:');
  for (const failure of baselineFailures) console.error(`  - ${failure}`);
  assert.fail(`Baseline snapshot guard failed with ${baselineFailures.length} violation(s)`);
}
console.log(`? Baseline snapshot guard passed (baseline=${baseline.totalChallenges}). ${formatAddedIds(addedIds)} ${formatUpdatedIds(updatedIds)}`);

// 2. Validate Every Challenge Schema, Structure, and Mutant Integrity
let totalMutantsChecked = 0;
let fullUnitMutantsCount = 0;

for (const challenge of ALL_MUTATION_CHALLENGES) {
  assertChallengeSchema(challenge);
  assert(challenge.id, `Challenge must have an id: ${JSON.stringify(challenge)}`);
  assert(challenge.title, `Challenge ${challenge.id} must have a title`);
  assert(Array.isArray(challenge.workspaceFiles) && challenge.workspaceFiles.length >= 2,
    `Challenge ${challenge.id} must have at least 2 workspace files (production service + test suite)`);
  assert(Array.isArray(challenge.mutants) && challenge.mutants.length >= 1,
    `Challenge ${challenge.id} must have at least 1 mutant`);

  const filePaths = challenge.workspaceFiles.map(f => f.path);
  const workspaceByPath = new Map(challenge.workspaceFiles.map(f => [f.path, f.content]));

  for (const mutant of challenge.mutants) {
    totalMutantsChecked++;
    assert(mutant.id, `Challenge ${challenge.id} mutant missing id`);
    assert(mutant.name, `Challenge ${challenge.id} mutant ${mutant.id} missing name`);
    assert(mutant.file, `Challenge ${challenge.id} mutant ${mutant.id} missing file`);
    assert(filePaths.includes(mutant.file),
      `Challenge ${challenge.id} mutant ${mutant.id} references file '${mutant.file}' which does not exist in workspaceFiles: [${filePaths.join(', ')}]`);

    // Spec 77: either legacy full `mutatedContent` or compact `patch` bound to workspaceFiles base.
    let resolvedContent;
    if (mutant.patch !== undefined) {
      const baseContent = workspaceByPath.get(mutant.file);
      assert(typeof baseContent === 'string',
        `Challenge ${challenge.id} mutant ${mutant.id} patch base '${mutant.file}' missing in workspaceFiles`);
      const decoded = applyMutantPatch(baseContent, mutant.patch);
      assert.ok(decoded.ok,
        `Challenge ${challenge.id} mutant ${mutant.id} patch decode failed: ${decoded.error} (${decoded.detail})`);
      resolvedContent = decoded.content;
    } else {
      assert(mutant.mutatedContent && mutant.mutatedContent.trim().length > 0,
        `Challenge ${challenge.id} mutant ${mutant.id} has empty mutatedContent`);
      resolvedContent = mutant.mutatedContent;
    }

    const isFullUnit = resolvedContent.includes('class ') ||
                       resolvedContent.includes('interface ') ||
                       resolvedContent.includes('record ') ||
                       resolvedContent.includes('enum ');

    assert.ok(
      isFullUnit,
      `Challenge ${challenge.id} mutant ${mutant.id} must be a self-contained full compilation unit (Spec 67: 100% isFullUnit)`
    );
    fullUnitMutantsCount++;
    assert(resolvedContent.includes('class ') || resolvedContent.includes('record ') || resolvedContent.includes('interface '),
      `Challenge ${challenge.id} mutant ${mutant.id} full-unit missing class/record/interface keyword`);
  }
}

assert.strictEqual(
  fullUnitMutantsCount,
  totalMutantsChecked,
  `Spec 67 requires isFullUnit on 100% of mutants (${fullUnitMutantsCount}/${totalMutantsChecked})`
);

console.log(`\n? Checked ${ALL_MUTATION_CHALLENGES.length} challenges with ${totalMutantsChecked} mutants.`);
console.log(`   - Self-contained Full Units: ${fullUnitMutantsCount}`);
console.log('   - Structural, Archetype & TypeBox Contract Integrity: 100% Validated');

// 3. Specifically verify PRIM-01 contract and mutants
const prim01 = ALL_MUTATION_CHALLENGES.find(c => c.id === 'kata_prim_01_scalar_assertions');
assert(prim01, 'PRIM-01 challenge must exist in catalog');
assert.strictEqual(prim01.mutants.length, 2, 'PRIM-01 must have 2 mutants');

const m1 = prim01.mutants.find(m => m.id === 'mutant_prim_01_math');
const m2 = prim01.mutants.find(m => m.id === 'mutant_prim_01_return_zero');
assert(m1, 'PRIM-01 must have mutant_prim_01_math');
assert(m2, 'PRIM-01 must have mutant_prim_01_return_zero');

const resolvePrimMutant = (mutant) => {
  if (mutant.patch !== undefined) {
    const base = prim01.workspaceFiles.find((f) => f.path === mutant.file);
    assert.ok(base, `PRIM-01 mutant ${mutant.id} patch base missing in workspaceFiles`);
    const decoded = applyMutantPatch(base.content, mutant.patch);
    assert.ok(decoded.ok, `PRIM-01 mutant ${mutant.id} patch decode failed: ${decoded.error}`);
    return decoded.content;
  }
  return mutant.mutatedContent;
};
const m1Content = resolvePrimMutant(m1);
const m2Content = resolvePrimMutant(m2);
assert(m1Content.includes('class DiscountCalculator'), 'PRIM-01 mutant 1 must be full class');
assert(m1Content.includes('originalPrice.add(discount)'), 'PRIM-01 mutant 1 must have add mutation');
assert(m2Content.includes('class DiscountCalculator'), 'PRIM-01 mutant 2 must be full class');
assert(m2Content.includes('return BigDecimal.ZERO;'), 'PRIM-01 mutant 2 must have ZERO mutation');

console.log('? PRIM-01 Scalar Assertions verified: both mutants defined as self-contained compilable classes.');
console.log('\n?? ALL PRE-FLIGHT CHECKS PASSED SUCCESSFULLY!\n');
