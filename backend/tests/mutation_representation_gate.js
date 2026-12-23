/**
 * Spec 77 §4.6 / T24 (#316): cutover proof-gate coordinator.
 *
 * Proves on the unmodified baseline catalog:
 *   1. cargo-cult-free lossless reconstruction for every mutant (actual + planned chosen form)
 *   2. negative controls with exact PATCH_* codes + shared Java/TS vectors
 *   3. strict per-mutant break-even lint + non-growing payload mutant sections
 *   4. scanner / AST / compiler-grade equivalence on full vs reconstructed sources
 *   5. golden-gate equivalence from the CI summary handoff (all snapshot katas vs baseline)
 *   6. reconstruction latency within the per-mutant-scaled budget (0.5 ms at the
 *      162-mutant baseline, i.e. <= 3.086 us/mutant; Spec 77 amendment 2026-12-24)
 *   7. migration helper guards (strict break-even, refusal, temp-dir write readback)
 *   8. catalog manifest bytes untouched by the gate
 *
 * Cognitive limit: <= 350 lines.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  validateMutantRepresentation,
  reconstructMutantContent
} = require('../dist/services/sandbox/MutantPatchDecoder');
const {
  loadCatalogInputs,
  verifyCatalogProofs
} = require('./mutation_representation_catalog');
const {
  measureCatalogAndPayloads,
  measureApplyLatency
} = require('./mutation_representation_metrics');
const { verifyNegativeControls } = require('./mutation_representation_negatives');
const { verifyScannerAstEquivalence } = require('./mutation_scanner_ast_equivalence');
const {
  loadEvaluationBaseline,
  validateGoldenGateSummaryAgainstBaseline
} = require('./golden_gate_baseline');
const {
  migrateMutant,
  planCatalogMigration,
  writeMigratedShards
} = require('./mutation_representation_tooling');

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function hashCatalogShards(shardDir, shardNames) {
  const hashes = {};
  for (const name of shardNames) hashes[name] = sha256File(path.join(shardDir, name));
  return hashes;
}

function compareCatalogHashes(before, after) {
  const failures = [];
  for (const name of Object.keys(before)) {
    if (before[name] !== after[name]) failures.push(`${name}: manifest bytes changed during gate`);
  }
  return { ok: failures.length === 0, failures };
}

function verifyGoldenHandoff() {
  const failures = [];
  const baseline = loadEvaluationBaseline();
  const summaryPath = process.env.MUTATION_GOLDEN_GATE_SUMMARY_PATH;
  let summary = null;
  if (!summaryPath) {
    failures.push('MUTATION_GOLDEN_GATE_SUMMARY_PATH is required (golden gate summary handoff)');
  } else if (!fs.existsSync(summaryPath)) {
    failures.push(`golden-gate summary file does not exist: ${summaryPath}`);
  } else {
    try {
      summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
    } catch (err) {
      failures.push(`golden-gate summary is not valid JSON: ${err.message}`);
    }
  }
  const validation = summary
    ? validateGoldenGateSummaryAgainstBaseline(summary, baseline)
    : { ok: false, failures: ['golden-gate summary unavailable'], checkedKatas: 0, matchedKatas: 0 };
  if (summary && !validation.ok) {
    for (const failure of validation.failures) failures.push(failure);
  }
  const wallRaw = process.env.GOLDEN_GATE_WALL_MS;
  const wallMs = wallRaw === undefined || wallRaw === '' ? null : Number(wallRaw);
  if (wallMs === null || !Number.isFinite(wallMs) || wallMs <= 0) {
    failures.push(`GOLDEN_GATE_WALL_MS must be a positive number, got ${wallRaw}`);
  }
  return {
    ok: failures.length === 0 && validation.ok === true && wallMs !== null && wallMs > 0,
    validation,
    wallMs,
    measuredCommit: summary ? summary.measuredCommit || null : null,
    runId: summary ? summary.runId || null : null,
    summaryTotalLatencyMs: summary ? summary.totalLatencyMs ?? null : null,
    passFailSet: summary ? summary.passFailSet || null : null,
    summaryBasename: summaryPath ? path.basename(summaryPath) : null,
    failures
  };
}

function verifyToolingGuards() {
  const failures = [];
  const checks = {
    strictRuleSyntheticPatch: false,
    strictRuleSyntheticFull: false,
    strictRuleDeterministic: false,
    syntheticRoundTripExact: false,
    guardedRefusal: false,
    unresolvedPlanRefused: false,
    readbackShardsExact: false,
    readbackLossless: false
  };
  try {
    const longBase = [
      'package synthetic;',
      'public class Synthetic {',
      ...Array.from({ length: 12 }, (_, i) => `    private int field${i} = ${i};`),
      '}'
    ].join('\n');
    const longMutated = longBase.replace('field5 = 5;', 'field5 = 555555;');
    const longMutant = { id: 'synthetic_long', file: 'Synthetic.java', mutatedContent: longMutated };
    const longA = migrateMutant(longMutant, longBase, 'synthetic-long');
    const longB = migrateMutant(longMutant, longBase, 'synthetic-long-2');
    checks.strictRuleSyntheticPatch =
      longA.chosenRepresentation === 'patch' && longA.patchBytes < longA.fullBytes;
    checks.strictRuleDeterministic =
      JSON.stringify(longA.chosenMutant) === JSON.stringify(longB.chosenMutant) &&
      longA.chosenRepresentation === longB.chosenRepresentation;
    const shortBase = 'class Tiny { int x = 1; }';
    const shortMutated = 'class Tiny { int x = 2; }';
    const shortMutant = { id: 'synthetic_short', file: 'Tiny.java', mutatedContent: shortMutated };
    const shortResult = migrateMutant(shortMutant, shortBase, 'synthetic-short');
    checks.strictRuleSyntheticFull =
      shortResult.chosenRepresentation === 'full' && shortResult.patchBytes >= shortResult.fullBytes;
    if (!checks.strictRuleSyntheticPatch) failures.push('synthetic strict break-even did not choose patch');
    if (!checks.strictRuleSyntheticFull) failures.push('synthetic strict break-even did not choose full');
    if (!checks.strictRuleDeterministic) failures.push('synthetic migration is not deterministic');

    const syntheticParsed = [{
      id: 'synthetic_kata',
      workspaceFiles: [
        { path: 'Synthetic.java', content: longBase },
        { path: 'Tiny.java', content: shortBase }
      ],
      mutants: [longMutant, shortMutant]
    }];
    const rawText = `${JSON.stringify(syntheticParsed, null, 2).replace(/\n/g, '\r\n')}\r\n`;
    const syntheticPlan = planCatalogMigration([{
      name: 'synthetic_shard.json',
      rawText,
      rawBytes: Buffer.byteLength(rawText, 'utf8'),
      parsed: syntheticParsed
    }]);
    const syntheticShard = syntheticPlan.shards[0];
    checks.syntheticRoundTripExact = Boolean(
      syntheticPlan.failures.length === 0 &&
      syntheticShard.changed &&
      syntheticShard.roundTripExact &&
      syntheticShard.newlineStyle === 'crlf' &&
      syntheticShard.serialized.endsWith('\r\n') &&
      !syntheticShard.serialized.replace(/\r\n/g, '').includes('\n')
    );
    if (!checks.syntheticRoundTripExact) {
      failures.push('synthetic CRLF shard round-trip/newline preservation failed');
    }

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mutant-migration-guard-'));
    try {
      const targetPath = path.join(tempDir, syntheticShard.name);
      fs.writeFileSync(targetPath, syntheticShard.originalRawText, 'utf8');
      const originalHash = sha256File(targetPath);
      let refusalMessage = null;
      try {
        writeMigratedShards(syntheticPlan, { ok: false }, tempDir);
      } catch (err) {
        refusalMessage = err.message;
      }
      checks.guardedRefusal = Boolean(
        refusalMessage && refusalMessage.includes('MIGRATION_REFUSED') &&
        sha256File(targetPath) === originalHash
      );
      if (!checks.guardedRefusal) failures.push('writeMigratedShards did not refuse failed proof gate');

      let unresolvedMessage = null;
      try {
        writeMigratedShards(
          { ...syntheticPlan, failures: ['synthetic unresolved failure'] },
          { ok: true },
          tempDir
        );
      } catch (err) {
        unresolvedMessage = err.message;
      }
      checks.unresolvedPlanRefused = Boolean(
        unresolvedMessage && unresolvedMessage.includes('MIGRATION_REFUSED') &&
        sha256File(targetPath) === originalHash
      );
      if (!checks.unresolvedPlanRefused) failures.push('writeMigratedShards did not refuse plan failures');

      const written = writeMigratedShards(syntheticPlan, { ok: true }, tempDir);
      checks.readbackShardsExact =
        written.length === 1 &&
        written[0] === syntheticShard.name &&
        fs.readFileSync(targetPath, 'utf8') === syntheticShard.serialized;
      if (!checks.readbackShardsExact) failures.push('temp-dir migrated shard readback differs from plan');

      const parsedMutants = new Map();
      const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
      for (const kata of parsed) {
        for (const mutant of kata.mutants || []) {
          parsedMutants.set(`${kata.id}::${mutant.id}`, mutant);
        }
      }
      let readbackLossless = 0;
      for (const entry of syntheticPlan.entries) {
        const mutant = parsedMutants.get(`${entry.kataId}::${entry.mutantId}`);
        const validation = mutant ? validateMutantRepresentation(mutant) : { ok: false };
        if (!validation.ok) continue;
        const decoded = reconstructMutantContent(entry.base, mutant);
        if (decoded.ok && decoded.content === entry.canonicalContent) readbackLossless++;
      }
      checks.readbackLossless = readbackLossless === syntheticPlan.entries.length;
      if (!checks.readbackLossless) {
        failures.push(`temp-dir migrated readback lossless ${readbackLossless}/${syntheticPlan.entries.length}`);
      }
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  } catch (err) {
    failures.push(`tooling guard crashed: ${err.message}`);
  }
  const checksOk = Object.values(checks).every((value) => value === true);
  return { ok: failures.length === 0 && checksOk, checks, failures };
}

async function runRepresentationGate() {
  const inputs = loadCatalogInputs();
  const beforeHashes = hashCatalogShards(inputs.shardDir, inputs.shardNames);
  const catalog = verifyCatalogProofs(inputs.katas, inputs.plan);
  const metrics = measureCatalogAndPayloads(inputs.katas, inputs.plan);
  const latency = measureApplyLatency(inputs.katas, inputs.plan);
  const golden = verifyGoldenHandoff();
  const negatives = await verifyNegativeControls(inputs.plan.entries);
  const scannerAst = await verifyScannerAstEquivalence(inputs.katas, inputs.plan.entries);
  const tooling = verifyToolingGuards();
  const afterHashes = hashCatalogShards(inputs.shardDir, inputs.shardNames);
  const hashes = compareCatalogHashes(beforeHashes, afterHashes);

  const failures = [];
  for (const failure of catalog.failures) failures.push(`catalog: ${failure}`);
  if (!metrics.enginePayload.mutantsSectionNonGrowing) {
    failures.push('break-even: engine payload mutant section exceeds full-format equivalent');
  }
  if (!latency.targetMet) {
    failures.push(
      `latency: ${latency.compactApplyTotalMsMedian} ms > scaled target ${latency.targetMs} ms ` +
      `(${latency.targetPerMutantUs} us/mutant at ${latency.mutantCount} mutants)`
    );
  }
  for (const failure of golden.failures) failures.push(`golden: ${failure}`);
  for (const failure of negatives.failures) failures.push(`negatives: ${failure}`);
  for (const failure of scannerAst.failures) failures.push(`scannerAst: ${failure}`);
  for (const failure of tooling.failures) failures.push(`tooling: ${failure}`);
  for (const failure of hashes.failures) failures.push(`catalogHash: ${failure}`);

  const ok =
    catalog.ok &&
    metrics.enginePayload.mutantsSectionNonGrowing &&
    latency.targetMet &&
    golden.ok &&
    negatives.ok &&
    scannerAst.ok &&
    tooling.ok &&
    hashes.ok &&
    failures.length === 0;

  const summary = {
    schemaVersion: 1,
    spec: '77 §4.6 / T25 #317 migrated-catalog cutover proof gate',
    measuredCommit: process.env.GITHUB_SHA || null,
    runId: process.env.GITHUB_RUN_ID || null,
    compactFormat: 'line-hunk-v1: patch { start, removed[], added[], baseSha=sha256(base)[:16] } + strict per-mutant break-even (full fallback)',
    catalog: {
      shards: catalog.counts.shards,
      katas: catalog.counts.katas,
      mutants: catalog.counts.mutants,
      enginePayloads: metrics.enginePayload.count
    },
    shardBytes: metrics.shardBytes,
    parseMs: metrics.parseMs,
    perShard: metrics.perShard,
    enginePayload: metrics.enginePayload,
    apply: latency,
    breakEven: {
      rule: 'chosen=patch iff JSON.stringify(compactMutant) bytes < JSON.stringify(fullMutant) bytes; otherwise full',
      actualMigrated: { full: catalog.totals.actualFull, patch: catalog.totals.actualPatch },
      planned: {
        patchChosen: catalog.totals.patchChosen,
        fullChosen: catalog.totals.fullChosen,
        fullMutantsBytes: catalog.totals.fullMutantsBytes,
        chosenMutantsBytes: catalog.totals.chosenMutantsBytes,
        compactCandidateMutantsBytes: catalog.totals.compactCandidateMutantsBytes,
        savedMutantBytes: catalog.totals.savedMutantBytes,
        fullShardBytes: catalog.totals.fullBytes,
        chosenShardBytes: catalog.totals.chosenBytes,
        savedShardBytes: catalog.totals.savedShardBytes
      },
      reverseShard: catalog.reverseShard
    },
    proofs: {
      ok,
      catalog: catalog.ok,
      catalogCounts: catalog.counts,
      negativeControls: negatives.ok,
      negativeCounts: negatives.counts,
      sharedVectors: negatives.sharedVectors,
      scannerAst: scannerAst.ok,
      scannerAstCounts: scannerAst.counts,
      securityBlockedEquivalent: scannerAst.blockedRecords,
      goldenGate: golden.ok,
      goldenValidation: {
        baselineCapturedFromCommit: golden.validation.baselineCapturedFromCommit || null,
        baselineKatas: golden.validation.baselineKatas || 0,
        checkedKatas: golden.validation.checkedKatas || 0,
        matchedKatas: golden.validation.matchedKatas || 0,
        summaryBasename: golden.summaryBasename
      },
      latency: latency.targetMet,
      tooling: tooling.ok,
      toolingChecks: tooling.checks,
      catalogHashesPreserved: hashes.ok,
      failureCount: failures.length,
      failures: failures.slice(0, 50)
    },
    goldenGate: {
      wallMs: golden.wallMs,
      source: 'GOLDEN_GATE_WALL_MS env (CI step wrapping npm run test:practice:mutation-golden)',
      summaryMeasuredCommit: golden.measuredCommit,
      summaryRunId: golden.runId,
      summaryTotalLatencyMs: golden.summaryTotalLatencyMs,
      passFailSet: golden.passFailSet
    }
  };
  return summary;
}

module.exports = {
  runRepresentationGate,
  verifyGoldenHandoff,
  verifyToolingGuards,
  hashCatalogShards,
  compareCatalogHashes
};
