/**
 * Golden Baseline Capture for the 42-Kata Testing & Mutation Catalog (Spec 73 T01 / #286).
 *
 * Captures two committed fixtures from untouched `main @ fcdc269` through the real two-sided
 * golden gate (real JvmMutationEngine + real ResidentSandboxDaemon / CompilerService, no mocks):
 *
 *   1. backend/tests/fixtures/mutation_catalog_baseline.json   (Spec 73 §4.6)
 *   2. backend/tests/fixtures/mutation_evaluation_baseline.json (Spec 72 §3)
 *
 * Starter pass = `workspaceFiles`; golden pass = `workspaceFiles` overlaid with
 * `referenceSolutionFiles` BY PATH (replace existing, append missing). Every gate assertion of
 * verify_mutation_golden_gate.js is re-checked here; any failure exits non-zero (fixtures are
 * still written for CI evidence, and the verifier rejects incomplete captures).
 *
 * Legacy catalogTier/archetype resolution is intentionally local to this capture script until the
 * shared resolver (Spec 73 T08) exists; the six L3 archetype match arrays mirror
 * frontend/src/components/practice/PracticeCatalogConstants.ts TESTING_ARCHETYPES ('all' excluded).
 *
 * Design contract:
 *   - Sequential execution, no retries, no fail-fast; per-kata watchdog GOLDEN_GATE_WATCHDOG_MS.
 *   - Output JSON is deterministic: katas ordered by curriculumOrder, 2-space indent + trailing LF.
 *   - Reads shards through ChallengeCatalogLoader (dist), so `npm run build` must precede this run.
 *
 * Cognitive limit: <= 350 lines.
 */

const fs = require('fs');
const path = require('path');

const { JvmMutationEngine } = require('../dist/services/sandbox/JvmMutationEngine');
const { TestQualityScanner } = require('../dist/services/sandbox/TestQualityScanner');
const { ChallengeCatalogLoader } = require('../dist/services/db/ChallengeCatalogLoader');

const CAPTURED_FROM_COMMIT = 'fcdc269';
const EXPECTED_SHARD_COUNT = 8;
const EXPECTED_KATA_COUNT = 42;
const GOLDEN_SCORE = 100;
const WATCHDOG_MS = Number(process.env.GOLDEN_GATE_WATCHDOG_MS || 180000);

const FIXTURES_DIR = path.resolve(__dirname, 'fixtures');
const SHARDS_DIR = path.resolve(__dirname, '../../json/mutation_challenges');

const CATALOG_BASELINE_FILE = 'mutation_catalog_baseline.json';
const EVALUATION_BASELINE_FILE = 'mutation_evaluation_baseline.json';

const VALID_TIERS = ['L0', 'L1', 'L2', 'L3'];

/**
 * Six L3 archetype memberships mirrored from PracticeCatalogConstants.ts TESTING_ARCHETYPES.
 * Match needles are substring-matched against the normalized `id slug taskCode` target, exactly
 * like the frontend isChallengeInArchetype() matcher. A kata MUST match exactly one archetype.
 */
const TESTING_L3_ARCHETYPES = [
  {
    id: 'legacy',
    match: ['trip_service_seam', 'gilded_rose_approval', 'overloaded_constructor', 'legacy_security_context', 'legacy_tax_engine']
  },
  {
    id: 'junit5',
    match: ['financial_tx_validator', 'combinatorial_pricing', 'dynamic_rbac', 'banking_account_lifecycle', 'security_context_cleanup']
  },
  {
    id: 'mockito',
    match: ['strict_in_order_audit', 'async_event_dto_captor', 'spy_partial_mocking', 'resilient_cascading_retry', 'deterministic_time_mockstatic']
  },
  {
    id: 'fsm',
    match: ['order_state_machine', 'idempotent_account', 'resilience_circuit_breaker', 'sliding_window_rate_limiter', 'distributed_saga']
  },
  {
    id: 'concurrency',
    match: ['awaitility_polling', 'race_condition_ledger', 'deadlock_provocation', 'virtual_thread_carrier_pinning', 'lock_free_ringbuffer']
  },
  {
    id: 'archunit',
    match: ['archunit_layer_isolation', 'archunit_enterprise_api_governance', 'archunit_transactional_integrity', 'spring_webmvc_problem_detail', 'jackson_financial_pan_masking']
  }
];

function normalizeForMatch(value) {
  return String(value || '').toLowerCase().replace(/-/g, '_');
}

function taskCodeFor(curriculumOrder) {
  return `TST-${String(curriculumOrder).padStart(2, '0')}`;
}

/**
 * Spec 73 §4.3 legacy fallback: declared fields win; otherwise
 * kata_prim_* -> L0/l0_primitives, kata_rev_* -> L1/l1_reverse,
 * kata_test_* -> L3 + exactly one of the six L3 archetypes.
 */
