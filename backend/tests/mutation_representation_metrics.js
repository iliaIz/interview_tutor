/**
 * Spec 77 §4.6 / T24 (#316): raw catalog/payload/parse/latency measurements.
 *
 * Measurement-only: reads the real catalog shards, computes chosen-format (strict
 * break-even mixed full/patch) bytes and parse/latency timings. Never writes files.
 * The prepared-base timing method matches the T10 measurement baseline (hash each
 * distinct base file once per kata per sweep), and a real-decoder sweep is reported
 * alongside it. The latency budget is normalized to the T10 calibrated per-mutant
 * rate (0.5 ms / 162 mutants, Spec 77 amendment 2026-12-24): targetMs scales
 * linearly with catalog mutant count. Cognitive limit: <= 350 lines.
 */
'use strict';

const { ChallengeCatalogLoader } = require('../dist/services/db/ChallengeCatalogLoader');
const { reconstructMutantContent } = require('../dist/services/sandbox/MutantPatchDecoder');
const { shortSha, serializedBytes } = require('./mutation_representation_tooling');

const PARSE_WARMUP = 3;
const SHARD_PARSE_ITERATIONS = 15;
const LOADER_ITERATIONS = 5;
const PAYLOAD_PARSE_ITERATIONS = 10;
const APPLY_WARMUP_SWEEPS = 30;
const APPLY_ITERATIONS = 300;
const LATENCY_BUDGET_BASE_MS = 0.5;
const LATENCY_BUDGET_BASE_MUTANTS = 162;

const round = (value, digits = 3) => Number(value.toFixed(digits));

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function medianMs(fn, warmup, iterations) {
  for (let i = 0; i < warmup; i++) fn();
  const samples = [];
  for (let i = 0; i < iterations; i++) {
    const started = process.hrtime.bigint();
    fn();
    samples.push(Number(process.hrtime.bigint() - started) / 1e6);
  }
  return median(samples);
}

function mergeReferenceSolution(workspaceFiles, referenceSolutionFiles) {
  const byPath = new Map(
    (workspaceFiles || []).map((file) => [file.path, { path: file.path, content: file.content }])
  );
  for (const golden of referenceSolutionFiles || []) {
    byPath.set(golden.path, { path: golden.path, content: golden.content });
  }
  return [...byPath.values()];
}

