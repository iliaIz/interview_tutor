import {
  BaselineAssertionProbe,
  EvaluationMutationScorePayload,
  EvaluationResult,
  RefactorResilienceProbeResult
} from '../../types/practice';

export type EvaluationGateType =
  | 'JVM_UNIT_TESTS'
  | 'AST_INVARIANTS'
  | 'MUTATION_TESTS'
  | 'AI_EVALUATION'
  | 'PERSISTENCE';

export type EvaluationGateStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'PASSED'
  | 'FAILED'
  | 'SKIPPED';

export interface GateState {
  gate: EvaluationGateType;
  status: EvaluationGateStatus;
  progressPercent: number;
  payload?: any;
}

export const INITIAL_GATES: Record<EvaluationGateType, GateState> = {
  JVM_UNIT_TESTS: { gate: 'JVM_UNIT_TESTS', status: 'PENDING', progressPercent: 0 },
  AST_INVARIANTS: { gate: 'AST_INVARIANTS', status: 'PENDING', progressPercent: 0 },
  MUTATION_TESTS: { gate: 'MUTATION_TESTS', status: 'PENDING', progressPercent: 0 },
  AI_EVALUATION: { gate: 'AI_EVALUATION', status: 'PENDING', progressPercent: 0 },
  PERSISTENCE: { gate: 'PERSISTENCE', status: 'PENDING', progressPercent: 0 }
};

/**
 * Strict pass invariant: compiles cleanly, zero failing tests, zero Loom pinning/races,
 * zero AST/SOLID violations, mutation gate passed, and score >= 70.
 */
export function resolveEvaluationPassStatus(result: EvaluationResult | null | undefined): boolean {
  if (!result) return false;
  const score = Math.round(result.scoreBreakdown?.overallScore ?? 0);
  const isCompilable = result.compilationStatus?.isCompilable ?? false;
  const failCount = result.virtualExecutionResult?.failCount ?? 0;
  const hasCarrierThreadPinning = result.concurrencyAnalysis?.hasCarrierThreadPinning ?? false;
  const hasRaceConditions = result.concurrencyAnalysis?.hasRaceConditions ?? false;
  const hasAstViolations = Boolean(result.astViolations && result.astViolations.length > 0);
  const isSolidNonCompliant = result.architecturalCompliance?.isSolidCompliant === false;
  const mutationFailed = result.mutationGatePassed === false;
  return (
    isCompilable &&
    failCount === 0 &&
    !hasCarrierThreadPinning &&
    !hasRaceConditions &&
    !hasAstViolations &&
    !isSolidNonCompliant &&
    !mutationFailed &&
    score >= 70
  );
}

/**
 * Computes consistent passCount / totalTests ratio even when testCases array is omitted.
 */
export function formatEvaluationTestRatio(result: EvaluationResult | null | undefined): { passed: number; total: number } {
  const passCount = result?.virtualExecutionResult?.passCount ?? 0;
  const failCount = result?.virtualExecutionResult?.failCount ?? 0;
  const casesLen = result?.virtualExecutionResult?.testCases?.length ?? 0;
  const total = passCount + failCount > 0 ? passCount + failCount : casesLen;
  return { passed: passCount, total };
}

export interface NormalizedConcurrencyFinding {
  category: string | null;
  location: string | null;
  description: string;
  remediation: string | null;
}

