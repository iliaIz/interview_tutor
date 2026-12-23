/**
 * Spec 74 4.2 golden-gate pass rules shared by verify_mutation_golden_gate.js and tests.
 *
 * `review_repair` manifests exempt ONLY the starter-only `TestQualityScanner.isValid`
 * failure, while still reporting the scanner ERROR findings as expected starter defects.
 * Every other pass invariant (baseline pass, zero stillborn, golden scanner validity,
 * golden score === 100, starter score < required) is unchanged.
 *
 * Cognitive limit: <= 350 lines.
 */

const GOLDEN_SCORE = 100;

function scannerErrorFindings(scan) {
  return (scan.violations || []).filter((v) => v.severity === 'ERROR');
}

function scannerFailureDetail(scan) {
  return scannerErrorFindings(scan)
    .map((v) => `${v.rule}@${v.file}:${v.lineNumber} (${v.snippet})`)
    .join('; ');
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

function isReviewStarter(pass, kata) {
  return pass === 'starter' && kata && kata.starterTestMode === 'review_repair';
}

function evaluatePass({ kata, pass, scan, response, latencyMs }) {
  const required = kata.requiredMutationScore;
  const failures = [];
  const expectedStarterDefects = [];
  const reviewStarter = isReviewStarter(pass, kata);

  if (!scan.isValid) {
    const detail = scannerFailureDetail(scan) || 'unknown ERROR';
    if (reviewStarter) {
      expectedStarterDefects.push(detail);
    } else {
      failures.push(`[${pass}] scanner rejected suite: ${detail}`);
    }
  }
  if (!response.baselinePassed) {
    failures.push(`[${pass}] baseline failed: ${response.error || 'baseline test suite does not pass'}`);
  }
  const stillborn = stillbornCountOf(response);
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
    pass,
    latencyMs,
    failures,
    expectedStarterDefects,
    score: response.mutationScore,
    killed: response.killedCount,
    totalMutants: response.totalMutants,
    stillborn,
    baselinePassed: response.baselinePassed,
    scannerVerdict: scan.isValid ? 'VALID' : 'INVALID',
    evidence: `score=${response.mutationScore}% killed=${response.killedCount}/${response.totalMutants} stillborn=${stillborn}`
  };
}

module.exports = {
  GOLDEN_SCORE,
  scannerFailureDetail,
  stillbornCountOf,
  stillbornIdsOf,
  survivedIdsOf,
  isReviewStarter,
  evaluatePass
};
