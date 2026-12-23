/**
 * Spec 78 §4.2: semantic_v2 candidate telemetry wire/persistence contracts.
 * Additive and optional; legacy payloads omit these fields and remain readable.
 */

export type GradingContract = 'legacy_percentage' | 'semantic_v2';

export type OracleDimension =
  | 'VALUE_STATE_EQUALITY'
  | 'TYPED_NEGATIVE_EXCEPTION'
  | 'BOUNDARY_PARAMETERIZED_INPUT'
  | 'SELECTIVE_NON_STUBBED_INTERACTION';

export type TestQualityRule =
  | 'TAUTOLOGICAL_SELF_ASSERTION'
  | 'CONSTANT_TAUTOLOGY'
  | 'RAW_JAVA_ASSERT'
  | 'UNGUARDED_TRY_CATCH'
  | 'ASSERTION_FAILURE_IGNORED'
  | 'DO_NOT_MOCK_VALUE_OR_COLLECTION'
  | 'MOCKING_CUT'
  | 'THREAD_SLEEP'
  | 'UNKNOWN_TEST'
  | 'DISABLED_TEST'
  | 'OVERBROAD_EXCEPTION_ORACLE'
  | 'ASSERT_THROWS_MULTIPLE_STATEMENTS'
  | 'CONDITIONAL_OR_LOOP_GATED_ASSERTION'
  | 'SENSITIVE_EQUALITY'
  | 'ASSERTION_ROULETTE';

export interface TestQualityFinding {
  rule: TestQualityRule;
  file: string;
  lineNumber: number;
  column?: number;
  endLine?: number;
  snippet: string;
  message: string;
  severity: 'ERROR' | 'WARNING';
}

export interface AssertionSiteProbe {
  file: string;
  line: number;
  column?: number;
  executedInBaseline: boolean;
}

export interface BaselineAssertionProbe {
  status: 'OK' | 'FAILED';
  sites: AssertionSiteProbe[];
  unexecutedSites?: AssertionSiteProbe[];
  code?: 'ASSERTION_SITES_UNEXECUTED' | 'ASSERTION_PROBE_UNAVAILABLE';
}

export interface RefactorResilienceProbeResult {
  fixtureId: string;
  status: 'PASSED' | 'FAILED' | 'SKIPPED';
  mode: 'observe_only';
  baselinePassed: boolean;
  mutationScore?: number;
  stillbornCount?: number;
  error?: string;
}

/** Persisted/SSE `mutationScore` payload shape from ChallengeEvaluationSession Gate 3. */
export interface EvaluationMutationScorePayload {
  killedMutants: number;
  totalMutants: number;
  percentage: number;
  gradingContract?: GradingContract;
  rawKillPercentage?: number;
  explicitKills?: number;
  crashKills?: number;
  timedOutCount?: number;
  abortedCount?: number;
  oracleDiversity?: number;
  warningPenalty?: number;
  killMatrix?: Record<string, string[]>;
  passedThreshold?: boolean;
  requiredScore?: number;
  stillbornCount?: number;
  qualityFindings?: TestQualityFinding[];
  assertionProbe?: BaselineAssertionProbe;
  refactorResilienceProbe?: RefactorResilienceProbeResult;
}
