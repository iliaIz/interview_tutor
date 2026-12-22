/**
 * Spec 76 4.3 / 4.4 strict threshold evaluation and verdict derivation for the S1 spike.
 * Every value comes from the measured raw report; missing or non-numeric data throws.
 */

const EXPECTED_ENVELOPE = Object.freeze({
  memoryMb: 384,
  pidsLimit: 512,
  tmpFsMb: 32,
  network: 'none',
  jvmFlags: '-Xms16m -Xmx128m -XX:+UseSerialGC'
});

const DIAGNOSTIC_ENVELOPE = Object.freeze({
  memoryMb: 768,
  pidsLimit: 512,
  tmpFsMb: 32,
  network: 'none',
  jvmFlags: '-Xms16m -Xmx256m -XX:+UseSerialGC'
});

const THRESHOLDS = Object.freeze({
  peakRssMb: 320,
  perTestP95Ms: 1000,
  coldStartMs: 2000,
  perTestMaxMs: 2500,
  metaspaceDeltaAbsMb: 5,
  classCountDeltaAbs: 200,
  peakThreadsExclusive: 100,
  minSemanticRuns: 3
});

function num(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Metric sampling/report failure: ${label} is not a finite number (got ${JSON.stringify(value)})`);
  }
  return value;
}

function bool(value, label) {
  if (typeof value !== 'boolean') {
    throw new Error(`Metric sampling/report failure: ${label} is not boolean (got ${JSON.stringify(value)})`);
  }
  return value;
}

function validateRawReport(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Raw spike report missing');
  if (raw.bundle !== 'S1') throw new Error(`Raw spike report bundle mismatch: ${raw.bundle}`);
  if (!raw.envelope || typeof raw.envelope !== 'object') throw new Error('Raw report missing envelope');
  if (!raw.metrics || typeof raw.metrics !== 'object') throw new Error('Raw report missing metrics');
  if (!raw.details || !Array.isArray(raw.details.iterations)) throw new Error('Raw report missing iteration details');
  if (raw.details.iterations.length !== raw.soakIterations) {
    throw new Error(`Iteration count mismatch: ${raw.details.iterations.length} vs soakIterations ${raw.soakIterations}`);
  }
  const m = raw.metrics;
  num(m.peakRssMb, 'metrics.peakRssMb');
  num(m.heapAfterGcMaxMb, 'metrics.heapAfterGcMaxMb');
  num(m.metaspaceDeltaMb, 'metrics.metaspaceDeltaMb');
  num(m.classCountDelta, 'metrics.classCountDelta');
  num(m.peakThreads, 'metrics.peakThreads');
  num(m.submissionP50Ms, 'metrics.submissionP50Ms');
  num(m.oomKills, 'metrics.oomKills');
  num(m.timeoutFailures, 'metrics.timeoutFailures');
  num(m.gcPauseMsTotal, 'metrics.gcPauseMsTotal');
  const pt = m.perTestMs || {};
  num(pt.p50, 'metrics.perTestMs.p50');
  num(pt.p95, 'metrics.perTestMs.p95');
  num(pt.p99, 'metrics.perTestMs.p99');
  num(pt.max, 'metrics.perTestMs.max');
  num(raw.coldStartMs, 'coldStartMs');
  if (!raw.semantic || !raw.cleanup) throw new Error('Raw report missing semantic/cleanup sections');
  num(raw.semantic.runs, 'semantic.runs');
  num(raw.semantic.passedRuns, 'semantic.passedRuns');
  bool(raw.semantic.deterministicRuns, 'semantic.deterministicRuns');
  bool(raw.semantic.cleanupObserved, 'semantic.cleanupObserved');
  bool(raw.semantic.eventsComplete, 'semantic.eventsComplete');
  bool(raw.cleanup.classloaderReleased, 'cleanup.classloaderReleased');
  bool(raw.cleanup.tcclRestored, 'cleanup.tcclRestored');
  num(raw.cleanup.leakedThreads, 'cleanup.leakedThreads');
  num(raw.cleanup.nonDaemonLeakedThreads, 'cleanup.nonDaemonLeakedThreads');
  num(raw.cleanup.classloadersStillReachable, 'cleanup.classloadersStillReachable');
  num(raw.cleanup.nativeBufferGrowthBytes, 'cleanup.nativeBufferGrowthBytes');
  num(raw.details.baselineFailures, 'details.baselineFailures');
  return raw;
}

function check(conditions, id, group, ok, detail) {
  conditions.push({ id, group, ok, detail });
}

function evaluateRaw(raw, options) {
  validateRawReport(raw);
  const stubBaselineFailed = options && options.stubBaselineFailed;
  const diagnostic = !!(options && options.diagnostic);
  const expectedEnv = diagnostic ? DIAGNOSTIC_ENVELOPE : EXPECTED_ENVELOPE;
  const conditions = [];
  const env = raw.envelope;
  const m = raw.metrics;
  const pt = m.perTestMs;
  const c = raw.cleanup;
  const s = raw.semantic;

  const envOk = env.memoryMb === expectedEnv.memoryMb
    && env.pidsLimit === expectedEnv.pidsLimit
    && env.tmpFsMb === expectedEnv.tmpFsMb
    && env.network === expectedEnv.network
    && env.jvmFlags === expectedEnv.jvmFlags
    && env.selfCheckPassed === true
    && raw.soakIterations === 100;
  check(conditions, 'envelope.identity', 'envelope', envOk,
    `memory=${env.memoryMb}m pids=${env.pidsLimit} tmpfs=${env.tmpFsMb}m net=${env.network} jvm=${env.jvmFlags} soak=${raw.soakIterations}`);

  check(conditions, 'memory.peakRssMb', 'memory', m.peakRssMb <= THRESHOLDS.peakRssMb,
    `peakRssMb=${m.peakRssMb} <= ${THRESHOLDS.peakRssMb}`);
  check(conditions, 'memory.oomKills', 'memory', m.oomKills === 0, `oomKills=${m.oomKills}`);

  check(conditions, 'latency.perTestP95', 'latency', pt.p95 <= THRESHOLDS.perTestP95Ms,
    `perTestMs.p95=${pt.p95} <= ${THRESHOLDS.perTestP95Ms}`);
  check(conditions, 'latency.coldStart', 'latency', raw.coldStartMs <= THRESHOLDS.coldStartMs,
    `coldStartMs=${raw.coldStartMs} <= ${THRESHOLDS.coldStartMs}`);
  check(conditions, 'latency.perTestMax', 'latency', pt.max <= THRESHOLDS.perTestMaxMs,
    `perTestMs.max=${pt.max} <= ${THRESHOLDS.perTestMaxMs}`);
  check(conditions, 'latency.timeoutFailures', 'latency', m.timeoutFailures === 0,
    `timeoutFailures=${m.timeoutFailures}`);

  check(conditions, 'stability.metaspaceDelta', 'stability', Math.abs(m.metaspaceDeltaMb) <= THRESHOLDS.metaspaceDeltaAbsMb,
    `metaspaceDeltaMb=${m.metaspaceDeltaMb} |delta| <= ${THRESHOLDS.metaspaceDeltaAbsMb}`);
  check(conditions, 'stability.classCountDelta', 'stability', Math.abs(m.classCountDelta) <= THRESHOLDS.classCountDeltaAbs,
    `classCountDelta=${m.classCountDelta} |delta| <= ${THRESHOLDS.classCountDeltaAbs}`);
  check(conditions, 'stability.loaderRelease', 'stability', c.classloaderReleased === true && c.classloadersStillReachable === 0,
    `classloaderReleased=${c.classloaderReleased} stillReachable=${c.classloadersStillReachable}`);

  check(conditions, 'threads.peak', 'threads', m.peakThreads < THRESHOLDS.peakThreadsExclusive,
    `peakThreads=${m.peakThreads} < ${THRESHOLDS.peakThreadsExclusive}`);
  check(conditions, 'threads.leaked', 'threads', c.leakedThreads === 0 && c.nonDaemonLeakedThreads === 0,
    `leakedThreads=${c.leakedThreads} nonDaemon=${c.nonDaemonLeakedThreads}`);

  check(conditions, 'cleanup.tccl', 'cleanup', c.tcclRestored === true, `tcclRestored=${c.tcclRestored}`);
  check(conditions, 'cleanup.nativeBuffers', 'cleanup', c.nativeBufferGrowthBytes <= 0,
    `nativeBufferGrowthBytes=${c.nativeBufferGrowthBytes}`);

  check(conditions, 'fixture.baseline', 'fixture', raw.details.baselineFailures === 0,
    `baselineFailures=${raw.details.baselineFailures}`);

  check(conditions, 'semantic.passed', 'semantic',
    s.passedRuns === s.runs && s.runs >= THRESHOLDS.minSemanticRuns && s.cleanupObserved === true && s.eventsComplete === true,
    `passedRuns=${s.passedRuns}/${s.runs} cleanupObserved=${s.cleanupObserved} eventsComplete=${s.eventsComplete}`);
  check(conditions, 'semantic.deterministic', 'semantic', s.deterministicRuns === true,
    `deterministicRuns=${s.deterministicRuns}`);
  check(conditions, 'semantic.stubBaselineFails', 'semantic', stubBaselineFailed === true,
    `stubBaselineFails=${stubBaselineFailed}`);

  const failures = conditions.filter(x => !x.ok);
  const failedGroups = Array.from(new Set(failures.map(x => x.group)));
  return { conditions, failures, failedGroups, allOk: failures.length === 0 };
}

function canPassWithRaisedHeap(evalResult) {
  if (evalResult.allOk) return false;
  const allowed = new Set(['memory', 'latency']);
  return evalResult.failedGroups.every(g => allowed.has(g));
}

function deriveVerdict(primary, diagnostic) {
  if (primary.allOk) {
    return {
      verdict: 'PASS',
      diagnosticUsed: false,
      recommendation: 'S1 PASS under the unchanged production envelope: Spec 79 may plan content for #23-#27 only. Any production parent-loader integration, heap or flag change still requires a separate post-spike ADR/spec; legacy 42 stay legacy_percentage.'
    };
  }
  if (diagnostic && diagnostic.verdict === 'PASS') {
    return {
      verdict: 'CONDITIONAL_FAIL',
      diagnosticUsed: true,
      recommendation: 'S1 CONDITIONAL_FAIL: the bundle only passes with a raised heap/envelope (proposed post-spike ADR diff: cgroup --memory=768m, JVM -Xmx256m, -Xms16m/-XX:+UseSerialGC unchanged). #23-#27 stay deferred until that follow-up ADR is approved; no simulator-heavy substitute under real JUnit 6 names.'
    };
  }
  return {
    verdict: 'FAIL',
    diagnosticUsed: !!(diagnostic && diagnostic.verdict),
    recommendation: 'S1 FAIL: #23-#27 stay deferred; no simulator-heavy substitute under real JUnit 6 names; a minimal stub subset requires a new spec and cannot claim JUnit 6 parity.'
  };
}

function fallbackMapping(verdict) {
  if (verdict === 'PASS') {
    return 'S1 PASS authorizes Spec 79 content planning for #23-#27 only; production integration, heap or flag changes require a separate post-spike ADR/spec; legacy 42 remain legacy_percentage.';
  }
  if (verdict === 'CONDITIONAL_FAIL') {
    return 'S1 CONDITIONAL_FAIL: #23-#27 stay deferred until a follow-up ADR approves a production-config diff; no simulator-heavy substitute under real JUnit 6 names.';
  }
  return 'S1 FAIL: #23-#27 stay deferred; no simulator-heavy substitute under real JUnit 6 names; a minimal stub subset requires a new spec and cannot claim JUnit 6 parity.';
}

module.exports = {
  EXPECTED_ENVELOPE,
  THRESHOLDS,
  validateRawReport,
  evaluateRaw,
  canPassWithRaisedHeap,
  deriveVerdict,
  fallbackMapping
};
