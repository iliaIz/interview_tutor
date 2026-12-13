import { EvaluationResult } from '../../types/practice';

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
  const mutationGatePassed = mutationFailed ? false : payload?.evaluation?.mutationGatePassed;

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
      ...(mutationGatePassed !== undefined ? { mutationGatePassed } : {})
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
    ...(mutationGatePassed !== undefined ? { mutationGatePassed } : {})
  };
}
