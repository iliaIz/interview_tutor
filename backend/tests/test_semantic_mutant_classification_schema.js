'use strict';

/**
 * Spec 81 T59 acceptance: conditional semantic classification schema.
 * - semantic_v2 manifests reject missing/empty mutatorType/riprStage/faultClass/expectedKillMode
 *   with kata id / mutant id / field detail at the load boundary (no silent default).
 * - legacy manifests (absent or 'legacy_percentage' gradingContract) stay accepted unchanged.
 * - all current manifests pass; Spec 77 representation union is preserved.
 * Cognitive limit: <= 350 lines.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

let sharedModule;
try {
  sharedModule = require('@interview-prep/shared');
} catch {
  sharedModule = require('../../shared/dist');
}
const {
  Value,
  CodingChallengeSchema,
  findSemanticClassificationViolations,
  SEMANTIC_MUTANT_CLASSIFICATION_FIELDS
} = sharedModule;

const SHARD_DIR = path.resolve(__dirname, '../../json/mutation_challenges');
const FIELDS = ['mutatorType', 'riprStage', 'faultClass', 'expectedKillMode'];

function loadAllManifests() {
  return fs
    .readdirSync(SHARD_DIR)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .flatMap((name) => JSON.parse(fs.readFileSync(path.join(SHARD_DIR, name), 'utf8')));
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function assertSchemaRejectsMissingField(semanticKata, field, badValue) {
  const cloneKata = clone(semanticKata);
  const mutant = cloneKata.mutants[0];
  if (badValue === undefined) delete mutant[field];
  else mutant[field] = badValue;
  assert.strictEqual(
    Value.Check(CodingChallengeSchema, cloneKata),
    false,
    `semantic_v2 kata must fail schema when mutant.${field} is ${JSON.stringify(badValue)}`
  );
  const violations = findSemanticClassificationViolations(cloneKata);
  assert.ok(
    violations.some((v) => v.kataId === cloneKata.id && v.mutantId === mutant.id && v.field === field),
    `violation must identify kata '${cloneKata.id}', mutant '${mutant.id}', field '${field}'`
  );
}

function main() {
  assert.deepStrictEqual([...SEMANTIC_MUTANT_CLASSIFICATION_FIELDS], FIELDS, 'exported classification field list must match Spec 81');

  const manifests = loadAllManifests();
  assert.ok(manifests.length > 0, 'mutation catalog must not be empty');
  const semantic = manifests.filter((c) => c.gradingContract === 'semantic_v2');
  const legacy = manifests.filter((c) => c.gradingContract !== 'semantic_v2');
  assert.ok(semantic.length > 0, 'catalog must contain semantic_v2 manifests');
  assert.ok(legacy.length > 0, 'T59 keeps legacy cohort manifests');
  assert.strictEqual(semantic.length + legacy.length, manifests.length, 'contract partition must cover the catalog');

  // 1. Every current manifest stays valid; semantic manifests carry full classification.
  for (const kata of manifests) {
    assert.strictEqual(
      Value.Check(CodingChallengeSchema, kata),
      true,
      `current manifest '${kata.id}' must pass CodingChallengeSchema`
    );
    const violations = findSemanticClassificationViolations(kata);
    assert.deepStrictEqual(violations, [], `current manifest '${kata.id}' must carry complete semantic classification`);
  }

  // 2. Legacy branch: absent or explicit 'legacy_percentage' with optional classification fields.
  const legacySample = clone(legacy[0]);
  assert.strictEqual(Value.Check(CodingChallengeSchema, legacySample), true, 'legacy manifest (absent contract) must pass');
  delete legacySample.gradingContract;
  for (const mutant of legacySample.mutants) {
    for (const field of FIELDS) delete mutant[field];
  }
  assert.strictEqual(Value.Check(CodingChallengeSchema, legacySample), true, 'legacy manifest without classification fields must pass');
  assert.deepStrictEqual(findSemanticClassificationViolations(legacySample), [], 'legacy manifests have no classification violations');
  const explicitLegacy = clone(legacySample);
  explicitLegacy.gradingContract = 'legacy_percentage';
  assert.strictEqual(Value.Check(CodingChallengeSchema, explicitLegacy), true, 'legacy_percentage manifest must pass');
  const legacyWithFields = clone(legacy[0]);
  legacyWithFields.mutants[0].mutatorType = 'LegacyMutator';
  assert.strictEqual(Value.Check(CodingChallengeSchema, legacyWithFields), true, 'legacy optional fields remain accepted');

  // 3. Semantic branch: every classification field required and non-empty (no silent default).
  const semanticKata = semantic[0];
  for (const field of FIELDS) {
    assertSchemaRejectsMissingField(semanticKata, field, undefined);
    assertSchemaRejectsMissingField(semanticKata, field, '');
    assertSchemaRejectsMissingField(semanticKata, field, '   ');
  }

  // 4. Spec 77 representation union preserved on the semantic branch (both/neither fail, one passes).
  const patchSample = semantic.find((k) => k.mutants.some((m) => m.patch !== undefined));
  const fullSample = semantic.find((k) => k.mutants.some((m) => m.mutatedContent !== undefined));
  assert.ok(patchSample && fullSample, 'catalog must exercise both Spec 77 mutant representations');
  const bothRepr = clone(patchSample);
  const patchMutant = bothRepr.mutants.find((m) => m.patch !== undefined);
  patchMutant.mutatedContent = 'class Both {}';
  assert.strictEqual(Value.Check(CodingChallengeSchema, bothRepr), false, 'semantic mutant with both patch and mutatedContent must fail');
  const fullBothRepr = clone(fullSample);
  const fullMutant = fullBothRepr.mutants.find((m) => m.mutatedContent !== undefined);
  fullMutant.patch = { formatVersion: 2, baseSha256: 'x', hunks: [] };
  assert.strictEqual(Value.Check(CodingChallengeSchema, fullBothRepr), false, 'semantic mutant with both representations must fail');

  // 5. Load boundary detail: ChallengeCatalogLoader reports kataId / mutantId / field.
  const distLoaderPath = path.resolve(__dirname, '../dist/services/db/ChallengeCatalogLoader.js');
  assert.ok(fs.existsSync(distLoaderPath), 'backend dist build is required for the load-boundary test');
  const { ChallengeCatalogLoader } = require(distLoaderPath);
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spec81-schema-'));
  try {
    const shardDir = path.join(tempDir, 'mutation_challenges');
    fs.mkdirSync(shardDir, { recursive: true });
    const broken = clone(semanticKata);
    const brokenMutant = broken.mutants[0];
    delete brokenMutant.riprStage;
    fs.writeFileSync(path.join(shardDir, '01_broken.json'), JSON.stringify([broken]), 'utf8');
    assert.throws(
      () => ChallengeCatalogLoader.loadMutationChallenges(tempDir),
      (err) => {
        const message = String(err && err.message ? err.message : err);
        return (
          message.includes('SEMANTIC_CLASSIFICATION_INVALID') &&
          message.includes(`kata '${broken.id}'`) &&
          message.includes(`mutant '${brokenMutant.id}'`) &&
          message.includes("field 'riprStage'")
        );
      },
      'loader must fail with kataId/mutantId/field detail'
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  console.log(`✅ Spec 81 conditional semantic classification schema: ${semantic.length} semantic + ${legacy.length} legacy manifests verified.`);
}

main();
