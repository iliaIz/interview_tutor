/**
 * Spec 77 §4.5 / T24 (#316): break-even authoring and migration tooling.
 *
 * Mechanical conversion of a full mutant into the exact line-hunk v1 patch from the
 * manifest `workspaceFiles[file].content` base (no manual line counting). The strict
 * break-even rule chooses `patch` ONLY when the JSON-serialized compact mutant object
 * is strictly smaller than the JSON-serialized full mutant object; otherwise it keeps
 * `mutatedContent`. Deterministic per mutant, no per-shard special cases.
 *
 * `writeMigratedShards` refuses to touch manifest files unless the cutover proof gate
 * passed. T24 never invokes it; the catalog rewrite belongs to T25.
 *
 * Cognitive limit: <= 350 lines.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {
  validateMutantRepresentation,
  reconstructMutantContent
} = require('../dist/services/sandbox/MutantPatchDecoder');

const shortSha = (content) => crypto.createHash('sha256').update(content, 'utf8').digest('hex').slice(0, 16);
const serializedBytes = (value) => Buffer.byteLength(JSON.stringify(value), 'utf8');
const isFullUnit = (content) =>
  ['class ', 'interface ', 'record ', 'enum '].some((keyword) => content.includes(keyword));

function serializeShard(value, newline, trailingNewline) {
  const pretty = JSON.stringify(value, null, 2).replace(/\n/g, newline);
  return trailingNewline ? pretty + newline : pretty;
}

/** Single-hunk line patch: keep common prefix/suffix lines, store the differing line slice. */
function buildPatch(base, mutated) {
  const baseLines = base.split('\n');
  const mutLines = mutated.split('\n');
  let prefix = 0;
  const maxPrefix = Math.min(baseLines.length, mutLines.length);
  while (prefix < maxPrefix && baseLines[prefix] === mutLines[prefix]) prefix++;
  let suffix = 0;
  const maxSuffix = Math.min(baseLines.length - prefix, mutLines.length - prefix);
  while (
    suffix < maxSuffix &&
    baseLines[baseLines.length - 1 - suffix] === mutLines[mutLines.length - 1 - suffix]
  ) {
    suffix++;
  }
  return {
    start: prefix,
    removed: baseLines.slice(prefix, baseLines.length - suffix),
    added: mutLines.slice(prefix, mutLines.length - suffix),
    baseSha: shortSha(base)
  };
}

/** Compact mutant object: same metadata, `patch` instead of `mutatedContent`. */
function toCompactMutant(fullMutant, patch) {
  const compact = {};
  for (const key of Object.keys(fullMutant)) {
    if (key === 'mutatedContent' || key === 'patch') continue;
    if (key === 'formatVersion') {
      if (fullMutant.formatVersion === 1) compact.formatVersion = 2;
      else if (fullMutant.formatVersion !== undefined) compact.formatVersion = fullMutant.formatVersion;
      continue;
    }
    compact[key] = fullMutant[key];
  }
  compact.patch = patch;
  return compact;
}

/** Canonical full-format equivalent of a patch mutant (same key order, formatVersion 1). */
function toFullEquivalent(patchMutant, canonicalContent) {
  const full = {};
  for (const key of Object.keys(patchMutant)) {
    if (key === 'patch') {
      full.mutatedContent = canonicalContent;
      continue;
    }
    if (key === 'formatVersion' && patchMutant.formatVersion === 2) {
      full.formatVersion = 1;
      continue;
    }
    full[key] = patchMutant[key];
  }
  if (!Object.prototype.hasOwnProperty.call(full, 'mutatedContent')) {
    full.mutatedContent = canonicalContent;
  }
  return full;
}

/**
 * Analyzes one catalog mutant against the manifest base:
 * - derives canonical full content (full input directly; patch input via real decoder),
 * - mechanically generates the patch candidate from the manifest base,
 * - applies the strict break-even rule and validates/reconstructs the chosen form.
 */
