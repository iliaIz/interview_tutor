'use strict';

/**
 * Spec 81 T59: golden-gate seam handoff for the Migration Verifier.
 *
 * In CI, the golden-gate step (verify_mutation_golden_gate.js) already runs the
 * real-wire starter+golden suites and emits its summary to
 * MUTATION_GOLDEN_GATE_SUMMARY_PATH. Consuming that same-run summary avoids a
 * duplicate ~5 minute real-wire run inside the verifier and the intermittent
 * S1 classloader cleanup flake it exposes. The handoff is validated with the
 * canonical golden_gate_baseline.js validator (no duplicated baseline logic).
 * When the env/path is absent (local runs), the seam falls back to spawning the
 * full golden gate as before. Cognitive limit: <= 350 lines.
 */

const fs = require('fs');
const {
  loadEvaluationBaseline,
  validateGoldenGateSummaryAgainstBaseline
} = require('./golden_gate_baseline');

const GOLDEN_GATE_SUMMARY_ENV = 'MUTATION_GOLDEN_GATE_SUMMARY_PATH';
const MAX_DETAIL_CHARS = 1500;

function validateGoldenSummaryHandoff(summary, baseline, env = process.env) {
  if (!summary || typeof summary !== 'object' || Array.isArray(summary)) {
    return { ok: false, failures: ['Golden-gate summary is not an object'] };
  }
  const failures = [];
  if (summary.catalogKatas !== baseline.katas.length) {
    failures.push(`summary catalogKatas=${summary.catalogKatas} expected ${baseline.katas.length}`);
  }
  const sha = env.GITHUB_SHA;
  if (sha && summary.measuredCommit && summary.measuredCommit !== sha) {
    failures.push(`summary measuredCommit=${summary.measuredCommit} does not match GITHUB_SHA=${sha}`);
  }
  const runId = env.GITHUB_RUN_ID;
  if (runId && summary.runId && String(summary.runId) !== String(runId)) {
    failures.push(`summary runId=${summary.runId} does not match GITHUB_RUN_ID=${runId}`);
  }
  const baselineValidation = validateGoldenGateSummaryAgainstBaseline(summary, baseline);
  if (!baselineValidation.ok) failures.push(...baselineValidation.failures);
  return { ok: failures.length === 0, failures };
}

/**
 * Attempts to consume the same-run golden-gate summary.
 * `consumed: false` means no handoff exists and the caller should spawn the seam.
 */
function consumeGoldenGateSummary({ env = process.env, baselinePath } = {}) {
  const summaryPath = env[GOLDEN_GATE_SUMMARY_ENV];
  if (!summaryPath) {
    return { consumed: false, reason: `${GOLDEN_GATE_SUMMARY_ENV} is not set` };
  }
  if (!fs.existsSync(summaryPath)) {
    return { consumed: false, reason: `golden-gate summary file does not exist: ${summaryPath}` };
  }
  let summary;
  try {
    summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
  } catch (err) {
    return { consumed: true, ok: false, failures: [`golden-gate summary is not valid JSON: ${err.message}`] };
  }
  let baseline;
  try {
    baseline = loadEvaluationBaseline(baselinePath);
  } catch (err) {
    return { consumed: true, ok: false, failures: [`evaluation baseline unavailable: ${err.message}`] };
  }
  const verdict = validateGoldenSummaryHandoff(summary, baseline, env);
  return { consumed: true, ok: verdict.ok, failures: verdict.failures, summary };
}

function runGoldenGateSeam(seamSpec, spawnFallback, options = {}) {
  const handoff = consumeGoldenGateSummary(options);
  if (!handoff.consumed) return spawnFallback();
  if (handoff.ok) return { seam: seamSpec.seam, status: 'PASS', detail: '' };
  return {
    seam: seamSpec.seam,
    status: 'FAIL',
    detail: `golden-gate summary handoff rejected: ${handoff.failures.join('; ')}`.slice(0, MAX_DETAIL_CHARS)
  };
}

module.exports = {
  GOLDEN_GATE_SUMMARY_ENV,
  validateGoldenSummaryHandoff,
  consumeGoldenGateSummary,
  runGoldenGateSeam
};