function measureCatalogAndPayloads(katas, plan) {
  const perShard = [];
  let totalFullBytes = 0;
  let totalChosenBytes = 0;
  let totalFullParseMs = 0;
  let totalChosenParseMs = 0;
  for (const shard of plan.shards) {
    const fullParseMs = medianMs(
      () => JSON.parse(shard.fullSerialized),
      PARSE_WARMUP,
      SHARD_PARSE_ITERATIONS
    );
    const chosenParseMs = medianMs(
      () => JSON.parse(shard.serialized),
      PARSE_WARMUP,
      SHARD_PARSE_ITERATIONS
    );
    perShard.push({
      shard: shard.name,
      katas: shard.katas,
      mutants: shard.mutants,
      fullBytes: shard.fullBytes,
      compactBytes: shard.migratedBytes,
      chosenPatch: shard.patchChosen,
      chosenFull: shard.fullChosen,
      roundTripExact: shard.roundTripExact,
      savedPct: shard.savedPct,
      fullParseMs: round(fullParseMs),
      compactParseMs: round(chosenParseMs)
    });
    totalFullBytes += shard.fullBytes;
    totalChosenBytes += shard.migratedBytes;
    totalFullParseMs += fullParseMs;
    totalChosenParseMs += chosenParseMs;
  }
  const loaderMs = medianMs(
    () => ChallengeCatalogLoader.loadMutationChallenges(),
    1,
    LOADER_ITERATIONS
  );

  const entryByKey = new Map(plan.entries.map((entry) => [`${entry.kataId}::${entry.mutantId}`, entry]));
  const payloadRows = [];
  const fullPayloadJsons = [];
  const chosenPayloadJsons = [];
  let payloadBreakEvenViolations = 0;
  for (const kata of katas) {
    const starterFiles = (kata.workspaceFiles || []).map(
      (file) => ({ path: file.path, content: file.content })
    );
    const goldenFiles = mergeReferenceSolution(kata.workspaceFiles, kata.referenceSolutionFiles);
    const fullMutants = (kata.mutants || []).map(
      (mutant) => entryByKey.get(`${kata.id}::${mutant.id}`).fullMutant
    );
    const chosenMutants = (kata.mutants || []).map(
      (mutant) => entryByKey.get(`${kata.id}::${mutant.id}`).chosenMutant
    );
    for (const [pass, files] of [['starter', starterFiles], ['golden', goldenFiles]]) {
      const fullJson = JSON.stringify({ files, mutants: fullMutants });
      const chosenJson = JSON.stringify({ files, mutants: chosenMutants });
      fullPayloadJsons.push(fullJson);
      chosenPayloadJsons.push(chosenJson);
      const fullMutantsBytes = serializedBytes(fullMutants);
      const chosenMutantsBytes = serializedBytes(chosenMutants);
      if (chosenMutantsBytes > fullMutantsBytes) payloadBreakEvenViolations++;
      payloadRows.push({
        pass,
        fullBytes: Buffer.byteLength(fullJson, 'utf8'),
        compactBytes: Buffer.byteLength(chosenJson, 'utf8'),
        fullMutantsBytes,
        compactMutantsBytes: chosenMutantsBytes
      });
    }
  }

  const sum = (rows, key) => rows.reduce((acc, row) => acc + row[key], 0);
  const summarizePass = (rows) => ({
    count: rows.length,
    fullBytes: sum(rows, 'fullBytes'),
    compactBytes: sum(rows, 'compactBytes')
  });
  const payloadFullTotal = sum(payloadRows, 'fullBytes');
  const payloadChosenTotal = sum(payloadRows, 'compactBytes');
  const payloadParseFullMs = medianMs(
    () => { for (const json of fullPayloadJsons) JSON.parse(json); },
    1,
    PAYLOAD_PARSE_ITERATIONS
  );
  const payloadParseChosenMs = medianMs(
    () => { for (const json of chosenPayloadJsons) JSON.parse(json); },
    1,
    PAYLOAD_PARSE_ITERATIONS
  );
  const mutantsSectionFullBytes = sum(payloadRows, 'fullMutantsBytes');
  const mutantsSectionChosenBytes = sum(payloadRows, 'compactMutantsBytes');

  return {
    shardBytes: {
      full: totalFullBytes,
      compact: totalChosenBytes,
      savedBytes: totalFullBytes - totalChosenBytes,
      savedPct: totalFullBytes > 0
        ? round(((totalFullBytes - totalChosenBytes) / totalFullBytes) * 100, 2)
        : 0,
      roundTripExactShards: perShard.filter((row) => row.roundTripExact).length
    },
    parseMs: {
      shardsFullTotal: round(totalFullParseMs),
      shardsCompactTotal: round(totalChosenParseMs),
      loaderFullMsMedian: round(loaderMs),
      payloadsFullMsMedian: round(payloadParseFullMs),
      payloadsCompactMsMedian: round(payloadParseChosenMs)
    },
    perShard,
    enginePayload: {
      count: payloadRows.length,
      fullTotalBytes: payloadFullTotal,
      compactTotalBytes: payloadChosenTotal,
      savedBytes: payloadFullTotal - payloadChosenTotal,
      savedPct: payloadFullTotal > 0
        ? round(((payloadFullTotal - payloadChosenTotal) / payloadFullTotal) * 100, 2)
        : 0,
      fullAvgBytes: round(payloadFullTotal / payloadRows.length, 1),
      compactAvgBytes: round(payloadChosenTotal / payloadRows.length, 1),
      fullMaxBytes: Math.max(...payloadRows.map((row) => row.fullBytes)),
      compactMaxBytes: Math.max(...payloadRows.map((row) => row.compactBytes)),
      mutantsSectionFullBytes,
      mutantsSectionCompactBytes: mutantsSectionChosenBytes,
      mutantsSectionNonGrowing: mutantsSectionChosenBytes <= mutantsSectionFullBytes &&
        payloadBreakEvenViolations === 0,
      payloadBreakEvenViolations,
      starter: summarizePass(payloadRows.filter((row) => row.pass === 'starter')),
      golden: summarizePass(payloadRows.filter((row) => row.pass === 'golden'))
    }
  };
}

function prepareBase(base) {
  return { lines: base.split('\n'), sha: shortSha(base) };
}

function applyToPrepared(prepared, patch) {
  if (prepared.sha !== patch.baseSha) throw new Error('PATCH_BASE_SHA_MISMATCH');
  const end = patch.start + patch.removed.length;
  if (!Number.isInteger(patch.start) || patch.start < 0 || end > prepared.lines.length) {
    throw new Error('PATCH_RANGE_OUT_OF_BOUNDS');
  }
  for (let i = 0; i < patch.removed.length; i++) {
    if (prepared.lines[patch.start + i] !== patch.removed[i]) {
      throw new Error('PATCH_CONTEXT_MISMATCH');
    }
  }
  return prepared.lines.slice(0, patch.start).concat(patch.added, prepared.lines.slice(end)).join('\n');
}

