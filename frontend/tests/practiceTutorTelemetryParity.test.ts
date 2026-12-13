/**
 * practiceTutorTelemetryParity.test.ts
 * Spec 69 T4 (#266) Contract Test Suite:
 * - Pre-run vs partial-kill vs 100%-killed mutant telemetry parity across Text & Live Voice
 * - Gate 2 astViolations & Gate 4 summaryReview preservation in buildEvaluationReport & extractPracticeEvaluationReport
 * - Initial hydration through buildLivePracticeContext, buildPracticeSessionParams, resolveLiveSessionConfig & sendLiveSessionInit
 * - usePracticeVoiceTelemetrySync pure payload builders & fail-closed entity custody suppression
 */

import assert from 'assert';
import { buildEvaluationReport } from '../src/components/practice/evaluationReportBuilder';
import {
  extractPracticeEvaluationReport,
  resolvePracticeMutationSnapshot
} from '../src/components/practice/tutor/practiceTelemetryMapper';
import { buildLivePracticeContext } from '../src/components/practice/tutor/practiceContextBuilder';
import { buildPracticeSessionParams } from '../src/components/practice/tutor/practiceSessionParamsBuilder';
import { buildPracticeTelemetrySyncPayloads } from '../src/components/practice/tutor/usePracticeVoiceTelemetrySync';
import { resolveLiveSessionConfig } from '../src/audio/voiceConfigResolver';
import { sendLiveSessionInit } from '../src/audio/LiveTransportSupervisor';
import { useAppStore } from '../src/store/useAppStore';
import type { CodingChallenge, EvaluationResult, MutationExecutionResponse } from '../src/types/practice';
import type { InterviewConfig } from '../src/types/interviewConfig';

const BASE_CHALLENGE: CodingChallenge = {
  id: 'kata_tst_13',
  slug: 'kata-tst-13',
  title: 'TST-13: VIP Discount Boundary',
  category: 'testing_mutation',
  track: 'testing_mutation',
  badge: 'Testing',
  difficulty: 'Senior',
  targetStack: 'Java 21',
  timeLimitMinutes: 25,
  shortDescription: 'Boundary testing',
  instructionsMarkdown: 'Test VIP discount boundaries.',
  requiredMutationScore: 100,
  challengeMode: 'write_the_tests',
  mutants: [
    {
      id: 'm1',
      name: 'ConditionalsBoundaryMutator',
      description: 'Changed >= 5000 to > 5000',
      mutatorType: 'CONDITIONALS_BOUNDARY',
      file: 'src/main/java/DiscountEngine.java',
      line: 14,
      mutatedContent: 'if (amount > 5000) return applyVip();'
    },
    {
      id: 'm2',
      name: 'MathMutator',
      description: 'Replaced subtraction with addition',
      mutatorType: 'MATH',
      file: 'src/main/java/DiscountEngine.java',
      line: 19,
      mutatedContent: 'return amount + discount;'
    }
  ]
};

const INTERVIEW_CONFIG: InterviewConfig = {
  strategy: 'socratic_tutoring',
  voice: 'Aoede',
  maxProbes: 3,
  userGender: 'female',
  turnMode: 'auto',
  liveModel: 'gemini-live-v3',
  vadPauseMs: 1800,
  enableSilenceClarification: true,
  persona: 'staff_engineer',
  targetGrade: 'L5_SENIOR',
  strictness: 'standard',
  deepDive: false,
  liveCoaching: true
};

function makeAppState(overrides: Record<string, any> = {}) {
  const base = useAppStore.getState();
  return {
    ...base,
    activePracticeChallenge: BASE_CHALLENGE,
    practiceWorkspaceFiles: [
      { path: 'src/test/java/DiscountEngineTest.java', content: 'class DiscountEngineTest {}', readOnly: false, hidden: false }
    ],
    activeWorkspaceFileIndex: 0,
    activeTransactionLabScenarioId: null,
    latestSandboxResult: null,
    latestMutationResult: null,
    latestTxEvaluation: null,
    activePracticeReport: null,
    ...overrides
  };
}

