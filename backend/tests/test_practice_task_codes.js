const assert = require('assert');
const path = require('path');
const {
  db,
  seedCodingChallenges,
  ChallengeCatalogLoader,
  loadCodingChallengeCatalogs
} = require('../dist/services/db');
const {
  loadMutationCatalogBaseline,
  compareMutationCatalogToBaseline,
  formatAddedIds
} = require('./mutation_catalog_baseline');

console.log('Testing coding_challenges schema and data integrity...');

// Ensure challenges and task codes are seeded in test DB
seedCodingChallenges();

// 1. Check total count derives from the seeded catalogs (Spec 73: zero hardcoded totals)
const catalogs = loadCodingChallengeCatalogs();
const expectedTotalCount = [
  catalogs.base,
  catalogs.additionalLld,
  catalogs.mutation,
  catalogs.machineCoding,
  catalogs.refactoring
].reduce((sum, list) => sum + list.length, 0);
const totalCount = db.prepare('SELECT count(*) as count FROM coding_challenges').get().count;
console.log(`Total coding challenges in DB: ${totalCount}`);
assert.strictEqual(
  totalCount,
  expectedTotalCount,
  `Expected ${expectedTotalCount} total challenges derived from seeded catalogs`
);

// 2. Check task_code population (TST totals derive from the validated mutation catalog, Spec 73 T09)
const mutationCatalog = ChallengeCatalogLoader.loadMutationChallenges();
const mutationSummary = ChallengeCatalogLoader.loadMutationCatalogSummary();
const baseline = loadMutationCatalogBaseline();
const expectedTstCount = mutationCatalog.length;
const lastTstCode = `TST-${String(expectedTstCount).padStart(2, '0')}`;
assert.strictEqual(mutationSummary.totalChallenges, expectedTstCount, 'Mutation summary total must equal loaded catalog length');
assert.ok(mutationSummary.taskCode.contiguous, 'Derived mutation summary must report contiguous TST codes');
const baselineComparison = compareMutationCatalogToBaseline(mutationCatalog, baseline);
const { failures: baselineFailures, addedIds } = baselineComparison;
console.log(`Derived TST catalog count: ${expectedTstCount} (baseline snapshot: ${baseline.totalChallenges}); ${formatAddedIds(addedIds)}`);
if (baselineFailures.length > 0) {
  for (const failure of baselineFailures) console.error(`  - ${failure}`);
  assert.fail(`Baseline snapshot guard failed with ${baselineFailures.length} violation(s)`);
}

const tstCount = db.prepare("SELECT count(*) as count FROM coding_challenges WHERE task_code LIKE 'TST-%'").get().count;
console.log(`Testing Katas with TST-xx: ${tstCount}`);
assert.strictEqual(tstCount, expectedTstCount, `Expected ${expectedTstCount} TST katas`);

// 2.1 TST codes must be exactly contiguous TST-01..TST-N and match each kata's curriculumOrder (Spec 67 T12)
const tstRows = db.prepare("SELECT task_code, manifest_json FROM coding_challenges WHERE task_code LIKE 'TST-%'").all();
const actualTstCodes = tstRows.map(r => r.task_code).sort();
const expectedTstCodes = Array.from({ length: expectedTstCount }, (_, i) => `TST-${String(i + 1).padStart(2, '0')}`);
assert.deepStrictEqual(actualTstCodes, expectedTstCodes, `TST codes must be exactly contiguous TST-01..${lastTstCode}`);
for (const row of tstRows) {
  const manifest = JSON.parse(row.manifest_json);
  assert.strictEqual(typeof manifest.curriculumOrder, 'number', `Kata ${manifest.id} must declare a numeric curriculumOrder`);
  const expectedCode = `TST-${String(manifest.curriculumOrder).padStart(2, '0')}`;
  assert.strictEqual(row.task_code, expectedCode, `Task code ${row.task_code} must match curriculumOrder ${manifest.curriculumOrder} of ${manifest.id}`);
}
console.log(`TST-01..${lastTstCode} contiguous and aligned with curriculumOrder.`);

const lldCount = db.prepare("SELECT count(*) as count FROM coding_challenges WHERE task_code LIKE 'LLD-%'").get().count;
console.log(`LLD Challenges with LLD-xx: ${lldCount}`);
assert.strictEqual(lldCount, 93, 'Expected 93 challenges with LLD-xx codes (61 Machine Coding + 32 Refactoring)');

const refCount = db.prepare("SELECT count(*) as count FROM coding_challenges WHERE category = 'refactoring_kata'").get().count;
console.log(`Refactoring Katas: ${refCount}`);
assert.strictEqual(refCount, 34, 'Expected 34 Refactoring Katas');

// 3. Check difficulties normalization
const diffs = db.prepare('SELECT DISTINCT difficulty FROM coding_challenges ORDER BY difficulty').all().map(r => r.difficulty);
console.log('Distinct difficulties:', diffs);
assert.deepStrictEqual(diffs, ['Junior', 'Lead', 'Middle', 'Senior'], 'All difficulties must be Title Case');

// 4. Check broken titles were fixed
const broken = db.prepare("SELECT count(*) as count FROM coding_challenges WHERE title LIKE '%\uFFFD%'").get().count;
assert.strictEqual(broken, 0, 'No broken UTF-8 titles should exist');

// 5. Check sample ordering
const firstFive = db.prepare("SELECT task_code, difficulty, title FROM coding_challenges WHERE task_code LIKE 'TST-%' ORDER BY task_code ASC LIMIT 5").all();
console.log('\nFirst 5 TST katas:');
firstFive.forEach(r => console.log(`  ${r.task_code} [${r.difficulty}] ${r.title}`));
assert.strictEqual(firstFive[0].task_code, 'TST-01');
assert.strictEqual(firstFive[0].difficulty, 'Junior');

const firstFiveLld = db.prepare("SELECT task_code, difficulty, title FROM coding_challenges WHERE task_code LIKE 'LLD-%' ORDER BY task_code ASC LIMIT 5").all();
console.log('\nFirst 5 LLD challenges:');
firstFiveLld.forEach(r => console.log(`  ${r.task_code} [${r.difficulty}] ${r.title}`));
assert.strictEqual(firstFiveLld[0].task_code, 'LLD-01');
assert.strictEqual(firstFiveLld[0].difficulty, 'Junior');

console.log('\nAll assertions passed successfully! Database and catalog integrity verified.');
db.close();