function measureApplyLatency(katas, plan) {
  const entryByKey = new Map(plan.entries.map((entry) => [`${entry.kataId}::${entry.mutantId}`, entry]));
  const groups = katas.map((kata) => ({
    kataId: kata.id,
    entries: (kata.mutants || []).map((mutant) => entryByKey.get(`${kata.id}::${mutant.id}`))
  }));
  let sink = 0;
  const perKataSamples = new Map(groups.map((group) => [group.kataId, []]));
  const sweep = () => {
    let totalNs = 0;
    for (const group of groups) {
      const started = process.hrtime.bigint();
      const prepared = new Map();
      for (const entry of group.entries) {
        if (!prepared.has(entry.file)) prepared.set(entry.file, prepareBase(entry.base));
      }
      for (const entry of group.entries) {
        if (entry.chosenRepresentation === 'patch') {
          sink += applyToPrepared(prepared.get(entry.file), entry.patch).length;
        } else {
          sink += entry.canonicalContent.length;
        }
      }
      const dt = Number(process.hrtime.bigint() - started);
      totalNs += dt;
      perKataSamples.get(group.kataId).push(dt);
    }
    return totalNs;
  };
  for (let i = 0; i < APPLY_WARMUP_SWEEPS; i++) sweep();
  perKataSamples.forEach((samples) => samples.splice(0, samples.length));
  const legacySamples = [];
  for (let i = 0; i < APPLY_ITERATIONS; i++) legacySamples.push(sweep());
  const preparedMedianNs = median(legacySamples);
  const maxKataNs = Math.max(
    ...[...perKataSamples.values()].map((samples) => median(samples))
  );

  const readSamples = [];
  for (let i = 0; i < 100; i++) {
    const started = process.hrtime.bigint();
    for (const entry of plan.entries) sink += entry.fullMutant.mutatedContent.length;
    readSamples.push(Number(process.hrtime.bigint() - started));
  }
  const readMedianNs = median(readSamples);

  const baseByKey = new Map(plan.entries.map((entry) => [
    `${entry.kataId}::${entry.file}`,
    entry.base
  ]));
  const decoderSweep = () => {
    for (const entry of plan.entries) {
      const decoded = reconstructMutantContent(
        baseByKey.get(`${entry.kataId}::${entry.file}`),
        entry.chosenMutant
      );
      if (!decoded.ok) throw new Error(`${entry.label}: ${decoded.error}`);
      sink += decoded.content.length;
    }
  };
  const decoderSamples = [];
  for (let i = 0; i < 10; i++) decoderSweep();
  for (let i = 0; i < 100; i++) {
    const started = process.hrtime.bigint();
    decoderSweep();
    decoderSamples.push(Number(process.hrtime.bigint() - started));
  }
  const decoderMedianNs = median(decoderSamples);
  if (!Number.isFinite(sink)) throw new Error('unreachable latency sink');

  const totalMutants = plan.entries.length;
  const targetMsExact = (LATENCY_BUDGET_BASE_MS * totalMutants) / LATENCY_BUDGET_BASE_MUTANTS;
  return {
    mutantCount: totalMutants,
    targetMs: round(targetMsExact, 4),
    targetPerMutantUs: round((LATENCY_BUDGET_BASE_MS * 1000) / LATENCY_BUDGET_BASE_MUTANTS, 3),
    baselineTargetMs: LATENCY_BUDGET_BASE_MS,
    baselineMutants: LATENCY_BUDGET_BASE_MUTANTS,
    baselineMeasuredMs: 0.3563,
    iterations: APPLY_ITERATIONS,
    fullNoopReadMsMedian: round(readMedianNs / 1e6, 4),
    compactApplyTotalMsMedian: round(preparedMedianNs / 1e6, 4),
    compactApplyPerMutantUsMedian: round(preparedMedianNs / 1000 / totalMutants, 2),
    compactApplyMaxKataUsMedian: round(maxKataNs / 1000, 2),
    decoderSweepMsMedian: round(decoderMedianNs / 1e6, 4),
    decoderSweepPerMutantUsMedian: round(decoderMedianNs / 1000 / totalMutants, 2),
    targetMet: preparedMedianNs / 1e6 <= targetMsExact
  };
}

module.exports = {
  measureCatalogAndPayloads,
  measureApplyLatency
};
