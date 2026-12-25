/**
 * Two-Sided Real-Wire Golden Gate for the Testing & Mutation katas (Spec 67 T12 / #256, Spec 73 T09).
 *
 * For every kata ordered by `curriculumOrder` this gate executes JvmMutationEngine.execute(...)
 * against the real ResidentSandboxDaemon / CompilerService twice:
 *
 *   1. Starter pass  (`workspaceFiles`):
 *        baselinePassed === true, stillbornCount === 0,
 *        TestQualityScanner.isValid === true, mutationScore < requiredMutationScore.
 *   2. Golden pass   (`workspaceFiles` overlaid with `referenceSolutionFiles` BY PATH):
 *        baselinePassed === true, stillbornCount === 0,
 *        TestQualityScanner.isValid === true, mutationScore === 100.
 *
 * Design contract:
 *   - Sequential execution, no retries, no fail-fast: every kata runs and every failure is
 *     aggregated into the final table.
 *   - Per-kata watchdog (GOLDEN_GATE_WATCHDOG_MS, default 180000 ms). A watchdog abort stops
 *     further katas because the shared daemon state is no longer trustworthy.
 *   - The ResidentSandboxDaemon is shared infrastructure and is NEVER stopped by this gate;
 *     cleanup only releases this process's timers and forces exit if a stuck socket survives.
 *   - Reads all mutation shards through ChallengeCatalogLoader (dist), so `npm run build`
 *     must precede this script. Totals derive from the loaded catalog and the golden
 *     baseline snapshot count (Spec 73 §4.6-4.7).
 *
 * Cognitive limit: <= 350 lines.
 */

const fs = require('fs');
const path = require('path');

const { JvmMutationEngine } = require('../dist/services/sandbox/JvmMutationEngine');
const { TestQualityScanner } = require('../dist/services/sandbox/TestQualityScanner');
const { runGoldenRefactorResilienceProbe } = require('../dist/services/sandbox/RefactorResilienceProbe');
const { ChallengeCatalogLoader } = require('../dist/services/db/ChallengeCatalogLoader');
const { loadMutationCatalogBaseline } = require('./mutation_catalog_baseline');
const {
  loadEvaluationBaseline,
  compareGoldenGateResultsToBaseline
} = require('./golden_gate_baseline');
const {
  GOLDEN_SCORE,
  stillbornCountOf,
  survivedIdsOf,
  evaluatePass
} = require('./golden_gate_rules');

const baseline = loadMutationCatalogBaseline();
const evaluationBaseline = loadEvaluationBaseline();
const WATCHDOG_MS = Number(process.env.GOLDEN_GATE_WATCHDOG_MS || 180000);

/** Overlays golden files onto the starter workspace by path: replace existing, append missing. */
function mergeReferenceSolution(workspaceFiles, referenceSolutionFiles) {
  const byPath = new Map(workspaceFiles.map((f) => [f.path, { path: f.path, content: f.content }]));
  for (const golden of referenceSolutionFiles || []) {
    byPath.set(golden.path, { path: golden.path, content: golden.content });
  }
  return [...byPath.values()];
}

