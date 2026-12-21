/**
 * Spec 74 4.6 / 6.4: pure rule evaluation for offline authoring gates.
 * Consumes real JvmMutationEngine responses and returns structured failures.
 * No I/O, no engine calls, no hidden state: deterministic and side-effect free.
 * Cognitive limit: <= 350 lines.
 */

const { failure, isPlainObject } = require('./authoring_gate_schema');

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?$/;
const CALIBRATION_MIN_COVERAGE = 90;
const CALIBRATION_MAX_KILLS = 2;

function isIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  return !Number.isNaN(Date.parse(value));
}

function sortedSet(values) {
  return [...values].sort();
}

function isTestSourcePath(filePath) {
  const normalized = String(filePath || '').replace(/\\/g, '/');
  return /(^|\/)src\/test\//.test(normalized) || /(^|\/)[^/]+Tests?\.java$/.test(normalized);
}

/** Rule 3: review metadata + acknowledgement completeness for arid nodes. */
function evaluateAridNodeReview(review) {
  const failures = [];
  if (!isPlainObject(review)) {
    return [failure('ARID_REVIEW_MISSING', 'aridNodeReview block is missing')];
  }
  if (typeof review.reviewer !== 'string' || !review.reviewer.trim()) {
    failures.push(failure('ARID_REVIEW_MISSING', 'aridNodeReview.reviewer is required'));
  }
  if (!isIsoDate(review.reviewedAt)) {
    failures.push(failure(
      'ARID_REVIEW_MISSING',
      `aridNodeReview.reviewedAt is not an ISO date: ${JSON.stringify(review.reviewedAt)}`
    ));
  }
  const nodes = Array.isArray(review.acknowledgedNodes) ? review.acknowledgedNodes : [];
  if (!Array.isArray(review.acknowledgedNodes)) {
    failures.push(failure('ARID_REVIEW_MISSING', 'aridNodeReview.acknowledgedNodes must be an array'));
  }
  nodes.forEach((node, idx) => {
    const file = node && typeof node.file === 'string' ? node.file.trim() : '';
    const line = node && Number.isInteger(node.line) && node.line > 0 ? node.line : 0;
    const reason = node && typeof node.reason === 'string' ? node.reason.trim() : '';
    if (!file || !line || !reason) {
      failures.push(failure(
        'ARID_NODE_UNACKNOWLEDGED',
        `acknowledgedNodes[${idx}] (${file || '?'}:${line || '?'}) is missing file, line, or reason`
      ));
    }
  });
  return failures;
}

/** Rule 1: witness must pass baseline and fail each target mutant only via explicit AssertionError. */
function evaluateWitnessProof({ response, targetMutantIds, manifestMutants }) {
  const failures = [];
  const known = new Map((manifestMutants || []).map((m) => [m.id, m]));
  const targets = [];
  for (const id of targetMutantIds || []) {
    if (!known.has(id)) {
      failures.push(failure('WITNESS_UNKNOWN_MUTANT', `target mutant '${id}' is not declared by the manifest`));
    } else {
      targets.push(id);
    }
  }
  if (!response) {
    failures.push(failure('WITNESS_EXECUTION_FAILED', 'mutation engine returned no response'));
    return failures;
  }
  if (!response.baselinePassed) {
    failures.push(failure('WITNESS_BASELINE_FAILED', response.error || 'witness baseline did not pass'));
  }
  const stillborn = typeof response.stillbornCount === 'number'
    ? response.stillbornCount
    : (response.mutantResults || []).filter((m) => m.status === 'STILLBORN').length;
  if (stillborn > 0) {
    failures.push(failure('WITNESS_STILLBORN', `stillbornCount=${stillborn}`));
  }
  const byId = new Map((response.mutantResults || []).map((r) => [r.mutantId || r.id, r]));
  for (const id of targets) {
    const result = byId.get(id);
    if (!result) {
      failures.push(failure('WITNESS_MUTANT_NOT_KILLED', `no mutant result for '${id}'`));
      continue;
    }
    if (result.timedOut) failures.push(failure('WITNESS_TIMEOUT', `mutant '${id}' timed out`));
    if (result.aborted) failures.push(failure('WITNESS_ABORTED', `mutant '${id}' aborted`));
    if (result.status === 'STILLBORN') {
      failures.push(failure(
        'WITNESS_STILLBORN',
        `mutant '${id}' is stillborn (${result.stillbornReason || 'unknown'})`
      ));
      continue;
    }
    if (result.status !== 'KILLED') {
      failures.push(failure('WITNESS_MUTANT_NOT_KILLED', `mutant '${id}' status=${result.status}`));
      continue;
    }
    if (result.killAttribution !== 'EXPLICIT') {
      failures.push(failure(
        'WITNESS_NON_ASSERTION_FAILURE',
        `mutant '${id}' killed via ${result.killAttribution || 'UNKNOWN'} (${result.failureReason || 'no failure reason'}), expected explicit AssertionError`
      ));
    }
  }
  return failures;
}

