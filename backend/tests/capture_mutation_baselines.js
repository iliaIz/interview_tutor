/**
 * Golden Baseline Capture for the 42-Kata Testing & Mutation Catalog (Spec 73 T01 / #286).
 *
 * Captures two committed fixtures from untouched `main @ fcdc269` through the real two-sided
 * golden gate (real JvmMutationEngine + real ResidentSandboxDaemon / CompilerService, no mocks):
 *
 *   1. backend/tests/fixtures/mutation_catalog_baseline.json    (Spec 73 §4.6)
 *   2. backend/tests/fixtures/mutation_evaluation_baseline.json (Spec 72 §3)
 *
 * Starter pass = `workspaceFiles`; golden pass = `workspaceFiles` overlaid with
 * `referenceSolutionFiles` BY PATH (replace existing, append missing). Every gate assertion of
 * verify_mutation_golden_gate.js is re-checked here; any failure exits non-zero (fixtures are
 * still written for CI evidence, and the verifier rejects incomplete captures).
 *
 * Pure helpers (legacy catalogTier/archetype resolver, overlay, stillborn helpers, serializer)
 * live in ./mutationBaselineSupport.js.
 *
 * Design contract:
 *   - Sequential execution, no retries, no fail-fast; per-kata watchdog GOLDEN_GATE_WATCHDOG_MS.
 *   - Output JSON is deterministic: katas ordered by curriculumOrder, one entry per line + trailing LF.
 *   - Reads shards through ChallengeCatalogLoader (dist), so `npm run build` must precede this run.
 *   - Intended to run in remote CI only (never locally on the 1.8 GB VPS).
 *
 * Cognitive limit: <= 350 lines.
 */

const fs = require('fs');
const path = require('path');

const { JvmMutationEngine } = require('../dist/services/sandbox/JvmMutationEngine');
const { TestQualityScanner } = require('../dist/services/sandbox/TestQualityScanner');
const { ChallengeCatalogLoader } = require('../dist/services/db/ChallengeCatalogLoader');

const {
  CAPTURED_FROM_COMMIT,
  CATALOG_BASELINE_FILE,
  EVALUATION_BASELINE_FILE,
  EXPECTED_KATA_COUNT,
  EXPECTED_SHARD_COUNT,
  GOLDEN_SCORE,
  buildCatalogBaseline,
  mergeReferenceSolution,
  scannerFailureDetail,
  serializeBaseline,
  stillbornCountOf,
  stillbornIdsOf,
  survivedIdsOf
} = require('./mutationBaselineSupport');

const WATCHDOG_MS = Number(process.env.GOLDEN_GATE_WATCHDOG_MS || 180000);
const FIXTURES_DIR = path.resolve(__dirname, 'fixtures');
const SHARDS_DIR = path.resolve(__dirname, '../../json/mutation_challenges');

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

function countMutationShards() {
  return fs.readdirSync(SHARDS_DIR).filter((name) => name.endsWith('.json')).length;
}

/**
 * Executes one pass of one kata and returns its evidence plus any golden-gate assertion failures.
 * Never throws for assertion mismatches; only the watchdog can reject.
 */
async function capturePass(kata, pass, files) {
  const required = kata.requiredMutationScore;
  const scan = TestQualityScanner.scan(files);
  const response = await withWatchdog(`${kata.id}:${pass}`, () =>
    JvmMutationEngine.execute({
      challengeId: kata.id,
      files,
      mutants: kata.mutants,
      requiredScore: required
    })
  );
  const stillborn = stillbornCountOf(response);
  const failures = [];

  if (!scan.isValid) {
    failures.push(`[${pass}] scanner rejected suite: ${scannerFailureDetail(scan) || 'unknown ERROR'}`);
  }
  if (!response.baselinePassed) {
    failures.push(`[${pass}] baseline failed: ${response.error || 'baseline test suite does not pass'}`);
  }
  if (stillborn > 0) {
    failures.push(`[${pass}] stillbornCount=${stillborn} (${stillbornIdsOf(response).join(', ')})`);
  }
  if (pass === 'starter') {
    if (typeof required !== 'number') {
      failures.push(`[${pass}] requiredMutationScore is not explicit on kata (got ${required})`);
    } else if (!(response.mutationScore < required)) {
      failures.push(`[${pass}] mutationScore=${response.mutationScore} must be < requiredMutationScore=${required}`);
    }
  } else if (response.mutationScore !== GOLDEN_SCORE) {
    const survived = survivedIdsOf(response);
    failures.push(`[${pass}] mutationScore=${response.mutationScore} must equal ${GOLDEN_SCORE}${survived.length ? ` (survived: ${survived.join(', ')})` : ''}`);
  }

  return {
    score: response.mutationScore,
    killed: response.killedCount,
    stillborn,
    scannerVerdict: scan.isValid ? 'VALID' : 'INVALID',
    failures
  };
}

function writeJsonFixture(filename, payload) {
  const target = path.join(FIXTURES_DIR, filename);
  const serialized = serializeBaseline(payload);
  fs.mkdirSync(FIXTURES_DIR, { recursive: true });
  fs.writeFileSync(target, serialized, 'utf-8');
  console.log(`💾 Wrote ${path.relative(process.cwd(), target).replace(/\\/g, '/')} (${Buffer.byteLength(serialized, 'utf-8')} bytes, ${serialized.split('\n').length - 1} lines)`);
}

