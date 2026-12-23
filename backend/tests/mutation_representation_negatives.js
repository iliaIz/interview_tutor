/**
 * Spec 77 §4.6 / T24 (#316): negative controls for the mutant representation gate.
 *
 * Uses the real TypeScript decoder for every mechanically generated baseline patch
 * (drift, corrupted baseSha, tampered non-empty removed context, range and format
 * invalids) plus union-validation negatives. Shared fixture vectors are executed
 * through BOTH the TypeScript decoder and the real resident Java daemon decoder over
 * `JvmDaemonClient.runCompiler({ operation: 'applyMutantPatch', ... })`.
 *
 * Cognitive limit: <= 350 lines.
 */
'use strict';

const assert = require('assert');
const {
  applyMutantPatch,
  validateMutantRepresentation
} = require('../dist/services/sandbox/MutantPatchDecoder');
const { JvmDaemonClient } = require('../dist/services/sandbox/JvmDaemonClient');
const vectors = require('./fixtures/mutant_patch_vectors.json');

function expectError(result, code, label, failures) {
  if (!result.ok && result.error === code) return true;
  const got = result.ok ? 'accepted' : `${result.error}: ${result.detail}`;
  failures.push(`${label}: expected ${code}, got ${got}`);
  return false;
}

function tamperFirstLine(removed) {
  return [`${removed[0]} /*tampered*/`, ...removed.slice(1)];
}

function corruptSha(sha) {
  return `${sha[0] === '0' ? '1' : '0'}${sha.slice(1)}`;
}

function verifyUnionValidationNegatives(failures) {
  const validFull = { id: 'm', file: 'A.java', mutatedContent: 'class A {}' };
  const validPatch = {
    id: 'm',
    file: 'A.java',
    formatVersion: 2,
    patch: { start: 0, removed: [], added: ['class A {}'], baseSha: '0123456789abcdef' }
  };
  const cases = [
    ['both_representations', { ...validFull, patch: validPatch.patch }],
    ['neither_representation', { id: 'm', file: 'A.java' }],
    ['format_v2_with_full', { ...validFull, formatVersion: 2 }],
    ['format_v1_with_patch', { ...validPatch, formatVersion: 1 }],
    ['format_v3', { ...validPatch, formatVersion: 3 }],
    ['patch_missing_start', { ...validPatch, patch: { removed: [], added: [], baseSha: '0123456789abcdef' } }],
    ['patch_negative_start', { ...validPatch, patch: { start: -1, removed: [], added: [], baseSha: '0123456789abcdef' } }],
    ['patch_fractional_start', { ...validPatch, patch: { start: 1.5, removed: [], added: [], baseSha: '0123456789abcdef' } }],
    ['patch_non_string_added', { ...validPatch, patch: { start: 0, removed: [], added: [1], baseSha: '0123456789abcdef' } }],
    ['patch_bad_base_sha', { ...validPatch, patch: { start: 0, removed: [], added: [], baseSha: 'XYZ' } }],
    ['patch_uppercase_base_sha', { ...validPatch, patch: { start: 0, removed: [], added: [], baseSha: '0123456789ABCDEF' } }],
    ['non_object_mutant', 'not-a-mutant']
  ];
  let rejected = 0;
  for (const [label, mutant] of cases) {
    const validation = validateMutantRepresentation(mutant);
    if (!validation.ok && validation.error === 'PATCH_FORMAT_INVALID') rejected++;
    else failures.push(`union ${label}: expected PATCH_FORMAT_INVALID, got ${JSON.stringify(validation)}`);
  }
  for (const [label, mutant] of [['full', validFull], ['patch', validPatch]]) {
    const validation = validateMutantRepresentation(mutant);
    if (!validation.ok) failures.push(`valid union ${label} rejected: ${validation.error}: ${validation.detail}`);
  }
  return { tested: cases.length, rejected };
}

