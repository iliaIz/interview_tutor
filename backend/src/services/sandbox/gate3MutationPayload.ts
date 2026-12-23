import type { BaselineAssertionProbe, RefactorResilienceProbeResult } from '@interview-prep/shared';
import type { MutationExecutionResponse } from './JvmMutationEngine';
import type { EvaluationMutationScorePayload } from './evaluationPipelineTypes';
import type { TestQualityFinding } from './testQualityTypes';

/**
 * Builds the canonical Gate 3 `mutationScore` payload from the mutation runner result.
 * Spec 78 §4.2: optional semantic fields are mapped verbatim when the runner reports them;
 * legacy/absent fields are omitted (never fabricated). Scoring formulas are untouched.
 */
export function buildGate3MutationScorePayload(params: {
  mutResult?: MutationExecutionResponse;
  totalMutants: number;
  mutationScore: number;
  assertionProbe?: BaselineAssertionProbe;
  refactorResilienceProbe?: RefactorResilienceProbeResult;
  qualityFindings: TestQualityFinding[];
}): EvaluationMutationScorePayload {
  const { mutResult, totalMutants, mutationScore, assertionProbe, refactorResilienceProbe, qualityFindings } = params;

  return {
    killedMutants: mutResult?.killedCount ?? 0,
    totalMutants,
    percentage: mutationScore,
    ...(assertionProbe ? { assertionProbe } : {}),
    ...(refactorResilienceProbe ? { refactorResilienceProbe } : {}),
    ...(mutResult?.gradingContract !== undefined ? { gradingContract: mutResult.gradingContract } : {}),
    ...(mutResult?.rawKillPercentage !== undefined ? { rawKillPercentage: mutResult.rawKillPercentage } : {}),
    ...(mutResult?.explicitKills !== undefined ? { explicitKills: mutResult.explicitKills } : {}),
    ...(mutResult?.crashKills !== undefined ? { crashKills: mutResult.crashKills } : {}),
    ...(mutResult?.timedOutCount !== undefined ? { timedOutCount: mutResult.timedOutCount } : {}),
    ...(mutResult?.abortedCount !== undefined ? { abortedCount: mutResult.abortedCount } : {}),
    ...(mutResult?.oracleDiversity !== undefined ? { oracleDiversity: mutResult.oracleDiversity } : {}),
    ...(mutResult?.warningPenalty !== undefined ? { warningPenalty: mutResult.warningPenalty } : {}),
    ...(mutResult?.killMatrix !== undefined ? { killMatrix: mutResult.killMatrix } : {}),
    ...(mutResult?.passedThreshold !== undefined ? { passedThreshold: mutResult.passedThreshold } : {}),
    ...(mutResult?.requiredScore !== undefined ? { requiredScore: mutResult.requiredScore } : {}),
    ...(mutResult?.stillbornCount !== undefined ? { stillbornCount: mutResult.stillbornCount } : {}),
    ...(qualityFindings.length > 0 ? { qualityFindings } : {})
  };
}
