/**
 * Spec 79 4.1/6.1/6.3 / T43 (#335): Fail-Closed Spike Gate Verifier.
 *
 * Reads committed Spec 76 spike reports via spike_gate_report.js and the real
 * mutation catalog. Deterministic, offline, and independent of environment
 * variables or branch names. S2a and S4 are non-gating and never satisfy a gate.
 * New file limit: <= 350 lines.
 */
'use strict';

const path = require('path');
const reportParser = require('./spike_gate_report');

const DEFAULT_SPIKES_DIR = path.resolve(
  __dirname,
  '../../docs/roadmap/wave_20_testing_arena_research_intake/spikes'
);

const GATED_ITEMS = Object.freeze([
  Object.freeze({ item: '#12', id: 'kata_test_sealed_mocked_construction', bundle: 'S2b', kind: 'wave_b' }),
  Object.freeze({ item: '#23', id: 'kata_test_cron_rule_expression', bundle: 'S1', kind: 'wave_b' }),
  Object.freeze({ item: '#24', id: 'kata_test_segment_archiver_tempdir', bundle: 'S1', kind: 'wave_b' }),
  Object.freeze({ item: '#25', id: 'kata_test_freight_tariff_paramclass', bundle: 'S1', kind: 'wave_b' }),
  Object.freeze({ item: '#26', id: 'kata_test_compliance_dynamic_pipeline', bundle: 'S1', kind: 'wave_b' }),
  Object.freeze({ item: '#27', id: 'kata_test_clearing_ledger_generative', bundle: 'S1', kind: 'wave_b' }),
  Object.freeze({ item: '#28', id: 'kata_test_validation_groups_el_safety', bundle: 'S3', kind: 'wave_b' }),
  Object.freeze({ item: '#29', id: 'kata_test_jackson_polymorphic_money', bundle: 'S3', kind: 'wave_b' }),
  Object.freeze({ item: '#30', id: 'kata_test_schema_evolution_contract', bundle: 'S3', kind: 'wave_b' }),
  Object.freeze({ item: 'U1', id: 'kata_test_spring_webmvc_problem_detail', bundle: 'S3', kind: 'upgrade' }),
  Object.freeze({ item: 'U2', id: 'kata_test_jackson_financial_pan_masking', bundle: 'S3', kind: 'upgrade' })
]);

function isUpgradeDelivered(entry) {
  if (!entry || typeof entry !== 'object') return false;
  return entry.capabilityTier === 'real_classpath_spike' || entry.gradingContract === 'semantic_v2';
}

function normalizeRequestedItem(raw) {
  const text = String(raw).trim();
  if (/^#?\d+$/.test(text)) return `#${text.replace(/^#/, '')}`;
  return text.toUpperCase();
}

function evaluateSpikeGates(options) {
  const spikesDir = options.spikesDir || DEFAULT_SPIKES_DIR;
  const catalog = Array.isArray(options.catalog) ? options.catalog : [];
  const requested = new Set((options.requestedItems || []).map(normalizeRequestedItem));
  const reports = {};
  for (const bundle of Object.keys(reportParser.REQUIRED_BUNDLES)) {
    reports[bundle] = reportParser.loadBundleReport(spikesDir, bundle);
  }

  const byId = new Map();
  for (const entry of catalog) {
    if (entry && typeof entry.id === 'string') byId.set(entry.id, entry);
  }
  const knownItems = new Set(GATED_ITEMS.map((gated) => gated.item));

  const decisions = GATED_ITEMS.map((gated) => {
    const entry = byId.get(gated.id);
    const delivered = gated.kind === 'wave_b' ? Boolean(entry) : isUpgradeDelivered(entry);
    const requestedFlag = requested.has(gated.item);
    const status = reports[gated.bundle];
    const pass = status.verdict === 'PASS';
    const decision = pass ? 'ELIGIBLE' : (delivered || requestedFlag ? 'BLOCKED' : 'DEFERRED');
    let reason = pass
      ? `${gated.bundle} PASS (${status.reportPath})`
      : `${gated.bundle} ${status.verdict}: ${status.reason}`;
    if (decision === 'BLOCKED') {
      const target = gated.kind === 'wave_b' ? 'kata' : 'upgrade';
      reason = `requested/delivered ${gated.item} ${target} '${gated.id}' blocked: ${reason}`;
    }
    return {
      item: gated.item,
      id: gated.id,
      bundle: gated.bundle,
      kind: gated.kind,
      reportPath: status.reportPath,
      verdict: status.verdict,
      decision,
      reason: reportParser.oneLine(reason),
      delivered,
      requested: requestedFlag
    };
  });

  const gatedIds = new Set(GATED_ITEMS.map((gated) => gated.id));
  const unexpectedErrors = [];
  for (const entry of catalog) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.capabilityTier === 'real_classpath_spike' && !gatedIds.has(entry.id)) {
      unexpectedErrors.push(`unmapped real_classpath_spike manifest '${entry.id}' is not authorized by Spec 79`);
    }
  }
  for (const requestedItem of requested) {
    if (!knownItems.has(requestedItem)) {
      unexpectedErrors.push(`unknown requested gated item '${requestedItem}'`);
    }
  }

  const blockedCount = decisions.filter((decision) => decision.decision === 'BLOCKED').length;
  const exitCode = blockedCount > 0 || unexpectedErrors.length > 0 ? 1 : 0;
  return { decisions, reports, unexpectedErrors, blockedCount, exitCode, ok: exitCode === 0 };
}