/**
 * Rule 2: kill-matrix K(m), duplicate/dominance detection, golden explicit outcomes,
 * zero stillborn/timeouts/aborts. Only EXPLICIT assertion kills count toward K(m).
 */
function evaluateSubsumption({ suiteResponses, suites, manifestMutants }) {
  const failures = [];
  const mutantIds = (manifestMutants || []).map((m) => m.id);
  const killSets = new Map(mutantIds.map((id) => [id, new Set()]));

  for (const suite of suites || []) {
    const label = `${suite.kind}:${suite.id}`;
    const response = suiteResponses.get(suite.id);
    if (!response) {
      failures.push(failure('SUITE_EXECUTION_FAILED', `suite '${label}' returned no response`));
      continue;
    }
    if (!response.baselinePassed) {
      failures.push(failure('SUITE_BASELINE_FAILED', `suite '${label}': ${response.error || 'baseline did not pass'}`));
    }
    const results = new Map((response.mutantResults || []).map((r) => [r.mutantId || r.id, r]));
    for (const mid of mutantIds) {
      const result = results.get(mid);
      if (!result) {
        if (suite.kind === 'golden') {
          failures.push(failure(
            'GOLDEN_MUTANT_MISSING',
            `golden suite '${label}' has no result for mutant '${mid}'`
          ));
        }
        continue;
      }
      if (result.status === 'STILLBORN') {
        failures.push(failure(
          'STILLBORN_MUTANT',
          `suite '${label}' mutant '${mid}' stillborn (${result.stillbornReason || 'unknown'})`
        ));
        continue;
      }
      if (result.timedOut) failures.push(failure('SUITE_TIMEOUT', `suite '${label}' mutant '${mid}' timed out`));
      if (result.aborted) failures.push(failure('SUITE_ABORTED', `suite '${label}' mutant '${mid}' aborted`));
      if (suite.kind === 'golden' && result.status === 'KILLED' && result.killAttribution !== 'EXPLICIT') {
        failures.push(failure(
          'GOLDEN_CRASH_KILL',
          `golden suite killed mutant '${mid}' via ${result.killAttribution || 'UNKNOWN'}, expected explicit AssertionError`
        ));
      }
      if (result.status === 'KILLED' && result.killAttribution === 'EXPLICIT') {
        killSets.get(mid).add(suite.id);
      }
    }
  }

  for (let i = 0; i < mutantIds.length; i += 1) {
    for (let j = i + 1; j < mutantIds.length; j += 1) {
      const a = mutantIds[i];
      const b = mutantIds[j];
      const ka = killSets.get(a);
      const kb = killSets.get(b);
      const fa = sortedSet(ka);
      const fb = sortedSet(kb);
      if (fa.length === fb.length && fa.every((value, idx) => value === fb[idx])) {
        failures.push(failure(
          'KILL_MATRIX_DUPLICATE',
          `mutants '${a}' and '${b}' share identical K(m)={${fa.join(',')}}`
        ));
        continue;
      }
      const aSubsetB = fa.every((value) => kb.has(value));
      const bSubsetA = fb.every((value) => ka.has(value));
      if (aSubsetB || bSubsetA) {
        failures.push(failure(
          'KILL_MATRIX_DOMINATED',
          `mutants '${a}' K={${fa.join(',')}} and '${b}' K={${fb.join(',')}} are in strict dominance`
        ));
      }
    }
  }
  return failures;
}

