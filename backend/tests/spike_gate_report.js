/**
 * Spec 76 4.2 / Spec 79 4.1 / T43 (#335): Committed SpikeReportV1 parser and
 * validator for verify_spike_gates.js. Pure, deterministic, offline.
 * New file limit: <= 350 lines.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const REQUIRED_BUNDLES = Object.freeze({
  S1: Object.freeze({ prefix: 's1', soak: 100 }),
  S2b: Object.freeze({ prefix: 's2b', soak: 1000 }),
  S3: Object.freeze({ prefix: 's3', soak: 100 })
});

const VERDICTS = new Set(['PASS', 'FAIL', 'CONDITIONAL_FAIL']);
const ENVELOPE = Object.freeze({
  memoryMb: 384,
  pidsLimit: 512,
  tmpFsMb: 32,
  network: 'none',
  jvmFlags: '-Xms16m -Xmx128m -XX:+UseSerialGC'
});
const METRIC_NUMBERS = Object.freeze([
  'peakRssMb', 'heapAfterGcMaxMb', 'metaspaceDeltaMb', 'classCountDelta',
  'peakThreads', 'coldStartMs', 'submissionP50Ms', 'oomKills',
  'timeoutFailures', 'gcPauseMsTotal'
]);

function invalid(reason) {
  return { ok: false, reason };
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function oneLine(value, maxLength = 320) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > maxLength ? `${text.slice(0, maxLength - 3)}...` : text;
}

function validateReportShape(report, expectedBundle) {
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    return invalid('report root must be a JSON object');
  }
  if (report.schemaVersion !== 1) {
    return invalid(`schemaVersion must be 1 (got ${JSON.stringify(report.schemaVersion)})`);
  }
  if (report.bundle !== expectedBundle) {
    return invalid(`bundle identity mismatch: expected ${expectedBundle}, got ${JSON.stringify(report.bundle)}`);
  }
  if (!isNonEmptyString(report.commit)) return invalid('commit must be a non-empty string');
  if (!isNonEmptyString(report.runId)) return invalid('runId must be a non-empty string');
  if (!VERDICTS.has(report.verdict)) {
    return invalid(`verdict must be PASS|FAIL|CONDITIONAL_FAIL (got ${JSON.stringify(report.verdict)})`);
  }

  const spec = REQUIRED_BUNDLES[expectedBundle];
  const soak = report.soakIterations;
  if (!Number.isInteger(soak) || soak <= 0) {
    return invalid('soakIterations must be a positive integer');
  }
  const hasPlan = Object.prototype.hasOwnProperty.call(report, 'plannedSoakIterations');
  if (hasPlan) {
    if (report.plannedSoakIterations !== spec.soak) {
      return invalid(`plannedSoakIterations must equal ${spec.soak} for ${expectedBundle} (got ${JSON.stringify(report.plannedSoakIterations)})`);
    }
    if (typeof report.aborted !== 'boolean') {
      return invalid('aborted must be boolean when plannedSoakIterations is present');
    }
    if (report.aborted) {
      if (soak < 20) return invalid('aborted soakIterations must be >= 20');
      if (soak >= spec.soak) {
        return invalid(`aborted soakIterations (${soak}) must be < plannedSoakIterations (${spec.soak})`);
      }
      if (!isNonEmptyString(report.abortReason)) {
        return invalid('aborted reports require a non-empty abortReason');
      }
    } else if (soak !== spec.soak) {
      return invalid(`soakIterations must equal ${spec.soak} for ${expectedBundle} (got ${soak})`);
    }
  } else {
    if (report.aborted === true) return invalid('aborted report is missing plannedSoakIterations');
    if (soak !== spec.soak) {
      return invalid(`soakIterations must equal ${spec.soak} for ${expectedBundle} (got ${soak})`);
    }
  }

  const env = report.envelope;
  if (!env || typeof env !== 'object' || Array.isArray(env)) return invalid('envelope must be an object');
  const envMismatches = Object.keys(ENVELOPE).filter((key) => env[key] !== ENVELOPE[key]);
  if (envMismatches.length > 0) {
    return invalid(`envelope identity mismatch on ${envMismatches.join(', ')}`);
  }

  const metrics = report.metrics;
  if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics)) {
    return invalid('metrics must be an object');
  }
  const missingMetrics = METRIC_NUMBERS.filter((key) => !isFiniteNumber(metrics[key]));
  if (missingMetrics.length > 0) {
    return invalid(`metrics missing finite number fields: ${missingMetrics.join(', ')}`);
  }
  const perTest = metrics.perTestMs;
  if (!perTest || typeof perTest !== 'object') return invalid('metrics.perTestMs must be an object');
  const missingPerTest = ['p50', 'p95', 'p99', 'max'].filter((key) => !isFiniteNumber(perTest[key]));
  if (missingPerTest.length > 0) {
    return invalid(`metrics.perTestMs missing finite number fields: ${missingPerTest.join(', ')}`);
  }

  const semantic = report.semanticGate;
  if (!semantic || typeof semantic !== 'object' || Array.isArray(semantic)) {
    return invalid('semanticGate must be an object');
  }
  if (!isNonEmptyString(semantic.demonstratedCapability)) {
    return invalid('semanticGate.demonstratedCapability must be a non-empty string');
  }
  if (typeof semantic.deterministicRuns !== 'boolean' || typeof semantic.passed !== 'boolean') {
    return invalid('semanticGate.deterministicRuns and passed must be booleans');
  }

  const cleanup = report.cleanup;
  if (!cleanup || typeof cleanup !== 'object' || Array.isArray(cleanup)) {
    return invalid('cleanup must be an object');
  }
  if (typeof cleanup.classloaderReleased !== 'boolean' || typeof cleanup.tcclRestored !== 'boolean') {
    return invalid('cleanup.classloaderReleased and tcclRestored must be booleans');
  }
  if (!isFiniteNumber(cleanup.leakedThreads)) {
    return invalid('cleanup.leakedThreads must be a finite number');
  }
  if (cleanup.inlineMocksCleared !== undefined && typeof cleanup.inlineMocksCleared !== 'boolean') {
    return invalid('cleanup.inlineMocksCleared must be boolean when present');
  }

  if (report.verdict === 'PASS') {
    const problems = [];
    if (!semantic.passed) problems.push('semanticGate.passed=false');
    if (!semantic.deterministicRuns) problems.push('semanticGate.deterministicRuns=false');
    if (!cleanup.classloaderReleased) problems.push('cleanup.classloaderReleased=false');
    if (!cleanup.tcclRestored) problems.push('cleanup.tcclRestored=false');
    if (cleanup.leakedThreads !== 0) problems.push(`cleanup.leakedThreads=${cleanup.leakedThreads}`);
    if (cleanup.cleanupFailureCount !== undefined && cleanup.cleanupFailureCount !== 0) {
      problems.push(`cleanup.cleanupFailureCount=${cleanup.cleanupFailureCount}`);
    }
    if (report.failedGroups !== undefined && !Array.isArray(report.failedGroups)) {
      problems.push('failedGroups is not an array');
    } else if (Array.isArray(report.failedGroups) && report.failedGroups.length > 0) {
      problems.push(`failedGroups=${report.failedGroups.join(',')}`);
    }
    if (metrics.oomKills !== 0) problems.push(`metrics.oomKills=${metrics.oomKills}`);
    if (metrics.timeoutFailures !== 0) problems.push(`metrics.timeoutFailures=${metrics.timeoutFailures}`);
    if (metrics.peakRssMb > 320) problems.push(`metrics.peakRssMb=${metrics.peakRssMb}>320`);
    if (metrics.coldStartMs > 2000) problems.push(`metrics.coldStartMs=${metrics.coldStartMs}>2000`);
    if (perTest.p95 > 1000) problems.push(`metrics.perTestMs.p95=${perTest.p95}>1000`);
    if (perTest.max > 2500) problems.push(`metrics.perTestMs.max=${perTest.max}>2500`);
    if (Math.abs(metrics.metaspaceDeltaMb) > 5) problems.push(`metrics.metaspaceDeltaMb=${metrics.metaspaceDeltaMb}`);
    if (Math.abs(metrics.classCountDelta) > 200) problems.push(`metrics.classCountDelta=${metrics.classCountDelta}`);
    if (metrics.peakThreads >= 100) problems.push(`metrics.peakThreads=${metrics.peakThreads}>=100`);
    if (Array.isArray(report.thresholdChecks)) {
      const failedChecks = report.thresholdChecks.filter((check) => check && check.ok === false);
      if (failedChecks.length > 0) {
        problems.push(`failed thresholdChecks=${failedChecks.map((c) => c.id).join(',')}`);
      }
    }
    if (problems.length > 0) {
      return invalid(`PASS report is inconsistent with Spec 76 thresholds: ${problems.join('; ')}`);
    }
  }
  return { ok: true, reason: 'valid' };
}

function extractReportReason(report) {
  const parts = [];
  if (report.verdict === 'FAIL') {
    if (Array.isArray(report.failedGroups) && report.failedGroups.length > 0) {
      parts.push(`failedGroups=${report.failedGroups.join(',')}`);
    }
    if (isNonEmptyString(report.abortReason)) {
      parts.push(`abortReason=${report.abortReason}`);
    }
    if (Array.isArray(report.thresholdChecks)) {
      const failedChecks = report.thresholdChecks
        .filter((check) => check && check.ok === false)
        .map((check) => (check.detail ? `${check.id} (${check.detail})` : check.id));
      if (failedChecks.length > 0) parts.push(`failedChecks=${failedChecks.join('; ')}`);
    }
    const failedGroups = (report.raw && Array.isArray(report.raw.failedThresholdChecks))
      ? report.raw.failedThresholdChecks
      : null;
    if (failedGroups && failedGroups.length > 0 && parts.length === 0) {
      parts.push(`failedChecks=${failedGroups.join(',')}`);
    }
  } else if (report.verdict === 'CONDITIONAL_FAIL') {
    parts.push('requires an approved follow-up ADR for the production flag diff; no approved ADR is recorded');
    if (isNonEmptyString(report.proposedConfigDiff)) {
      parts.push(`proposedDiff=${report.proposedConfigDiff}`);
    } else if (isNonEmptyString(report.recommendation)) {
      parts.push(`recommendation=${report.recommendation}`);
    }
  } else if (report.verdict === 'PASS') {
    parts.push(`commit=${report.commit} runId=${report.runId}`);
  }
  return parts.length > 0 ? oneLine(parts.join('; ')) : `verdict=${report.verdict}`;
}

function compareRunIds(a, b) {
  const left = Number(a);
  const right = Number(b);
  if (Number.isFinite(left) && Number.isFinite(right) && left !== right) return left - right;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

function loadBundleReport(spikesDir, bundle) {
  const spec = REQUIRED_BUNDLES[bundle];
  const pattern = new RegExp(`^${spec.prefix}_[0-9a-f]{7,40}\\.json$`);
  let names;
  try {
    names = fs.readdirSync(spikesDir).filter((name) => pattern.test(name)).sort();
  } catch (err) {
    if (err && err.code === 'ENOENT') names = [];
    else {
      return {
        bundle,
        verdict: 'malformed',
        reportPath: null,
        reason: oneLine(`spikes directory unreadable: ${err.message}`)
      };
    }
  }
  if (names.length === 0) {
    return {
      bundle,
      verdict: 'missing',
      reportPath: null,
      reason: `no committed ${bundle} report matching spikes/${spec.prefix}_<shortCommit>.json`
    };
  }

  const candidates = [];
  for (const name of names) {
    const reportPath = `spikes/${name}`;
    let raw;
    try {
      raw = fs.readFileSync(path.join(spikesDir, name), 'utf8');
    } catch (err) {
      return { bundle, verdict: 'malformed', reportPath, reason: oneLine(`${name}: unreadable (${err.message})`) };
    }
    let report;
    try {
      report = JSON.parse(raw);
    } catch (err) {
      return { bundle, verdict: 'malformed', reportPath, reason: oneLine(`${name}: invalid JSON (${err.message})`) };
    }
    const shape = validateReportShape(report, bundle);
    if (!shape.ok) {
      return { bundle, verdict: 'malformed', reportPath, reason: oneLine(`${name}: ${shape.reason}`) };
    }
    candidates.push({ name, reportPath, report });
  }
  candidates.sort((left, right) => (
    compareRunIds(right.report.runId, left.report.runId) ||
    (left.name < right.name ? -1 : left.name > right.name ? 1 : 0)
  ));
  const selected = candidates[0];
  return {
    bundle,
    verdict: selected.report.verdict,
    reportPath: selected.reportPath,
    reason: extractReportReason(selected.report),
    report: selected.report
  };
}

module.exports = {
  REQUIRED_BUNDLES,
  validateReportShape,
  extractReportReason,
  loadBundleReport,
  oneLine
};
