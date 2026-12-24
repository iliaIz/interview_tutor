/**
 * practiceCatalogContract.test.ts
 * Spec 73 T08 Contract Test:
 * - Shared resolver is the single tier/archetype SSOT (declared wins, legacy fallback, unknown fails)
 * - Real-wire backend probe: real JSON shards -> real TypeBox schema -> real SQLite seed ->
 *   real GET /api/practice/challenges response
 * - Frontend derives badge counts and archetype options from the loaded response, not literals
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveCatalogMeta } from '@interview-prep/shared';
import {
  countTestingChallenges,
  getTestingCategoryBadge,
  deriveTestingArchetypes,
  getTestingArchetypeLabel,
  isChallengeInArchetype
} from '../src/components/practice/PracticeCatalogConstants';
import type { CodingChallenge } from '../src/types/practice';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(FRONTEND_DIR, '..');
const BACKEND_DIR = path.join(REPO_ROOT, 'backend');
const SHARD_DIR = path.join(REPO_ROOT, 'json/mutation_challenges');
const CONSTANTS_PATH = path.join(FRONTEND_DIR, 'src/components/practice/PracticeCatalogConstants.ts');

interface ProbePayload {
  summary: {
    totalChallenges: number;
    shardCount: number;
    tiers: Record<string, number>;
    archetypes: Array<{ id: string; count: number }>;
    capabilityTiers: Record<string, number>;
    taskCode: { prefix: 'TST'; first: string; last: string; contiguous: boolean };
    curriculumOrder: { first: number; last: number; contiguous: boolean };
  };
  status: number;
  body: CodingChallenge[];
}

function runProbe(): ProbePayload {
  const probePath = path.join(BACKEND_DIR, 'tests/catalog_contract_probe.js');
  const stdout = execFileSync(process.execPath, [probePath], {
    cwd: BACKEND_DIR,
    encoding: 'utf-8',
    env: { ...process.env, DB_PATH: ':memory:' },
    maxBuffer: 64 * 1024 * 1024
  });
  const line = stdout.split(/\r?\n/).find((l) => l.startsWith('__CATALOG_PROBE__'));
  assert.ok(line, 'Probe must emit __CATALOG_PROBE__ payload');
  return JSON.parse(line.slice('__CATALOG_PROBE__'.length)) as ProbePayload;
}

const probe = runProbe();
const { summary, body: response } = probe;
const testing = response.filter((c) => c.category === 'testing_mutation' || c.track === 'testing_mutation');

// 1. Real-wire response envelope + seeded catalog
assert.equal(probe.status, 200, 'GET /api/practice/challenges responds 200');
assert.ok(Array.isArray(response), 'Response envelope remains a challenge array');
assert.ok(testing.length > 0, 'Seeded catalog exposes testing challenges');

// 2. Derived summary equals the validated catalog, not literals
const shardFiles = fs.readdirSync(SHARD_DIR).filter((f) => f.endsWith('.json'));
assert.equal(summary.shardCount, shardFiles.length, 'summary.shardCount equals parsed shard count');
assert.equal(summary.totalChallenges, testing.length, 'summary.totalChallenges equals testing catalog count');
assert.equal(summary.taskCode.prefix, 'TST');
assert.equal(summary.taskCode.contiguous, true, 'TST codes are contiguous and aligned with order');
assert.equal(summary.taskCode.first, 'TST-01');
assert.equal(summary.taskCode.last, `TST-${String(summary.totalChallenges).padStart(2, '0')}`);
assert.equal(summary.curriculumOrder.first, 1);
assert.equal(summary.curriculumOrder.last, summary.totalChallenges);
assert.equal(summary.curriculumOrder.contiguous, true);
const tierSum = Object.values(summary.tiers).reduce((a, b) => a + b, 0);
const archetypeSum = summary.archetypes.reduce((a, e) => a + e.count, 0);
const capabilitySum = Object.values(summary.capabilityTiers).reduce((a, b) => a + b, 0);
assert.equal(tierSum, summary.totalChallenges, 'tiers sum to totalChallenges');
assert.equal(archetypeSum, summary.totalChallenges, 'archetypes sum to totalChallenges');
assert.equal(capabilitySum, summary.totalChallenges, 'capabilityTiers sum to totalChallenges');

// 3. Each returned testing challenge resolves consistently through the shared resolver
for (const failureId of ['missing', 'unknown'] as const) {
  assert.throws(
    () => resolveCatalogMeta({ id: failureId }),
    /CATALOG_META_UNRESOLVED/,
    `Unknown id '${failureId}' without metadata must fail resolution`
  );
}
assert.throws(
  () => resolveCatalogMeta({ id: 'kata_future_bad', catalogTier: 'L9', archetype: 'x', capabilityTier: 'in_sandbox_now' }),
  /CATALOG_META_INVALID/,
  'Invalid declared catalogTier must fail resolution'
);
assert.throws(
  () => resolveCatalogMeta({ id: 'kata_future_bad', catalogTier: 'L2', archetype: 'x', capabilityTier: 'quantum' }),
  /CATALOG_META_INVALID/,
  'Invalid declared capabilityTier must fail resolution'
);
let declaredMetadataCount = 0;
for (const challenge of testing) {
  const meta = resolveCatalogMeta(challenge);
  const declaresMetadata =
    challenge.catalogTier !== undefined ||
    challenge.archetype !== undefined ||
    challenge.capabilityTier !== undefined;
  if (declaresMetadata) declaredMetadataCount += 1;
  let legacyMeta: ReturnType<typeof resolveCatalogMeta> | null = null;
  try {
    legacyMeta = resolveCatalogMeta({ id: challenge.id });
  } catch {
    legacyMeta = null;
  }
  // Declared fields win per field; undeclared fields fall back to the legacy mapping
  // (e.g. upgraded legacy U1/U2 keep derived archetype with declared tier/capability).
  assert.equal(meta.catalogTier, challenge.catalogTier ?? legacyMeta?.catalogTier, `catalogTier resolution for ${challenge.id}`);
  assert.equal(meta.archetype, challenge.archetype ?? legacyMeta?.archetype, `archetype resolution for ${challenge.id}`);
  assert.equal(
    meta.capabilityTier,
    challenge.capabilityTier ?? legacyMeta?.capabilityTier ?? 'in_sandbox_now',
    `capabilityTier resolution for ${challenge.id}`
  );
  assert.ok(['L0', 'L1', 'L2', 'L3'].includes(meta.catalogTier));
  assert.ok(meta.archetype.length > 0);
  assert.ok(['in_sandbox_now', 'generic_stub_enhancement', 'real_classpath_spike'].includes(meta.capabilityTier));
  assert.equal(isChallengeInArchetype(challenge, 'testing_mutation', meta.archetype), true);
  assert.equal(isChallengeInArchetype(challenge, 'testing_mutation', 'nonexistent_archetype'), false);
}
assert.ok(declaredMetadataCount >= 1, 'At least one seeded manifest declares catalog metadata');
const tst43 = testing.find((c) => c.id === 'kata_test_vthread_aggregator_bulkhead');
assert.ok(tst43, 'Wave A pilot kata TST-43 is seeded');
assert.deepEqual(
  resolveCatalogMeta(tst43),
  { catalogTier: 'L3', archetype: 'concurrency_vthreads', capabilityTier: 'in_sandbox_now' },
  'TST-43 declares its catalog metadata explicitly'
);
assert.throws(
  () => resolveCatalogMeta({ id: 'kata_test_vthread_aggregator_bulkhead' }),
  /CATALOG_META_UNRESOLVED/,
  'TST-43 has no legacy fallback entry'
);

// 4. Frontend derivation equals the backend summary
const derivedBadge = getTestingCategoryBadge(response);
assert.equal(derivedBadge, `${testing.length} Katas (L0-L3)`);
assert.equal(countTestingChallenges(response), testing.length);
const options = deriveTestingArchetypes(response);
assert.equal(options[0].id, 'all');
assert.equal(options[0].name, `Все (${testing.length} каты)`);
assert.equal(options[0].count, testing.length);
const derivedCounts = new Map(options.slice(1).map((o) => [o.id, o.count]));
const summaryCounts = new Map(summary.archetypes.map((a) => [a.id, a.count]));
assert.deepEqual(derivedCounts, summaryCounts, 'Frontend archetype counts equal summary');
for (const opt of options.slice(1)) {
  assert.equal(opt.name, `${getTestingArchetypeLabel(opt.id)} (${opt.count})`);
}

// 5. Growth without editing constants: declared metadata drives new archetype and counts
const futureKata = {
  ...testing[0],
  id: 'kata_future_001_new_archetype',
  slug: 'kata-future-001',
  taskCode: `TST-${String(summary.totalChallenges + 1).padStart(2, '0')}`,
  curriculumOrder: summary.totalChallenges + 1,
  catalogTier: 'L2',
  archetype: 'zz_new_archetype',
  capabilityTier: 'generic_stub_enhancement'
} as CodingChallenge;
const grown = [...response, futureKata];
const grownOptions = deriveTestingArchetypes(grown);
assert.equal(grownOptions[0].name, `Все (${testing.length + 1} каты)`);
assert.equal(grownOptions[0].count, testing.length + 1);
assert.equal(grownOptions[grownOptions.length - 1].id, 'zz_new_archetype', 'Unknown declared archetype appears sorted last');
assert.equal(grownOptions[grownOptions.length - 1].count, 1);
assert.equal(countTestingChallenges(grown), testing.length + 1);
assert.equal(getTestingCategoryBadge(grown), `${testing.length + 1} Katas (L0-L3)`);
assert.deepEqual(resolveCatalogMeta(futureKata), {
  catalogTier: 'L2',
  archetype: 'zz_new_archetype',
  capabilityTier: 'generic_stub_enhancement'
});
assert.equal(isChallengeInArchetype(futureKata, 'testing_mutation', 'zz_new_archetype'), true);

// 6. Empty/loading catalog renders zero, never a literal fallback
assert.equal(getTestingCategoryBadge([]), '0 Katas (L0-L3)');
const emptyOptions = deriveTestingArchetypes([]);
assert.equal(emptyOptions.length, 1);
assert.equal(emptyOptions[0].name, 'Все (0 каты)');

// 7. No hardcoded testing count/membership literals remain in presentation constants
const constantsSource = fs.readFileSync(CONSTANTS_PATH, 'utf-8');
const testingSectionStart = constantsSource.indexOf('TESTING_ARCHETYPE_PRESENTATION');
const testingSectionEnd = constantsSource.indexOf('REFACTORING_ARCHETYPES');
assert.ok(testingSectionStart > 0 && testingSectionEnd > testingSectionStart, 'Testing presentation section located');
const testingSection = constantsSource.slice(testingSectionStart, testingSectionEnd);
const forbiddenPatterns: RegExp[] = [
  /42\s*Katas/i,
  /42\s*кат/i,
  /\(\s*5\s*\)/,
  /\(\s*6\s*\)/,
  /match\s*:/,
  /TESTING_ARCHETYPES\b/,
  /prim_01|rev_01|trip_service_seam|financial_tx_validator|strict_in_order_audit/
];
for (const pattern of forbiddenPatterns) {
  assert.equal(pattern.test(testingSection), false, `Testing constants must not match ${pattern}`);
}
assert.equal(/42\s*Katas/i.test(constantsSource), false, 'No 42 Katas literal anywhere in constants');
assert.equal(/Все\s*\(\s*42\b/.test(constantsSource), false, 'No Все (42 literal in constants');

console.log(`practiceCatalogContract: OK (shards=${summary.shardCount}, total=${summary.totalChallenges}, archetypes=${summary.archetypes.length})`);
