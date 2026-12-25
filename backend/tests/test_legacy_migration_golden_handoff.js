'use strict';

/**
 * Spec 81 T59: golden-gate summary handoff for the Migration Verifier.
 * A valid same-run summary passes without spawning the full real-wire gate;
 * tampered/stale/corrupt summaries fail closed; missing env or file falls back
 * to spawning verify_mutation_golden_gate.js. Cognitive limit: <= 350 lines.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  GOLDEN_GATE_SUMMARY_ENV,
  consumeGoldenGateSummary,
  runGoldenGateSeam
} = require('./legacy_migration_golden_seam');
const { loadEvaluationBaseline } = require('./golden_gate_baseline');
const verifier = require('./verify_legacy_migration');

const goldenSpec = verifier.DELEGATED_SEAMS.find((s) => s.seam === 'verify_mutation_golden_gate');
const baseline = loadEvaluationBaseline();

function buildSummary(overrides = {}) {
  const rows = baseline.katas.map((k) => ({
    id: k.id,
    order: k.curriculumOrder ?? null,
    status: 'PASS',
    starterScore: k.starterScore,
    goldenScore: k.goldenScore,
    starterKilled: k.starterKilled,
    goldenKilled: k.goldenKilled,
    starterStillborn: k.starterStillborn,
    goldenStillborn: k.goldenStillborn,
    scannerVerdict: k.scannerVerdict,
    mutantsCount: k.goldenKilled,
    matchesBaseline: true,
    diffs: []
  }));
  return {
    schemaVersion: 1,
    catalogKatas: baseline.katas.length,
    measuredCommit: 'sha-test',
    runId: 'run-test',
    aborted: false,
    globalFailures: [],
    baselineEquivalence: { ok: true },
    passFailSet: {
      expectedPass: baseline.katas.map((k) => k.id),
      actualPass: baseline.katas.map((k) => k.id),
      failed: [],
      identicalForBaseline: true
    },
    perKata: rows,
    ...overrides
  };
}

function writeSummary(dir, value) {
  const file = path.join(dir, `summary-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value), 'utf8');
  return file;
}

function testHandoffModule(dir) {
  const validEnv = {
    [GOLDEN_GATE_SUMMARY_ENV]: writeSummary(dir, buildSummary()),
    GITHUB_SHA: 'sha-test',
    GITHUB_RUN_ID: 'run-test'
  };

  let spawns = 0;
  const spawnPass = () => {
    spawns += 1;
    return { seam: goldenSpec.seam, status: 'PASS', detail: 'spawned' };
  };

  const pass = runGoldenGateSeam(goldenSpec, spawnPass, { env: validEnv });
  assert.strictEqual(pass.status, 'PASS', `valid handoff must pass: ${JSON.stringify(pass)}`);
  assert.strictEqual(spawns, 0, 'valid handoff must not spawn the full golden gate');

  const staleEnv = { ...validEnv, GITHUB_SHA: 'sha-other' };
  const stale = runGoldenGateSeam(goldenSpec, spawnPass, { env: staleEnv });
  assert.strictEqual(stale.status, 'FAIL');
  assert.ok(stale.detail.includes('does not match GITHUB_SHA'), stale.detail);
  assert.strictEqual(spawns, 0, 'rejected handoff must not fall back to spawning');

  const wrongRun = runGoldenGateSeam(goldenSpec, spawnPass, {
    env: { ...validEnv, GITHUB_RUN_ID: 'run-other' }
  });
  assert.strictEqual(wrongRun.status, 'FAIL');
  assert.ok(wrongRun.detail.includes('does not match GITHUB_RUN_ID'), wrongRun.detail);

  const tampered = buildSummary();
  tampered.perKata[0] = { ...tampered.perKata[0], starterScore: tampered.perKata[0].starterScore + 1 };
  const tamperedOutcome = runGoldenGateSeam(goldenSpec, spawnPass, {
    env: { ...validEnv, [GOLDEN_GATE_SUMMARY_ENV]: writeSummary(dir, tampered) }
  });
  assert.strictEqual(tamperedOutcome.status, 'FAIL');
  assert.ok(tamperedOutcome.detail.includes(tampered.perKata[0].id), tamperedOutcome.detail);

  const wrongCount = runGoldenGateSeam(goldenSpec, spawnPass, {
    env: { ...validEnv, [GOLDEN_GATE_SUMMARY_ENV]: writeSummary(dir, buildSummary({ catalogKatas: 1 })) }
  });
  assert.strictEqual(wrongCount.status, 'FAIL');
  assert.ok(wrongCount.detail.includes('catalogKatas=1'), wrongCount.detail);

  const aborted = runGoldenGateSeam(goldenSpec, spawnPass, {
    env: { ...validEnv, [GOLDEN_GATE_SUMMARY_ENV]: writeSummary(dir, buildSummary({ aborted: true })) }
  });
  assert.strictEqual(aborted.status, 'FAIL', 'aborted summary must be rejected');
  assert.ok(aborted.detail.includes('aborted=true'), aborted.detail);

  const corrupt = runGoldenGateSeam(goldenSpec, spawnPass, {
    env: { ...validEnv, [GOLDEN_GATE_SUMMARY_ENV]: writeSummary(dir, '{oops') }
  });
  assert.strictEqual(corrupt.status, 'FAIL');
  assert.ok(corrupt.detail.includes('not valid JSON'), corrupt.detail);

  const missingEnv = runGoldenGateSeam(goldenSpec, spawnPass, { env: {} });
  assert.strictEqual(missingEnv.status, 'PASS');
  assert.strictEqual(spawns, 1, 'missing env must fall back to spawning the golden gate');
  assert.strictEqual(missingEnv.detail, 'spawned');

  const missingFile = runGoldenGateSeam(goldenSpec, spawnPass, {
    env: { [GOLDEN_GATE_SUMMARY_ENV]: path.join(dir, 'does-not-exist.json') }
  });
  assert.strictEqual(missingFile.status, 'PASS');
  assert.strictEqual(spawns, 2, 'missing summary file must fall back to spawning');

  const notConsumed = consumeGoldenGateSummary({ env: {} });
  assert.strictEqual(notConsumed.consumed, false);
}

function testVerifierWiring(dir) {
  const summary = buildSummary({
    measuredCommit: process.env.GITHUB_SHA || null,
    runId: process.env.GITHUB_RUN_ID || null
  });
  const summaryPath = writeSummary(dir, summary);
  const previous = {
    path: process.env[GOLDEN_GATE_SUMMARY_ENV],
    sha: process.env.GITHUB_SHA,
    runId: process.env.GITHUB_RUN_ID
  };
  process.env[GOLDEN_GATE_SUMMARY_ENV] = summaryPath;
  try {
    const started = Date.now();
    const outcome = verifier.defaultRunSeam(goldenSpec);
    const elapsed = Date.now() - started;
    assert.strictEqual(outcome.seam, 'verify_mutation_golden_gate');
    assert.strictEqual(outcome.status, 'PASS', `wired default seam must consume summary: ${JSON.stringify(outcome)}`);
    assert.ok(elapsed < 5000, `handoff path must be fast, took ${elapsed}ms (spawned instead?)`);

    process.env[GOLDEN_GATE_SUMMARY_ENV] = writeSummary(dir, buildSummary({ aborted: true }));
    const rejected = verifier.defaultRunSeam(goldenSpec);
    assert.strictEqual(rejected.status, 'FAIL', 'wired default seam must reject invalid summary');
    assert.ok(rejected.detail.includes('golden-gate summary handoff rejected'), rejected.detail);
  } finally {
    if (previous.path === undefined) delete process.env[GOLDEN_GATE_SUMMARY_ENV];
    else process.env[GOLDEN_GATE_SUMMARY_ENV] = previous.path;
    if (previous.sha === undefined) delete process.env.GITHUB_SHA;
    else process.env.GITHUB_SHA = previous.sha;
    if (previous.runId === undefined) delete process.env.GITHUB_RUN_ID;
    else process.env.GITHUB_RUN_ID = previous.runId;
  }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spec81-golden-handoff-'));
try {
  testHandoffModule(dir);
  testVerifierWiring(dir);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log('✅ Spec 81 legacy migration golden-gate handoff tests passed.');
