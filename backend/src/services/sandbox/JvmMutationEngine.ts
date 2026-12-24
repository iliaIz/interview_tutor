import { DEFAULT_REQUIRED_MUTATION_SCORE } from '@interview-prep/shared';
import { AstSecurityScanner } from './AstSecurityScanner';
import { TestQualityScanner, TestQualityViolation } from './TestQualityScanner';
import { TestQualityAnalyzerClient } from './TestQualityAnalyzerClient';
import { OracleAnalyzerClient } from './OracleAnalyzerClient';
import { GradingContract, OracleDimension, TestQualityFinding } from './testQualityTypes';
import {
  computeOracleDiversity,
  computeSemanticScore,
  countErrorFindings,
  countScoringWarnings,
  evaluateSemanticHardGates
} from './SemanticGrading';
import { JvmDaemonClient } from './JvmDaemonClient';
import { resolveCapabilityProfile } from './CapabilityProfileResolver';
import type { MutantPatchV1 } from '@interview-prep/shared';
import {
  applyMutantPatch,
  normalizeMutants,
  reconstructMutantContent,
  validateMutantRepresentation
} from './MutantPatchDecoder';

export { applyMutantPatch, normalizeMutants, reconstructMutantContent, validateMutantRepresentation };

export interface MutantDefinition {
  id: string;
  name: string;
  description?: string;
  mutatorType?: string;
  file: string;
  line: number;
  mutatedContent?: string;
  formatVersion?: 1 | 2;
  patch?: MutantPatchV1;
  riprStage?: string; faultClass?: string; expectedKillMode?: string;
}

export interface MutantResult {
  id?: string;
  mutantId: string;
  name: string;
  file: string;
  line: number;
  status: 'KILLED' | 'SURVIVED' | 'STILLBORN';
  killedBy?: string;
  failureReason?: string;
  killAttribution?: 'EXPLICIT' | 'CRASH';
  killWeight?: number;
  timedOut?: boolean;
  aborted?: boolean;
  stillbornReason?: string;
  mutatorType?: string;
  description?: string;
  mutatedContent?: string;
  originalContent?: string;
  remediationHint?: string;
}

export interface MutationExecutionRequest {
  challengeId?: string;
  files: Array<{ path: string; content: string }>;
  mutants: MutantDefinition[];
  requiredScore?: number;
  gradingContract?: GradingContract;
  oracleDimensions?: OracleDimension[];
  timeoutMs?: number;
  skipPreScan?: boolean;
  capabilityProfile?: string;
}

export interface MutationExecutionResponse {
  isMutationRun: true;
  baselinePassed: boolean;
  totalMutants: number;
  validMutants?: number;
  killedCount: number;
  survivedCount: number;
  stillbornCount?: number;
  explicitKills?: number;
  crashKills?: number;
  timedOutCount?: number;
  abortedCount?: number;
  killMatrix?: Record<string, string[]>;
  gradingContract?: GradingContract;
  rawKillPercentage?: number;
  mutationScore: number;
  passedThreshold: boolean;
  requiredScore: number;
  oracleDiversity?: number;
  warningPenalty?: number;
  qualityFindings?: TestQualityFinding[];
  executionTimeMs: number;
  mutantResults: MutantResult[];
  qualityViolations?: TestQualityViolation[];
  runtimeProfile?: string;
  cleanupAudit?: Record<string, unknown>;
  errorCode?: string;
  error?: string;
}

function enrichMutants(request: MutationExecutionRequest, rawResults: any[]): MutantResult[] {
  return (rawResults || []).map((raw: any) => {
    const id = raw.id || raw.mutantId;
    const matchingDef = request.mutants?.find((m) => m.id === id);

    let remediationHint = '';
    if (raw.status === 'SURVIVED') {
      const type = (matchingDef?.mutatorType || '').toLowerCase();
      const name = (matchingDef?.name || '').toLowerCase();

      if (type.includes('boundary') || name.includes('<=') || name.includes('>=')) {
        remediationHint = 'Граничное условие: протестируйте пограничные значения (0, min, max, точный лимит).';
      } else if (type.includes('void') || name.includes('void')) {
        remediationHint = 'Побочный эффект: проверьте вызов метода через verify(mock, times(1)).';
      } else if (type.includes('null') || name.includes('null')) {
        remediationHint = 'Защита от null: передайте null или пустую коллекцию и проверьте реакцию.';
      } else if (type.includes('negate') || name.includes('invert')) {
        remediationHint = 'Инверсия условия: убедитесь, что обе ветви (true и false) покрыты отдельными тестами.';
      } else {
        remediationHint = 'Напишите целенаправленный assertion, проверяющий поведение именно этой строки.';
      }
    }

    return {
      id,
      mutantId: id,
      name: raw.name || matchingDef?.name || 'Mutant',
      file: raw.file || matchingDef?.file || 'Unknown',
      line: raw.line || matchingDef?.line || 0,
      status: raw.status,
      killedBy: raw.killedBy,
      failureReason: raw.failureReason,
      killAttribution: raw.killAttribution === 'EXPLICIT' || raw.killAttribution === 'CRASH' ? raw.killAttribution : undefined,
      killWeight: typeof raw.killWeight === 'number' ? raw.killWeight : undefined,
      timedOut: raw.timedOut === true ? true : undefined,
      aborted: raw.aborted === true ? true : undefined,
      stillbornReason: typeof raw.stillbornReason === 'string' ? raw.stillbornReason : undefined,
      mutatorType: matchingDef?.mutatorType,
      description: matchingDef?.description,
      mutatedContent: matchingDef?.mutatedContent,
      remediationHint
    };
  });
}

