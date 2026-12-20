import type { OracleDimension } from '@interview-prep/shared';
import type { TestQualityFinding, TestQualityRule } from './testQualityTypes';

/**
 * SemanticGrading.ts
 * Pure scoring and hard-gate math for the semantic_v2 grading contract (Spec 72 §4.1, §6.2).
 * No IO, no transport, no repository access: deterministic input -> deterministic output.
 */

export const ALL_ORACLE_DIMENSIONS: readonly OracleDimension[] = [
  'VALUE_STATE_EQUALITY',
  'TYPED_NEGATIVE_EXCEPTION',
  'BOUNDARY_PARAMETERIZED_INPUT',
  'SELECTIVE_NON_STUBBED_INTERACTION'
];

/** WARNING rules that carry a 0.20 score penalty each; ASSERTION_ROULETTE is advisory only. */
export const SCORING_WARNING_RULES: ReadonlySet<TestQualityRule> = new Set<TestQualityRule>([
  'OVERBROAD_EXCEPTION_ORACLE',
  'ASSERT_THROWS_MULTIPLE_STATEMENTS',
  'CONDITIONAL_OR_LOOP_GATED_ASSERTION',
  'SENSITIVE_EQUALITY'
]);

export type SemanticHardGateCode =
  | 'BASELINE_FAILED'
  | 'BASELINE_EXECUTED_TESTS_ZERO'
  | 'SKIPPED_TESTS_PRESENT'
  | 'ABORTED_TESTS_PRESENT'
  | 'QUALITY_ERROR_FINDINGS'
  | 'STILLBORN_MUTANTS_PRESENT';

export interface SemanticHardGateInput {
  baselinePassed: boolean;
  baselineExecutedTestCount: number;
  baselineSkippedCount: number;
  baselineAbortedCount: number;
  errorFindingCount: number;
  stillbornCount: number;
}

export interface SemanticHardGateResult {
  passed: boolean;
  errorCodes: SemanticHardGateCode[];
}

export interface SemanticScoreInput {
  explicitKills: number;
  crashKills: number;
  validMutants: number;
  oracleDiversity: number;
  warningCount: number;
}

export interface SemanticScoreResult {
  score: number;
  killComponent: number;
  oracleComponent: number;
  warningComponent: number;
  weightedKillRate: number;
  warningPenalty: number;
  oracleDiversity: number;
}

export function roundScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

/** Counts findings that carry the 0.20 warning penalty (severity WARNING + scoring rule). */
export function countScoringWarnings(findings: readonly TestQualityFinding[]): number {
  if (!Array.isArray(findings)) return 0;
  let count = 0;
  for (const finding of findings) {
    if (!finding || finding.severity !== 'WARNING') continue;
    if (SCORING_WARNING_RULES.has(finding.rule)) count += 1;
  }
  return count;
}

export function countErrorFindings(findings: readonly TestQualityFinding[]): number {
  if (!Array.isArray(findings)) return 0;
  let count = 0;
  for (const finding of findings) {
    if (finding && finding.severity === 'ERROR') count += 1;
  }
  return count;
}

/**
 * OracleDiversity = exercised applicable dimensions / total applicable dimensions.
 * Exercised dimensions outside the applicable set are ignored; an empty applicable set yields 0.
 */
export function computeOracleDiversity(
  applicable: readonly string[] | undefined,
  exercised: readonly string[] | undefined
): number {
  if (!Array.isArray(applicable) || applicable.length === 0) return 0;
  const applicableSet = new Set(applicable);
  const exercisedSet = new Set(Array.isArray(exercised) ? exercised : []);
  let hits = 0;
  for (const dim of applicableSet) {
    if (exercisedSet.has(dim)) hits += 1;
  }
  return hits / applicableSet.size;
}

export function evaluateSemanticHardGates(input: SemanticHardGateInput): SemanticHardGateResult {
  const errorCodes: SemanticHardGateCode[] = [];
  if (!input.baselinePassed) errorCodes.push('BASELINE_FAILED');
  if (!(input.baselineExecutedTestCount > 0)) errorCodes.push('BASELINE_EXECUTED_TESTS_ZERO');
  if (input.baselineSkippedCount > 0) errorCodes.push('SKIPPED_TESTS_PRESENT');
  if (input.baselineAbortedCount > 0) errorCodes.push('ABORTED_TESTS_PRESENT');
  if (input.errorFindingCount > 0) errorCodes.push('QUALITY_ERROR_FINDINGS');
  if (input.stillbornCount > 0) errorCodes.push('STILLBORN_MUTANTS_PRESENT');
  return { passed: errorCodes.length === 0, errorCodes };
}

/**
 * Score = 70 * (sum(w_kill) / N_valid) + 15 * OracleDiversity + 15 * max(0, 1 - 0.20 * W_warning).
 * Explicit kill weighs 1.0, crash-only kill weighs 0.5; timeouts/aborts weigh 0.0 and stay in N_valid.
 */
export function computeSemanticScore(input: SemanticScoreInput): SemanticScoreResult {
  const validMutants = Math.max(0, Math.floor(input.validMutants));
  const explicitKills = Math.max(0, input.explicitKills);
  const crashKills = Math.max(0, input.crashKills);
  const weightedKills = explicitKills + 0.5 * crashKills;
  const weightedKillRate = validMutants > 0 ? clamp01(weightedKills / validMutants) : 0;
  const oracleDiversity = clamp01(input.oracleDiversity);
  const warningPenalty = roundScore(clamp01(0.2 * Math.max(0, input.warningCount)));

  const killComponent = 70 * weightedKillRate;
  const oracleComponent = 15 * oracleDiversity;
  const warningComponent = 15 * Math.max(0, 1 - warningPenalty);
  const score = roundScore(killComponent + oracleComponent + warningComponent);

  return {
    score,
    killComponent: roundScore(killComponent),
    oracleComponent: roundScore(oracleComponent),
    warningComponent: roundScore(warningComponent),
    weightedKillRate: roundScore(weightedKillRate),
    warningPenalty,
    oracleDiversity: roundScore(oracleDiversity)
  };
}
