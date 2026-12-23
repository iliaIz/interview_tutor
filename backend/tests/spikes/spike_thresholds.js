/**
 * Spec 76 4.3 / 4.4 strict threshold evaluation and verdict derivation for spike
 * bundles S1, S2a, S2b and S3. Every value comes from the measured raw report; missing or
 * non-numeric data throws.
 */

const { getBundle } = require('./spike_bundles');
const { validateS3Controls, evaluateS3Conditions } = require('./spike_thresholds_s3');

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
  minSemanticRuns: 3,
  retransformBudget: 24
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

function requireBools(obj, fields, label) {
  for (const field of fields) bool(obj[field], `${label}.${field}`);
}

function requireNums(obj, fields, label) {
  for (const field of fields) num(obj[field], `${label}.${field}`);
}

function requireArrays(obj, fields, label) {
  for (const field of fields) {
    if (!Array.isArray(obj[field])) {
      throw new Error(`Metric sampling/report failure: ${label}.${field} is not an array`);
    }
  }
}

function requireString(obj, field, label) {
  if (typeof obj[field] !== 'string') {
    throw new Error(`Metric sampling/report failure: ${label}.${field} is not a string `
      + `(got ${JSON.stringify(obj[field])})`);
  }
  return obj[field];
}

function validateRawReport(raw, bundleArg) {
  if (!raw || typeof raw !== 'object') throw new Error('Raw spike report missing');
  const bundle = bundleArg || getBundle(raw.bundle || 'S1');
  if (raw.bundle !== bundle.id) throw new Error(`Raw spike report bundle mismatch: ${raw.bundle} vs ${bundle.id}`);
  if (!raw.envelope || typeof raw.envelope !== 'object') throw new Error('Raw report missing envelope');
  if (!Array.isArray(raw.envelope.jvmInputArguments)
    || raw.envelope.jvmInputArguments.some(a => typeof a !== 'string')) {
    throw new Error('Raw report envelope.jvmInputArguments must be an array of strings');
  }
  if (!raw.metrics || typeof raw.metrics !== 'object') throw new Error('Raw report missing metrics');
  if (!raw.details || !Array.isArray(raw.details.iterations)) throw new Error('Raw report missing iteration details');
  if (!Number.isInteger(raw.plannedSoakIterations) || raw.plannedSoakIterations !== bundle.soak) {
    throw new Error(`Raw report plannedSoakIterations mismatch: ${JSON.stringify(raw.plannedSoakIterations)} `
      + `vs bundle soak ${bundle.soak}`);
  }
  if (typeof raw.aborted !== 'boolean') {
    throw new Error(`Metric sampling/report failure: aborted is not boolean (got ${JSON.stringify(raw.aborted)})`);
  }
  if (!Number.isInteger(raw.soakIterations) || raw.soakIterations < 1) {
    throw new Error(`Metric sampling/report failure: soakIterations is not a positive integer `
      + `(got ${JSON.stringify(raw.soakIterations)})`);
  }
  if (raw.aborted) {
    if (raw.soakIterations >= raw.plannedSoakIterations || raw.details.iterations.length < 20) {
      throw new Error(`Aborted report must record a partial post-warmup soak: completed=${raw.soakIterations} `
        + `planned=${raw.plannedSoakIterations}`);
    }
    if (typeof raw.abortReason !== 'string' || raw.abortReason.trim() === '') {
      throw new Error('Aborted report must carry a non-empty abortReason');
    }
  } else {
    if (raw.soakIterations !== raw.plannedSoakIterations) {
      throw new Error(`Non-aborted report soak mismatch: ${raw.soakIterations} vs planned `
        + `${raw.plannedSoakIterations}`);
    }
    if (raw.abortReason !== null && raw.abortReason !== undefined) {
      throw new Error('Non-aborted report must not carry an abortReason');
    }
  }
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
  if (!Array.isArray(raw.semantic.fixtures)) {
    throw new Error('Metric sampling/report failure: semantic.fixtures is not an array');
  }
  for (const [index, fx] of raw.semantic.fixtures.entries()) {
    const label = `semantic.fixtures[${index}]`;
    if (!fx || typeof fx !== 'object') throw new Error(`Raw report ${label} is not an object`);
    requireString(fx, 'className', label);
    requireString(fx, 'source', label);
    num(fx.runs, `${label}.runs`);
    num(fx.passedRuns, `${label}.passedRuns`);
    requireBools(fx, ['deterministicRuns', 'cleanupObserved', 'eventsComplete'], label);
    requireArrays(fx, ['events', 'closed'], label);
  }
  bool(raw.cleanup.classloaderReleased, 'cleanup.classloaderReleased');
  bool(raw.cleanup.tcclRestored, 'cleanup.tcclRestored');
  num(raw.cleanup.leakedThreads, 'cleanup.leakedThreads');
  num(raw.cleanup.nonDaemonLeakedThreads, 'cleanup.nonDaemonLeakedThreads');
  num(raw.cleanup.classloadersStillReachable, 'cleanup.classloadersStillReachable');
  num(raw.cleanup.nativeBufferGrowthBytes, 'cleanup.nativeBufferGrowthBytes');
  requireBools(raw.cleanup, ['inlineMocksCleared', 'threadLocalsClean', 'tcclRestoredAfterEveryVariant'], 'cleanup');
  requireArrays(raw.cleanup, ['cleanupFailures'], 'cleanup');
  requireNums(raw.cleanup, ['cleanupFailureCount', 'cleanupCount', 'variantsObserved'], 'cleanup');
  num(raw.details.baselineFailures, 'details.baselineFailures');

  for (const key of ['s2aControls', 's2bControls', 's3Controls', 'retransformBudget']) {
    if (!raw[key] || typeof raw[key] !== 'object') throw new Error(`Raw report missing ${key}`);
  }
  bool(raw.s3Controls.applicable, 's3Controls.applicable');
  if (bundle.id === 'S2a') {
    const a = raw.s2aControls;
    requireBools(a, ['applicable', 'activeMockMakerIsProxy', 'noJavaAgent', 'noByteBuddyInstrumentation',
      'premainAttachInstrumentationPresent', 'premainAttachAccessInstrumentationPresent',
      'byteBuddyInstallerInstrumentationPresent', 'noMockitobootTempJar', 'finalCheckPassed'], 's2aControls');
    requireArrays(a, ['javaAgentArgs', 'mockitobootTempJars', 'startupViolations', 'finalViolations'],
      's2aControls');
  }
  if (bundle.id === 'S2b') {
    const b = raw.s2bControls;
    requireBools(b, ['applicable', 'staticAgentOnly', 'activeMockMakerIsInline', 'byteBuddyAgentLoadedAtStartup',
      'byteBuddyAgentLoadedAtEnd', 'selfAttachAttempted', 'finalCheckPassed'], 's2bControls');
    requireArrays(b, ['staticAgentArgs', 'finalViolations'], 's2bControls');
  }
  if (bundle.id === 'S3') {
    validateS3Controls(raw.s3Controls,
      { requireBools, requireNums, requireArrays, requireString });
  }
  if (bundle.id !== 'S1') {
    const rb = raw.retransformBudget;
    requireBools(rb, ['applicable', 'withinBudget'], 'retransformBudget');
    requireNums(rb, ['limit', 'submissionsMeasured', 'maxTotalRetransformsPerSubmission', 'totalRetransforms'],
      'retransformBudget');
  }
  return raw;
}