function migrateMutant(mutant, base, label = 'mutant') {
  if (typeof base !== 'string') throw new Error(`${label}: manifest base file content missing`);
  const validation = validateMutantRepresentation(mutant);
  if (!validation.ok) throw new Error(`${label}: ${validation.error}: ${validation.detail}`);
  const actualRepresentation = validation.representation;

  let canonicalContent;
  let fullMutant;
  if (actualRepresentation === 'full') {
    canonicalContent = mutant.mutatedContent;
    fullMutant = mutant;
  } else {
    const decoded = reconstructMutantContent(base, mutant);
    if (!decoded.ok) throw new Error(`${label}: ${decoded.error}: ${decoded.detail}`);
    canonicalContent = decoded.content;
    fullMutant = toFullEquivalent(mutant, canonicalContent);
  }

  const patch = buildPatch(base, canonicalContent);
  const compactMutant = toCompactMutant(fullMutant, patch);
  const fullBytes = serializedBytes(fullMutant);
  const patchBytes = serializedBytes(compactMutant);
  const actualBytes = serializedBytes(mutant);
  const chosenRepresentation = patchBytes < fullBytes ? 'patch' : 'full';
  const chosenMutant = chosenRepresentation === 'patch' ? compactMutant : fullMutant;

  const chosenValidation = validateMutantRepresentation(chosenMutant);
  if (!chosenValidation.ok || chosenValidation.representation !== chosenRepresentation) {
    throw new Error(`${label}: chosen ${chosenRepresentation} representation failed validation`);
  }
  const chosenDecoded = reconstructMutantContent(base, chosenMutant);
  if (!chosenDecoded.ok) throw new Error(`${label}: chosen reconstruction failed: ${chosenDecoded.error}`);
  if (chosenDecoded.content !== canonicalContent) {
    throw new Error(`${label}: chosen reconstruction is not byte-for-byte equal to canonical full content`);
  }
  const patchProbeDecoded = reconstructMutantContent(base, compactMutant);
  if (!patchProbeDecoded.ok || patchProbeDecoded.content !== canonicalContent) {
    throw new Error(`${label}: generated patch does not reconstruct byte-for-byte`);
  }

  return {
    label,
    mutantId: mutant.id,
    canonicalContent,
    originalMutant: mutant,
    actualRepresentation,
    actualBytes,
    fullMutant,
    fullBytes,
    compactMutant,
    patch,
    patchBytes,
    chosenRepresentation,
    chosenMutant,
    chosenBytes: serializedBytes(chosenMutant),
    savedBytes: fullBytes - patchBytes,
    patchDeltaBytes: patchBytes - fullBytes,
    byteForByte: true,
    isFullUnit: isFullUnit(canonicalContent)
  };
}

/**
 * Plans an in-memory break-even migration for all shards (no disk writes).
 * Shards shape: [{ name, rawText, rawBytes, parsed }].
 */
