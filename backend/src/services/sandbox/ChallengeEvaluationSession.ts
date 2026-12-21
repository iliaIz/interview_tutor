/**
 * ChallengeEvaluationSession.ts
 * Authoritative Evaluation Session Aggregate & Persistence Engine (SPEC-25).
 * Encapsulates the 5-Gate lifecycle, atomic SQLite submission upserts, and terminal verdict resolution.
 * Cognitive Bounding Limit: <= 350 lines (Rule 8 compliant).
 */

import type { CodingChallenge, RefactorResilienceProbeResult } from '@interview-prep/shared';
import {
  EvaluationCodeFile,
  ChallengeEvaluationInput,
  EvaluationPipelineEvent,
  EvaluationTestResultsPayload,
  EvaluationAstViolation,
  EvaluationMutationScorePayload,
  EvaluationAiFeedbackPayload,
  EvaluationSessionPorts,
  PersistSubmissionParams
} from './evaluationPipelineTypes';
import { ChallengeSubmissionRepository } from './ChallengeSubmissionRepository';
import { JvmExecutionService, MutationExecutionRequest, SandboxExecutionRequest, SandboxExecutionResponse } from './JvmExecutionService';
import { JavaStaticAnalysisEngine } from './JavaStaticAnalysisEngine';
import {
  executeGate2StaticAnalysis,
  summarizeAstViolations,
  summarizeQualityWarnings,
  buildGate2Failure,
  mapGate2QualityFindings
} from './Gate2StaticAnalysis';
import type { TestQualityFinding } from './testQualityTypes';
import { JvmMutationEngine } from './JvmMutationEngine';
import { resolveManifestMutationDefaults } from './MutationContractResolver';
import { evaluateAssertionProbeGate } from './AssertionProbeGate';
import { runCandidateRefactorResilienceProbe } from './RefactorResilienceProbe';
import { evaluateChallengeSubmission } from '../codeEvaluator';

export interface TerminalEvaluationVerdict {
  status: 'PASSED' | 'FAILED';
  score: number;
  evaluation: Record<string, any>;
  timeSpentSeconds: number;
}

export class ChallengeEvaluationSession {
  private terminalVerdict: TerminalEvaluationVerdict | null = null;
  private readonly ports: EvaluationSessionPorts;

  constructor(ports: EvaluationSessionPorts = {}) {
    this.ports = ports;
  }

  public static evaluate(
    input: ChallengeEvaluationInput,
    ports?: EvaluationSessionPorts
  ): AsyncIterable<EvaluationPipelineEvent> {
    return new ChallengeEvaluationSession(ports).runGates(input);
  }

  public getTerminalVerdict(): TerminalEvaluationVerdict | null {
    return this.terminalVerdict;
  }

  public static loadManifest(challengeIdOrSlug: string): CodingChallenge | undefined {
    return ChallengeSubmissionRepository.loadManifest(challengeIdOrSlug);
  }

  public static resolveCanonicalChallengeId(challengeIdOrSlug: string): string {
    return ChallengeSubmissionRepository.resolveCanonicalChallengeId(challengeIdOrSlug);
  }

  public static persistRecord(params: PersistSubmissionParams): void {
    ChallengeSubmissionRepository.persistSubmission(params);
  }