function formatDecisionTable(result) {
  const header = ['item', 'bundle', 'report', 'verdict', 'decision', 'delivered', 'requested', 'reason'];
  const rows = result.decisions.map((decision) => [
    decision.item,
    decision.bundle,
    decision.reportPath || '-',
    decision.verdict,
    decision.decision,
    String(decision.delivered),
    String(decision.requested),
    decision.reason
  ].join('\t'));
  return ['SPIKE_GATE_DECISION_TABLE_V1', header.join('\t'), ...rows];
}

function parseCliArgs(argv) {
  const options = { requested: [], spikesDir: null };
  let index = 0;
  while (index < argv.length) {
    const arg = argv[index];
    if (arg === '--request' || arg === '--requested') {
      const value = argv[index + 1];
      if (!value) throw new Error(`${arg} requires a value`);
      options.requested.push(...value.split(',').map((part) => part.trim()).filter(Boolean));
      index += 2;
      continue;
    }
    if (arg.startsWith('--request=') || arg.startsWith('--requested=')) {
      const value = arg.slice(arg.indexOf('=') + 1);
      options.requested.push(...value.split(',').map((part) => part.trim()).filter(Boolean));
      index += 1;
      continue;
    }
    if (arg === '--spikes-dir') {
      const value = argv[index + 1];
      if (!value) throw new Error('--spikes-dir requires a value');
      options.spikesDir = path.resolve(value);
      index += 2;
      continue;
    }
    throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

function loadRealCatalog() {
  const loaderPath = path.resolve(__dirname, '../dist/services/db/ChallengeCatalogLoader.js');
  const { ChallengeCatalogLoader } = require(loaderPath);
  return ChallengeCatalogLoader.loadMutationChallenges();
}

function main(argv) {
  let args;
  try {
    args = parseCliArgs(argv);
  } catch (err) {
    console.error(`[SPIKE_GATE_ERROR] ${err.message}`);
    return 2;
  }
  const catalog = loadRealCatalog();
  const result = evaluateSpikeGates({
    spikesDir: args.spikesDir || DEFAULT_SPIKES_DIR,
    catalog,
    requestedItems: args.requested
  });
  process.stdout.write(`${formatDecisionTable(result).join('\n')}\n`);
  for (const error of result.unexpectedErrors) {
    console.error(`[SPIKE_GATE_BLOCKED] ${error}`);
  }
  for (const decision of result.decisions.filter((item) => item.decision === 'BLOCKED')) {
    console.error(`[SPIKE_GATE_BLOCKED] ${decision.item} (${decision.bundle}) ${decision.reason}`);
  }
  if (result.exitCode !== 0) {
    console.error(`[SPIKE_GATE_FAILED] blocked=${result.blockedCount} violations=${result.unexpectedErrors.length}`);
  }
  return result.exitCode;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  DEFAULT_SPIKES_DIR,
  REQUIRED_BUNDLES: reportParser.REQUIRED_BUNDLES,
  GATED_ITEMS,
  validateReportShape: reportParser.validateReportShape,
  loadBundleReport: reportParser.loadBundleReport,
  evaluateSpikeGates,
  formatDecisionTable,
  normalizeRequestedItem
};