/**
 * JvmMutationEngine.ts
 * Executes Resident In-Memory Mutation Testing Pipeline (< 120ms).
 * Single responsibility: security validation, test quality gating, semantic/legacy scoring, and metric enrichment.
 * Cognitive bounding limit: <= 350 lines.
 */
export class JvmMutationEngine {
  public static async execute(request: MutationExecutionRequest): Promise<MutationExecutionResponse> {
    JvmDaemonClient.ensureCompiled();
    const startTime = Date.now();
    const requiredScore = request.requiredScore ?? DEFAULT_REQUIRED_MUTATION_SCORE;
    const gradingContract: GradingContract =
      request.gradingContract === 'semantic_v2' ? 'semantic_v2' : 'legacy_percentage';
    const isSemantic = gradingContract === 'semantic_v2';
    const totalRequested = request.mutants?.length || 0;

    const fail = (
      error: string,
      extra: Partial<MutationExecutionResponse> = {}
    ): MutationExecutionResponse => ({
      isMutationRun: true,
      baselinePassed: false,
      totalMutants: totalRequested,
      validMutants: 0,
      killedCount: 0,
      survivedCount: totalRequested,
      stillbornCount: 0,
      explicitKills: 0,
      crashKills: 0,
      timedOutCount: 0,
      abortedCount: 0,
      killMatrix: {},
      gradingContract,
      rawKillPercentage: 0,
      mutationScore: 0,
      passedThreshold: false,
      requiredScore,
      oracleDiversity: 0,
      warningPenalty: 0,
      qualityFindings: [],
      executionTimeMs: Date.now() - startTime,
      mutantResults: [],
      ...extra,
      error
    });

    // Spec 77: validate mutant union before any execution; malformed payloads fail closed.
    let normalizedMutants: MutantDefinition[];
    try {
      normalizedMutants = normalizeMutants(request);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'PATCH_FORMAT_INVALID: malformed mutant payload';
      return fail(message.startsWith('PATCH_FORMAT_INVALID') ? message : `PATCH_FORMAT_INVALID: ${message}`);
    }

    let qualityViolations: TestQualityViolation[] = [];
    let qualityFindings: TestQualityFinding[] = [];
    let oracleApplicable: OracleDimension[] = [];
    let oracleExercised: OracleDimension[] = [];

    if (isSemantic) {
      // Semantic contract: security scan + compiler-grade quality + oracle diversity (fail-closed).
      const secResult = AstSecurityScanner.scan(request.files);
      if (!secResult.isSafe) {
        return fail(`Нарушение политики безопасности: ${secResult.violations[0].message}`);
      }
      const qualityOutcome = await TestQualityAnalyzerClient.analyze({
        operation: 'analyzeTestQuality',
        files: request.files
      });
      const qualityResponse = qualityOutcome.response;
      if (!qualityResponse || !qualityResponse.ok) {
        const reason = qualityResponse?.error || qualityOutcome.error || 'Analyzer channels unavailable';
        return fail(`ANALYSIS_UNAVAILABLE: ${reason}`);
      }
      qualityFindings = qualityResponse.findings || [];

      const oracleOutcome = await OracleAnalyzerClient.analyze({
        operation: 'analyzeOracles',
        files: request.files,
        oracleDimensions: request.oracleDimensions
      });
      const oracleResponse = oracleOutcome.response;
      if (!oracleResponse || !oracleResponse.ok) {
        const reason = oracleResponse?.error || oracleOutcome.error || 'Oracle analyzer channels unavailable';
        return fail(`ANALYSIS_UNAVAILABLE: ${reason}`);
      }
      const invalidDeclared = oracleResponse.invalidDeclared || [];
      if (invalidDeclared.length > 0) {
        return fail(`ORACLE_DIMENSIONS_INVALID: ${invalidDeclared.join(', ')}`);
      }
      oracleApplicable = oracleResponse.applicable || [];
      oracleExercised = oracleResponse.exercised || [];
    } else if (!request.skipPreScan) {
      // 1. AST Security Check
      const secResult = AstSecurityScanner.scan(request.files);
      if (!secResult.isSafe) {
        return fail(`Нарушение политики безопасности: ${secResult.violations[0].message}`);
      }

      // 2. AST Test Quality Check (Anti-Patterns & Potemkin Tests)
      const qualityResult = TestQualityScanner.scan(request.files);
      qualityViolations = qualityResult.violations;
      if (!qualityResult.isValid) {
        const blocking = qualityResult.violations.find((v) => v.severity === 'ERROR');
        return fail(
          `Антипаттерн тестирования: ${blocking?.message || 'Обнаружены критические ошибки тест-дизайна'}`,
          { qualityViolations }
        );
      }
    }

    // 3. Run Mutation Compiler (Hot Daemon -> Fallback CLI)
    const capabilityProfile = resolveCapabilityProfile({
      capabilityProfile: request.capabilityProfile,
      challengeId: request.challengeId
    });
    const daemonPayload: Record<string, unknown> = {
      files: request.files,
      mutants: normalizedMutants,
      // Communicate the grading contract to the resident Java pipeline so it can
      // distinguish semantic_v2 aborted-baseline handling from the legacy fail-closed contract.
      challengeMode: gradingContract
    };
    if (capabilityProfile !== undefined) daemonPayload.capabilityProfile = capabilityProfile;
    const payloadJson = JSON.stringify(daemonPayload);
    const timeoutMs = request.timeoutMs || 8000;
    const { output, error } = await JvmDaemonClient.runCompiler(payloadJson, timeoutMs);

    if (error) {
      return fail(error, { qualityViolations });
    }

    try {
      const parsed = JSON.parse(output);
      const rawKillPercentage = typeof parsed.mutationScore === 'number'
        ? parsed.mutationScore
        : parseFloat(parsed.mutationScore || '0');

      const enrichedMutants = enrichMutants(request, parsed.mutantResults);
      const explicitKills = parsed.explicitKills || 0;
      const crashKills = parsed.crashKills || 0;
      const stillbornCount = parsed.stillbornCount || 0;
      const totalMutants = parsed.totalMutants || totalRequested;
      const validMutants = parsed.validMutants !== undefined ? parsed.validMutants : totalMutants;
      const baselinePassed = Boolean(parsed.baselinePassed);
      const killMatrix = parsed.killMatrix && typeof parsed.killMatrix === 'object' ? parsed.killMatrix : {};

      const response: MutationExecutionResponse = {
        isMutationRun: true,
        baselinePassed,
        totalMutants,
        validMutants,
        killedCount: parsed.killedCount || 0,
        survivedCount: parsed.survivedCount || 0,
        stillbornCount,
        explicitKills,
        crashKills,
        timedOutCount: parsed.timedOutCount || 0,
        abortedCount: parsed.abortedCount || 0,
        killMatrix,
        gradingContract,
        rawKillPercentage,
        mutationScore: rawKillPercentage,
        passedThreshold: baselinePassed && rawKillPercentage >= requiredScore,
        requiredScore,
        oracleDiversity: 0,
        warningPenalty: 0,
        executionTimeMs: parsed.executionTimeMs || (Date.now() - startTime),
        mutantResults: enrichedMutants,
        qualityViolations,
        qualityFindings,
        ...(typeof parsed.runtimeProfile === 'string' ? { runtimeProfile: parsed.runtimeProfile } : {}),
        ...(parsed.cleanupAudit && typeof parsed.cleanupAudit === 'object' ? { cleanupAudit: parsed.cleanupAudit } : {}),
        ...(typeof parsed.errorCode === 'string' ? { errorCode: parsed.errorCode } : {}),
        error: parsed.error
      };

      if (isSemantic) {
        const gates = evaluateSemanticHardGates({
          baselinePassed,
          baselineExecutedTestCount: typeof parsed.baselineExecutedTestCount === 'number' ? parsed.baselineExecutedTestCount : 0,
          baselineSkippedCount: typeof parsed.baselineSkippedCount === 'number' ? parsed.baselineSkippedCount : 0,
          baselineAbortedCount: typeof parsed.baselineAbortedCount === 'number' ? parsed.baselineAbortedCount : 0,
          errorFindingCount: countErrorFindings(qualityFindings),
          stillbornCount
        });
        const oracleDiversity = computeOracleDiversity(oracleApplicable, oracleExercised);
        const scoreResult = computeSemanticScore({
          explicitKills,
          crashKills,
          validMutants,
          oracleDiversity,
          warningCount: countScoringWarnings(qualityFindings)
        });
        response.mutationScore = scoreResult.score;
        response.oracleDiversity = scoreResult.oracleDiversity;
        response.warningPenalty = scoreResult.warningPenalty;
        response.passedThreshold = gates.passed && baselinePassed && scoreResult.score >= requiredScore;
        if (!gates.passed) {
          const gateSummary = `SEMANTIC_HARD_GATE_FAILED: ${gates.errorCodes.join(', ')}`;
          response.error = response.error ? `${response.error}; ${gateSummary}` : gateSummary;
        }
      }

      return response;
    } catch {
      return fail(
        `Ошибка парсинга вывода мутационного раннера: ${output.slice(0, 300)}`,
        { qualityViolations }
      );
    }
  }
}
