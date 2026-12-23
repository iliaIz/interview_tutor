/**
 * Mutant Representation Cutover Proof Gate (Spec 77 §4.6 / T24 #316).
 *
 * Extends the T10 measurement script into the cutover proof gate. Real seams:
 * ChallengeCatalogLoader.loadMutationChallenges(), committed json/mutation_challenges
 * shards, real TS/Java decoders (shared fixture vectors through the resident daemon),
 * real JvmMutationEngine payload shape, real TestQualityScanner / AstSecurityScanner /
 * JavaStaticAnalysisEngine, and the golden-gate summary handoff produced by
 * verify_mutation_golden_gate.js against fixtures/mutation_evaluation_baseline.json.
 *
 * Exit 1 unless lossless mutant reconstruction, negative controls (drift, corrupt baseSha,
 * tampered context), strict break-even lint, scanner/AST equivalence, golden
 * equivalence, latency within the per-mutant-scaled Spec 77 budget, migration
 * guards, and catalog-hash preservation
 * all pass. Catalog manifests are never modified by this gate.
 *
 * Cognitive limit: <= 350 lines.
 */
'use strict';

const { runRepresentationGate } = require('./mutation_representation_gate');

function printSummary(summary) {
  const proofs = summary.proofs;
  const counts = proofs.catalogCounts;
  const neg = proofs.negativeCounts;
  const ast = proofs.scannerAstCounts;
  const apply = summary.apply;
  const payload = summary.enginePayload;
  const shardBytes = summary.shardBytes;

  console.log('========================================================================');
  console.log('MUTANT REPRESENTATION CUTOVER PROOF GATE (Spec 77 §4.6 / T25 #317)');
  console.log('========================================================================');
  console.log(
    `measuredCommit=${summary.measuredCommit} runId=${summary.runId} ` +
    `catalog=${summary.catalog.shards} shards / ${summary.catalog.katas} katas / ` +
    `${summary.catalog.mutants} mutants`
  );
  console.table(summary.perShard);
  console.log(
    `Shards: full=${shardBytes.full} B -> chosen=${shardBytes.compact} B ` +
    `(saved ${shardBytes.savedBytes} B, ${shardBytes.savedPct}%) | ` +
    `parse ${summary.parseMs.shardsFullTotal} ms -> ${summary.parseMs.shardsCompactTotal} ms | ` +
    `loader=${summary.parseMs.loaderFullMsMedian} ms`
  );
  console.log(
    `Engine payloads=${payload.count}: full=${payload.fullTotalBytes} B -> ` +
    `chosen=${payload.compactTotalBytes} B (saved ${payload.savedPct}%) | ` +
    `avg ${payload.fullAvgBytes} -> ${payload.compactAvgBytes} B | ` +
    `max ${payload.fullMaxBytes} -> ${payload.compactMaxBytes} B`
  );
  console.log(
    `Mutants section=${payload.mutantsSectionFullBytes} B -> ` +
    `${payload.mutantsSectionCompactBytes} B | non-growing=` +
    `${payload.mutantsSectionNonGrowing} | payload parse ` +
    `${summary.parseMs.payloadsFullMsMedian} ms -> ${summary.parseMs.payloadsCompactMsMedian} ms`
  );
  console.log(
    `Break-even: patch=${summary.breakEven.planned.patchChosen} ` +
    `full=${summary.breakEven.planned.fullChosen} | migrated actual ` +
    `full=${summary.breakEven.actualMigrated.full} patch=${summary.breakEven.actualMigrated.patch}`
  );
  const reverse = summary.breakEven.reverseShard;
  if (reverse) {
    console.log(
      `02_l1_reverse.json: actualFull=${reverse.actualFull}/${reverse.mutants} ` +
      `actualPatch=${reverse.actualPatch}; strict plan patch=${reverse.strictRulePatchChosen} ` +
      `full=${reverse.strictRuleFullChosen}`
    );
  }
  console.log(
    `Apply: prepared total=${apply.compactApplyTotalMsMedian} ms ` +
    `(${apply.compactApplyPerMutantUsMedian} us/mutant, max kata=${apply.compactApplyMaxKataUsMedian} us, ` +
    `target<=${apply.targetMs} ms, met=${apply.targetMet}) | real decoder sweep=` +
    `${apply.decoderSweepMsMedian} ms | full no-op read=${apply.fullNoopReadMsMedian} ms`
  );
  console.log(
    `Golden gate: wall=${summary.goldenGate.wallMs} ms | ` +
    `baseline matched=${proofs.goldenValidation.matchedKatas}/` +
    `${proofs.goldenValidation.baselineKatas}`
  );
  console.log(
    `Proofs: lossless actual=${counts.actualLossless}/${counts.mutants} ` +
    `chosen=${counts.chosenLossless}/${counts.mutants} ` +
    `fullUnits=${counts.fullUnits}/${counts.mutants} ` +
    `workspaceMissing=${counts.workspaceFilesMissing} ` +
    `breakEven=${counts.breakEvenRuleMatched}/${counts.mutants}`
  );
  console.log(
    `Negatives: patchCandidates=${neg.candidates} lossless=${neg.candidatesLossless} ` +
    `drift=${neg.driftRejected} sha=${neg.shaCorruptionRejected} ` +
    `context=${neg.contextTamperRejected}/${neg.contextTamperTested} ` +
    `range=${neg.rangeRejected} format=${neg.formatRejected} ` +
    `union=${neg.unionRejected}/${neg.unionTested} ` +
    `sharedVectors=${neg.sharedVectorParity}/${neg.sharedVectorCount}`
  );
  console.log(
    `Scanner/AST: baselineKatas=${ast.baselineKatas} (warnings=${ast.baselineWarnings}) ` +
    `mutants=${ast.mutantsProcessed} scanner=${ast.scannerEqual} security=${ast.securityEqual} ` +
    `static=${ast.staticEqual} statusOk=${ast.analysisStatusOk} compilerErrors=${ast.compilerErrors} ` +
    `warnings=${ast.fullWarnings}/${ast.reconstructedWarnings} ` +
    `blockedEquivalent=${ast.securityBlockedEquivalent}`
  );
  console.log(
    `Tooling: strictPatch=${proofs.toolingChecks.strictRuleSyntheticPatch} ` +
    `strictFull=${proofs.toolingChecks.strictRuleSyntheticFull} ` +
    `deterministic=${proofs.toolingChecks.strictRuleDeterministic} ` +
    `syntheticRoundTrip=${proofs.toolingChecks.syntheticRoundTripExact} ` +
    `guardRefusal=${proofs.toolingChecks.guardedRefusal} ` +
    `readbackExact=${proofs.toolingChecks.readbackShardsExact} ` +
    `readbackLossless=${proofs.toolingChecks.readbackLossless} ` +
    `catalogHashesPreserved=${proofs.catalogHashesPreserved}`
  );
  if (proofs.failures.length > 0) {
    for (const failure of proofs.failures) console.log(`  - ${failure}`);
  }
  console.log(`Result: ${proofs.ok ? 'ALL PROOFS PASSED' : 'FAILED'}`);
}

async function main() {
  const summary = await runRepresentationGate();
  printSummary(summary);
  console.log(`REPRESENTATION_MEASUREMENT_JSON=${JSON.stringify(summary)}`);
  if (!summary.proofs.ok) process.exitCode = 1;
}

main().catch((err) => {
  console.error('Mutant representation proof gate crashed:', err);
  process.exitCode = 1;
});
