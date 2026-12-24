/**
 * Spec 79 T43 (#335): Fixture-driven tests for verify_spike_gates.js.
 * Temporary report files only; final case uses the real committed reports and
 * real ChallengeCatalogLoader manifest set. New file limit: <= 350 lines.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const verifier = require('./verify_spike_gates');

const SOAK = { S1: 100, S2b: 1000, S3: 100, S2a: 100, S4: 100 };

function makeReport(bundle, overrides = {}) {
  const base = {
    schemaVersion: 1,
    bundle,
    commit: 'a'.repeat(40),
    runId: '500',
    verdict: 'PASS',
    envelope: {
      memoryMb: 384,
      pidsLimit: 512,
      tmpFsMb: 32,
      network: 'none',
      jvmFlags: '-Xms16m -Xmx128m -XX:+UseSerialGC'
    },
    soakIterations: SOAK[bundle],
    metrics: {
      peakRssMb: 200,
      heapAfterGcMaxMb: 20,
      metaspaceDeltaMb: 1.5,
      classCountDelta: 10,
      peakThreads: 9,
      childPidsPeak: 4,
      coldStartMs: 300,
      perTestMs: { p50: 1, p95: 5, p99: 6, max: 50 },
      submissionP50Ms: 300,
      oomKills: 0,
      timeoutFailures: 0,
      gcPauseMsTotal: 0
    },
    semanticGate: { demonstratedCapability: 'fixture capability', deterministicRuns: true, passed: true },
    cleanup: {
      classloaderReleased: true,
      tcclRestored: true,
      leakedThreads: 0,
      inlineMocksCleared: true,
      tcclRestoredAfterEveryVariant: true,
      cleanupFailureCount: 0
    },
    failedGroups: [],
    thresholdChecks: [{ id: 'fixture.check', ok: true }],
    recommendation: 'fixture'
  };
  return { ...base, ...overrides };
}

function writeReport(dir, name, report) {
  fs.writeFileSync(path.join(dir, name), JSON.stringify(report, null, 2), 'utf8');
}

function decisionMap(result) {
  return Object.fromEntries(result.decisions.map((decision) => [decision.item, decision]));
}

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spike-gates-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const tests = [
  {
    name: 'all required PASS reports make every gated item eligible and exit 0',
    run() {
      withTempDir((dir) => {
        writeReport(dir, 's1_abc1234.json', makeReport('S1'));
        writeReport(dir, 's2b_abc1234.json', makeReport('S2b'));
        writeReport(dir, 's3_abc1234.json', makeReport('S3'));
        const result = verifier.evaluateSpikeGates({ spikesDir: dir, catalog: [], requestedItems: [] });
        assert.strictEqual(result.exitCode, 0);
        assert.ok(result.decisions.every((decision) => decision.decision === 'ELIGIBLE'));
        assert.ok(result.decisions.every((decision) => decision.verdict === 'PASS'));
      });
    }
  },
  {
    name: 'missing S2b report defers #12 and blocks only when requested or delivered',
    run() {
      withTempDir((dir) => {
        writeReport(dir, 's1_abc1234.json', makeReport('S1'));
        writeReport(dir, 's3_abc1234.json', makeReport('S3'));
        const result = verifier.evaluateSpikeGates({ spikesDir: dir, catalog: [], requestedItems: [] });
        assert.strictEqual(result.exitCode, 0);
        assert.strictEqual(decisionMap(result)['#12'].verdict, 'missing');
        assert.strictEqual(decisionMap(result)['#12'].decision, 'DEFERRED');
        assert.match(decisionMap(result)['#12'].reason, /S2b missing/);

        const requested = verifier.evaluateSpikeGates({
          spikesDir: dir,
          catalog: [],
          requestedItems: ['#12']
        });
        assert.strictEqual(requested.exitCode, 1);
        assert.strictEqual(decisionMap(requested)['#12'].decision, 'BLOCKED');

        const delivered = verifier.evaluateSpikeGates({
          spikesDir: dir,
          catalog: [{ id: 'kata_test_sealed_mocked_construction' }],
          requestedItems: []
        });
        assert.strictEqual(delivered.exitCode, 1);
        assert.strictEqual(decisionMap(delivered)['#12'].decision, 'BLOCKED');
        assert.match(decisionMap(delivered)['#12'].reason, /delivered #12/);
      });
    }
  },
  {
    name: 'malformed JSON, wrong bundle identity, and wrong soak count fail closed',
    run() {
      withTempDir((dir) => {
        writeReport(dir, 's1_abc1234.json', makeReport('S1'));
        writeReport(dir, 's3_abc1234.json', makeReport('S3'));
        fs.writeFileSync(path.join(dir, 's2b_abc1234.json'), '{not json', 'utf8');
        let result = verifier.evaluateSpikeGates({
          spikesDir: dir,
          catalog: [{ id: 'kata_test_sealed_mocked_construction' }]
        });
        assert.strictEqual(result.exitCode, 1);
        assert.strictEqual(decisionMap(result)['#12'].verdict, 'malformed');
        assert.match(decisionMap(result)['#12'].reason, /invalid JSON/);

        writeReport(dir, 's2b_abc1234.json', makeReport('S1'));
        result = verifier.evaluateSpikeGates({ spikesDir: dir, catalog: [] });
        assert.strictEqual(decisionMap(result)['#12'].verdict, 'malformed');
        assert.match(decisionMap(result)['#12'].reason, /bundle identity mismatch/);

        writeReport(dir, 's2b_abc1234.json', makeReport('S2b', { soakIterations: 100 }));
        result = verifier.evaluateSpikeGates({ spikesDir: dir, catalog: [] });
        assert.strictEqual(decisionMap(result)['#12'].verdict, 'malformed');
        assert.match(decisionMap(result)['#12'].reason, /soakIterations must equal 1000/);
      });
    }
  },
  {
    name: 'inconsistent PASS metrics fail closed as malformed',
    run() {
      withTempDir((dir) => {
        writeReport(dir, 's1_abc1234.json', makeReport('S1'));
        const s2b = makeReport('S2b');
        s2b.metrics.peakRssMb = 321;
        writeReport(dir, 's2b_abc1234.json', s2b);
        writeReport(dir, 's3_abc1234.json', makeReport('S3'));
        const result = verifier.evaluateSpikeGates({ spikesDir: dir, catalog: [] });
        assert.strictEqual(decisionMap(result)['#12'].verdict, 'malformed');
        assert.match(decisionMap(result)['#12'].reason, /peakRssMb=321/);
      });
    }
  },
  {
    name: 'FAIL report defers #12 with report reason and blocks delivered kata',
    run() {
      withTempDir((dir) => {
        writeReport(dir, 's1_abc1234.json', makeReport('S1'));
        writeReport(dir, 's3_abc1234.json', makeReport('S3'));
        writeReport(dir, 's2b_74fa210.json', makeReport('S2b', {
          commit: '74fa210'.padEnd(40, '0'),
          verdict: 'FAIL',
          soakIterations: 62,
          plannedSoakIterations: 1000,
          aborted: true,
          abortReason: 'acceptance-breach at iteration 62/1000: metaspaceDeltaMb=5.01',
          failedGroups: ['soak', 'stability'],
          thresholdChecks: [
            { id: 'soak.completed', ok: false, detail: 'aborted at 62/1000' },
            { id: 'stability.metaspaceDelta', ok: false, detail: 'metaspaceDeltaMb=5.13' }
          ]
        }));
        const deferred = verifier.evaluateSpikeGates({ spikesDir: dir, catalog: [] });
        assert.strictEqual(deferred.exitCode, 0);
        assert.strictEqual(decisionMap(deferred)['#12'].decision, 'DEFERRED');
        assert.match(decisionMap(deferred)['#12'].reason, /S2b FAIL/);
        assert.match(decisionMap(deferred)['#12'].reason, /failedGroups=soak,stability/);

        const blocked = verifier.evaluateSpikeGates({
          spikesDir: dir,
          catalog: [{ id: 'kata_test_sealed_mocked_construction' }]
        });
        assert.strictEqual(blocked.exitCode, 1);
        assert.strictEqual(decisionMap(blocked)['#12'].decision, 'BLOCKED');
      });
    }
  },
  {
    name: 'CONDITIONAL_FAIL stays deferred until an approved flag ADR exists',
    run() {
      withTempDir((dir) => {
        writeReport(dir, 's1_abc1234.json', makeReport('S1'));
        writeReport(dir, 's2b_abc1234.json', makeReport('S2b'));
        writeReport(dir, 's3_abc1234.json', makeReport('S3', {
          verdict: 'CONDITIONAL_FAIL',
          proposedConfigDiff: 'jvmFlags: -Xms16m -Xmx128m -> -Xmx160m'
        }));
        const result = verifier.evaluateSpikeGates({
          spikesDir: dir,
          catalog: [{
            id: 'kata_test_spring_webmvc_problem_detail',
            capabilityTier: 'real_classpath_spike',
            gradingContract: 'semantic_v2'
          }],
          requestedItems: []
        });
        assert.strictEqual(result.exitCode, 1);
        const decisions = decisionMap(result);
        assert.strictEqual(decisions.U1.verdict, 'CONDITIONAL_FAIL');
        assert.strictEqual(decisions.U1.decision, 'BLOCKED');
        assert.strictEqual(decisions.U1.delivered, true);
        assert.match(decisions.U1.reason, /CONDITIONAL_FAIL/);
        assert.match(decisions.U1.reason, /approved follow-up ADR/);
        assert.match(decisions.U1.reason, /proposedDiff=.*-Xmx160m/);
        assert.strictEqual(decisions['#28'].decision, 'DEFERRED');
      });
    }
  },
  {
    name: 'S2a and S4 PASS reports never satisfy any required bundle gate',
    run() {
      withTempDir((dir) => {
        writeReport(dir, 's2a_e362993.json', makeReport('S2a'));
        writeReport(dir, 's4_abc1234.json', makeReport('S4'));
        const result = verifier.evaluateSpikeGates({
          spikesDir: dir,
          catalog: [],
          requestedItems: ['#12', '#23', '#28', 'U1', 'U2']
        });
        assert.strictEqual(result.exitCode, 1);
        assert.strictEqual(result.reports.S1.verdict, 'missing');
        assert.strictEqual(result.reports.S2b.verdict, 'missing');
        assert.strictEqual(result.reports.S3.verdict, 'missing');
        const decisions = decisionMap(result);
        for (const item of ['#12', '#23', '#28', 'U1', 'U2']) {
          assert.strictEqual(decisions[item].decision, 'BLOCKED', item);
          assert.strictEqual(decisions[item].verdict, 'missing', item);
        }
      });
    }
  },
  {
    name: 'untouched U1/U2 legacy baseline entries are not treated as delivered upgrades',
    run() {
      withTempDir((dir) => {
        writeReport(dir, 's1_abc1234.json', makeReport('S1'));
        writeReport(dir, 's2b_abc1234.json', makeReport('S2b'));
        const baselineCatalog = [
          { id: 'kata_test_spring_webmvc_problem_detail' },
          { id: 'kata_test_jackson_financial_pan_masking' }
        ];
        const deferred = verifier.evaluateSpikeGates({
          spikesDir: dir,
          catalog: baselineCatalog,
          requestedItems: []
        });
        assert.strictEqual(deferred.exitCode, 0);
        assert.strictEqual(decisionMap(deferred).U1.decision, 'DEFERRED');
        assert.strictEqual(decisionMap(deferred).U2.decision, 'DEFERRED');
        assert.strictEqual(decisionMap(deferred).U1.delivered, false);

        const upgraded = verifier.evaluateSpikeGates({
          spikesDir: dir,
          catalog: [
            { id: 'kata_test_spring_webmvc_problem_detail', gradingContract: 'semantic_v2' },
            { id: 'kata_test_jackson_financial_pan_masking' }
          ],
          requestedItems: []
        });
        assert.strictEqual(upgraded.exitCode, 1);
        assert.strictEqual(decisionMap(upgraded).U1.delivered, true);
        assert.strictEqual(decisionMap(upgraded).U1.decision, 'BLOCKED');
        assert.strictEqual(decisionMap(upgraded).U2.decision, 'DEFERRED');
      });
    }
  },
  {
    name: 'unmapped real_classpath_spike manifests and unknown requested items fail closed',
    run() {
      withTempDir((dir) => {
        writeReport(dir, 's1_abc1234.json', makeReport('S1'));
        writeReport(dir, 's2b_abc1234.json', makeReport('S2b'));
        writeReport(dir, 's3_abc1234.json', makeReport('S3'));
        const result = verifier.evaluateSpikeGates({
          spikesDir: dir,
          catalog: [{ id: 'kata_test_unmapped_spike', capabilityTier: 'real_classpath_spike' }],
          requestedItems: ['#99']
        });
        assert.strictEqual(result.exitCode, 1);
        assert.strictEqual(result.unexpectedErrors.length, 2);
        assert.ok(result.unexpectedErrors.some((error) => error.includes('kata_test_unmapped_spike')));
        assert.ok(result.unexpectedErrors.some((error) => error.includes('#99')));
      });
    }
  },
  {
    name: 'real committed reports and real catalog loader produce the recorded decision table',
    run() {
      const loaderPath = path.resolve(__dirname, '../dist/services/db/ChallengeCatalogLoader.js');
      assert.ok(fs.existsSync(loaderPath), 'backend/dist missing; build backend before running this test');
      const { ChallengeCatalogLoader } = require(loaderPath);
      const catalog = ChallengeCatalogLoader.loadMutationChallenges();
      const result = verifier.evaluateSpikeGates({
        spikesDir: verifier.DEFAULT_SPIKES_DIR,
        catalog,
        requestedItems: []
      });
      assert.strictEqual(result.exitCode, 0);
      const decisions = decisionMap(result);
      assert.strictEqual(decisions['#12'].verdict, 'FAIL');
      assert.strictEqual(decisions['#12'].decision, 'DEFERRED');
      for (const item of ['#23', '#24', '#25', '#26', '#27', '#28', '#29', '#30']) {
        assert.strictEqual(decisions[item].verdict, 'PASS', item);
        assert.strictEqual(decisions[item].decision, 'ELIGIBLE', item);
        assert.strictEqual(decisions[item].delivered, true, item);
      }
      assert.strictEqual(decisions.U1.verdict, 'PASS');
      assert.strictEqual(decisions.U1.decision, 'ELIGIBLE');
      assert.strictEqual(decisions.U1.delivered, true);
      assert.strictEqual(decisions.U2.verdict, 'PASS');
      assert.strictEqual(decisions.U2.decision, 'ELIGIBLE');
      assert.strictEqual(decisions.U2.delivered, false);
      const undelivered = ['#12', 'U1', 'U2']
        .filter((item) => decisions[item].delivered === false);
      assert.deepStrictEqual(undelivered, ['#12', 'U2']);
    }
  }
];

let failed = 0;
for (const test of tests) {
  try {
    test.run();
    console.log(`PASS ${test.name}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${test.name}: ${error.stack || error.message}`);
  }
}
if (failed > 0) {
  console.error(`Spike gate verifier tests failed: ${failed}/${tests.length}`);
  process.exitCode = 1;
} else {
  console.log(`All ${tests.length} spike gate verifier tests passed.`);
}