  private recordGate3Failure(params: {
    repo: Pick<typeof ChallengeSubmissionRepository, 'persistSubmission'>;
    challengeId: string;
    userId: string;
    files: EvaluationCodeFile[];
    activePhase: number;
    timeSpentSeconds: number;
    sandboxResult: SandboxExecutionResponse;
    astViolations: EvaluationAstViolation[];
    mutationScorePayload: EvaluationMutationScorePayload;
    qualityFindings?: TestQualityFinding[];
    score: number;
    errorMessage: string;
  }): EvaluationPipelineEvent {
    const mutEval = {
      compilationStatus: { isCompilable: true, syntaxErrors: params.sandboxResult.syntaxErrors || [] },
      virtualExecutionResult: { passCount: params.sandboxResult.passedCount || 0, failCount: params.sandboxResult.failedCount || 0, testCases: params.sandboxResult.testResults || [] },
      mutationScore: params.mutationScorePayload,
      ...(params.qualityFindings && params.qualityFindings.length > 0 ? { qualityFindings: params.qualityFindings } : {}),
      scoreBreakdown: { overallScore: params.score, summaryReview: params.errorMessage }
    };
    params.repo.persistSubmission({
      challengeId: params.challengeId, userId: params.userId, files: params.files, activePhase: params.activePhase,
      status: 'FAILED', score: params.score,
      evaluation: { sandboxResult: params.sandboxResult, astViolations: params.astViolations, ...mutEval },
      timeSpentSeconds: params.timeSpentSeconds
    });
    this.terminalVerdict = { status: 'FAILED', score: params.score, evaluation: mutEval, timeSpentSeconds: params.timeSpentSeconds };
    return {
      gate: 'MUTATION_TESTS', status: 'FAILED', progressPercent: 60,
      payload: { mutationScore: params.mutationScorePayload, evaluation: mutEval, error: params.errorMessage },
      timestamp: Date.now()
    };
  }

