import type { StaticAnalysisPolicy, StaticAnalysisVerdict } from './JavaStaticAnalysisEngine';
import type {
  EvaluationAstViolation,
  EvaluationCodeFile,
  EvaluationPipelineEvent,
  EvaluationPipelinePayload
} from './evaluationPipelineTypes';
import type { TestQualityFinding, TestQualityRule } from './testQualityTypes';

type StaticAnalyzerFn = (
  files: EvaluationCodeFile[],
  policy?: StaticAnalysisPolicy
) => Promise<StaticAnalysisVerdict> | StaticAnalysisVerdict;

/**
 * Gate 2 static analysis seam (Spec 72 §4.5).
 * Awaits the async compiler-grade analyzer and fails closed with ANALYSIS_UNAVAILABLE
 * whenever invocation throws or the analyzer cannot complete parsing.
 */
export async function executeGate2StaticAnalysis(
  staticAnalyzer: StaticAnalyzerFn,
  files: EvaluationCodeFile[],
  policy: StaticAnalysisPolicy
): Promise<StaticAnalysisVerdict> {
  try {
    return await staticAnalyzer(files, policy);
  } catch (err: any) {
    const reason = err?.message || 'Static analyzer invocation failed';
    return {
      passed: false,
      violations: [],
      analysisStatus: 'ANALYSIS_UNAVAILABLE',
      blockingFailure: {
        gate: 'AST_INVARIANTS',
        score: 0,
        code: 'ANALYSIS_UNAVAILABLE',
        error: `ANALYSIS_UNAVAILABLE: ${reason}`,
        attempts: [{ channel: 'daemon', error: reason }]
      }
    };
  }
}

export function summarizeAstViolations(staticVerdict: StaticAnalysisVerdict): EvaluationAstViolation[] {
  return (staticVerdict.violations || [])
    .filter((v) => v.category === 'AST_INVARIANT' || v.category === 'SECURITY')
    .map((v) => ({
      rule: v.rule,
      line: v.line,
      message: `${v.message} (${v.file}:${v.line})`
    }));
}

export function summarizeQualityWarnings(staticVerdict: StaticAnalysisVerdict): EvaluationAstViolation[] {
  return (staticVerdict.violations || [])
    .filter((v) => v.category === 'TEST_QUALITY' && v.severity === 'WARNING')
    .map((v) => ({
      rule: v.rule,
      line: v.line,
      message: `${v.message} (${v.file}:${v.line})`
    }));
}

/** Maps Gate 2 TEST_QUALITY violations into the additive TestQualityFinding payload shape. */
export function mapGate2QualityFindings(staticVerdict: StaticAnalysisVerdict): TestQualityFinding[] {
  return (staticVerdict.violations || [])
    .filter((v) => v.category === 'TEST_QUALITY')
    .map((v) => ({
      rule: v.rule as TestQualityRule,
      file: v.file,
      lineNumber: v.line,
      snippet: '',
      message: v.message,
      severity: v.severity
    }));
}

export interface Gate2FailureOutcome {
  score: number;
  evaluation: Record<string, any>;
  event: EvaluationPipelineEvent;
}

export function buildGate2Failure(
  staticVerdict: StaticAnalysisVerdict,
  astViolations: EvaluationAstViolation[]
): Gate2FailureOutcome {
  const blocking = staticVerdict.blockingFailure;
  const analysisUnavailable = staticVerdict.analysisStatus === 'ANALYSIS_UNAVAILABLE'
    || blocking?.code === 'ANALYSIS_UNAVAILABLE';
  const gate = analysisUnavailable
    ? 'AST_INVARIANTS'
    : (blocking?.gate === 'MUTATION_TESTS' ? 'MUTATION_TESTS' : 'AST_INVARIANTS');
  const score = analysisUnavailable ? 0 : (blocking?.score ?? 30);
  const rawError = blocking?.error || (astViolations[0]?.message || 'нарушение инвариантов');
  const errorMessage = analysisUnavailable && !rawError.startsWith('ANALYSIS_UNAVAILABLE')
    ? `ANALYSIS_UNAVAILABLE: ${rawError}`
    : rawError;

  const qualityWarnings = summarizeQualityWarnings(staticVerdict);
  const evaluation: Record<string, any> = {
    compilationStatus: { isCompilable: true, syntaxErrors: [] },
    astViolations,
    scoreBreakdown: { overallScore: score, summaryReview: errorMessage }
  };
  if (qualityWarnings.length > 0) evaluation.qualityWarnings = qualityWarnings;
  if (analysisUnavailable) {
    evaluation.analysisStatus = 'ANALYSIS_UNAVAILABLE';
    evaluation.errorCode = 'ANALYSIS_UNAVAILABLE';
    if (blocking?.attempts) evaluation.analysisAttempts = blocking.attempts;
  }

  const payload: EvaluationPipelinePayload = {
    astViolations,
    evaluation,
    error: errorMessage
  };
  if (qualityWarnings.length > 0) payload.qualityWarnings = qualityWarnings;
  if (analysisUnavailable) {
    payload.code = 'ANALYSIS_UNAVAILABLE';
    payload.analysisStatus = 'ANALYSIS_UNAVAILABLE';
    if (blocking?.attempts) payload.attempts = blocking.attempts;
  }

  return {
    score,
    evaluation,
    event: {
      gate,
      status: 'FAILED',
      progressPercent: 40,
      payload,
      timestamp: Date.now()
    }
  };
}