export function normalizeConcurrencyFindings(result: EvaluationResult | null | undefined): NormalizedConcurrencyFinding[] {
  const raw = result?.concurrencyAnalysis?.findings;
  if (!Array.isArray(raw) || !result) return [];
  return raw
    .map((f: any): NormalizedConcurrencyFinding | null => {
      if (!f) return null;
      if (typeof f === 'string') {
        const text = f.trim();
        if (!text) return null;
        const isPraise =
          /used correctly|manage thread-safe|thread safe|properly synchronized|корректно|правильно|безопасно|без гонок/i.test(text) &&
          !/vulnerability|leak|hazard|race condition|deadlock|pinning|риск|гонк|утечк|ошибк/i.test(text);
        if (
          isPraise &&
          !result.concurrencyAnalysis.hasRaceConditions &&
          !result.concurrencyAnalysis.hasCarrierThreadPinning &&
          !result.concurrencyAnalysis.hasJmmVisibilityIssues
        ) {
          return null;
        }
        return {
          category: /pinning/i.test(text)
            ? 'CARRIER_THREAD_PINNING'
            : /deadlock/i.test(text)
            ? 'DEADLOCK_RISK'
            : /visibility|volatile/i.test(text)
            ? 'JMM_VISIBILITY'
            : /race/i.test(text)
            ? 'RACE_CONDITION'
            : 'NON_ATOMIC_COMPOUND',
          location: 'Shared State / Concurrency Logic',
          description: text,
          remediation: 'Обеспечьте синхронизацию или использование потокобезопасных структур данных.'
        };
      }
      const description =
        typeof f.description === 'string' ? f.description.trim() : typeof f.finding === 'string' ? f.finding.trim() : '';
      if (!description) return null;
      return {
        category: typeof f.category === 'string' && f.category.trim().length > 0 ? f.category.trim() : null,
        location: typeof f.location === 'string' && f.location.trim().length > 0 ? f.location.trim() : null,
        description,
        remediation: typeof f.remediation === 'string' && f.remediation.trim().length > 0 ? f.remediation.trim() : null
      };
    })
    .filter((f): f is NormalizedConcurrencyFinding => Boolean(f));
}

export interface ForwardedMutationTelemetry {
  mutationScore?: EvaluationMutationScorePayload;
  assertionProbe?: BaselineAssertionProbe;
  refactorResilienceProbe?: RefactorResilienceProbeResult;
}

/**
 * Spec 78 §4.2 / §6.2: forwards every optional mutation telemetry field from SSE/persisted
 * payloads verbatim. Fields are never recomputed or dropped; absent fields stay absent.
 */
export function forwardMutationTelemetry(
  payload: any,
  gates: Record<EvaluationGateType, GateState>
): ForwardedMutationTelemetry {
  const sources = [
    payload?.mutationScore,
    payload?.evaluation?.mutationScore,
    gates?.MUTATION_TESTS?.payload?.mutationScore
  ].filter((s): s is Record<string, unknown> => Boolean(s) && typeof s === 'object');

  let mutationScore: EvaluationMutationScorePayload | undefined;
  if (sources.length > 0) {
    const merged: Record<string, unknown> = {};
    for (const source of sources) {
      for (const [key, value] of Object.entries(source)) {
        if (value !== undefined && merged[key] === undefined) {
          merged[key] = value;
        }
      }
    }
    mutationScore = merged as unknown as EvaluationMutationScorePayload;
  }

  const assertionProbe = (payload?.assertionProbe ??
    payload?.evaluation?.assertionProbe ??
    payload?.evaluation?.sandboxResult?.assertionProbe ??
    mutationScore?.assertionProbe) as BaselineAssertionProbe | undefined;
  const refactorResilienceProbe = (payload?.refactorResilienceProbe ??
    payload?.evaluation?.refactorResilienceProbe ??
    gates?.MUTATION_TESTS?.payload?.refactorResilienceProbe ??
    mutationScore?.refactorResilienceProbe) as RefactorResilienceProbeResult | undefined;

  return { mutationScore, assertionProbe, refactorResilienceProbe };
}

