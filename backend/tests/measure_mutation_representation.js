/**
 * Mutant Representation Measurement (Spec 73 §4.8 / T10 #295) — measurement-only.
 *
 * Real seams: ChallengeCatalogLoader.loadMutationChallenges() + committed
 * json/mutation_challenges/*.json shards; JvmMutationEngine.execute() payload
 * JSON.stringify({ files, mutants }) for starter + golden workspaceFiles. Every mutant is a
 * full unit, so engine normalization is the identity transform. No catalog bytes or runtime
 * behavior change; no mutant is executed or patched by blind string replacement.
 *
 * Compact candidate (line-hunk v1): mutant = { ...metadata, patch: { start, removed[], added[],
 * baseSha } } where base = workspaceFiles[file].content and baseSha = sha256(base)[:16].
 * Apply = split base on '\n', verify baseSha + exact `removed` lines at 0-based `start`, splice
 * `added`, join '\n'. Fails closed on base drift or context mismatch (no fuzzy search/anchor).
 *
 * Proofs (exit 1 on failure): all mutants full-unit with resolved target; byte-for-byte
 * reconstruction of each mutatedContent; drifted bases rejected; negative controls (corrupted
 * baseSha, tampered removed context) rejected. Golden-gate wall time comes from
 * GOLDEN_GATE_WALL_MS. Cognitive limit: <= 350 lines.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { ChallengeCatalogLoader } = require('../dist/services/db/ChallengeCatalogLoader');

const PARSE_WARMUP = 3;
const SHARD_PARSE_ITERATIONS = 15;
const LOADER_ITERATIONS = 5;
const PAYLOAD_PARSE_ITERATIONS = 10;
const APPLY_ITERATIONS = 100;

const round = (value, digits = 3) => Number(value.toFixed(digits));

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function medianMs(fn, warmup, iterations) {
  let samples = [];
  for (let i = 0; i < warmup; i++) fn();
  for (let i = 0; i < iterations; i++) {
    const started = process.hrtime.bigint();
    fn();
    samples.push(Number(process.hrtime.bigint() - started) / 1e6);
  }
  return median(samples);
}

function rejectCode(fn) {
  try { fn(); return null; } catch (err) { return err.message; }
}

const shortSha = (content) => crypto.createHash('sha256').update(content, 'utf8').digest('hex').slice(0, 16);

/** Mirrors the JvmMutationEngine.execute() normalization predicate for full-unit mutants. */
const isFullUnit = (content) => ['class ', 'interface ', 'record ', 'enum '].some((k) => content.includes(k));

/** Single-hunk line patch: keep common prefix/suffix lines, store the differing line slice. */
function buildPatch(base, mutated) {
  const baseLines = base.split('\n');
  const mutLines = mutated.split('\n');
  let prefix = 0;
  const maxPrefix = Math.min(baseLines.length, mutLines.length);
  while (prefix < maxPrefix && baseLines[prefix] === mutLines[prefix]) prefix++;
  let suffix = 0;
  const maxSuffix = Math.min(baseLines.length - prefix, mutLines.length - prefix);
  while (suffix < maxSuffix &&
    baseLines[baseLines.length - 1 - suffix] === mutLines[mutLines.length - 1 - suffix]) suffix++;
  return {
    start: prefix,
    removed: baseLines.slice(prefix, baseLines.length - suffix),
    added: mutLines.slice(prefix, mutLines.length - suffix),
    baseSha: shortSha(base)
  };
}

/** Hash once per distinct base file (decode step a daemon would perform per payload). */
const prepareBase = (base) => ({ lines: base.split('\n'), sha: shortSha(base) });

function applyToPrepared(prepared, patch) {
  if (prepared.sha !== patch.baseSha) throw new Error('PATCH_BASE_SHA_MISMATCH');
  const { start, removed, added } = patch;
  const end = start + removed.length;
  if (!Number.isInteger(start) || start < 0 || end > prepared.lines.length) {
    throw new Error('PATCH_RANGE_OUT_OF_BOUNDS');
  }
  for (let i = 0; i < removed.length; i++) {
    if (prepared.lines[start + i] !== removed[i]) throw new Error('PATCH_CONTEXT_MISMATCH');
  }
  return prepared.lines.slice(0, start).concat(added, prepared.lines.slice(end)).join('\n');
}