function verifyPatchCandidateNegatives(entries, failures) {
  const counts = {
    candidates: 0,
    candidatesLossless: 0,
    driftRejected: 0,
    shaCorruptionRejected: 0,
    contextTamperTested: 0,
    contextTamperRejected: 0,
    rangeRejected: 0,
    formatRejected: 0
  };

  for (const entry of entries) {
    const label = entry.label || `${entry.kataId}/${entry.mutantId}`;
    const { base, patch, canonicalContent } = entry;
    const baseLines = base.split('\n');
    counts.candidates++;

    const applied = applyMutantPatch(base, patch);
    if (applied.ok && applied.content === canonicalContent) counts.candidatesLossless++;
    else failures.push(`${label}: generated patch does not reconstruct canonical content`);

    if (expectError(
      applyMutantPatch(`${base}\n// drifted`, patch),
      'PATCH_BASE_SHA_MISMATCH',
      `${label}: drifted base`,
      failures
    )) counts.driftRejected++;

    if (expectError(
      applyMutantPatch(base, { ...patch, baseSha: corruptSha(patch.baseSha) }),
      'PATCH_BASE_SHA_MISMATCH',
      `${label}: corrupted baseSha`,
      failures
    )) counts.shaCorruptionRejected++;

    if (patch.removed.length > 0) {
      counts.contextTamperTested++;
      if (expectError(
        applyMutantPatch(base, { ...patch, removed: tamperFirstLine(patch.removed) }),
        'PATCH_CONTEXT_MISMATCH',
        `${label}: tampered context`,
        failures
      )) counts.contextTamperRejected++;
    }

    const outOfBounds = {
      ...patch,
      start: baseLines.length + 1,
      removed: [],
      added: ['// out of bounds']
    };
    if (expectError(
      applyMutantPatch(base, outOfBounds),
      'PATCH_RANGE_OUT_OF_BOUNDS',
      `${label}: out-of-bounds range`,
      failures
    )) counts.rangeRejected++;

    const invalidShapes = [
      { ...patch, start: -1 },
      { ...patch, start: 0.5 },
      { ...patch, baseSha: 'xyz' }
    ];
    let allFormatRejected = true;
    for (const invalid of invalidShapes) {
      if (!expectError(
        applyMutantPatch(base, invalid),
        'PATCH_FORMAT_INVALID',
        `${label}: invalid patch shape`,
        failures
      )) allFormatRejected = false;
    }
    if (allFormatRejected) counts.formatRejected += invalidShapes.length;
  }

  return counts;
}

async function verifySharedVectors(failures) {
  const results = [];
  for (const vector of vectors.vectors) {
    const base = vectors.bases[vector.baseKey];
    const tsResult = applyMutantPatch(base, vector.patch);
    const expectedOk = vector.expect.ok;
    let tsMatchesFixture = tsResult.ok === expectedOk;
    if (tsMatchesFixture) {
      tsMatchesFixture = tsResult.ok
        ? tsResult.content === vector.expect.content
        : tsResult.error === vector.expect.error;
    }
    if (!tsMatchesFixture) {
      failures.push(`shared vector ${vector.id}: TS fixture mismatch: ${JSON.stringify(tsResult)}`);
    }

    const raw = await JvmDaemonClient.runCompiler(
      JSON.stringify({ operation: 'applyMutantPatch', base, patch: vector.patch }),
      8000
    );
    if (raw.error) {
      failures.push(`shared vector ${vector.id}: daemon transport error: ${raw.error}`);
      results.push({ id: vector.id, tsOk: tsResult.ok, javaOk: null, parity: false });
      continue;
    }
    let javaResult;
    try {
      javaResult = JSON.parse(raw.output);
    } catch (err) {
      failures.push(`shared vector ${vector.id}: daemon output not JSON: ${raw.output.slice(0, 200)}`);
      results.push({ id: vector.id, tsOk: tsResult.ok, javaOk: null, parity: false });
      continue;
    }
    let parity = true;
    try {
      assert.deepStrictEqual(javaResult, tsResult);
    } catch (err) {
      parity = false;
      failures.push(`shared vector ${vector.id}: TS/Java mismatch: ${err.message}`);
    }
    results.push({ id: vector.id, tsOk: tsResult.ok, javaOk: javaResult.ok, parity });
  }
  return {
    count: results.length,
    tsMatched: results.filter((row) => row.tsOk === true || row.tsOk === false).length,
    javaExecuted: results.filter((row) => row.javaOk !== null).length,
    parityMatched: results.filter((row) => row.parity).length,
    vectors: results
  };
}

async function verifyNegativeControls(entries) {
  const failures = [];
  const union = verifyUnionValidationNegatives(failures);
  const patchCandidates = verifyPatchCandidateNegatives(entries, failures);
  const sharedVectors = await verifySharedVectors(failures);
  const expectedCandidates = entries.length;
  const expectedContextTamper = entries.filter(
    (entry) => Array.isArray(entry.patch.removed) && entry.patch.removed.length > 0
  ).length;
  const baselineCountsOk =
    patchCandidates.candidates === expectedCandidates &&
    patchCandidates.candidatesLossless === expectedCandidates &&
    patchCandidates.driftRejected === expectedCandidates &&
    patchCandidates.shaCorruptionRejected === expectedCandidates &&
    patchCandidates.contextTamperTested === expectedContextTamper &&
    patchCandidates.contextTamperRejected === expectedContextTamper &&
    patchCandidates.rangeRejected === expectedCandidates &&
    union.rejected === union.tested &&
    sharedVectors.parityMatched === sharedVectors.count &&
    sharedVectors.count === vectors.vectors.length;
  if (!baselineCountsOk && failures.length === 0) {
    failures.push(
      `negative-control baseline counts differ from manifest contract ` +
      `(${expectedCandidates} candidates / ${expectedContextTamper} with removed context)`
    );
  }
  return {
    ok: failures.length === 0 && baselineCountsOk,
    counts: {
      unionTested: union.tested,
      unionRejected: union.rejected,
      ...patchCandidates,
      sharedVectorCount: sharedVectors.count,
      sharedVectorParity: sharedVectors.parityMatched
    },
    sharedVectors,
    failures
  };
}

module.exports = {
  verifyNegativeControls
};