  public async *runGates(input: ChallengeEvaluationInput): AsyncIterable<EvaluationPipelineEvent> {
    const repo = this.ports.submissionRepo ?? ChallengeSubmissionRepository;
    const jvmRunner = this.ports.jvmRunner ?? ((req: SandboxExecutionRequest) => JvmExecutionService.execute(req));
    const staticAnalyzer: typeof JavaStaticAnalysisEngine.verify =
      this.ports.staticAnalyzer ?? ((f, p) => JavaStaticAnalysisEngine.verify(f, p));
    const mutationRunner = this.ports.mutationRunner ?? ((req: MutationExecutionRequest) => JvmMutationEngine.execute(req));
    const llmJudge = this.ports.llmJudge ?? evaluateChallengeSubmission;

    const { challengeId, userId = 'default_user' } = input;
    const files: EvaluationCodeFile[] = input.codeFiles || input.files || [];
    const activePhase = input.activePhase ?? 1;
    const timeSpentSeconds = input.timeSpentSeconds ?? 0;

    const manifest: CodingChallenge | undefined =
      input.manifest || (challengeId ? repo.loadManifest(challengeId) : undefined);

    if (input.abortSignal?.aborted) return;

    // Gate 1: JVM_UNIT_TESTS
    yield { gate: 'JVM_UNIT_TESTS', status: 'RUNNING', progressPercent: 10, timestamp: Date.now() };

    const isRefactoring = manifest?.category === 'refactoring_kata' || manifest?.category === 'design_patterns';
    let sandboxResult: SandboxExecutionResponse;
    try {
      sandboxResult = await jvmRunner({ challengeId, files, activePhase, isRefactoring });
    } catch (err: any) {
      sandboxResult = {
        success: false, isCompilable: false, compilationTimeMs: 0, executionTimeMs: 0,
        totalDurationMs: 0, passedCount: 0, failedCount: 1, testResults: [],
        error: err?.message || 'Failed to execute JVM sandbox'
      };
    }

    const passedCount = sandboxResult.passedCount || 0;
    const failedCount = sandboxResult.failedCount || 0;
    const totalCount = sandboxResult.testResults?.length || (passedCount + failedCount);
    const testResultsPayload: EvaluationTestResultsPayload = { passed: passedCount, failed: failedCount, total: totalCount };
    const probeGate = evaluateAssertionProbeGate(manifest, sandboxResult);
    const testsPassed = Boolean(sandboxResult.isCompilable && failedCount === 0 && sandboxResult.success && probeGate.passed);

    if (!testsPassed) {
      if (input.abortSignal?.aborted) return;
      const probeFailed = !probeGate.passed && Boolean(sandboxResult.isCompilable && failedCount === 0 && sandboxResult.success);
      const failEval = {
        compilationStatus: { isCompilable: sandboxResult.isCompilable, syntaxErrors: sandboxResult.syntaxErrors || [] },
        virtualExecutionResult: { passCount: passedCount, failCount: failedCount, testCases: sandboxResult.testResults || [] },
        ...(sandboxResult.assertionProbe ? { assertionProbe: sandboxResult.assertionProbe } : {}),
        scoreBreakdown: { overallScore: 0, summaryReview: probeFailed ? probeGate.error! : (sandboxResult.error || 'Решение не прошло тесты в JVM песочнице.') }
      };
      repo.persistSubmission({ challengeId, userId, files, activePhase, status: 'FAILED', score: 0, evaluation: failEval, timeSpentSeconds });
      this.terminalVerdict = { status: 'FAILED', score: 0, evaluation: failEval, timeSpentSeconds };
      yield {
        gate: 'JVM_UNIT_TESTS', status: 'FAILED', progressPercent: 20,
        payload: {
          testResults: testResultsPayload,
          evaluation: failEval,
          ...(sandboxResult.assertionProbe ? { assertionProbe: sandboxResult.assertionProbe } : {}),
          ...(probeGate.code ? { code: probeGate.code } : {}),
          error: probeFailed ? probeGate.error! : (sandboxResult.error || (sandboxResult.isCompilable ? `${failedCount} test(s) failed` : 'Compilation failed'))
        },
        timestamp: Date.now()
      };
      return;
    }

    yield {
      gate: 'JVM_UNIT_TESTS', status: 'PASSED', progressPercent: 20, timestamp: Date.now(),
      payload: { testResults: testResultsPayload, ...(sandboxResult.assertionProbe ? { assertionProbe: sandboxResult.assertionProbe } : {}) }
    };
    if (input.abortSignal?.aborted) return;

    // Gate 2: AST_INVARIANTS & Static Analysis
    yield { gate: 'AST_INVARIANTS', status: 'RUNNING', progressPercent: 30, timestamp: Date.now() };
    const constraints = (input as any).structuralConstraints || (manifest as any)?.structuralConstraints || (manifest as any)?.designPatternContext?.structuralConstraints;
    const staticVerdict = await executeGate2StaticAnalysis(staticAnalyzer, files, {
      structuralConstraints: constraints,
      isRefactoring,
      enforceTestQuality: true
    });
    const astViolations: EvaluationAstViolation[] = summarizeAstViolations(staticVerdict);
    const qualityWarnings = summarizeQualityWarnings(staticVerdict);

    if (!staticVerdict.passed) {
      if (input.abortSignal?.aborted) return;
      const failure = buildGate2Failure(staticVerdict, astViolations);

      repo.persistSubmission({
        challengeId, userId, files, activePhase, status: 'FAILED', score: failure.score,
        evaluation: failure.evaluation,
        timeSpentSeconds
      });

      this.terminalVerdict = {
        status: 'FAILED', score: failure.score, evaluation: failure.evaluation, timeSpentSeconds
      };

      yield failure.event;
      return;
    }

    yield {
      gate: 'AST_INVARIANTS', status: 'PASSED', progressPercent: 40,
      payload: { astViolations: [], qualityWarnings },
      timestamp: Date.now()
    };
    if (input.abortSignal?.aborted) return;

    // Gate 3: MUTATION_TESTS
    yield { gate: 'MUTATION_TESTS', status: 'RUNNING', progressPercent: 50, timestamp: Date.now() };
    const mutants = manifest?.mutants;
    let mutationScorePayload: EvaluationMutationScorePayload | undefined;
    let gate3QualityFindings: TestQualityFinding[] = [];
    let mutationPassed = !(mutants && mutants.length > 0);
    let refactorResilienceProbe: RefactorResilienceProbeResult | undefined;

    if (mutants && mutants.length > 0) {
      const contractDefaults = resolveManifestMutationDefaults(manifest);
      const requiredScore = contractDefaults.requiredScore;
      const gradingContract = contractDefaults.gradingContract;
      refactorResilienceProbe = await runCandidateRefactorResilienceProbe({
        manifest, files, mutationRunner, fixturesDir: this.ports.refactorResilienceFixturesDir
      });
      try {
        const mutResult = await mutationRunner({
          challengeId,
          files,
          mutants,
          requiredScore,
          gradingContract,
          oracleDimensions: contractDefaults.oracleDimensions,
          skipPreScan: true
        });
        const totalMutants = mutResult?.totalMutants ?? 0;
        const hasZeroMutants = totalMutants <= 0;
        const mutScore = hasZeroMutants ? 0 : (mutResult?.mutationScore ?? 0);
        // Only map Gate 2 findings when the engine omitted the field entirely. An explicit empty
        // array from the legacy engine is intentional: the legacy contract must not carry
        // compiler-grade qualityFindings in mutationScore (locked by T06 dual-contract test).
        gate3QualityFindings = Array.isArray(mutResult?.qualityFindings)
          ? mutResult.qualityFindings
          : mapGate2QualityFindings(staticVerdict);
        mutationScorePayload = {
          killedMutants: mutResult?.killedCount ?? 0,
          totalMutants,
          percentage: mutScore,
          ...(sandboxResult.assertionProbe ? { assertionProbe: sandboxResult.assertionProbe } : {}),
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
          ...(gate3QualityFindings.length > 0 ? { qualityFindings: gate3QualityFindings } : {})
        };

        const failedExecution = hasZeroMutants || Boolean(mutResult?.error) || !mutResult?.passedThreshold;
        if (failedExecution) {
          mutationPassed = false;
          if (input.abortSignal?.aborted) return;
          const mutError = mutResult?.error
            || (hasZeroMutants
              ? 'Мутационный раннер не выполнил ни одного мутанта (0 мутантов)'
              : `Мутационное тестирование не пройдено (${mutScore}% < ${requiredScore}%)`);
          yield this.recordGate3Failure({
            repo, challengeId, userId, files, activePhase, timeSpentSeconds,
            sandboxResult, astViolations, mutationScorePayload, qualityFindings: gate3QualityFindings,
            score: mutScore, errorMessage: mutError
          });
          return;
        }
        mutationPassed = true;
      } catch (mutErr: any) {
        mutationPassed = false;
        console.warn('⚠️ Gate 3 mutation error:', mutErr?.message);
        if (input.abortSignal?.aborted) return;
        const fallbackPayload: EvaluationMutationScorePayload = mutationScorePayload ?? {
          killedMutants: 0,
          totalMutants: mutants.length,
          percentage: 0
        };
        const mutError = mutErr?.message
          ? `Ошибка мутационного раннера: ${mutErr.message}`
          : 'Ошибка выполнения мутационного тестирования';
        yield this.recordGate3Failure({
          repo, challengeId, userId, files, activePhase, timeSpentSeconds,
          sandboxResult, astViolations, mutationScorePayload: fallbackPayload, score: 0, errorMessage: mutError
        });
        return;
      }
    }

    yield {
      gate: 'MUTATION_TESTS',
      status: mutationPassed ? 'PASSED' : 'FAILED',
      progressPercent: 60,
      payload: {
        mutationScore: mutationScorePayload,
        ...(refactorResilienceProbe ? { refactorResilienceProbe } : {})
      },
      timestamp: Date.now()
    };
    if (input.abortSignal?.aborted) return;

    // Gate 4: AI_EVALUATION
    yield { gate: 'AI_EVALUATION', status: 'RUNNING', progressPercent: 70, timestamp: Date.now() };
    let aiEvaluationResult: any;
    let aiFeedbackPayload: EvaluationAiFeedbackPayload | undefined;

    try {
      const evaluationChallenge: CodingChallenge = manifest || {
        id: challengeId, slug: challengeId, title: challengeId, category: 'machine_coding', track: 'core',
        badge: '⚡ Machine Coding', difficulty: 'Senior', targetStack: 'Java 21 LTS',
        timeLimitMinutes: 60, shortDescription: challengeId, instructionsMarkdown: '', workspaceFiles: []
      };

      aiEvaluationResult = await llmJudge({
        challenge: evaluationChallenge, files, activePhase, timeSpentSeconds, sandboxResult, abortSignal: input.abortSignal, userId
      });

      aiFeedbackPayload = {
        score: Math.round(aiEvaluationResult.scoreBreakdown?.overallScore ?? 75),
        critique: aiEvaluationResult.scoreBreakdown?.summaryReview || 'Код успешно прошел архитектурный аудит.',
        positivePoints: aiEvaluationResult.architecturalCompliance?.modernJava21IdiomAdoption || [],
        missingPoints: [
          ...(aiEvaluationResult.architecturalCompliance?.springBootBestPracticesViolations || []),
          ...(aiEvaluationResult.concurrencyAnalysis?.findings?.map((f: any) => f.description) || [])
        ]
      };

      yield { gate: 'AI_EVALUATION', status: 'PASSED', progressPercent: 85, payload: { aiFeedback: aiFeedbackPayload }, timestamp: Date.now() };
    } catch (aiErr: any) {
      console.warn('⚠️ Gate 4 AI Evaluation error:', aiErr?.message);
      yield { gate: 'AI_EVALUATION', status: 'FAILED', progressPercent: 85, payload: { error: aiErr?.message || 'AI Evaluation error' }, timestamp: Date.now() };
      return;
    }

    if (input.abortSignal?.aborted) return;

    // Gate 5: PERSISTENCE
    yield { gate: 'PERSISTENCE', status: 'RUNNING', progressPercent: 90, timestamp: Date.now() };
    const aiScore = aiFeedbackPayload?.score ?? (testsPassed ? 75 : 0);
    const finalScore = mutationScorePayload ? Math.round(aiScore * 0.7 + mutationScorePayload.percentage * 0.3) : aiScore;
    const isPassed = testsPassed && staticVerdict.passed && mutationPassed && finalScore >= 70 && !aiEvaluationResult?.concurrencyAnalysis?.hasCarrierThreadPinning;
    const finalStatus = isPassed ? 'PASSED' : 'FAILED';

    const completeEval = {
      ...aiEvaluationResult,
      compilationStatus: aiEvaluationResult?.compilationStatus || { isCompilable: testsPassed, syntaxErrors: sandboxResult.syntaxErrors || [] },
      scoreBreakdown: aiEvaluationResult?.scoreBreakdown || {
        overallScore: finalScore,
        summaryReview: aiFeedbackPayload?.critique || ''
      }
    };

    try {
      repo.persistSubmission({
        challengeId, userId, files, activePhase, status: finalStatus, score: finalScore,
        evaluation: {
          sandboxResult, astViolations, mutationScore: mutationScorePayload,
          ...(refactorResilienceProbe ? { refactorResilienceProbe } : {}),
          ...(gate3QualityFindings.length > 0 ? { qualityFindings: gate3QualityFindings } : {}),
          aiFeedback: aiFeedbackPayload, aiEvaluationResult
        },
        timeSpentSeconds
      });

      this.terminalVerdict = { status: finalStatus, score: finalScore, evaluation: completeEval, timeSpentSeconds };

      yield {
        gate: 'PERSISTENCE', status: 'PASSED', progressPercent: 100,
        payload: {
          testResults: testResultsPayload,
          astViolations: astViolations.length > 0 ? astViolations : undefined,
          mutationScore: mutationScorePayload,
          aiFeedback: aiFeedbackPayload,
          evaluation: completeEval
        },
        timestamp: Date.now()
      };
    } catch (persistErr: any) {
      console.error('❌ Failed Gate 5 persistence:', persistErr?.message);
      yield { gate: 'PERSISTENCE', status: 'FAILED', progressPercent: 100, payload: { error: persistErr?.message || 'Persistence error' }, timestamp: Date.now() };
    }
  }
}