const applyPatch = (base, patch) => applyToPrepared(prepareBase(base), patch);

function toCompactMutant(mutant, patch) {
  const compact = {};
  for (const key of Object.keys(mutant)) if (key !== 'mutatedContent') compact[key] = mutant[key];
  compact.patch = patch;
  return compact;
}

/** Same by-path overlay as verify_mutation_golden_gate.js (replace existing, append missing). */
function mergeReferenceSolution(workspaceFiles, referenceSolutionFiles) {
  const byPath = new Map(workspaceFiles.map((f) => [f.path, { path: f.path, content: f.content }]));
  for (const golden of referenceSolutionFiles || []) byPath.set(golden.path, { path: golden.path, content: golden.content });
  return [...byPath.values()];
}

function main() {
  const failures = [];
  const fail = (message) => failures.push(message);
  const katas = ChallengeCatalogLoader.loadMutationChallenges();
  const shardDir = ChallengeCatalogLoader.resolveCatalogFile('mutation_challenges');
  const shardNames = fs.readdirSync(shardDir).filter((name) => name.endsWith('.json'))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const shards = shardNames.map((name) => {
    const filePath = path.join(shardDir, name);
    const rawText = fs.readFileSync(filePath, 'utf8');
    return { name, rawText, rawBytes: fs.statSync(filePath).size, parsed: JSON.parse(rawText) };
  });
  const shardIds = shards.flatMap((s) => s.parsed.map((k) => k.id));
  if (JSON.stringify(shardIds) !== JSON.stringify(katas.map((k) => k.id))) {
    throw new Error('Shard JSON ids differ from ChallengeCatalogLoader.loadMutationChallenges()');
  }

  // ---- Proof pass: compact representation is losslessly reconstructible & unambiguous ----
  const compactMutantByKey = new Map();
  const patchPlan = [];
  const proofs = { mutants: 0, fullUnits: 0, targetsResolved: 0, byteForByte: 0,
    driftRejected: 0, shaCorruptionRejected: 0, contextTamperTested: 0, contextTamperRejected: 0 };
  for (const kata of katas) {
    const baseByFile = new Map(kata.workspaceFiles.map((f) => [f.path, f.content]));
    const entries = [];
    const targetFiles = new Map();
    for (const mutant of kata.mutants || []) {
      proofs.mutants++;
      const label = `${kata.id}/${mutant.id}`;
      const base = baseByFile.get(mutant.file);
      if (typeof mutant.mutatedContent !== 'string') { fail(`${label}: mutatedContent missing`); continue; }
      if (typeof base !== 'string') { fail(`${label}: target ${mutant.file} missing from workspaceFiles`); continue; }
      proofs.targetsResolved++;
      if (isFullUnit(mutant.mutatedContent)) proofs.fullUnits++;
      else fail(`${label}: not a full-unit mutant`);
      const patch = buildPatch(base, mutant.mutatedContent);
      compactMutantByKey.set(`${kata.id}::${mutant.id}`, toCompactMutant(mutant, patch));

      try {
        if (applyPatch(base, patch) === mutant.mutatedContent) proofs.byteForByte++;
        else fail(`${label}: byte-for-byte reconstruction mismatch`);
      } catch (err) {
        fail(`${label}: reconstruction threw ${err.message}`);
      }
      const driftCode = rejectCode(() => applyPatch(`${base}\n// drifted`, patch));
      if (driftCode === 'PATCH_BASE_SHA_MISMATCH') proofs.driftRejected++;
      else fail(`${label}: drifted base -> ${driftCode || 'accepted'}`);
      const badSha = patch.baseSha.slice(0, -1) + (patch.baseSha.endsWith('0') ? '1' : '0');
      const shaCode = rejectCode(() => applyPatch(base, { ...patch, baseSha: badSha }));
      if (shaCode === 'PATCH_BASE_SHA_MISMATCH') proofs.shaCorruptionRejected++;
      else fail(`${label}: corrupted baseSha -> ${shaCode || 'accepted'}`);
      if (patch.removed.length > 0) {
        proofs.contextTamperTested++;
        const tampered = [`${patch.removed[0]} /*tampered*/`, ...patch.removed.slice(1)];
        const ctxCode = rejectCode(() => applyPatch(base, { ...patch, removed: tampered }));
        if (ctxCode === 'PATCH_CONTEXT_MISMATCH') proofs.contextTamperRejected++;
        else fail(`${label}: tampered context -> ${ctxCode || 'accepted'}`);
      }
      entries.push({ file: mutant.file, patch });
      if (!targetFiles.has(mutant.file)) targetFiles.set(mutant.file, base);
    }
    patchPlan.push({ kataId: kata.id, targetFiles, entries });
  }

  // ---- Per-shard JSON bytes & parse time ----
  const perShard = [];
  let totalFullBytes = 0, totalCompactBytes = 0, totalFullParseMs = 0, totalCompactParseMs = 0;
  for (const shard of shards) {
    const compactArr = shard.parsed.map((kata) => {
      const clone = {};
      for (const key of Object.keys(kata)) {
        if (key === 'mutants' && Array.isArray(kata.mutants)) {
          clone.mutants = kata.mutants.map((m) => {
            const compact = compactMutantByKey.get(`${kata.id}::${m.id}`);
            if (!compact) throw new Error(`Missing compact mutant ${kata.id}/${m.id} in ${shard.name}`);
            return compact;
          });
        } else {
          clone[key] = kata[key];
        }
      }
      return clone;
    });
    const nl = shard.rawText.endsWith('\n') ? '\n' : '';
    const fullReserialized = JSON.stringify(shard.parsed, null, 2) + nl;
    const compactSerialized = JSON.stringify(compactArr, null, 2) + nl;
    const fullOutBytes = Buffer.byteLength(fullReserialized, 'utf8');
    const compactOutBytes = Buffer.byteLength(compactSerialized, 'utf8');
    const roundTripExact = fullReserialized === shard.rawText;
    const compactBytes = shard.rawBytes + (compactOutBytes - fullOutBytes);
    const fullParseMs = medianMs(() => JSON.parse(shard.rawText), PARSE_WARMUP, SHARD_PARSE_ITERATIONS);
    const compactParseMs = medianMs(() => JSON.parse(compactSerialized), PARSE_WARMUP, SHARD_PARSE_ITERATIONS);
    perShard.push({
      shard: shard.name, katas: shard.parsed.length,
      mutants: shard.parsed.reduce((acc, k) => acc + (k.mutants || []).length, 0),
      fullBytes: shard.rawBytes, compactBytes, roundTripExact,
      savedPct: round(((shard.rawBytes - compactBytes) / shard.rawBytes) * 100, 1),
      fullParseMs: round(fullParseMs), compactParseMs: round(compactParseMs)
    });
    totalFullBytes += shard.rawBytes; totalCompactBytes += compactBytes;
    totalFullParseMs += fullParseMs; totalCompactParseMs += compactParseMs;
  }
  const loaderMs = medianMs(() => ChallengeCatalogLoader.loadMutationChallenges(), 1, LOADER_ITERATIONS);

  // ---- JvmMutationEngine payload bytes (84 real payloads: 42 starter + 42 golden) ----
  const payloadRows = [];
  const fullPayloadJsons = [];
  const compactPayloadJsons = [];
  for (const kata of katas) {
    const starterFiles = kata.workspaceFiles.map((f) => ({ path: f.path, content: f.content }));
    const goldenFiles = mergeReferenceSolution(kata.workspaceFiles, kata.referenceSolutionFiles);
    const fullMutants = kata.mutants || [];
    const compactMutants = fullMutants.map((m) => compactMutantByKey.get(`${kata.id}::${m.id}`));
    for (const [pass, files] of [['starter', starterFiles], ['golden', goldenFiles]]) {
      const fullJson = JSON.stringify({ files, mutants: fullMutants });
      const compactJson = JSON.stringify({ files, mutants: compactMutants });
      fullPayloadJsons.push(fullJson);
      compactPayloadJsons.push(compactJson);
      payloadRows.push({
        pass,
        fullBytes: Buffer.byteLength(fullJson, 'utf8'),
        compactBytes: Buffer.byteLength(compactJson, 'utf8'),
        fullMutantsBytes: Buffer.byteLength(JSON.stringify(fullMutants), 'utf8'),
        compactMutantsBytes: Buffer.byteLength(JSON.stringify(compactMutants), 'utf8')
      });
    }
  }
  const sum = (rows, key) => rows.reduce((acc, row) => acc + row[key], 0);
  const summarizePass = (rows) => ({ count: rows.length, fullBytes: sum(rows, 'fullBytes'), compactBytes: sum(rows, 'compactBytes') });
  const payloadFullTotal = sum(payloadRows, 'fullBytes');
  const payloadCompactTotal = sum(payloadRows, 'compactBytes');
  const payloadParseFullMs = medianMs(() => { for (const json of fullPayloadJsons) JSON.parse(json); }, 1, PAYLOAD_PARSE_ITERATIONS);
  const payloadParseCompactMs = medianMs(() => { for (const json of compactPayloadJsons) JSON.parse(json); }, 1, PAYLOAD_PARSE_ITERATIONS);

  // ---- Apply (in-memory reconstruction) time ----
  let sink = 0;
  const applyTotalsNs = [];
  const perKataSamples = new Map(patchPlan.map((p) => [p.kataId, []]));
  for (let it = 0; it < APPLY_ITERATIONS; it++) {
    let totalNs = 0;
    for (const entry of patchPlan) {
      const started = process.hrtime.bigint();
      const prepared = new Map();
      for (const [file, content] of entry.targetFiles) prepared.set(file, prepareBase(content));
      for (const item of entry.entries) sink += applyToPrepared(prepared.get(item.file), item.patch).length;
      const dt = Number(process.hrtime.bigint() - started);
      totalNs += dt;
      perKataSamples.get(entry.kataId).push(dt);
    }
    applyTotalsNs.push(totalNs);
  }
  const applyMedianNs = median(applyTotalsNs);
  const applyMaxKataMedianUs = round(Math.max(...patchPlan.map((p) => median(perKataSamples.get(p.kataId)) / 1000)), 2);
  // Full format needs no reconstruction; measure its direct-read baseline for comparison.
  const readSamplesNs = [];
  for (let it = 0; it < APPLY_ITERATIONS; it++) {
    const started = process.hrtime.bigint();
    for (const kata of katas) for (const mutant of kata.mutants || []) sink += mutant.mutatedContent.length;
    readSamplesNs.push(Number(process.hrtime.bigint() - started));
  }
  if (!Number.isFinite(sink)) throw new Error('unreachable sink');

  // ---- Golden-gate wall time from the real CI step wrapping `npm run test:practice:mutation-golden` ----
  const goldenRaw = process.env.GOLDEN_GATE_WALL_MS;
  const goldenWallMs = goldenRaw ? Number(goldenRaw) : null;
  if (goldenWallMs !== null && (!Number.isFinite(goldenWallMs) || goldenWallMs <= 0)) fail(`Invalid GOLDEN_GATE_WALL_MS=${goldenRaw}`);

  const totalMutants = proofs.mutants;
  const proofsOk =
    failures.length === 0 && totalMutants > 0 &&
    proofs.fullUnits === totalMutants && proofs.targetsResolved === totalMutants &&
    proofs.byteForByte === totalMutants && proofs.driftRejected === totalMutants &&
    proofs.shaCorruptionRejected === totalMutants &&
    proofs.contextTamperRejected === proofs.contextTamperTested;

  const summary = {
    schemaVersion: 1, spec: '73 §4.8 / T10 #295',
    measuredCommit: process.env.GITHUB_SHA || null, runId: process.env.GITHUB_RUN_ID || null,
    compactFormat: 'line-hunk-v1: patch { start, removed[], added[], baseSha=sha256(base)[:16] }',
    catalog: { shards: shards.length, katas: katas.length, mutants: totalMutants, enginePayloads: payloadRows.length },
    shardBytes: {
      full: totalFullBytes, compact: totalCompactBytes, savedBytes: totalFullBytes - totalCompactBytes,
      savedPct: round(((totalFullBytes - totalCompactBytes) / totalFullBytes) * 100, 2),
      roundTripExactShards: perShard.filter((r) => r.roundTripExact).length
    },
    parseMs: {
      shardsFullTotal: round(totalFullParseMs), shardsCompactTotal: round(totalCompactParseMs),
      loaderFullMsMedian: round(loaderMs),
      payloadsFullMsMedian: round(payloadParseFullMs), payloadsCompactMsMedian: round(payloadParseCompactMs)
    },
    perShard,
    enginePayload: {
      count: payloadRows.length, fullTotalBytes: payloadFullTotal, compactTotalBytes: payloadCompactTotal,
      savedBytes: payloadFullTotal - payloadCompactTotal,
      savedPct: round(((payloadFullTotal - payloadCompactTotal) / payloadFullTotal) * 100, 2),
      fullAvgBytes: round(payloadFullTotal / payloadRows.length, 1),
      compactAvgBytes: round(payloadCompactTotal / payloadRows.length, 1),
      fullMaxBytes: Math.max(...payloadRows.map((r) => r.fullBytes)),
      compactMaxBytes: Math.max(...payloadRows.map((r) => r.compactBytes)),
      mutantsSectionFullBytes: sum(payloadRows, 'fullMutantsBytes'),
      mutantsSectionCompactBytes: sum(payloadRows, 'compactMutantsBytes'),
      starter: summarizePass(payloadRows.filter((r) => r.pass === 'starter')),
      golden: summarizePass(payloadRows.filter((r) => r.pass === 'golden'))
    },
    apply: {
      iterations: APPLY_ITERATIONS, fullNoopReadMsMedian: round(median(readSamplesNs) / 1e6, 4),
      compactApplyTotalMsMedian: round(applyMedianNs / 1e6, 4),
      compactApplyPerMutantUsMedian: round(applyMedianNs / 1000 / totalMutants, 2),
      compactApplyMaxKataUsMedian: applyMaxKataMedianUs
    },
    proofs: { ok: proofsOk, ...proofs, failureCount: failures.length, failures: failures.slice(0, 20) },
    goldenGate: {
      wallMs: goldenWallMs,
      source: goldenWallMs !== null ? 'GOLDEN_GATE_WALL_MS env (CI step wrapping npm run test:practice:mutation-golden)' : 'not provided'
    }
  };

  console.log('========================================================================\nMUTANT REPRESENTATION MEASUREMENT (Spec 73 §4.8 / T10 #295)\n========================================================================');
  console.log(`measuredCommit=${summary.measuredCommit} runId=${summary.runId} catalog=${shards.length} shards / ${katas.length} katas / ${totalMutants} mutants`);
  console.table(perShard);
  console.log(`Shards: full=${totalFullBytes} B -> compact=${totalCompactBytes} B (saved ${summary.shardBytes.savedBytes} B, ${summary.shardBytes.savedPct}%) | parse ${round(totalFullParseMs)} ms -> ${round(totalCompactParseMs)} ms | loader=${round(loaderMs)} ms`);
  console.log(`Engine payloads=${payloadRows.length}: full=${payloadFullTotal} B -> compact=${payloadCompactTotal} B (saved ${summary.enginePayload.savedPct}%) | avg ${summary.enginePayload.fullAvgBytes} -> ${summary.enginePayload.compactAvgBytes} B | max ${summary.enginePayload.fullMaxBytes} -> ${summary.enginePayload.compactMaxBytes} B`);
  console.log(`Mutants section=${summary.enginePayload.mutantsSectionFullBytes} B -> ${summary.enginePayload.mutantsSectionCompactBytes} B | payload parse ${round(payloadParseFullMs)} ms -> ${round(payloadParseCompactMs)} ms`);
  console.log(`Apply: compact total=${summary.apply.compactApplyTotalMsMedian} ms (${summary.apply.compactApplyPerMutantUsMedian} us/mutant, max kata=${applyMaxKataMedianUs} us) | full no-op read=${summary.apply.fullNoopReadMsMedian} ms`);
  console.log(`Golden gate wall time: ${goldenWallMs !== null ? `${goldenWallMs} ms` : 'not provided'}`);
  console.log(`Proofs: fullUnits=${proofs.fullUnits}/${totalMutants} targets=${proofs.targetsResolved}/${totalMutants} byteForByte=${proofs.byteForByte}/${totalMutants} driftRejected=${proofs.driftRejected}/${totalMutants} shaRejected=${proofs.shaCorruptionRejected}/${totalMutants} contextRejected=${proofs.contextTamperRejected}/${proofs.contextTamperTested}`);
  if (failures.length > 0) for (const failure of failures) console.log(`  - ${failure}`);
  console.log(`Result: ${proofsOk ? 'ALL PROOFS PASSED' : 'FAILED'}`);
  console.log(`REPRESENTATION_MEASUREMENT_JSON=${JSON.stringify(summary)}`);
  if (!proofsOk) process.exitCode = 1;
}

try { main(); } catch (err) {
  console.error('❌ Mutant representation measurement crashed:', err);
  process.exitCode = 1;
}
