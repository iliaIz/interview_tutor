/**
 * Compiler-grade test quality analyzer contracts (Spec 72 §4.1-4.2).
 * Shared by the daemon/CLI analyzer client, JavaStaticAnalysisEngine, and Gate 2.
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

export interface AnalyzeTestQualityRequest {
  operation: 'analyzeTestQuality';
  files: Array<{ path: string; content: string }>;
  challengeMode?: 'machine_coding' | 'write_the_tests';
}

export interface TestQualityParseError {
  file: string;
  lineNumber: number;
  message: string;
}

export interface AnalyzeTestQualityResponse {
  ok: boolean;
  findings: TestQualityFinding[];
  parseErrors?: TestQualityParseError[];
  error?: string;
}

export interface AnalyzerChannelAttempt {
  channel: 'daemon' | 'cli';
  error: string;
}

export interface TestQualityAnalysisResult {
  response: AnalyzeTestQualityResponse | null;
  attempts: AnalyzerChannelAttempt[];
  error?: string;
}
