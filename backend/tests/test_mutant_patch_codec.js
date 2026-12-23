// Spec 77 T10/T23: mutant union, TS/Java shared vectors, normalizeMutants, real-wire scenarios.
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
const { Value, CodingChallengeSchema, ChallengeMutantSchema } = sharedModule;

const {
  applyMutantPatch,
  normalizeMutants,
  sha256Base16
} = require('../dist/services/sandbox/MutantPatchDecoder');
const { JvmMutationEngine } = require('../dist/services/sandbox/JvmMutationEngine');
const { JvmExecutionService } = require('../dist/services/sandbox/JvmExecutionService');
const { JvmDaemonClient } = require('../dist/services/sandbox/JvmDaemonClient');
const { ChallengeCatalogLoader } = require('../dist/services/db/ChallengeCatalogLoader');
const vectors = require('./fixtures/mutant_patch_vectors.json');

const CALC = vectors.bases.calculator;
const DRIFTED = vectors.bases.calculatorDrifted;
const CALC_SHA = 'b29404b4e5ff8ebb';
const CALC_FILE = 'src/main/java/com/example/Calculator.java';
const CALC_TEST_FILE = 'src/test/java/com/example/CalculatorTest.java';
const CALC_TEST = [
  'package com.example;',
  'import org.junit.jupiter.api.Test;',
  'import static org.junit.jupiter.api.Assertions.*;',
  'public class CalculatorTest {',
  '    @Test public void testAdd() {',
  '        assertEquals(5, new Calculator().add(2, 3));',
  '    }',
  '}'
].join('\n');

const VALID_PATCH = vectors.vectors.find((v) => v.id === 'valid_replace').patch;
const MUTANT_BASE = { id: 'm1', name: 'Mutant', file: CALC_FILE, line: 5 };
const FULL_MUTANT = {
  ...MUTANT_BASE,
  formatVersion: 1,
  mutatedContent: CALC.replace('return a + b;', 'return a - b;')
};
const PATCH_MUTANT = { ...MUTANT_BASE, formatVersion: 2, patch: VALID_PATCH };
function challengeWith(mutants) {
  return {
    id: 'temp_patch_catalog_kata',
    slug: 'temp_patch_catalog_kata',
    title: 'Temp Patch Kata',
    category: 'testing_mutation',
    badge: 'badge',
    difficulty: 'Senior',
    shortDescription: 'short',
    instructionsMarkdown: 'md',
    workspaceFiles: [{ path: CALC_FILE, content: CALC }],
    catalogTier: 'L3',
    archetype: 'patch_temp',
    capabilityTier: 'in_sandbox_now',
    mutants
  };
}

