/**
 * practiceSemanticTelemetryContract.test.ts
 * Spec 78 T27 (#319) Contract Test:
 * - Real-wire backend probe: real ChallengeEvaluationSession.runGates + SQLite repository
 *   for semantic_v2 pass, semantic_v2 hard-gate fail (passedThreshold=false despite score 100)
 *   and legacy minimal payload scenarios.
 * - Frontend telemetry forwarding preserves every optional field verbatim.
 * - Server passedThreshold/requiredScore are authoritative in verdict resolution and views.
 * - Legacy payloads keep the minimal radar; probes render observe-only without score changes.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { INITIAL_GATES, buildEvaluationReport, forwardMutationTelemetry, type EvaluationGateStatus, type EvaluationGateType, type GateState } from '../src/components/practice/evaluationReportBuilder';
import { MutationSemanticDiagnostics } from '../src/components/practice/MutationSemanticDiagnostics';
import { buildMutationSemanticView, resolveMutationVerdict } from '../src/components/practice/mutationRadarView';
import { TESTING_ARCHETYPE_PRESENTATION, TESTING_CAPABILITY_TIER_PRESENTATION, getTestingArchetypeLabel, getTestingCapabilityTierBadge, getTestingCapabilityTierLabel } from '../src/components/practice/PracticeCatalogConstants';
import type { MutationExecutionResponse } from '../src/types/practice';

interface ProbeEvent { gate: string; status: string; payload?: any; }
interface ProbeScenario {
  persisted: { status: string | null; score: number | null; evaluation: any; };
  events: ProbeEvent[];
  terminalVerdict: { status: string } | null;
  mutationResponse: MutationExecutionResponse;
}
interface ProbePayload { semanticPass: ProbeScenario; semanticHardFail: ProbeScenario; legacy: ProbeScenario; }

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(FRONTEND_DIR, '..');
const BACKEND_DIR = path.join(REPO_ROOT, 'backend');
const PROBE_PATH = path.join(BACKEND_DIR, 'tests/evaluation_payload_probe.js');
const CONSTANTS_PATH = path.join(FRONTEND_DIR, 'src/components/practice/PracticeCatalogConstants.ts');

function runProbe(): ProbePayload {
  const stdout = execFileSync(process.execPath, [PROBE_PATH], {
    cwd: BACKEND_DIR, encoding: 'utf-8', env: { ...process.env, DB_PATH: ':memory:' }, maxBuffer: 64 * 1024 * 1024
  });
  const line = stdout.split(/\r?\n/).find((l) => l.startsWith('__EVAL_PROBE__'));
  assert.ok(line, 'Probe must emit __EVAL_PROBE__ payload');
  return JSON.parse(line.slice('__EVAL_PROBE__'.length)) as ProbePayload;
}

function eventOf(scenario: ProbeScenario, gate: string, status: string): ProbeEvent {
  const ev = scenario.events.find((e) => e.gate === gate && e.status === status);
  assert.ok(ev, `Probe scenario must emit ${gate} ${status}`);
  return ev;
}

function gateStatesFromEvents(events: ProbeEvent[]): Record<EvaluationGateType, GateState> {
  const gates = { ...INITIAL_GATES } as Record<EvaluationGateType, GateState>;
  for (const event of events) {
    const gate = event.gate as EvaluationGateType;
    if (gate in gates && event.status !== 'RUNNING') {
      gates[gate] = {
        gate,
        status: event.status as EvaluationGateStatus,
        progressPercent: event.status === 'PASSED' ? 100 : 0,
        payload: event.payload
      };
    }
  }
  return gates;
}

function assertFields(actual: Record<string, any>, expected: Record<string, unknown>, label: string): void {
  for (const [key, value] of Object.entries(expected)) assert.deepEqual(actual[key], value, `${label}.${key}`);
}

function diagMap(view: { diagnostics: Array<{ id: string; value: string }> }): Record<string, string> {
  return Object.fromEntries(view.diagnostics.map((d) => [d.id, d.value]));
}

function toMutationReport(scenario: ProbeScenario): MutationExecutionResponse {
  const evaluation = scenario.persisted.evaluation;
  return {
    ...scenario.mutationResponse,
    ...(evaluation.assertionProbe ? { assertionProbe: evaluation.assertionProbe } : {}),
    ...(evaluation.refactorResilienceProbe ? { refactorResilienceProbe: evaluation.refactorResilienceProbe } : {})
  };
}

const probe = runProbe();
const { semanticPass, semanticHardFail, legacy } = probe;

// 1. Real persisted payloads: schemaVersion 2, semantic values, legacy minimal omission
const passEvaluation = semanticPass.persisted.evaluation;
const passMs = passEvaluation.mutationScore;
assert.equal(semanticPass.persisted.status, 'PASSED');
assert.equal(passEvaluation.schemaVersion, 2);
assert.equal(semanticPass.terminalVerdict?.status, 'PASSED');
assertFields(passMs, {
  killedMutants: 5, totalMutants: 5, percentage: 80, gradingContract: 'semantic_v2',
  rawKillPercentage: 90, explicitKills: 4, crashKills: 1, timedOutCount: 0, abortedCount: 0,
  oracleDiversity: 0.75, warningPenalty: 15, passedThreshold: true, requiredScore: 80, stillbornCount: 0
}, 'passMs');
assert.equal(Object.keys(passMs.killMatrix).length, 5);
assert.equal(passMs.qualityFindings.length, 1);
assert.equal(passMs.qualityFindings[0].rule, 'OVERBROAD_EXCEPTION_ORACLE');
assert.equal(passMs.qualityFindings[0].severity, 'WARNING');
assert.equal(passMs.assertionProbe.status, 'OK');
assert.equal(passMs.assertionProbe.unexecutedSites.length, 1);
assert.equal(passMs.refactorResilienceProbe.fixtureId, 'fixture_probe_semantic_refactor');
assert.equal(passMs.refactorResilienceProbe.status, 'PASSED');
assert.equal(passMs.refactorResilienceProbe.mode, 'observe_only');

const hardEvaluation = semanticHardFail.persisted.evaluation;
const hardMs = hardEvaluation.mutationScore;
assert.equal(semanticHardFail.persisted.status, 'FAILED');
assert.equal(hardEvaluation.schemaVersion, 2);
assertFields(hardMs, {
  percentage: 100, passedThreshold: false, requiredScore: 80, abortedCount: 1,
  explicitKills: 5, crashKills: 0, oracleDiversity: 0.5
}, 'hardMs');
assert.equal(hardMs.qualityFindings.length, 2);
assert.deepEqual(
  hardMs.qualityFindings.map((f: { severity: string }) => f.severity).sort(),
  ['ERROR', 'WARNING']
);
assert.equal(hardMs.assertionProbe.status, 'FAILED');
assert.equal(hardMs.assertionProbe.code, 'ASSERTION_SITES_UNEXECUTED');

const legacyEvaluation = legacy.persisted.evaluation;
const legacyMs = legacyEvaluation.mutationScore;
assert.equal(legacy.persisted.status, 'PASSED');
assert.equal(legacyEvaluation.schemaVersion, 2);
assert.deepEqual(
  Object.keys(legacyMs).sort(),
  ['killedMutants', 'passedThreshold', 'percentage', 'requiredScore', 'totalMutants']
);
for (const key of ['gradingContract', 'rawKillPercentage', 'explicitKills', 'crashKills', 'timedOutCount', 'abortedCount', 'oracleDiversity', 'warningPenalty', 'killMatrix', 'stillbornCount', 'qualityFindings', 'assertionProbe', 'refactorResilienceProbe']) {
  assert.equal((legacyMs as Record<string, unknown>)[key], undefined, `Legacy payload omits ${key}`);
}
assert.equal(legacyEvaluation.assertionProbe, undefined);
assert.equal(legacyEvaluation.refactorResilienceProbe, undefined);

// 2. Forwarding/report building preserves real SSE payload fields verbatim
const passPayload = eventOf(semanticPass, 'PERSISTENCE', 'PASSED').payload;
const passGates = gateStatesFromEvents(semanticPass.events);
const forwardedPass = forwardMutationTelemetry(passPayload, passGates);
assert.deepEqual(forwardedPass.mutationScore, passMs);
assert.deepEqual(forwardedPass.assertionProbe, passMs.assertionProbe);
assert.deepEqual(forwardedPass.refactorResilienceProbe, passMs.refactorResilienceProbe);
const passReport = buildEvaluationReport(passPayload, passGates);
assert.equal(passReport.mutationGatePassed, true);
assert.deepEqual(passReport.mutationScore, passMs);
assert.deepEqual(passReport.assertionProbe, passMs.assertionProbe);
assert.deepEqual(passReport.refactorResilienceProbe, passMs.refactorResilienceProbe);

const hardGate3 = eventOf(semanticHardFail, 'MUTATION_TESTS', 'FAILED').payload;
const hardGates = gateStatesFromEvents(semanticHardFail.events);
const forwardedHard = forwardMutationTelemetry(hardGate3, hardGates);
assert.deepEqual(forwardedHard.mutationScore, hardMs);
assert.equal(forwardedHard.mutationScore?.passedThreshold, false);
assert.equal(forwardedHard.mutationScore?.qualityFindings?.length, 2);
assert.deepEqual(forwardedHard.assertionProbe, hardMs.assertionProbe);
const hardReport = buildEvaluationReport(hardGate3, hardGates);
assert.equal(hardReport.mutationGatePassed, false, 'Gate 3 FAILED report never overrides server hard gate');
assert.equal(hardReport.mutationScore?.percentage, 100);
assert.equal(hardReport.mutationScore?.passedThreshold, false);
assert.equal(hardReport.mutationScore?.qualityFindings?.length, 2);
assert.deepEqual(hardReport.assertionProbe, hardMs.assertionProbe);

const legacyPayload = eventOf(legacy, 'PERSISTENCE', 'PASSED').payload;
const legacyGates = gateStatesFromEvents(legacy.events);
const forwardedLegacy = forwardMutationTelemetry(legacyPayload, legacyGates);
assert.deepEqual(forwardedLegacy.mutationScore, legacyMs);
assert.equal(forwardedLegacy.assertionProbe, undefined);
assert.equal(forwardedLegacy.refactorResilienceProbe, undefined);
const legacyReport = buildEvaluationReport(legacyPayload, legacyGates);
assert.deepEqual(legacyReport.mutationScore, legacyMs);
assert.equal(legacyReport.mutationGatePassed, true);
assert.equal(legacyReport.assertionProbe, undefined);
assert.equal(legacyReport.refactorResilienceProbe, undefined);

// 3. Server-authoritative verdicts and semantic views from real runner responses
const passWidgetReport = toMutationReport(semanticPass);
const passVerdict = resolveMutationVerdict(passWidgetReport, 999);
assert.equal(passVerdict.isPassed, true);
assert.equal(passVerdict.requiredScore, 80, 'Server requiredScore wins over client override');
assert.equal(passVerdict.authoritativeSource, 'server');

const hardWidgetReport = toMutationReport(semanticHardFail);
const hardVerdict = resolveMutationVerdict(hardWidgetReport, 10);
assert.equal(hardVerdict.isPassed, false, 'Server passedThreshold=false wins over score 100/client formula');
assert.equal(hardVerdict.requiredScore, 80);
assert.equal(hardVerdict.authoritativeSource, 'server');
assert.equal(hardWidgetReport.mutationScore, 100, 'Displayed Gate 3 score remains the server value');

const legacyWidgetReport = toMutationReport(legacy);
const legacyVerdict = resolveMutationVerdict(legacyWidgetReport);
assert.equal(legacyVerdict.isPassed, true);
assert.equal(legacyVerdict.requiredScore, 75);
assert.equal(legacyVerdict.authoritativeSource, 'server');

const passView = buildMutationSemanticView(passWidgetReport);
assert.equal(passView.hasSemanticTelemetry, true);
assert.equal(passView.isLegacyMinimal, false);
assert.deepEqual(
  passView.contractBadge && { id: passView.contractBadge.id, label: passView.contractBadge.label },
  { id: 'semantic_v2', label: 'semantic_v2' }
);
assert.deepEqual(passView.explicitCrashSplit, { explicitKills: 4, crashKills: 1 });
assert.deepEqual(diagMap(passView), {
  oracleDiversity: '0.75', warningPenalty: '15', stillbornCount: '0',
  timedOutCount: '0', abortedCount: '0', rawKillPercentage: '90'
});
assert.ok(passView.qualityFindingSummary);
assert.equal(passView.qualityFindingSummary.total, 1);
assert.equal(passView.qualityFindingSummary.errors, 0);
assert.equal(passView.qualityFindingSummary.warnings, 1);
assert.equal(passView.qualityFindingSummary.items[0].rule, 'OVERBROAD_EXCEPTION_ORACLE');
assert.equal(passView.probes.length, 2);
assert.equal(passView.probes.every((p) => p.observeOnly === true), true);
const passAssertionProbe = passView.probes.find((p) => p.id === 'assertion_probe');
assert.ok(passAssertionProbe);
assert.match(passAssertionProbe.value, /^OK/);
assert.match(passAssertionProbe.value, /1 sites unexecuted/);
const passRefactorProbe = passView.probes.find((p) => p.id === 'refactor_resilience_probe');
assert.ok(passRefactorProbe);
assert.match(passRefactorProbe.label, /fixture_probe_semantic_refactor/);
assert.match(passRefactorProbe.value, /^PASSED/);
assert.match(passRefactorProbe.value, /baseline passed/);

const hardView = buildMutationSemanticView(hardWidgetReport);
assert.equal(hardView.contractBadge?.id, 'semantic_v2');
assert.deepEqual(hardView.explicitCrashSplit, { explicitKills: 5, crashKills: 0 });
assert.deepEqual(diagMap(hardView), {
  oracleDiversity: '0.5', warningPenalty: '15', stillbornCount: '0',
  timedOutCount: '0', abortedCount: '1', rawKillPercentage: '100'
});
assert.ok(hardView.qualityFindingSummary);
assert.equal(hardView.qualityFindingSummary.total, 2);
assert.equal(hardView.qualityFindingSummary.errors, 1);
assert.equal(hardView.qualityFindingSummary.warnings, 1);
assert.deepEqual(
  hardView.qualityFindingSummary.items.map((i) => i.rule).sort(),
  ['SENSITIVE_EQUALITY', 'TAUTOLOGICAL_SELF_ASSERTION']
);
assert.equal(hardView.probes.length, 1);
assert.match(hardView.probes[0].value, /^FAILED \(ASSERTION_SITES_UNEXECUTED\)/);
assert.match(hardView.probes[0].value, /1 sites unexecuted/);

const legacyView = buildMutationSemanticView(legacyWidgetReport);
assert.equal(legacyView.hasSemanticTelemetry, false);
assert.equal(legacyView.isLegacyMinimal, true);
assert.equal(legacyView.contractBadge, null);
assert.equal(legacyView.explicitCrashSplit, null);
assert.deepEqual(legacyView.diagnostics, []);
assert.equal(legacyView.qualityFindingSummary, null);
assert.deepEqual(legacyView.probes, []);

// 4. SSR render: semantic diagnostics show verbatim values, probes observe-only, legacy renders empty
const passHtml = renderToStaticMarkup(createElement(MutationSemanticDiagnostics, { report: passWidgetReport }));
assert.match(passHtml, /data-testid="mutation-semantic-diagnostics"/);
assert.match(passHtml, /data-testid="mutation-contract-badge"[^>]*>semantic_v2</);
assert.match(passHtml, /data-testid="mutation-explicit-kills"/);
assert.match(passHtml, /data-testid="mutation-crash-kills"/);
assert.match(passHtml, /Oracle Diversity/);
assert.match(passHtml, /Warning Penalty/);
assert.match(passHtml, /0\.75/);
assert.match(passHtml, /OVERBROAD_EXCEPTION_ORACLE/);
assert.match(passHtml, /Assertion Probe/);
assert.match(passHtml, /Refactor-Resilience Probe/);
assert.match(passHtml, /observe-only/i);

const hardHtml = renderToStaticMarkup(createElement(MutationSemanticDiagnostics, { report: hardWidgetReport }));
assert.match(hardHtml, /TAUTOLOGICAL_SELF_ASSERTION/);
assert.match(hardHtml, /SENSITIVE_EQUALITY/);
assert.match(hardHtml, /ASSERTION_SITES_UNEXECUTED/);
assert.match(hardHtml, /observe-only/i);

const legacyHtml = renderToStaticMarkup(createElement(MutationSemanticDiagnostics, { report: legacyWidgetReport }));
assert.equal(legacyHtml, '', 'Legacy-minimal payload renders no semantic diagnostics');

// 5. Presentation-only Wave A archetype/capability constants (no counts or membership literals)
const waveAArchetypes = [
  'concurrency_vthreads',
  'time_identity_determinism',
  'interaction_mockito',
  'sociable_fakes_fixtures',
  'test_adequacy_review'
];
for (const id of waveAArchetypes) {
  const entry = TESTING_ARCHETYPE_PRESENTATION.find((p) => p.id === id);
  assert.ok(entry, `Wave A archetype ${id} has presentation`);
  assert.ok(entry.label.length > 0 && entry.badge.length > 0 && Boolean(entry.icon));
  assert.equal(getTestingArchetypeLabel(id), entry.label);
}
assert.equal(getTestingArchetypeLabel('unknown_archetype'), 'unknown_archetype');

// Wave B S1 archetype presentation (real_classpath_spike manifests)
const waveBS1Archetype = TESTING_ARCHETYPE_PRESENTATION.find((p) => p.id === 'junit_platform_suites');
assert.ok(waveBS1Archetype, 'Wave B S1 archetype junit_platform_suites has presentation');
assert.ok(waveBS1Archetype.label.length > 0 && waveBS1Archetype.badge.length > 0 && Boolean(waveBS1Archetype.icon));
assert.equal(getTestingArchetypeLabel('junit_platform_suites'), waveBS1Archetype.label);

// Wave B S3 archetype presentation (real_classpath_spike manifests)
const waveBS3Archetype = TESTING_ARCHETYPE_PRESENTATION.find((p) => p.id === 'boundary_slices');
assert.ok(waveBS3Archetype, 'Wave B S3 archetype boundary_slices has presentation');
assert.ok(waveBS3Archetype.label.length > 0 && waveBS3Archetype.badge.length > 0 && Boolean(waveBS3Archetype.icon));
assert.equal(getTestingArchetypeLabel('boundary_slices'), waveBS3Archetype.label);

const capabilityTiers = ['in_sandbox_now', 'generic_stub_enhancement', 'real_classpath_spike'];
assert.deepEqual(
  TESTING_CAPABILITY_TIER_PRESENTATION.map((t) => t.id).sort(),
  [...capabilityTiers].sort()
);
for (const id of capabilityTiers) {
  const entry = TESTING_CAPABILITY_TIER_PRESENTATION.find((t) => t.id === id);
  assert.ok(entry && entry.label.length > 0 && entry.badge.length > 0 && Boolean(entry.icon));
  assert.equal(getTestingCapabilityTierLabel(id), entry.label);
  assert.equal(getTestingCapabilityTierBadge(id), entry.badge);
}
assert.equal(getTestingCapabilityTierLabel('unknown_tier'), 'unknown_tier');
assert.equal(getTestingCapabilityTierBadge('unknown_tier'), 'unknown_tier');

const constantsSource = fs.readFileSync(CONSTANTS_PATH, 'utf-8');
const capabilitySectionStart = constantsSource.indexOf('TESTING_CAPABILITY_TIER_PRESENTATION');
const capabilitySectionEnd = constantsSource.indexOf('export interface TestingArchetypeOption');
assert.ok(capabilitySectionStart > 0 && capabilitySectionEnd > capabilitySectionStart);
const capabilitySection = constantsSource.slice(capabilitySectionStart, capabilitySectionEnd);
for (const pattern of [/kata_test_/, /TST-\d+/, /match\s*:/, /\bcount\s*:/, /\(\s*\d+\s*\)/]) {
  assert.equal(
    pattern.test(capabilitySection),
    false,
    `Capability presentation must stay presentation-only (${pattern})`
  );
}

console.log(`practiceSemanticTelemetryContract: OK (schema=${passEvaluation.schemaVersion}, hardPassedThreshold=${hardMs.passedThreshold}, legacyKeys=${Object.keys(legacyMs).length})`);