async function main() {
  const all = ChallengeCatalogLoader.loadMutationChallenges();
  const katas = all
    .slice()
    .sort((a, b) => (a.curriculumOrder ?? 9999) - (b.curriculumOrder ?? 9999));

  const globalFailures = [];
  if (katas.length !== EXPECTED_KATA_COUNT) {
    globalFailures.push(`Expected ${EXPECTED_KATA_COUNT} katas at ${CAPTURED_FROM_COMMIT}, loaded ${katas.length}`);
  }
  katas.forEach((kata, index) => {
    if (kata.curriculumOrder !== index + 1) {
      globalFailures.push(`curriculumOrder gap at index ${index}: expected ${index + 1}, got ${kata.curriculumOrder}`);
    }
  });

  const shardCount = countMutationShards();
  const catalogBaseline = buildCatalogBaseline(katas, shardCount);
  if (shardCount !== EXPECTED_SHARD_COUNT) {
    globalFailures.push(`Expected ${EXPECTED_SHARD_COUNT} mutation shards at ${CAPTURED_FROM_COMMIT}, found ${shardCount}`);
  }

  console.log('========================================================================');
  console.log(`🧪 T01 GOLDEN BASELINE CAPTURE: ${katas.length} STARTER + ${katas.length} GOLDEN REAL-WIRE RUNS`);
  console.log('========================================================================');

  const evaluationEntries = [];
  let aborted = false;

  for (const kata of katas) {
    if (aborted) {
      console.log(`[${String(kata.curriculumOrder).padStart(2, '0')}/${EXPECTED_KATA_COUNT}] - ${kata.id} | SKIPPED (watchdog abort)`);
      continue;
    }

    let starter;
    let golden;
    try {
      const starterFiles = kata.workspaceFiles.map((f) => ({ path: f.path, content: f.content }));
      const goldenFiles = mergeReferenceSolution(kata.workspaceFiles, kata.referenceSolutionFiles);
      starter = await capturePass(kata, 'starter', starterFiles);
      golden = await capturePass(kata, 'golden', goldenFiles);
    } catch (err) {
      const message = `[${kata.id}] [watchdog] ${err.message}`;
      globalFailures.push(message);
      console.error(`✗ ${message}`);
      aborted = true;
      continue;
    }

    for (const failure of [...starter.failures, ...golden.failures]) {
      globalFailures.push(`${kata.id} (order ${kata.curriculumOrder}): ${failure}`);
    }

    // VALID only when both the starter (candidate) suite and the golden (reference) suite scan clean.
    const scannerVerdict = starter.scannerVerdict === 'VALID' && golden.scannerVerdict === 'VALID' ? 'VALID' : 'INVALID';

    evaluationEntries.push({
      id: kata.id,
      starterScore: starter.score,
      goldenScore: golden.score,
      starterKilled: starter.killed,
      starterStillborn: starter.stillborn,
      goldenKilled: golden.killed,
      goldenStillborn: golden.stillborn,
      scannerVerdict,
      requiredMutationScore: kata.requiredMutationScore
    });

    console.log(
      `[${String(kata.curriculumOrder).padStart(2, '0')}/${EXPECTED_KATA_COUNT}] ${kata.id} | ` +
      `starter ${starter.score}% (killed=${starter.killed}, stillborn=${starter.stillborn}, scan=${starter.scannerVerdict}) | ` +
      `golden ${golden.score}% (killed=${golden.killed}, stillborn=${golden.stillborn}, scan=${golden.scannerVerdict})`
    );
  }

  const evaluationBaseline = {
    schemaVersion: 1,
    capturedFromCommit: CAPTURED_FROM_COMMIT,
    totalKatas: evaluationEntries.length,
    katas: evaluationEntries
  };

  writeJsonFixture(CATALOG_BASELINE_FILE, catalogBaseline);
  writeJsonFixture(EVALUATION_BASELINE_FILE, evaluationBaseline);

  console.log('------------------------------------------------------------------------');
  if (globalFailures.length > 0) {
    console.error(`❌ T01 BASELINE CAPTURE FAILURES (${globalFailures.length}):`);
    for (const failure of globalFailures) console.error(`  - ${failure}`);
    return 1;
  }
  if (evaluationEntries.length !== EXPECTED_KATA_COUNT) {
    console.error(`❌ Captured ${evaluationEntries.length}/${EXPECTED_KATA_COUNT} evaluation entries`);
    return 1;
  }
  console.log(`✅ Captured ${catalogBaseline.totalChallenges} catalog entries and ${evaluationEntries.length} evaluation entries from ${CAPTURED_FROM_COMMIT}.`);
  return 0;
}

if (require.main === module) {
  let exitCode = 1;
  main()
    .then((code) => {
      exitCode = code;
    })
    .catch((err) => {
      console.error('\n❌ Baseline capture crashed:', err);
      exitCode = 1;
    })
    .finally(() => {
      // The shared ResidentSandboxDaemon is intentionally left running; release only this process.
      process.exitCode = exitCode;
      const forceExit = setTimeout(() => process.exit(exitCode), 5000);
      forceExit.unref();
    });
}

module.exports = { main };
