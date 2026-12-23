import { DEFAULT_REQUIRED_MUTATION_SCORE } from '@interview-prep/shared';
import type {
  BaselineAssertionProbe,
  CodingChallenge,
  MutationExecutionResponse,
  RefactorResilienceProbeResult
} from '../../types/practice';

/**
 * Spec 78 §4.2 / §6.2: server-authoritative mutation verdict and semantic telemetry view.
 * Client calculations never override a server-provided passedThreshold/requiredScore.
 */

export interface MutationRadarVerdict {
  isPassed: boolean;
  requiredScore: number;
  authoritativeSource: 'server' | 'fallback';
  scoreColor: string;
}

type VerdictReport = Pick<
  MutationExecutionResponse,
  'baselinePassed' | 'mutationScore' | 'passedThreshold' | 'requiredScore'
>;

export function resolveMutationVerdict(
  report: VerdictReport,
  requiredScoreOverride?: number,
  challenge?: Pick<CodingChallenge, 'requiredMutationScore'> | null
): MutationRadarVerdict {
  const hasServerThreshold = typeof report.passedThreshold === 'boolean';
  const hasServerRequired = typeof report.requiredScore === 'number';
  const requiredScore = hasServerRequired
    ? report.requiredScore
    : requiredScoreOverride ?? challenge?.requiredMutationScore ?? DEFAULT_REQUIRED_MUTATION_SCORE;
  const isPassed = hasServerThreshold
    ? report.passedThreshold
    : report.baselinePassed && report.mutationScore >= requiredScore;
  const scoreColor = isPassed
    ? 'from-emerald-500 to-teal-500 text-emerald-400'
    : report.mutationScore >= 50
      ? 'from-amber-500 to-yellow-500 text-amber-400'
      : 'from-rose-500 to-pink-500 text-rose-400';
  return {
    isPassed,
    requiredScore,
    authoritativeSource: hasServerThreshold ? 'server' : 'fallback',
    scoreColor
  };
}

export interface SemanticDiagnosticItem {
  id: string;
  label: string;
  value: string;
}

export interface QualityFindingSummary {
  total: number;
  errors: number;
  warnings: number;
  items: Array<{
    rule: string;
    severity: 'ERROR' | 'WARNING';
    file: string;
    lineNumber: number;
    message: string;
  }>;
}

export interface ObserveOnlyProbeItem {
  id: 'assertion_probe' | 'refactor_resilience_probe';
  label: string;
  value: string;
  observeOnly: true;
}

export interface MutationSemanticView {
  hasSemanticTelemetry: boolean;
  isLegacyMinimal: boolean;
  contractBadge: { id: 'semantic_v2' | 'legacy_percentage'; label: string; toneClass: string } | null;
  explicitCrashSplit: { explicitKills?: number; crashKills?: number } | null;
  diagnostics: SemanticDiagnosticItem[];
  qualityFindingSummary: QualityFindingSummary | null;
  probes: ObserveOnlyProbeItem[];
}

export function formatAssertionProbeValue(probe: BaselineAssertionProbe): string {
  const unexecuted = probe.unexecutedSites?.length
    ?? probe.sites.filter((site) => !site.executedInBaseline).length;
  const base = probe.status === 'OK' ? 'OK' : `FAILED${probe.code ? ` (${probe.code})` : ''}`;
  return `${base} · ${unexecuted} sites unexecuted`;
}

export function formatRefactorProbeValue(probe: RefactorResilienceProbeResult): string {
  return `${probe.status} · baseline ${probe.baselinePassed ? 'passed' : 'failed'}`;
}

export function buildMutationSemanticView(report: MutationExecutionResponse): MutationSemanticView {
  const gradingContract = report.gradingContract;
  const contractBadge = gradingContract
    ? {
        id: gradingContract,
        label: gradingContract === 'semantic_v2' ? 'semantic_v2' : 'legacy_percentage',
        toneClass: gradingContract === 'semantic_v2'
          ? 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-500/40'
          : 'bg-slate-700/40 text-slate-200 border-slate-600/60'
      }
    : null;

  const hasExplicitOrCrash = report.explicitKills !== undefined || report.crashKills !== undefined;
  const explicitCrashSplit = hasExplicitOrCrash
    ? {
        ...(report.explicitKills !== undefined ? { explicitKills: report.explicitKills } : {}),
        ...(report.crashKills !== undefined ? { crashKills: report.crashKills } : {})
      }
    : null;

  const diagnostics: SemanticDiagnosticItem[] = [];
  if (report.oracleDiversity !== undefined) {
    diagnostics.push({ id: 'oracleDiversity', label: 'Oracle Diversity', value: String(report.oracleDiversity) });
  }
  if (report.warningPenalty !== undefined) {
    diagnostics.push({ id: 'warningPenalty', label: 'Warning Penalty', value: String(report.warningPenalty) });
  }
  if (report.stillbornCount !== undefined) {
    diagnostics.push({ id: 'stillbornCount', label: 'Stillborn', value: String(report.stillbornCount) });
  }
  if (report.timedOutCount !== undefined) {
    diagnostics.push({ id: 'timedOutCount', label: 'Timed out', value: String(report.timedOutCount) });
  }
  if (report.abortedCount !== undefined) {
    diagnostics.push({ id: 'abortedCount', label: 'Aborted', value: String(report.abortedCount) });
  }
  if (report.rawKillPercentage !== undefined) {
    diagnostics.push({ id: 'rawKillPercentage', label: 'Raw kill %', value: String(report.rawKillPercentage) });
  }

  const findings = Array.isArray(report.qualityFindings) ? report.qualityFindings : [];
  const qualityFindingSummary: QualityFindingSummary | null = findings.length > 0
    ? {
        total: findings.length,
        errors: findings.filter((f) => f.severity === 'ERROR').length,
        warnings: findings.filter((f) => f.severity === 'WARNING').length,
        items: findings.map((f) => ({
          rule: f.rule,
          severity: f.severity,
          file: f.file,
          lineNumber: f.lineNumber,
          message: f.message
        }))
      }
    : null;

  const probes: ObserveOnlyProbeItem[] = [];
  if (report.assertionProbe) {
    probes.push({
      id: 'assertion_probe',
      label: 'Assertion Probe',
      value: formatAssertionProbeValue(report.assertionProbe),
      observeOnly: true
    });
  }
  if (report.refactorResilienceProbe) {
    probes.push({
      id: 'refactor_resilience_probe',
      label: `Refactor-Resilience Probe${report.refactorResilienceProbe.fixtureId ? ` (${report.refactorResilienceProbe.fixtureId})` : ''}`,
      value: formatRefactorProbeValue(report.refactorResilienceProbe),
      observeOnly: true
    });
  }

  const hasSemanticTelemetry = Boolean(
    contractBadge ||
    explicitCrashSplit ||
    diagnostics.length > 0 ||
    qualityFindingSummary ||
    probes.length > 0
  );

  return {
    hasSemanticTelemetry,
    isLegacyMinimal: !hasSemanticTelemetry,
    contractBadge,
    explicitCrashSplit,
    diagnostics,
    qualityFindingSummary,
    probes
  };
}