function resolveLegacyCatalogMeta(challenge, taskCode) {
  const id = String((challenge && challenge.id) || '');
  let catalogTier = challenge && challenge.catalogTier;
  let archetype = challenge && challenge.archetype;

  if (!catalogTier || !archetype) {
    if (id.startsWith('kata_prim_')) {
      catalogTier = catalogTier || 'L0';
      archetype = archetype || 'l0_primitives';
    } else if (id.startsWith('kata_rev_')) {
      catalogTier = catalogTier || 'L1';
      archetype = archetype || 'l1_reverse';
    } else if (id.startsWith('kata_test_')) {
      catalogTier = catalogTier || 'L3';
      if (!archetype) {
        const target = normalizeForMatch([challenge.id, challenge.slug, taskCode].filter(Boolean).join(' '));
        const matches = TESTING_L3_ARCHETYPES.filter((rule) =>
          rule.match.some((needle) => target.includes(normalizeForMatch(needle)))
        );
        if (matches.length !== 1) {
          throw new Error(
            `[T01] Kata '${id}' must match exactly one L3 testing archetype; matched: [${matches.map((m) => m.id).join(', ')}]`
          );
        }
        archetype = matches[0].id;
      }
    } else {
      throw new Error(`[T01] Kata '${id}' declares no catalog metadata and has no legacy prefix mapping`);
    }
  }

  if (!VALID_TIERS.includes(catalogTier)) {
    throw new Error(`[T01] Kata '${id}' resolved invalid catalogTier '${catalogTier}'`);
  }
  if (typeof archetype !== 'string' || archetype.trim() === '' || archetype === 'all') {
    throw new Error(`[T01] Kata '${id}' must resolve a concrete (non-'all') archetype, got '${archetype}'`);
  }
  return { catalogTier, archetype };
}

/** Overlays golden files onto the starter workspace by path: replace existing, append missing. */
function mergeReferenceSolution(workspaceFiles, referenceSolutionFiles) {
  const byPath = new Map(workspaceFiles.map((f) => [f.path, { path: f.path, content: f.content }]));
  for (const golden of referenceSolutionFiles || []) {
    byPath.set(golden.path, { path: golden.path, content: golden.content });
  }
  return [...byPath.values()];
}

function stillbornCountOf(response) {
  if (typeof response.stillbornCount === 'number') return response.stillbornCount;
  return (response.mutantResults || []).filter((m) => m.status === 'STILLBORN').length;
}

function stillbornIdsOf(response) {
  return (response.mutantResults || []).filter((m) => m.status === 'STILLBORN').map((m) => m.mutantId);
}

function survivedIdsOf(response) {
  return (response.mutantResults || []).filter((m) => m.status === 'SURVIVED').map((m) => m.mutantId);
}

function scannerFailureDetail(scan) {
  return scan.violations
    .filter((v) => v.severity === 'ERROR')
    .map((v) => `${v.rule}@${v.file}:${v.lineNumber} (${v.snippet})`)
    .join('; ');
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

function countMutationShards() {
  return fs.readdirSync(SHARDS_DIR).filter((name) => name.endsWith('.json')).length;
}

function buildCatalogBaseline(katas) {
  const entries = katas.map((kata) => {
    const taskCode = taskCodeFor(kata.curriculumOrder);
    const meta = resolveLegacyCatalogMeta(kata, taskCode);
    return {
      id: kata.id,
      taskCode,
      curriculumOrder: kata.curriculumOrder,
      catalogTier: meta.catalogTier,
      archetype: meta.archetype,
      requiredMutationScore: kata.requiredMutationScore
    };
  });
  return {
    schemaVersion: 1,
    capturedFromCommit: CAPTURED_FROM_COMMIT,
    shardCount: countMutationShards(),
    totalChallenges: entries.length,
    katas: entries
  };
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
  const serialized = `${JSON.stringify(payload, null, 2)}\n`;
  fs.mkdirSync(FIXTURES_DIR, { recursive: true });
  fs.writeFileSync(target, serialized, 'utf-8');
  console.log(`💾 Wrote ${path.relative(process.cwd(), target).replace(/\\/g, '/')} (${Buffer.byteLength(serialized, 'utf-8')} bytes)`);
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

  const catalogBaseline = buildCatalogBaseline(katas);
  if (catalogBaseline.shardCount !== EXPECTED_SHARD_COUNT) {
    globalFailures.push(`Expected ${EXPECTED_SHARD_COUNT} mutation shards at ${CAPTURED_FROM_COMMIT}, found ${catalogBaseline.shardCount}`);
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

module.exports = {
  CAPTURED_FROM_COMMIT,
  EXPECTED_KATA_COUNT,
  EXPECTED_SHARD_COUNT,
  TESTING_L3_ARCHETYPES,
  mergeReferenceSolution,
  resolveLegacyCatalogMeta,
  taskCodeFor
};