function calcFiles(baseContent = CALC) {
  return [{ path: CALC_FILE, content: baseContent }, { path: CALC_TEST_FILE, content: CALC_TEST }];
}
async function testSchemaAndLoader() {
  console.log('=== T23.1 ChallengeMutantSchema union & catalog loader ===');
  const validPassing = [
    FULL_MUTANT,
    { ...MUTANT_BASE, mutatedContent: FULL_MUTANT.mutatedContent }, // legacy: version absent
    PATCH_MUTANT,
    { ...MUTANT_BASE, patch: VALID_PATCH } // patch: version absent
  ];
  for (const m of validPassing) {
    assert(Value.Check(ChallengeMutantSchema, m), `valid mutant rejected: ${JSON.stringify(m).slice(0, 120)}`);
  }
  assert(Value.Check(CodingChallengeSchema, challengeWith([FULL_MUTANT, PATCH_MUTANT])), 'mixed challenge rejected');

  const invalidCases = [
    ['both representations', { ...MUTANT_BASE, mutatedContent: CALC, patch: VALID_PATCH }],
    ['neither representation', { ...MUTANT_BASE }],
    ['version 1 with patch', { ...MUTANT_BASE, formatVersion: 1, patch: VALID_PATCH }],
    ['version 2 with full', { ...MUTANT_BASE, formatVersion: 2, mutatedContent: CALC }],
    ['version 3', { ...MUTANT_BASE, formatVersion: 3, mutatedContent: CALC }],
    ['negative start', { ...MUTANT_BASE, patch: { ...VALID_PATCH, start: -1 } }],
    ['non-string mutatedContent', { ...MUTANT_BASE, mutatedContent: 42 }],
    ['null patch', { ...MUTANT_BASE, patch: null }]
  ];
  for (const [label, mutant] of invalidCases) {
    assert(!Value.Check(ChallengeMutantSchema, mutant), `invalid mutant accepted: ${label}`);
  }

  const legacy = ChallengeCatalogLoader.loadMutationChallenges();
  assert(legacy.length >= 42, `expected legacy catalog >= 42, got ${legacy.length}`);
  assert(legacy.every((c) => Value.Check(CodingChallengeSchema, c)), 'legacy catalog must remain schema-valid');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mutant-patch-catalog-'));
  try {
    const shardDir = path.join(tmpDir, 'mutation_challenges');
    fs.mkdirSync(shardDir, { recursive: true });
    const shardPath = path.join(shardDir, 'shard_test.json');
    for (const [label, mutant] of invalidCases) {
      fs.writeFileSync(shardPath, JSON.stringify([challengeWith([mutant])]), 'utf8');
      assert.throws(
        () => ChallengeCatalogLoader.loadMutationChallenges(tmpDir),
        (err) => String(err.message).includes('PATCH_FORMAT_INVALID'),
        `loader must reject ${label} with PATCH_FORMAT_INVALID`
      );
    }
    fs.writeFileSync(shardPath, JSON.stringify([challengeWith([FULL_MUTANT, PATCH_MUTANT])]), 'utf8');
    const loaded = ChallengeCatalogLoader.loadMutationChallenges(tmpDir);
    assert.strictEqual(loaded.length, 1, 'valid mixed patch/full catalog must load');
    assert.strictEqual(loaded[0].mutants.length, 2, 'mixed catalog must preserve both mutants');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function testSharedVectorsDualLanguage() {
  console.log(`=== T23.2 Shared vectors TS \u2194 Java parity (${vectors.vectors.length}) ===`);
  for (const vector of vectors.vectors) {
    const base = vectors.bases[vector.baseKey];
    const tsResult = applyMutantPatch(base, vector.patch);
    assert.strictEqual(tsResult.ok, vector.expect.ok, `TS ok mismatch for ${vector.id}`);
    if (tsResult.ok) {
      assert.strictEqual(tsResult.content, vector.expect.content, `TS content mismatch for ${vector.id}`);
    } else {
      assert.strictEqual(tsResult.error, vector.expect.error, `TS error mismatch for ${vector.id}`);
    }
    const raw = await JvmDaemonClient.runCompiler(
      JSON.stringify({ operation: 'applyMutantPatch', base, patch: vector.patch }),
      8000
    );
    assert(!raw.error, `Daemon error for ${vector.id}: ${raw.error}`);
    const javaResult = JSON.parse(raw.output);
    assert.deepStrictEqual(javaResult, tsResult, `Java/TS mismatch for vector ${vector.id}`);
  }
}

async function testNormalizeMutants() {
  console.log('=== T23.3 normalizeMutants: legacy unchanged, patch preservation & preview ===');
  const request = (mutants, files = [{ path: CALC_FILE, content: CALC }]) => ({ files, mutants });

  const legacyOut = normalizeMutants(request([
    { ...MUTANT_BASE, mutatedContent: CALC }
  ]));
  assert.deepStrictEqual(legacyOut, [{ ...MUTANT_BASE, mutatedContent: CALC }], 'legacy mutant must pass through unchanged');

  const singleLine = 'return a - b;';
  const singleOut = normalizeMutants(request([
    { ...MUTANT_BASE, file: CALC_FILE, line: 5, mutatedContent: singleLine }
  ]));
  const expectedLines = CALC.split('\n');
  expectedLines[4] = singleLine;
  assert.strictEqual(singleOut[0].mutatedContent, expectedLines.join('\n'), 'legacy single-line normalization must remain');

  const preserved = normalizeMutants(request([PATCH_MUTANT]));
  assert.deepStrictEqual(preserved, [PATCH_MUTANT], 'patch mutant must be preserved without materializePatches');
  assert(!('mutatedContent' in preserved[0]), 'patch preservation must not fabricate mutatedContent');

  const preview = normalizeMutants(request([PATCH_MUTANT]), { materializePatches: true });
  const expected = applyMutantPatch(CALC, VALID_PATCH);
  assert(expected.ok, 'preview fixture patch must apply');
  assert.strictEqual(preview[0].mutatedContent, expected.content, 'preview materialization must equal applyMutantPatch');
  assert.strictEqual(preview[0].formatVersion, 1, 'materialized mutant must be formatVersion 1');
  assert(!('patch' in preview[0]), 'materialized mutant must drop patch');
  assert.strictEqual(preview[0].id, MUTANT_BASE.id);

  const customBase = normalizeMutants(
    request([PATCH_MUTANT], [{ path: CALC_FILE, content: DRIFTED }]),
    { materializePatches: true, baseFiles: [{ path: CALC_FILE, content: CALC }] }
  );
  assert.strictEqual(customBase[0].mutatedContent, expected.content, 'baseFiles override must drive materialization');

  assert.throws(
    () => normalizeMutants(request([{ ...MUTANT_BASE, mutatedContent: CALC, patch: VALID_PATCH }])),
    (err) => err.code === 'PATCH_FORMAT_INVALID',
    'malformed union must throw PATCH_FORMAT_INVALID'
  );
  assert.throws(
    () => normalizeMutants(request([PATCH_MUTANT], [{ path: CALC_FILE, content: DRIFTED }]), { materializePatches: true }),
    (err) => err.code === 'PATCH_BASE_SHA_MISMATCH',
    'materialization against drifted base must throw PATCH_BASE_SHA_MISMATCH'
  );
}

async function testRealWireScenarios() {
  console.log('=== T23.4 Real-wire mutation engine, daemon validation & semantic gate ===');
  const files = calcFiles();
  const validRes = await JvmExecutionService.executeMutation({
    files,
    mutants: [{ ...PATCH_MUTANT, id: 'm_patch_valid' }],
    requiredScore: 80
  });
  assert.strictEqual(validRes.baselinePassed, true, `valid patch baseline failed: ${validRes.error}`);
  assert.strictEqual(validRes.killedCount, 1, `valid patch KILLED expected, results=${JSON.stringify(validRes.mutantResults)}`);
  assert.strictEqual(validRes.stillbornCount, 0, 'valid patch must have zero stillborn');
  assert.strictEqual(validRes.mutantResults[0].status, 'KILLED');

  const mixedRes = await JvmExecutionService.executeMutation({
    files,
    mutants: [
      { ...FULL_MUTANT, id: 'm_full' },
      { ...PATCH_MUTANT, id: 'm_patch' }
    ],
    requiredScore: 80
  });
  assert.strictEqual(mixedRes.killedCount, 2, `mixed manifest must kill both, got ${JSON.stringify(mixedRes.mutantResults)}`);
  assert.strictEqual(mixedRes.stillbornCount, 0, 'mixed manifest must have zero stillborn');

  const driftedPatch = {
    start: 4,
    removed: ['        return a - b;'],
    added: ['        return a * b;'],
    baseSha: sha256Base16(DRIFTED)
  };
  const outOfRangePatch = { start: 100, removed: [], added: ['x'], baseSha: CALC_SHA };
  const tamperedPatch = {
    start: 4,
    removed: ['        return a * b;'],
    added: ['        return a - b;'],
    baseSha: CALC_SHA
  };
  const corruptPatch = { ...VALID_PATCH, baseSha: '0000000000000000' };
  const failRes = await JvmExecutionService.executeMutation({
    files,
    mutants: [
      { ...PATCH_MUTANT, id: 'm_valid' },
      { ...PATCH_MUTANT, id: 'm_drifted', patch: driftedPatch },
      { ...PATCH_MUTANT, id: 'm_corrupt', patch: corruptPatch },
      { ...PATCH_MUTANT, id: 'm_range', patch: outOfRangePatch },
      { ...PATCH_MUTANT, id: 'm_context', patch: tamperedPatch }
    ],
    requiredScore: 80
  });
  const byId = Object.fromEntries(failRes.mutantResults.map((m) => [m.id, m]));
  assert.strictEqual(failRes.baselinePassed, true, `stillborn baseline failed: ${failRes.error}`);
  assert.strictEqual(failRes.killedCount, 1, `only valid mutant should be killed, got ${JSON.stringify(failRes.mutantResults)}`);
  assert.strictEqual(failRes.survivedCount, 0, 'stillborn failures must not count as survived');
  assert.strictEqual(failRes.stillbornCount, 4, `expected 4 stillborn, got ${failRes.stillbornCount}`);
  assert.strictEqual(failRes.validMutants, 1, `validMutants=${failRes.validMutants}`);
  assert.strictEqual(byId.m_valid.status, 'KILLED');
  const reasonChecks = [
    ['m_drifted', 'PATCH_BASE_SHA_MISMATCH'],
    ['m_corrupt', 'PATCH_BASE_SHA_MISMATCH'],
    ['m_range', 'PATCH_RANGE_OUT_OF_BOUNDS'],
    ['m_context', 'PATCH_CONTEXT_MISMATCH']
  ];
  for (const [id, code] of reasonChecks) {
    assert.strictEqual(byId[id]?.status, 'STILLBORN', `${id} must be STILLBORN`);
    assert.strictEqual(byId[id]?.stillbornReason, code, `${id} reason=${byId[id]?.stillbornReason}`);
  }

  const editedBase = CALC.replace('package com.example;', 'package com.example;\n// candidate edited');
  const editedRes = await JvmExecutionService.executeMutation({
    files: calcFiles(editedBase),
    mutants: [{ ...PATCH_MUTANT, id: 'm_edited' }],
    requiredScore: 80
  });
  assert.strictEqual(editedRes.baselinePassed, true, `edited base baseline failed: ${editedRes.error}`);
  assert.strictEqual(editedRes.mutantResults[0]?.stillbornReason, 'PATCH_BASE_SHA_MISMATCH',
    'candidate-edited base must fail closed with PATCH_BASE_SHA_MISMATCH');

  const origRunCompiler = JvmDaemonClient.runCompiler;
  let daemonCalls = 0;
  JvmDaemonClient.runCompiler = async (...args) => {
    daemonCalls++;
    return origRunCompiler.apply(JvmDaemonClient, args);
  };
  let malformedJs;
  try {
    malformedJs = await JvmExecutionService.executeMutation({
      files,
      mutants: [{ ...MUTANT_BASE, mutatedContent: CALC, patch: VALID_PATCH }],
      requiredScore: 80
    });
  } finally {
    JvmDaemonClient.runCompiler = origRunCompiler;
  }
  assert.strictEqual(daemonCalls, 0, 'malformed JS union must fail before daemon call');
  assert.strictEqual(malformedJs.baselinePassed, false);
  assert(String(malformedJs.error).includes('PATCH_FORMAT_INVALID'), `JS malformed error=${malformedJs.error}`);
  assert.deepStrictEqual(malformedJs.mutantResults, [], 'malformed JS union must return empty mutantResults');

  const rawInvalidMutants = [
    { ...MUTANT_BASE, id: 'both', mutatedContent: CALC, patch: VALID_PATCH },
    { ...MUTANT_BASE, id: 'neither' },
    { ...MUTANT_BASE, id: 'badShape', formatVersion: 2, patch: { ...VALID_PATCH, start: -1 } }
  ];
  for (const mutant of rawInvalidMutants) {
    const raw = await JvmDaemonClient.runCompiler(JSON.stringify({ files, mutants: [mutant] }), 8000);
    assert(!raw.error, `raw daemon error: ${raw.error}`);
    const parsed = JSON.parse(raw.output);
    assert.strictEqual(parsed.errorCode, 'PATCH_FORMAT_INVALID', `${mutant.id} raw errorCode mismatch: ${raw.output}`);
    assert.strictEqual(parsed.baselinePassed, false, `${mutant.id} must not pass baseline`);
    assert.deepStrictEqual(parsed.mutantResults, [], `${mutant.id} must return empty mutantResults`);
  }

  const legacyRaw = await JvmDaemonClient.runCompiler(JSON.stringify({
    files,
    mutants: [{ ...FULL_MUTANT, id: 'legacy_raw' }]
  }), 8000);
  assert(!legacyRaw.error, `legacy raw daemon error: ${legacyRaw.error}`);
  const legacyParsed = JSON.parse(legacyRaw.output);
  assert.strictEqual(legacyParsed.baselinePassed, true, `legacy raw baseline failed: ${legacyParsed.error}`);
  assert.strictEqual(legacyParsed.killedCount, 1, 'legacy raw payload must be accepted and killed');
  assert.strictEqual(legacyParsed.stillbornCount, 0, 'legacy raw payload must have zero stillborn');

  const semanticRes = await JvmMutationEngine.execute({
    files,
    mutants: [
      { ...PATCH_MUTANT, id: 'sem_valid' },
      { ...PATCH_MUTANT, id: 'sem_stillborn', patch: outOfRangePatch }
    ],
    requiredScore: 80,
    gradingContract: 'semantic_v2'
  });
  assert.strictEqual(semanticRes.baselinePassed, true, `semantic baseline failed: ${semanticRes.error}`);
  assert.strictEqual(semanticRes.stillbornCount, 1, `semantic stillbornCount=${semanticRes.stillbornCount}`);
  assert.strictEqual(semanticRes.passedThreshold, false, 'semantic_v2 with stillborn must fail hard gates');
  assert(String(semanticRes.error).includes('STILLBORN_MUTANTS_PRESENT'),
    `expected STILLBORN_MUTANTS_PRESENT, got: ${semanticRes.error}`);
  const semStillborn = semanticRes.mutantResults.find((m) => m.id === 'sem_stillborn');
  assert.strictEqual(semStillborn?.stillbornReason, 'PATCH_RANGE_OUT_OF_BOUNDS');
}

async function runMutantPatchCodecSuite() {
  // Entry point used by test_mutation_runner.js and standalone invocations.
  await testSchemaAndLoader();
  await testSharedVectorsDualLanguage();
  await testNormalizeMutants();
  await testRealWireScenarios();
}

module.exports = { runMutantPatchCodecSuite };

if (require.main === module) {
  runMutantPatchCodecSuite().catch((err) => {
    console.error('❌ T23 mutant patch codec suite failed:', err);
    process.exit(1);
  });
}
