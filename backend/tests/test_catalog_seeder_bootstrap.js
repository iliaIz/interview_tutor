/**
 * test_catalog_seeder_bootstrap.js
 * In-memory SQLite verification for DatabaseBootstrap, ChallengeCatalogLoader, and CatalogSeeder (Spec 57 / #202).
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { Value, CodingChallengeSchema } = require('@interview-prep/shared');
const { DatabaseBootstrap } = require('../dist/services/db/DatabaseBootstrap');
const { CatalogSeeder } = require('../dist/services/db/CatalogSeeder');
const { ChallengeCatalogLoader, loadCodingChallengeCatalogs } = require('../dist/services/db/ChallengeCatalogLoader');

function runTests() {
  console.log('\n🧪 Running Spec 57 DatabaseBootstrap & CatalogSeeder Verification...');

  // 1. ChallengeCatalogLoader + CodingChallengeSchema TypeBox parity across all 6 JSON catalogs
  const catalogBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'fixtures', 'mutation_catalog_baseline.json'), 'utf-8')
  );
  const loaded = loadCodingChallengeCatalogs();
  assert.strictEqual(loaded.base.length, 7, 'base_challenges.json contains 7 challenges');
  assert.strictEqual(loaded.additionalLld.length, 13, 'additional_lld_challenges.json contains 13 challenges');
  assert.ok(
    loaded.mutation.length >= catalogBaseline.totalChallenges,
    `mutation_challenges/*.json contains at least ${catalogBaseline.totalChallenges} challenges, got ${loaded.mutation.length}`
  );
  assert.strictEqual(loaded.machineCoding.length, 41, 'machine_coding_challenges.json contains 41 challenges');
  assert.strictEqual(loaded.refactoring.length, 32, 'refactoring_challenges.json contains 32 challenges');
  assert.strictEqual(loaded.designPatterns.length, 7, 'design_patterns_challenges.json contains 7 challenges');
  const nonMutationTotal =
    loaded.base.length + loaded.additionalLld.length + loaded.machineCoding.length +
    loaded.refactoring.length + loaded.designPatterns.length;
  assert.strictEqual(
    loaded.all.length,
    nonMutationTotal + loaded.mutation.length,
    'Total loaded challenges equals non-mutation catalogs + loaded mutation catalog'
  );

  for (const item of loaded.all) {
    assert.ok(Value.Check(CodingChallengeSchema, item), `CodingChallengeSchema validates ${item.id}`);
  }
  console.log('  ✅ CatalogLoader validated all 142 JSON challenges via CodingChallengeSchema');

  // 2. DatabaseBootstrap(':memory:') performs zero hidden auth DELETEs
  const memDb = DatabaseBootstrap.createDatabase(':memory:');
  memDb.prepare("INSERT INTO users (id, name, role) VALUES ('user_keep', 'Keep User', 'candidate')").run();
  memDb.prepare("INSERT INTO invite_tokens (id, code_hash, label, user_id, role, is_active) VALUES ('tok_revoked_1', 'hash_revoked_1', 'Revoked Label', 'user_keep', 'candidate', 0)").run();

  // Re-running initSchema must NOT purge auth records silently
  DatabaseBootstrap.initSchema(memDb);
  const keptUsers = memDb.prepare("SELECT id FROM users WHERE id = 'user_keep'").all();
  assert.strictEqual(keptUsers.length, 1, 'DatabaseBootstrap.initSchema executes zero silent auth DELETEs');

  // Explicit cleanupInactiveInvites purges revoked invite tokens & non-master unattached users
  DatabaseBootstrap.cleanupInactiveInvites(memDb);
  const purgedUsers = memDb.prepare("SELECT id FROM users WHERE id = 'user_keep'").all();
  assert.strictEqual(purgedUsers.length, 0, 'DatabaseBootstrap.cleanupInactiveInvites purges inactive users explicitly');
  console.log('  ✅ DatabaseBootstrap separates schema init from explicit cleanupInactiveInvites');

  // 3. Idempotent multi-boot seeding: DP-01..DP-07 must never be overwritten by LLD-xx
  CatalogSeeder.seedAllCatalogs(memDb);
  CatalogSeeder.seedCodingChallenges(memDb); // Simulate standalone re-seed after DP rows exist!
  CatalogSeeder.seedAllCatalogs(memDb);

  const dpRows = memDb.prepare("SELECT id, task_code FROM coding_challenges WHERE category = 'design_patterns' ORDER BY task_code ASC").all();
  assert.strictEqual(dpRows.length, 7, 'Expected 7 Design Patterns challenges');
  assert.deepStrictEqual(
    dpRows.map((r) => r.task_code),
    ['DP-01', 'DP-02', 'DP-03', 'DP-04', 'DP-05', 'DP-06', 'DP-07'],
    'DP-01..DP-07 remain intact after repeated seedCodingChallenges calls'
  );

  const tstRows = memDb.prepare("SELECT id, task_code FROM coding_challenges WHERE track = 'testing_mutation' ORDER BY task_code ASC").all();
  const expectedTstCount = loaded.mutation.length;
  assert.strictEqual(tstRows.length, expectedTstCount, `Expected ${expectedTstCount} TST mutation challenges`);
  assert.strictEqual(tstRows[0].task_code, 'TST-01', 'First TST code is TST-01');
  assert.strictEqual(
    tstRows[expectedTstCount - 1].task_code,
    `TST-${String(expectedTstCount).padStart(2, '0')}`,
    `Last TST code is TST-${String(expectedTstCount).padStart(2, '0')}`
  );

  const lldRows = memDb.prepare("SELECT id, task_code FROM coding_challenges WHERE COALESCE(track, '') NOT IN ('testing_mutation', 'design_patterns') AND COALESCE(category, '') != 'design_patterns' ORDER BY task_code ASC").all();
  assert.strictEqual(lldRows.length, 93, 'Expected 93 LLD challenges with zero DP overlap');
  const lldNumbers = lldRows.map((r) => Number(String(r.task_code).replace('LLD-', ''))).sort((a, b) => a - b);
  assert.strictEqual(lldNumbers[0], 1, 'First LLD code is LLD-01');
  assert.strictEqual(lldNumbers[92], 93, 'Contiguous LLD codes end at LLD-93 with zero gaps');

  memDb.close();
  console.log(`  ✅ Disjoint TST-01..TST-${String(expectedTstCount).padStart(2, '0')}, DP-01..07, LLD-01..93 verified across repeated seeding boots!`);

  // 4. Spec 66 T2: CatalogSeeder.assignDisjointTaskCodes orders testing_mutation by manifest curriculumOrder
  const orderDb = DatabaseBootstrap.createDatabase(':memory:');
  const insertCh = orderDb.prepare(`
    INSERT INTO coding_challenges (id, slug, title, category, track, badge, difficulty, target_stack, time_limit_minutes, short_description, instructions_markdown, manifest_json)
    VALUES (?, ?, ?, 'testing_mutation', 'testing_mutation', 'Testing', ?, 'Java 21', 20, 'Short', 'Inst', ?)
  `);
  insertCh.run('kata_z_unordered', 'kata_z_unordered', 'Unordered Junior', 'Junior', JSON.stringify({ id: 'kata_z_unordered' }));
  insertCh.run('kata_senior_first', 'kata_senior_first', 'First Curriculum', 'Senior', JSON.stringify({ id: 'kata_senior_first', curriculumOrder: 1 }));
  insertCh.run('kata_middle_second', 'kata_middle_second', 'Second Curriculum', 'Middle', JSON.stringify({ id: 'kata_middle_second', curriculumOrder: 2 }));

  CatalogSeeder.assignDisjointTaskCodes(orderDb);
  const ordered = orderDb.prepare("SELECT id, task_code FROM coding_challenges WHERE track = 'testing_mutation' ORDER BY task_code ASC").all();
  assert.deepStrictEqual(
    ordered.map((r) => [r.task_code, r.id]),
    [
      ['TST-01', 'kata_senior_first'],
      ['TST-02', 'kata_middle_second'],
      ['TST-03', 'kata_z_unordered']
    ],
    'assignDisjointTaskCodes must prioritize curriculumOrder ASC before difficulty and id'
  );
  orderDb.close();
  console.log('  ✅ CatalogSeeder curriculumOrder deterministic sorting verified!\n');
}

runTests();