function check(conditions, id, group, ok, detail) {
  conditions.push({ id, group, ok, detail });
}

function envelopeIdentityOk(raw, env, expectedEnv, bundle) {
  const baseOk = env.memoryMb === expectedEnv.memoryMb
    && env.pidsLimit === expectedEnv.pidsLimit
    && env.tmpFsMb === expectedEnv.tmpFsMb
    && env.network === expectedEnv.network
    && env.jvmFlags === expectedEnv.jvmFlags
    && env.selfCheckPassed === true
    && raw.plannedSoakIterations === bundle.soak;
  const agents = env.jvmInputArguments.filter(a => a.startsWith('-javaagent:'));
  if (bundle.id === 'S2b') {
    return baseOk && agents.length === 1 && agents[0] === `-javaagent:/spike/.libs/${bundle.staticAgentJar}`;
  }
  return baseOk && agents.length === 0;
}

function evaluateRaw(raw, options) {
  const bundle = getBundle((options && options.bundleId) || (raw && raw.bundle) || 'S1');
  validateRawReport(raw, bundle);
  const stubBaselineFailed = options && options.stubBaselineFailed;
  const diagnostic = !!(options && options.diagnostic);
  const expectedEnv = diagnostic ? DIAGNOSTIC_ENVELOPE : EXPECTED_ENVELOPE;
  const conditions = [];
  const env = raw.envelope;
  const m = raw.metrics;
  const pt = m.perTestMs;
  const c = raw.cleanup;
  const s = raw.semantic;

  check(conditions, 'envelope.identity', 'envelope', envelopeIdentityOk(raw, env, expectedEnv, bundle),
    `memory=${env.memoryMb}m pids=${env.pidsLimit} tmpfs=${env.tmpFsMb}m net=${env.network} `
    + `jvm=${env.jvmFlags} plannedSoak=${raw.plannedSoakIterations} `
    + `agents=${JSON.stringify(env.jvmInputArguments.filter(a => a.startsWith('-javaagent:')))}`);
  check(conditions, 'soak.completed', 'soak',
    raw.aborted === false && raw.soakIterations === raw.plannedSoakIterations
      && raw.soakIterations === bundle.soak,
    `aborted=${raw.aborted} completed=${raw.soakIterations}/${raw.plannedSoakIterations}`
      + (raw.aborted ? ` reason=${raw.abortReason}` : ''));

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

  if (bundle.id === 'S2a' || bundle.id === 'S2b') {
    check(conditions, 'cleanup.inlineMocksCleared', 'cleanup', c.inlineMocksCleared === true,
      `inlineMocksCleared=${c.inlineMocksCleared}`);
    check(conditions, 'cleanup.threadLocals', 'cleanup', c.threadLocalsClean === true,
      `threadLocalsClean=${c.threadLocalsClean}`);
    check(conditions, 'cleanup.tcclEveryVariant', 'cleanup',
      c.tcclRestoredAfterEveryVariant === true && c.variantsObserved > 0,
      `tcclRestoredAfterEveryVariant=${c.tcclRestoredAfterEveryVariant} variantsObserved=${c.variantsObserved}`);
  }
  if (bundle.id !== 'S1') {
    check(conditions, 'cleanup.failures', 'cleanup',
      c.cleanupFailureCount === 0 && c.cleanupFailures.length === 0 && c.cleanupCount > 0,
      `cleanupFailureCount=${c.cleanupFailureCount} cleanupCount=${c.cleanupCount}`);
  }

  if (bundle.id === 'S2a') {
    const a = raw.s2aControls;
    const rb = raw.retransformBudget;
    check(conditions, 's2a.applicable', 's2aControls', a.applicable === true, `applicable=${a.applicable}`);
    check(conditions, 's2a.proxyMockMaker', 's2aControls', a.activeMockMakerIsProxy === true,
      `activeMockMaker=${a.activeMockMaker} proxy=${a.activeMockMakerIsProxy}`);
    check(conditions, 's2a.noJavaAgent', 's2aControls', a.noJavaAgent === true && a.javaAgentArgs.length === 0,
      `noJavaAgent=${a.noJavaAgent} javaAgentArgs=${JSON.stringify(a.javaAgentArgs)}`);
    check(conditions, 's2a.noByteBuddyInstrumentation', 's2aControls',
      a.noByteBuddyInstrumentation === true
        && a.premainAttachInstrumentationPresent === false
        && a.premainAttachAccessInstrumentationPresent === false
        && a.byteBuddyInstallerInstrumentationPresent === false,
      `noByteBuddyInstrumentation=${a.noByteBuddyInstrumentation} startupViolations=${JSON.stringify(a.startupViolations)}`);
    check(conditions, 's2a.noMockitobootTempJar', 's2aControls', a.noMockitobootTempJar === true,
      `noMockitobootTempJar=${a.noMockitobootTempJar} tempJars=${JSON.stringify(a.mockitobootTempJars)}`);
    check(conditions, 's2a.finalCheck', 's2aControls', a.finalCheckPassed === true,
      `finalCheckPassed=${a.finalCheckPassed} finalViolations=${JSON.stringify(a.finalViolations)}`);
    check(conditions, 's2a.zeroRetransforms', 'retransform',
      rb.applicable === false && rb.totalRetransforms === 0 && rb.withinBudget === true,
      `applicable=${rb.applicable} totalRetransforms=${rb.totalRetransforms} withinBudget=${rb.withinBudget}`);
  }

  if (bundle.id === 'S2b') {
    const b = raw.s2bControls;
    const rb = raw.retransformBudget;
    check(conditions, 's2b.applicable', 's2bControls', b.applicable === true, `applicable=${b.applicable}`);
    check(conditions, 's2b.staticAgentOnly', 's2bControls',
      b.staticAgentOnly === true && b.staticAgentArgs.length === 1,
      `staticAgentOnly=${b.staticAgentOnly} staticAgentArgs=${JSON.stringify(b.staticAgentArgs)}`);
    check(conditions, 's2b.inlineMockMaker', 's2bControls', b.activeMockMakerIsInline === true,
      `activeMockMaker=${b.activeMockMaker} inline=${b.activeMockMakerIsInline}`);
    check(conditions, 's2b.noSelfAttach', 's2bControls',
      b.selfAttachAttempted === false && b.byteBuddyAgentLoadedAtStartup === false && b.byteBuddyAgentLoadedAtEnd === false,
      `selfAttachAttempted=${b.selfAttachAttempted} loadedAtStartup=${b.byteBuddyAgentLoadedAtStartup} `
      + `loadedAtEnd=${b.byteBuddyAgentLoadedAtEnd}`);
    check(conditions, 's2b.finalCheck', 's2bControls', b.finalCheckPassed === true,
      `finalCheckPassed=${b.finalCheckPassed} finalViolations=${JSON.stringify(b.finalViolations)}`);
    check(conditions, 'retransform.budget', 'retransform',
      rb.applicable === true
        && rb.limit === THRESHOLDS.retransformBudget
        && rb.submissionsMeasured === raw.soakIterations
        && rb.maxTotalRetransformsPerSubmission >= 0
        && rb.maxTotalRetransformsPerSubmission <= THRESHOLDS.retransformBudget
        && rb.withinBudget === true,
      `applicable=${rb.applicable} limit=${rb.limit} submissions=${rb.submissionsMeasured} `
      + `maxTotal=${rb.maxTotalRetransformsPerSubmission} withinBudget=${rb.withinBudget}`);
  }

  if (bundle.id === 'S3') {
    evaluateS3Conditions({ conditions, raw, semantic: s, check, thresholds: THRESHOLDS, bundle });
  }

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

function deriveVerdict(primary, diagnostic, bundleId) {
  const bundle = getBundle(bundleId || 'S1');
  if (primary.allOk) {
    return {
      verdict: 'PASS',
      diagnosticUsed: false,
      recommendation: bundle.recommendations.PASS
    };
  }
  if (diagnostic && diagnostic.verdict === 'PASS') {
    return {
      verdict: 'CONDITIONAL_FAIL',
      diagnosticUsed: true,
      recommendation: bundle.recommendations.CONDITIONAL_FAIL
    };
  }
  return {
    verdict: 'FAIL',
    diagnosticUsed: !!(diagnostic && diagnostic.verdict),
    recommendation: bundle.recommendations.FAIL
  };
}

function fallbackMapping(verdict, bundleId) {
  const bundle = getBundle(bundleId || 'S1');
  return bundle.fallbacks[verdict] || bundle.fallbacks.FAIL;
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