/** Rule 4a: calibration presence, coverage threshold, and evidence metadata. */
function evaluateCalibrationMetadata({ calibration, manifest }) {
  const failures = [];
  if (!calibration) {
    if (manifest && manifest.starterTestMode === 'review_repair') {
      failures.push(failure(
        'CALIBRATION_MISSING_REVIEW_REPAIR',
        `kata '${manifest.id}' is starterTestMode=review_repair and requires aiBaselineCalibration`
      ));
    }
    return failures;
  }
  const coverage = calibration.branchCoveragePercent;
  if (typeof coverage !== 'number' || !Number.isFinite(coverage) || coverage < CALIBRATION_MIN_COVERAGE) {
    failures.push(failure(
      'CALIBRATION_COVERAGE_TOO_LOW',
      `branchCoveragePercent=${coverage} must be >= ${CALIBRATION_MIN_COVERAGE}`
    ));
  }
  if (typeof calibration.evidence !== 'string' || !calibration.evidence.trim()) {
    failures.push(failure('CALIBRATION_EVIDENCE_MISSING', 'aiBaselineCalibration.evidence is required'));
  }
  return failures;
}

function scannerErrorDetail(scan) {
  return (scan.violations || [])
    .filter((v) => v.severity === 'ERROR')
    .map((v) => `${v.rule}@${v.file}:${v.lineNumber}`)
    .join('; ') || 'scanner rejected suite';
}

/** Rule 4b: calibration suite baseline, kill cap (<= 2 explicit kills), zero ERROR findings. */
function evaluateCalibrationRun({ calibration, response, scan, representsReviewStarter }) {
  const failures = [];
  if (!calibration) return failures;
  if (!scan || !scan.isValid) {
    if (!representsReviewStarter) {
      failures.push(failure('CALIBRATION_SCANNER_ERROR', scannerErrorDetail(scan || { violations: [] })));
    }
  }
  if (!response) {
    failures.push(failure('CALIBRATION_EXECUTION_FAILED', 'mutation engine returned no response'));
    return failures;
  }
  if (!response.baselinePassed) {
    failures.push(failure('CALIBRATION_BASELINE_FAILED', response.error || 'calibration baseline did not pass'));
  }
  const results = response.mutantResults || [];
  const stillborn = results
    .filter((r) => r.status === 'STILLBORN')
    .map((r) => r.mutantId || r.id);
  if (stillborn.length > 0) {
    failures.push(failure('CALIBRATION_STILLBORN', `calibration suite produced stillborn mutants: ${stillborn.join(', ')}`));
  }
  const explicitKills = results
    .filter((r) => r.status === 'KILLED' && r.killAttribution === 'EXPLICIT')
    .map((r) => r.mutantId || r.id);
  if (explicitKills.length > CALIBRATION_MAX_KILLS) {
    failures.push(failure(
      'CALIBRATION_TOO_MANY_KILLS',
      `zero-shot baseline kills ${explicitKills.length} mutants (${explicitKills.join(', ')}); max allowed is ${CALIBRATION_MAX_KILLS}`
    ));
  }
  return failures;
}

module.exports = {
  CALIBRATION_MIN_COVERAGE,
  CALIBRATION_MAX_KILLS,
  evaluateAridNodeReview,
  evaluateWitnessProof,
  evaluateSubsumption,
  evaluateCalibrationMetadata,
  evaluateCalibrationRun,
  isTestSourcePath
};