function planCatalogMigration(shards) {
  const failures = [];
  const allEntries = [];
  const plannedShards = [];

  for (const shard of shards) {
    const shardEntries = [];
    const newline = shard.rawText.includes('\r\n') ? '\r\n' : '\n';
    const trailingNewline = shard.rawText.endsWith('\n');
    const migratedParsed = [];
    const fullParsed = [];
    for (const kata of shard.parsed) {
      if (!Array.isArray(kata.mutants)) {
        migratedParsed.push(kata);
        fullParsed.push(kata);
        continue;
      }
      const baseByFile = new Map((kata.workspaceFiles || []).map((f) => [f.path, f.content]));
      const chosenMutants = [];
      const fullMutants = [];
      for (const mutant of kata.mutants) {
        const label = `${shard.name}::${kata.id}/${mutant.id}`;
        const base = baseByFile.get(mutant.file);
        if (typeof base !== 'string') {
          failures.push(`${label}: target file ${mutant.file} missing from workspaceFiles`);
          chosenMutants.push(mutant);
          fullMutants.push(mutant);
          continue;
        }
        try {
          const entry = migrateMutant(mutant, base, label);
          entry.kataId = kata.id;
          entry.file = mutant.file;
          entry.base = base;
          shardEntries.push(entry);
          allEntries.push(entry);
          chosenMutants.push(entry.chosenMutant);
          fullMutants.push(entry.fullMutant);
        } catch (err) {
          failures.push(err.message);
          chosenMutants.push(mutant);
          fullMutants.push(mutant);
        }
      }
      migratedParsed.push({ ...kata, mutants: chosenMutants });
      fullParsed.push({ ...kata, mutants: fullMutants });
    }
    const rawReserialized = serializeShard(shard.parsed, newline, trailingNewline);
    const fullReserialized = serializeShard(fullParsed, newline, trailingNewline);
    const migratedSerialized = serializeShard(migratedParsed, newline, trailingNewline);
    const fullOutBytes = Buffer.byteLength(fullReserialized, 'utf8');
    const migratedOutBytes = Buffer.byteLength(migratedSerialized, 'utf8');
    const fullMutantsBytes = shardEntries.reduce((sum, e) => sum + e.fullBytes, 0);
    const migratedMutantsBytes = shardEntries.reduce((sum, e) => sum + e.chosenBytes, 0);
    const compactCandidateMutantsBytes = shardEntries.reduce((sum, e) => sum + e.patchBytes, 0);
    plannedShards.push({
      name: shard.name,
      parsed: migratedParsed,
      fullParsed,
      serialized: migratedSerialized,
      fullSerialized: fullReserialized,
      originalRawText: shard.rawText,
      changed: migratedSerialized !== shard.rawText,
      fullBytes: fullOutBytes,
      migratedBytes: migratedOutBytes,
      actualRawBytes: shard.rawBytes,
      roundTripExact: rawReserialized === shard.rawText,
      newlineStyle: newline === '\r\n' ? 'crlf' : 'lf',
      fullMutantsBytes,
      migratedMutantsBytes,
      compactCandidateMutantsBytes,
      savedPct: fullOutBytes > 0 ? Number((((fullOutBytes - migratedOutBytes) / fullOutBytes) * 100).toFixed(1)) : 0,
      katas: shard.parsed.length,
      mutants: shardEntries.length,
      patchChosen: shardEntries.filter((e) => e.chosenRepresentation === 'patch').length,
      fullChosen: shardEntries.filter((e) => e.chosenRepresentation === 'full').length,
      entries: shardEntries
    });
  }

  const tot = (key) => allEntries.reduce((sum, e) => sum + e[key], 0);
  const totals = {
    mutants: allEntries.length,
    fullUnits: allEntries.filter((e) => e.isFullUnit).length,
    actualFull: allEntries.filter((e) => e.actualRepresentation === 'full').length,
    actualPatch: allEntries.filter((e) => e.actualRepresentation === 'patch').length,
    patchChosen: allEntries.filter((e) => e.chosenRepresentation === 'patch').length,
    fullChosen: allEntries.filter((e) => e.chosenRepresentation === 'full').length,
    fullMutantsBytes: tot('fullBytes'),
    migratedMutantsBytes: tot('chosenBytes'),
    compactCandidateMutantsBytes: tot('patchBytes'),
    fullBytes: plannedShards.reduce((sum, s) => sum + s.fullBytes, 0),
    migratedBytes: plannedShards.reduce((sum, s) => sum + s.migratedBytes, 0)
  };
  totals.savedMutantBytes = totals.fullMutantsBytes - totals.migratedMutantsBytes;
  totals.savedShardBytes = totals.fullBytes - totals.migratedBytes;

  return { shards: plannedShards, entries: allEntries, failures, totals };
}

/**
 * Writes planned shards atomically. Refuses to edit any manifest unless the supplied
 * cutover proof gate result is explicitly ok and the plan itself has no failures.
 */
function writeMigratedShards(plan, proofResult, shardDir) {
  const gateOk = Boolean(
    proofResult &&
    (proofResult.ok === true || (proofResult.proofs && proofResult.proofs.ok === true))
  );
  if (!gateOk) {
    throw new Error('MIGRATION_REFUSED: cutover proof gates have not passed; manifests untouched');
  }
  if (!plan || !Array.isArray(plan.failures) || plan.failures.length > 0) {
    throw new Error('MIGRATION_REFUSED: migration plan has unresolved failures; manifests untouched');
  }
  const written = [];
  for (const shard of plan.shards) {
    if (!shard.changed) continue;
    const target = path.join(shardDir, shard.name);
    const temp = `${target}.tmp-${process.pid}`;
    fs.writeFileSync(temp, shard.serialized, 'utf8');
    fs.renameSync(temp, target);
    written.push(shard.name);
  }
  return written;
}

module.exports = {
  shortSha,
  serializedBytes,
  isFullUnit,
  buildPatch,
  toCompactMutant,
  toFullEquivalent,
  migrateMutant,
  planCatalogMigration,
  writeMigratedShards
};
