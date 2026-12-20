/**
 * Pure helpers for the Golden Baseline Snapshots (Spec 73 T01 / #286).
 *
 * Shared by capture_mutation_baselines.js and verify_mutation_baselines.js. No dist/build
 * dependencies, no I/O except reading module-local constants: safe to require before `npm run build`.
 *
 * The legacy catalogTier/archetype resolver lives here only until the shared resolver lands in
 * Spec 73 T08; the six L3 archetype match arrays mirror
 * frontend/src/components/practice/PracticeCatalogConstants.ts TESTING_ARCHETYPES ('all' excluded).
 *
 * Cognitive limit: <= 350 lines.
 */

const CAPTURED_FROM_COMMIT = 'fcdc269';
const EXPECTED_SHARD_COUNT = 8;
const EXPECTED_KATA_COUNT = 42;
const GOLDEN_SCORE = 100;
const VALID_TIERS = ['L0', 'L1', 'L2', 'L3'];

const CATALOG_BASELINE_FILE = 'mutation_catalog_baseline.json';
const EVALUATION_BASELINE_FILE = 'mutation_evaluation_baseline.json';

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

/** Builds the Spec 73 §4.6 catalog baseline from curriculumOrder-sorted katas. */
function buildCatalogBaseline(katas, shardCount) {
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
    shardCount,
    totalChallenges: entries.length,
    katas: entries
  };
}

/**
 * Deterministic fixture serialization: 2-space header envelope, one kata entry per line, trailing LF.
 * Keeps both baseline fixtures compact (<= 60 lines) and gives one diff line per kata.
 */
function serializeBaseline(baseline) {
  const header = {};
  for (const key of ['schemaVersion', 'capturedFromCommit', 'shardCount', 'totalChallenges', 'totalKatas']) {
    if (baseline[key] !== undefined) header[key] = baseline[key];
  }
  const headerLines = JSON.stringify(header, null, 2).split('\n');
  headerLines.pop();
  headerLines[headerLines.length - 1] += ',';
  const lines = [...headerLines, '  "katas": ['];
  baseline.katas.forEach((entry, index) => {
    const comma = index < baseline.katas.length - 1 ? ',' : '';
    lines.push(`    ${JSON.stringify(entry)}${comma}`);
  });
  lines.push('  ]', '}');
  return `${lines.join('\n')}\n`;
}

module.exports = {
  CAPTURED_FROM_COMMIT,
  CATALOG_BASELINE_FILE,
  EVALUATION_BASELINE_FILE,
  EXPECTED_KATA_COUNT,
  EXPECTED_SHARD_COUNT,
  GOLDEN_SCORE,
  TESTING_L3_ARCHETYPES,
  VALID_TIERS,
  buildCatalogBaseline,
  mergeReferenceSolution,
  resolveLegacyCatalogMeta,
  scannerFailureDetail,
  serializeBaseline,
  stillbornCountOf,
  stillbornIdsOf,
  survivedIdsOf,
  taskCodeFor
};