async function withWatchdog(label, factory) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`WATCHDOG: '${label}' exceeded ${WATCHDOG_MS}ms`)),
      WATCHDOG_MS
    );
  });
  try {
    return await Promise.race([factory(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Executes one pass of one kata and returns its evidence. Never throws for assertion
 * mismatches; only the watchdog can reject.
 */
async function runPass(kata, pass, files) {
  const required = kata.requiredMutationScore;
  const scan = TestQualityScanner.scan(files);
  const startedAt = Date.now();
  const response = await withWatchdog(`${kata.id}:${pass}`, () =>
    JvmMutationEngine.execute({
      challengeId: kata.id,
      files,
      mutants: kata.mutants,
      requiredScore: required,
      ...(kata.gradingContract ? { gradingContract: kata.gradingContract } : {}),
      ...(kata.oracleDimensions ? { oracleDimensions: kata.oracleDimensions } : {})
    })
  );
  const latencyMs = Date.now() - startedAt;
  const result = evaluatePass({ kata, pass, scan, response, latencyMs });
  for (const defect of result.expectedStarterDefects) {
    console.log(`   [${kata.id}:starter] EXPECTED starter defect (review_repair): ${defect}`);
  }
  return result;
}

function formatKataLine(entry, totalKatas) {
  const icon = entry.failures.length === 0 ? '✓' : '✗';
  const starter = entry.passes.find((p) => p.pass === 'starter');
  const golden = entry.passes.find((p) => p.pass === 'golden');
  const fmt = (p) => (p ? `${p.latencyMs}ms ${p.evidence.split(' ')[0].replace('score=', '')}` : 'skipped');
  const expected = starter && starter.expectedStarterDefects && starter.expectedStarterDefects.length
    ? ` | expected starter defects: ${starter.expectedStarterDefects.join('; ')}`
    : '';
  return `[${String(entry.order).padStart(2, '0')}/${totalKatas}] ${icon} ${entry.id} | starter ${fmt(starter)} | golden ${fmt(golden)}${expected}`;
}

function emitGoldenGateSummary({ baselineEquivalence, totalLatencyMs, aborted, globalFailures, totalKatas }) {
  const { perKata, ...equivalenceMeta } = baselineEquivalence;
  const payload = {
    schemaVersion: 1,
    spec: '77 §4.6 / T24 #316 golden gate equivalence',
    measuredCommit: process.env.GITHUB_SHA || null,
    runId: process.env.GITHUB_RUN_ID || null,
    catalogKatas: totalKatas,
    totalLatencyMs,
    aborted,
    globalFailures,
    passFailSet: baselineEquivalence.passFailSet,
    baselineEquivalence: equivalenceMeta,
    perKata
  };
  const summaryPath = process.env.MUTATION_GOLDEN_GATE_SUMMARY_PATH;
  if (summaryPath) {
    const resolved = path.resolve(summaryPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    console.log(`Golden gate summary written: ${resolved}`);
  }
  console.log(`MUTATION_GOLDEN_GATE_JSON=${JSON.stringify(payload)}`);
}

function printSummary(results, totalLatencyMs, aborted, totalKatas) {
  console.log('\n========================================================================');
  console.log(`📊 MUTATION GOLDEN GATE SUMMARY (${totalKatas} katas, two-sided real wire)`);
  console.log('========================================================================');
  console.table(
    results.map((r) => ({
      '#': r.order,
      kata: r.id,
      'starter ms': r.passes.find((p) => p.pass === 'starter')?.latencyMs ?? '-',
      'golden ms': r.passes.find((p) => p.pass === 'golden')?.latencyMs ?? '-',
      status: r.status
    }))
  );

  const failed = results.filter((r) => r.status === 'FAIL' || r.status === 'SKIPPED');
  if (failed.length > 0) {
    console.log('❌ FAILURE EVIDENCE:');
    for (const r of failed) {
      for (const failure of r.failures) console.log(`  - ${r.id} (order ${r.order}): ${failure}`);
    }
  }

  const passed = results.filter((r) => r.status === 'PASS').length;
  console.log('------------------------------------------------------------------------');
  console.log(`Result: ${passed}/${results.length} katas PASSED, ${failed.length} failed/skipped${aborted ? ' (ABORTED by watchdog)' : ''}`);
  console.log(`Total gate runtime: ${(totalLatencyMs / 1000).toFixed(1)}s (${totalLatencyMs} ms)`);
  console.log('========================================================================');
}

async function main() {
  const all = ChallengeCatalogLoader.loadMutationChallenges();
  const katas = all
    .slice()
    .sort((a, b) => (a.curriculumOrder ?? 9999) - (b.curriculumOrder ?? 9999));
  const totalKatas = katas.length;

  console.log('========================================================================');
  console.log(`🧪 MUTATION GOLDEN GATE: ${totalKatas} STARTER + ${totalKatas} GOLDEN REAL-WIRE RUNS`);
  console.log('========================================================================');
  console.log(`   Baseline snapshot count: ${baseline.totalChallenges}`);
  const results = [];
  const globalFailures = [];
  if (totalKatas === 0) {
    globalFailures.push('Loaded mutation catalog is empty');
  }
  if (totalKatas < baseline.totalChallenges) {
    globalFailures.push(`Loaded catalog count ${totalKatas} is below baseline snapshot count ${baseline.totalChallenges}`);
  }
  for (let i = 0; i < katas.length; i++) {
    if (katas[i].curriculumOrder !== i + 1) {
      globalFailures.push(`curriculumOrder gap at index ${i}: expected ${i + 1}, got ${katas[i].curriculumOrder}`);
    }
  }

  let aborted = false;
  const startedAt = Date.now();

  for (const kata of katas) {
    const entry = {
      order: kata.curriculumOrder,
      id: kata.id,
      requiredMutationScore: kata.requiredMutationScore,
      mutantsCount: Array.isArray(kata.mutants) ? kata.mutants.length : 0,
      passes: [],
      failures: [],
      status: 'PASS'
    };

    if (aborted) {
      entry.status = 'SKIPPED';
      entry.failures.push('skipped after watchdog abort');
      results.push(entry);
      console.log(`[${String(entry.order).padStart(2, '0')}/${totalKatas}] - ${entry.id} | SKIPPED (watchdog abort)`);
      continue;
    }

    try {
      const starterFiles = kata.workspaceFiles.map((f) => ({ path: f.path, content: f.content }));
      const goldenFiles = mergeReferenceSolution(kata.workspaceFiles, kata.referenceSolutionFiles);

      entry.passes.push(await runPass(kata, 'starter', starterFiles));
      entry.passes.push(await runPass(kata, 'golden', goldenFiles));
      if (kata.refactorResilienceProbe === true) {
        const probe = await withWatchdog(`${kata.id}:refactor_probe`, () =>
          runGoldenRefactorResilienceProbe({ manifest: kata })
        );
        const failures = probe.status === 'PASSED'
          ? []
          : [`[refactor_probe] ${probe.error || `status=${probe.status}`}`];
        entry.passes.push({
          pass: 'refactor_probe',
          latencyMs: 0,
          failures,
          expectedStarterDefects: [],
          evidence: `probe=${probe.status} score=${probe.mutationScore ?? 'n/a'}`
        });
      }
    } catch (err) {
      entry.failures.push(`[watchdog] ${err.message}`);
      aborted = true;
    }

    for (const pass of entry.passes) entry.failures.push(...pass.failures);
    if (entry.failures.length > 0) entry.status = 'FAIL';
    results.push(entry);
    console.log(formatKataLine(entry, totalKatas));
  }

  const totalLatencyMs = Date.now() - startedAt;
  if (globalFailures.length > 0) {
    console.error('❌ CATALOG-LEVEL FAILURES:');
    for (const failure of globalFailures) console.error(`  - ${failure}`);
  }

  const baselineEquivalence = compareGoldenGateResultsToBaseline(results, evaluationBaseline);
  if (!baselineEquivalence.ok) {
    for (const failure of baselineEquivalence.failures) {
      globalFailures.push(`baseline equivalence: ${failure}`);
    }
  }
  console.log(
    `Baseline equivalence (${evaluationBaseline.capturedFromCommit}): ` +
    `${baselineEquivalence.matchedKatas}/${baselineEquivalence.baselineKatas} katas matched` +
    `${baselineEquivalence.ok ? '' : ` (${baselineEquivalence.failures.length} failures)`}`
  );

  const hasFailures =
    globalFailures.length > 0 ||
    results.some((r) => r.status !== 'PASS') ||
    !baselineEquivalence.ok;
  printSummary(results, totalLatencyMs, aborted, totalKatas);
  emitGoldenGateSummary({ baselineEquivalence, totalLatencyMs, aborted, globalFailures, totalKatas });
  return hasFailures ? 1 : 0;
}

let exitCode = 1;
main()
  .then((code) => {
    exitCode = code;
  })
  .catch((err) => {
    console.error('\n❌ Golden gate crashed:', err);
    exitCode = 1;
  })
  .finally(() => {
    // Guaranteed process cleanup. The shared ResidentSandboxDaemon is intentionally left
    // running (shared infrastructure invariant); only this process's handles are released.
    process.exitCode = exitCode;
    const forceExit = setTimeout(() => process.exit(exitCode), 5000);
    forceExit.unref();
  });