function runTests(): void {
  console.log('🧪 Running Spec 69 T4 Practice Tutor Telemetry Parity Tests...\n');

  // (a) 100%-killed latestMutationResult yields survivingMutants === [] in Text & Voice
  {
    const killedAll: MutationExecutionResponse = {
      isMutationRun: true,
      baselinePassed: true,
      totalMutants: 2,
      killedCount: 2,
      survivedCount: 0,
      stillbornCount: 0,
      mutationScore: 100,
      passedThreshold: true,
      requiredScore: 100,
      executionTimeMs: 420,
      mutantResults: [
        { mutantId: 'm1', name: 'ConditionalsBoundaryMutator', file: 'DiscountEngine.java', line: 14, status: 'KILLED' },
        { mutantId: 'm2', name: 'MathMutator', file: 'DiscountEngine.java', line: 19, status: 'KILLED' }
      ]
    };

    const snap = resolvePracticeMutationSnapshot(BASE_CHALLENGE, killedAll);
    assert.deepStrictEqual(snap.survivingMutants, [], '100% kill snapshot MUST yield survivingMutants=[]');
    assert.strictEqual(snap.mutationTelemetry.hasRun, true);
    assert.strictEqual(snap.mutationTelemetry.mutationScore, 100);

    const textCtx = buildLivePracticeContext(
      makeAppState({ latestMutationResult: killedAll }),
      'testing',
      'middle_scaffold',
      2
    );
    assert.deepStrictEqual(textCtx.survivingMutants, [], 'Text context MUST clear survivingMutants on 100% kill');
    assert.strictEqual(textCtx.mutationTelemetry?.hasRun, true);
    assert.strictEqual(textCtx.mutationTelemetry?.killedCount, 2);

    const voiceParams = buildPracticeSessionParams({
      activePracticeChallenge: BASE_CHALLENGE,
      files: [{ path: 'src/test/java/DiscountEngineTest.java', content: 'class DiscountEngineTest {}', readOnly: false, hidden: false }],
      activeFileIndex: 0,
      interviewConfig: INTERVIEW_CONFIG,
      latestMutationResult: killedAll
    });
    assert.deepStrictEqual(voiceParams.survivingMutants, [], 'Voice params MUST clear survivingMutants on 100% kill');
    assert.strictEqual(voiceParams.mutationTelemetry?.hasRun, true);
    console.log('  ✅ (a) Passed: 100%-killed telemetry yields survivingMutants=[] across Text & Voice');
  }

  // (b) Partial kill yields strictly non-KILLED mutants enriched from catalog
  {
    const partialKill: MutationExecutionResponse = {
      isMutationRun: true,
      baselinePassed: true,
      totalMutants: 2,
      killedCount: 1,
      survivedCount: 1,
      stillbornCount: 0,
      mutationScore: 50,
      passedThreshold: false,
      requiredScore: 100,
      executionTimeMs: 510,
      mutantResults: [
        { mutantId: 'm1', name: 'ConditionalsBoundaryMutator', file: 'src/main/java/DiscountEngine.java', line: 14, status: 'KILLED' },
        { mutantId: 'm2', name: 'MathMutator', file: 'src/main/java/DiscountEngine.java', line: 19, status: 'SURVIVED' }
      ]
    };

    const textCtx = buildLivePracticeContext(
      makeAppState({ latestMutationResult: partialKill }),
      'testing',
      'middle_scaffold',
      2
    );
    assert.strictEqual(textCtx.survivingMutants?.length, 1, 'Killed mutant m1 must be excluded');
    assert.strictEqual(textCtx.survivingMutants?.[0].id, 'm2');
    assert.strictEqual(textCtx.survivingMutants?.[0].mutatedContent, 'return amount + discount;', 'Enriched from catalog');
    assert.strictEqual(textCtx.survivingMutants?.[0].description, 'Replaced subtraction with addition');

    const voiceParams = buildPracticeSessionParams({
      activePracticeChallenge: BASE_CHALLENGE,
      files: [{ path: 'src/test/java/DiscountEngineTest.java', content: 'class DiscountEngineTest {}', readOnly: false, hidden: false }],
      activeFileIndex: 0,
      interviewConfig: INTERVIEW_CONFIG,
      latestMutationResult: partialKill
    });
    assert.strictEqual(voiceParams.survivingMutants?.length, 1);
    assert.strictEqual(voiceParams.survivingMutants?.[0].id, 'm2');
    assert.strictEqual(voiceParams.survivingMutants?.[0].mutatedContent, 'return amount + discount;');

    const baselineFailed: MutationExecutionResponse = {
      isMutationRun: true,
      baselinePassed: false,
      totalMutants: 2,
      killedCount: 0,
      survivedCount: 0,
      stillbornCount: 0,
      mutationScore: 0,
      passedThreshold: false,
      requiredScore: 100,
      executionTimeMs: 120,
      mutantResults: []
    };
    const failedSnap = resolvePracticeMutationSnapshot(BASE_CHALLENGE, baselineFailed);
    assert.deepStrictEqual(failedSnap.survivingMutants, [], 'Baseline failure with empty mutantResults must not fabricate surviving catalog mutants');
    console.log('  ✅ (b) Passed: Partial kill filters strictly non-KILLED & enriches catalog metadata');
  }

  // (c) Pre-run (latestMutationResult === null) yields mutationTelemetry.hasRun === false
  {
    const textCtx = buildLivePracticeContext(
      makeAppState({ latestMutationResult: null }),
      'testing',
      'middle_scaffold',
      2
    );
    assert.strictEqual(textCtx.mutationTelemetry?.hasRun, false);
    assert.strictEqual(textCtx.mutationTelemetry?.requiredScore, 100);
    assert.strictEqual(textCtx.mutationTelemetry?.totalMutants, 2);
    assert.strictEqual(textCtx.survivingMutants?.length, 2, 'Pre-run preserves catalog targets');

    const voiceParams = buildPracticeSessionParams({
      activePracticeChallenge: BASE_CHALLENGE,
      files: [{ path: 'src/test/java/DiscountEngineTest.java', content: 'class DiscountEngineTest {}', readOnly: false, hidden: false }],
      activeFileIndex: 0,
      interviewConfig: INTERVIEW_CONFIG,
      latestMutationResult: null
    });
    assert.strictEqual(voiceParams.mutationTelemetry?.hasRun, false);
    assert.strictEqual(voiceParams.survivingMutants?.length, 2);
    console.log('  ✅ (c) Passed: Pre-run yields mutationTelemetry.hasRun === false');
  }

  // (d) Gate 2 astViolations & Gate 4 summaryReview propagation + session_init + telemetry sync custody
  {
    const gate2Payload = {
      astViolations: [
        { rule: 'no-tautology-assertion', line: 11, message: 'Tautology assertion detected (DiscountEngineTest.java:11)' }
      ],
      evaluation: {
        compilationStatus: { isCompilable: true, syntaxErrors: [] },
        astViolations: [
          { rule: 'no-tautology-assertion', line: 11, message: 'Tautology assertion detected (DiscountEngineTest.java:11)' }
        ],
        scoreBreakdown: {
          overallScore: 30,
          summaryReview: 'Нарушены инварианты качества тестов (Gate 2).'
        }
      },
      error: 'Нарушены инварианты качества тестов (Gate 2).'
    };

    const gate2Report: EvaluationResult = buildEvaluationReport(gate2Payload, {
      JVM_UNIT_TESTS: { gate: 'JVM_UNIT_TESTS', status: 'PASSED', progressPercent: 20, payload: { testResults: { passed: 2, failed: 0, total: 2 } } },
      AST_INVARIANTS: { gate: 'AST_INVARIANTS', status: 'FAILED', progressPercent: 40, payload: gate2Payload },
      MUTATION_TESTS: { gate: 'MUTATION_TESTS', status: 'PENDING', progressPercent: 0 },
      AI_EVALUATION: { gate: 'AI_EVALUATION', status: 'PENDING', progressPercent: 0 },
      PERSISTENCE: { gate: 'PERSISTENCE', status: 'PENDING', progressPercent: 0 }
    });

    assert.strictEqual(gate2Report.astViolations?.length, 1);
    assert.strictEqual(gate2Report.virtualExecutionResult.passCount, 2, 'Partial Gate 2 payload safely hydrates testCounts');
    assert.strictEqual(gate2Report.concurrencyAnalysis.hasCarrierThreadPinning, false);

    const textCtx = buildLivePracticeContext(
      makeAppState({ activePracticeReport: gate2Report }),
      'testing',
      'middle_scaffold',
      2
    );
    assert.strictEqual(textCtx.evaluationReport?.status, 'FAILED');
    assert.strictEqual(textCtx.evaluationReport?.overallScore, 30);
    assert.strictEqual(textCtx.evaluationReport?.astViolations?.[0].rule, 'no-tautology-assertion');
    assert.strictEqual(textCtx.evaluationReport?.astViolations?.[0].line, 11);

    const voiceParams = buildPracticeSessionParams({
      activePracticeChallenge: BASE_CHALLENGE,
      files: [{ path: 'src/test/java/DiscountEngineTest.java', content: 'class DiscountEngineTest {}', readOnly: false, hidden: false }],
      activeFileIndex: 0,
      interviewConfig: INTERVIEW_CONFIG,
      activePracticeReport: gate2Report
    });
    const resolvedConfig = resolveLiveSessionConfig(voiceParams, { globalConfig: INTERVIEW_CONFIG, runtimeConfig: null });
    const sentFrames: string[] = [];
    sendLiveSessionInit({ isOpen: () => true, send: (d: string) => sentFrames.push(d) } as any, resolvedConfig);
    const initFrame = JSON.parse(sentFrames[0]);
    assert.strictEqual(initFrame.evaluationReport?.overallScore, 30);
    assert.strictEqual(initFrame.evaluationReport?.astViolations?.[0].rule, 'no-tautology-assertion');
    assert.strictEqual(initFrame.mutationTelemetry?.hasRun, false);

    // Fallback when astViolations omitted but astSignalsSummary populated
    const summaryOnlyReport = extractPracticeEvaluationReport({
      ...gate2Report,
      astViolations: undefined,
      astSignalsSummary: ['Missing assertion on boundary return']
    });
    assert.strictEqual(summaryOnlyReport?.astViolations?.[0].rule, 'AST_INVARIANT');
    assert.strictEqual(summaryOnlyReport?.astViolations?.[0].message, 'Missing assertion on boundary return');

    // Sync payload helper & fail-closed entity custody suppression
    const allowedPayloads = buildPracticeTelemetrySyncPayloads({
      activePracticeChallenge: BASE_CHALLENGE,
      activePracticeReport: gate2Report,
      custody: { boundEntityKey: 'practice:kata_tst_13', liveEntityKey: 'practice:kata_tst_13' }
    });
    assert.strictEqual(allowedPayloads.length, 1);
    assert.strictEqual(allowedPayloads[0].type, 'practice_report_update');
    if (allowedPayloads[0].type === 'practice_report_update') {
      assert.strictEqual(allowedPayloads[0].evaluationReport.astViolations?.[0].rule, 'no-tautology-assertion');
      assert(allowedPayloads[0].summary.includes('no-tautology-assertion'));
    }

    const blockedPayloads = buildPracticeTelemetrySyncPayloads({
      activePracticeChallenge: BASE_CHALLENGE,
      activePracticeReport: gate2Report,
      custody: { boundEntityKey: 'practice:kata_tst_13', liveEntityKey: 'practice:kata_tst_14' }
    });
    assert.deepStrictEqual(blockedPayloads, [], 'Mismatched boundEntityKey !== liveEntityKey MUST suppress sync payloads');
    console.log('  ✅ (d) Passed: Gate 2/4 report propagation, session_init forwarding & entity custody guard');
  }

  console.log('\n🎉 ALL SPEC 69 T4 TELEMETRY PARITY CONTRACT TESTS PASSED!');
}

runTests();
