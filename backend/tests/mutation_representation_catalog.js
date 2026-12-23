/**
 * Spec 77 §4.6 / T24 (#316): catalog proofs and break-even lint.
 *
 * Real seams: ChallengeCatalogLoader.loadMutationChallenges(), committed
 * json/mutation_challenges/*.json shards and the real TypeScript decoder
 * (validateMutantRepresentation / reconstructMutantContent). Nothing here writes
 * catalog files or runs production code.
 *
 * Cognitive limit: <= 350 lines.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { ChallengeCatalogLoader } = require('../dist/services/db/ChallengeCatalogLoader');
const { reconstructMutantContent, validateMutantRepresentation } =
  require('../dist/services/sandbox/MutantPatchDecoder');
const { planCatalogMigration } = require('./mutation_representation_tooling');

function loadCatalogInputs() {
  const katas = ChallengeCatalogLoader.loadMutationChallenges();
  const shardDir = ChallengeCatalogLoader.resolveCatalogFile('mutation_challenges');
  const shardNames = fs.readdirSync(shardDir)
    .filter((name) => name.endsWith('.json'))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const shards = shardNames.map((name) => {
    const filePath = path.join(shardDir, name);
    const rawText = fs.readFileSync(filePath, 'utf8');
    return {
      name,
      rawText,
      rawBytes: fs.statSync(filePath).size,
      parsed: JSON.parse(rawText)
    };
  });
  const shardIds = shards.flatMap((shard) => shard.parsed.map((kata) => kata.id));
  if (JSON.stringify(shardIds) !== JSON.stringify(katas.map((kata) => kata.id))) {
    throw new Error('Shard JSON ids differ from ChallengeCatalogLoader.loadMutationChallenges()');
  }
  return { katas, shardDir, shardNames, shards, plan: planCatalogMigration(shards) };
}

function verifyCatalogProofs(katas, plan) {
  const failures = [...plan.failures];
  const counts = {
    shards: plan.shards.length,
    katas: katas.length,
    mutants: plan.entries.length,
    workspaceFilesChecked: 0,
    workspaceFilesMissing: 0,
    actualLossless: 0,
    actualFullIdentity: 0,
    actualMigratedMatched: 0,
    chosenLossless: 0,
    fullUnits: 0,
    noPatchLarger: 0,
    breakEvenRuleMatched: 0
  };
  const totals = plan.totals;
  if (counts.shards !== 8) failures.push(`expected 8 shards, got ${counts.shards}`);
  if (counts.katas !== 42) failures.push(`expected 42 katas, got ${counts.katas}`);
  if (counts.mutants !== 162) failures.push(`expected 162 mutants, got ${counts.mutants}`);
  if (totals.actualFull !== 27 || totals.actualPatch !== 135) {
    failures.push(
      `T25 migrated catalog must be 27 full / 135 patch ` +
      `(actualFull=${totals.actualFull}, actualPatch=${totals.actualPatch})`
    );
  }

  const kataById = new Map(katas.map((kata) => [kata.id, kata]));
  const workspaceSeen = new Set();
  const checkWorkspace = (kataId, filePath) => {
    const key = `${kataId}::${filePath}`;
    if (workspaceSeen.has(key)) return;
    workspaceSeen.add(key);
    counts.workspaceFilesChecked++;
    const kata = kataById.get(kataId);
    const present = ((kata && kata.workspaceFiles) || []).some((file) => file.path === filePath);
    if (!present) {
      counts.workspaceFilesMissing++;
      failures.push(`${kataId}: manifest file ${filePath} missing from workspaceFiles`);
    }
  };
  for (const kata of katas) {
    for (const reference of kata.referenceSolutionFiles || []) {
      checkWorkspace(kata.id, reference.path);
    }
    for (const mutant of kata.mutants || []) checkWorkspace(kata.id, mutant.file);
  }

  for (const entry of plan.entries) {
    const label = entry.label;
    const actualValidation = validateMutantRepresentation(entry.originalMutant);
    if (!actualValidation.ok) {
      failures.push(`${label}: actual representation invalid ${actualValidation.error}`);
    }
    const actualDecoded = reconstructMutantContent(entry.base, entry.originalMutant);
    if (!actualDecoded.ok || actualDecoded.content !== entry.canonicalContent) {
      failures.push(
        `${label}: actual representation is not lossless: ${actualDecoded.error || 'content mismatch'}`
      );
    } else {
      counts.actualLossless++;
      if (entry.actualRepresentation === 'full' &&
        entry.originalMutant.mutatedContent === entry.canonicalContent) {
        counts.actualFullIdentity++;
      }
    }
    if (
      actualValidation.ok &&
      actualValidation.representation === entry.chosenRepresentation &&
      entry.actualBytes === entry.chosenBytes
    ) {
      counts.actualMigratedMatched++;
    } else {
      failures.push(`${label}: on-disk representation/bytes differ from strict break-even plan`);
    }

    const chosenValidation = validateMutantRepresentation(entry.chosenMutant);
    const chosenDecoded = reconstructMutantContent(entry.base, entry.chosenMutant);
    if (!chosenValidation.ok || chosenValidation.representation !== entry.chosenRepresentation) {
      failures.push(`${label}: chosen representation failed union validation`);
    } else if (!chosenDecoded.ok || chosenDecoded.content !== entry.canonicalContent) {
      failures.push(`${label}: chosen representation failed lossless reconstruction`);
    } else {
      counts.chosenLossless++;
    }

    if (entry.isFullUnit) counts.fullUnits++;
    else failures.push(`${label}: canonical mutant is not a full compilation unit`);

    const expected = entry.patchBytes < entry.fullBytes ? 'patch' : 'full';
    const expectedBytes = expected === 'patch' ? entry.patchBytes : entry.fullBytes;
    if (entry.chosenRepresentation !== expected || entry.chosenBytes !== expectedBytes) {
      failures.push(`${label}: strict break-even rule violation`);
    } else {
      counts.breakEvenRuleMatched++;
    }
    if (entry.chosenBytes <= entry.fullBytes) counts.noPatchLarger++;
    else {
      failures.push(
        `${label}: chosen representation larger than full (${entry.chosenBytes} > ${entry.fullBytes})`
      );
    }
  }

  const reverse = plan.shards.find((shard) => shard.name === '02_l1_reverse.json');
  if (!reverse) failures.push('02_l1_reverse.json missing from mutation catalog shards');
  const reverseShard = reverse ? {
    name: reverse.name,
    mutants: reverse.mutants,
    actualFull: reverse.entries.filter((entry) => entry.actualRepresentation === 'full').length,
    actualPatch: reverse.entries.filter((entry) => entry.actualRepresentation === 'patch').length,
    strictRulePatchChosen: reverse.patchChosen,
    strictRuleFullChosen: reverse.fullChosen,
    entries: reverse.entries.map((entry) => ({
      mutantId: entry.mutantId,
      actualRepresentation: entry.actualRepresentation,
      chosenRepresentation: entry.chosenRepresentation,
      fullBytes: entry.fullBytes,
      patchBytes: entry.patchBytes,
      patchDeltaBytes: entry.patchDeltaBytes
    }))
  } : null;
  if (reverseShard && (
    reverseShard.actualFull !== 2 ||
    reverseShard.actualPatch !== 4 ||
    reverseShard.actualFull !== reverseShard.strictRuleFullChosen ||
    reverseShard.actualPatch !== reverseShard.strictRulePatchChosen
  )) {
    failures.push(
      '02_l1_reverse.json must match strict per-mutant break-even on disk ' +
      '(2 full / 4 patch); literal per-mutant rule overrides the outdated "stays all-full" note'
    );
  }

  const countsOk =
    failures.length === 0 &&
    counts.mutants === 162 &&
    counts.workspaceFilesMissing === 0 &&
    counts.actualLossless === 162 &&
    counts.actualMigratedMatched === 162 &&
    counts.chosenLossless === 162 &&
    counts.fullUnits === 162 &&
    counts.noPatchLarger === 162 &&
    counts.breakEvenRuleMatched === 162;
  return {
    ok: countsOk,
    counts,
    totals: {
      actualFull: totals.actualFull,
      actualPatch: totals.actualPatch,
      patchChosen: totals.patchChosen,
      fullChosen: totals.fullChosen,
      fullMutantsBytes: totals.fullMutantsBytes,
      chosenMutantsBytes: totals.migratedMutantsBytes,
      compactCandidateMutantsBytes: totals.compactCandidateMutantsBytes,
      fullBytes: totals.fullBytes,
      chosenBytes: totals.migratedBytes,
      savedShardBytes: totals.savedShardBytes,
      savedMutantBytes: totals.savedMutantBytes
    },
    reverseShard,
    failures
  };
}

module.exports = {
  loadCatalogInputs,
  verifyCatalogProofs
};