export function buildEvaluationReport(payload: any, gates: Record<EvaluationGateType, GateState>): EvaluationResult {
  const testResults = payload?.testResults || gates.JVM_UNIT_TESTS.payload?.testResults;
  const astViolations =
    payload?.evaluation?.astViolations ||
    payload?.astViolations ||
    gates.AST_INVARIANTS.payload?.astViolations ||
    [];
  const aiFeedback = payload?.aiFeedback || gates.AI_EVALUATION.payload?.aiFeedback;
  const error =
    payload?.error ||
    gates.JVM_UNIT_TESTS.payload?.error ||
    gates.AST_INVARIANTS.payload?.error ||
    gates.MUTATION_TESTS.payload?.error;

  const astFailed = gates.AST_INVARIANTS?.status === 'FAILED' || astViolations.length > 0;
  const mutationFailed =
    gates.MUTATION_TESTS?.status === 'FAILED' || payload?.evaluation?.mutationGatePassed === false;

  const passed = testResults?.passed ?? 0;
  const failed = testResults?.failed ?? 0;
  const total = testResults?.total ?? (passed + failed);
  const fallbackScore =
    aiFeedback?.score ??
    (astFailed || mutationFailed
      ? (typeof payload?.score === 'number' ? payload.score : 0)
      : (typeof payload?.score === 'number' ? payload.score : (failed === 0 && passed > 0 ? 75 : 0)));

  const isSolidCompliant = astViolations.length === 0 && !astFailed;
  const telemetry = forwardMutationTelemetry(payload, gates);
  const serverPassedThreshold = telemetry.mutationScore?.passedThreshold;
  const mutationGatePassed = mutationFailed
    ? false
    : payload?.evaluation?.mutationGatePassed ?? serverPassedThreshold;
  const telemetrySpread = {
    ...(telemetry.mutationScore ? { mutationScore: telemetry.mutationScore } : {}),
    ...(telemetry.assertionProbe ? { assertionProbe: telemetry.assertionProbe } : {}),
    ...(telemetry.refactorResilienceProbe ? { refactorResilienceProbe: telemetry.refactorResilienceProbe } : {})
  };

  if (payload?.evaluation?.scoreBreakdown) {
    const ev = payload.evaluation;
    const overall = ev.scoreBreakdown.overallScore ?? fallbackScore;
    return {
      compilationStatus: ev.compilationStatus ?? { isCompilable: failed === 0 || passed > 0, syntaxErrors: [] },
      virtualExecutionResult: ev.virtualExecutionResult ?? { passCount: passed, failCount: failed, testCases: [] },
      concurrencyAnalysis: ev.concurrencyAnalysis ?? {
        hasRaceConditions: false,
        hasJmmVisibilityIssues: false,
        hasCarrierThreadPinning: false,
        findings: []
      },
      architecturalCompliance: ev.architecturalCompliance
        ? {
            ...ev.architecturalCompliance,
            isSolidCompliant: ev.architecturalCompliance.isSolidCompliant !== false && isSolidCompliant
          }
        : {
            isSolidCompliant,
            springBootBestPracticesViolations: aiFeedback?.missingPoints || [],
            modernJava21IdiomAdoption: aiFeedback?.positivePoints || []
          },
      scoreBreakdown: {
        correctnessScore: ev.scoreBreakdown.correctnessScore ?? (total > 0 ? Math.round((passed / total) * 100) : 0),
        concurrencyScore: ev.scoreBreakdown.concurrencyScore ?? (astViolations.length === 0 ? 80 : overall),
        architectureScore: ev.scoreBreakdown.architectureScore ?? overall,
        modernIdiomsScore: ev.scoreBreakdown.modernIdiomsScore ?? 80,
        overallScore: overall,
        summaryReview: ev.scoreBreakdown.summaryReview ?? (aiFeedback?.critique || error || 'Оценка решения завершена.')
      },
      evaluationTimestamp: ev.evaluationTimestamp ?? new Date().toISOString(),
      astSignalsSummary: ev.astSignalsSummary ?? astViolations.map((v: any) => v.message || v.rule),
      ...(astViolations.length > 0 ? { astViolations } : {}),
      ...(mutationGatePassed !== undefined ? { mutationGatePassed } : {}),
      ...telemetrySpread
    };
  }

  return {
    compilationStatus: {
      isCompilable: failed === 0 || passed > 0,
      syntaxErrors: []
    },
    virtualExecutionResult: {
      passCount: passed,
      failCount: failed,
      testCases: []
    },
    concurrencyAnalysis: {
      hasRaceConditions: false,
      hasJmmVisibilityIssues: false,
      hasCarrierThreadPinning: false,
      findings: []
    },
    architecturalCompliance: {
      isSolidCompliant,
      springBootBestPracticesViolations: aiFeedback?.missingPoints || [],
      modernJava21IdiomAdoption: aiFeedback?.positivePoints || []
    },
    scoreBreakdown: {
      correctnessScore: total > 0 ? Math.round((passed / total) * 100) : 0,
      concurrencyScore: 80,
      architectureScore: fallbackScore,
      modernIdiomsScore: 80,
      overallScore: fallbackScore,
      summaryReview: aiFeedback?.critique || error || 'Оценка решения завершена.'
    },
    evaluationTimestamp: new Date().toISOString(),
    astSignalsSummary: astViolations.map((v: any) => v.message || v.rule),
    ...(astViolations.length > 0 ? { astViolations } : {}),
    ...(mutationGatePassed !== undefined ? { mutationGatePassed } : {}),
    ...telemetrySpread
  };
}
