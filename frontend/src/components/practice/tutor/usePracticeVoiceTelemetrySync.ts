/**
 * usePracticeVoiceTelemetrySync.ts
 * Reactive telemetry synchronization for practice test runs, PITest mutations, Gate 2/4 reports, and Transaction Lab.
 * Decoupled from PracticeVoiceContext to maintain cognitive bounding (Rule 8: <= 350 lines).
 */

import { useEffect, useRef } from 'react';
import type { TutorEvaluationReportSummary, TutorMutationTelemetry } from '@interview-prep/shared/tutor';
import { useAppStore } from '../../../store/useAppStore';
import type {
  CodingChallenge,
  EvaluationResult,
  MutantDefinition,
  MutantResult,
  MutationExecutionResponse,
  SandboxExecutionResponse
} from '../../../types/practice';
import type { ScenarioEvaluationResult } from '../../../types/transactionLab';
import {
  extractPracticeEvaluationReport,
  formatEvaluationReportVoiceSummary,
  resolvePracticeMutationSnapshot
} from './practiceTelemetryMapper';

export interface LiveVoiceFrameSender {
  isConnected: boolean;
  voiceState?: string;
  sendCustomFrame?: (frame: any) => void;
}

export interface TelemetrySyncCustody {
  entityKey: string | null;
  arena?: string | null;
  connectEpoch?: number;
  isTransportReady?: boolean;
  isBoundMatch?: () => boolean;
}

export interface PracticeTelemetrySyncInput {
  activePracticeChallenge?: CodingChallenge | null;
  latestSandboxResult?: SandboxExecutionResponse | null;
  latestMutationResult?: MutationExecutionResponse | null;
  activePracticeReport?: EvaluationResult | null;
  latestTxEvaluation?: ScenarioEvaluationResult | null;
  custody?: {
    boundEntityKey: string | null;
    liveEntityKey: string | null;
    isBoundMatch?: () => boolean;
  };
}

export type PracticeTelemetryFrame =
  | { type: 'sandbox_result_update'; summary: string }
  | {
      type: 'mutation_result_update';
      summary: string;
      mutationTelemetry: TutorMutationTelemetry;
      survivingMutants: Array<MutantDefinition | MutantResult> | undefined;
    }
  | { type: 'practice_report_update'; evaluationReport: TutorEvaluationReportSummary; summary: string }
  | { type: 'tx_evaluation_update'; summary: string };

export function buildSandboxTelemetryFrame(
  res?: SandboxExecutionResponse | null
): { type: 'sandbox_result_update'; summary: string } | null {
  if (!res) return null;
  let summary = '';
  if (!res.isCompilable) {
    const err = res.syntaxErrors?.[0]?.errorMessage || res.error || 'Ошибка компиляции';
    summary = `❌ [ОШИБКА КОМПИЛЯЦИИ]: ${err}`;
  } else {
    const tests = res.testResults || [];
    const failed = tests.filter((t) => t.status !== 'PASSED');
    if (failed.length > 0) {
      summary =
        `❌ [ТЕСТЫ ПРОВАЛЕНЫ (${failed.length}/${tests.length})]:\n` +
        failed.slice(0, 3).map((t) => `• [${t.testName}] ${t.failureReason || 'провален'}`).join('\n');
    } else {
      summary = `✅ [ВСЕ UNIT-ТЕСТЫ ПРОШЛИ УСПЕШНО] (${tests.length}/${tests.length})`;
    }
    if (res.concurrencyHarness?.deadlockDetected) {
      summary += '\n⚠️ [КРИТИЧЕСКАЯ ОШИБКА]: Обнаружен взаимный дедлок потоков (Deadlock Detected).';
    }
    if (res.concurrencyHarness?.raceConditionDetected) {
      summary += '\n⚠️ [ВНИМАНИЕ]: Обнаружено состояние гонки данных (Race Condition).';
    }
  }
  return summary ? { type: 'sandbox_result_update', summary } : null;
}

export function buildMutationTelemetryFrame(
  challenge: Pick<CodingChallenge, 'mutants' | 'mutantsCount' | 'requiredMutationScore'> | null | undefined,
  res?: MutationExecutionResponse | null
): Extract<PracticeTelemetryFrame, { type: 'mutation_result_update' }> | null {
  if (!res) return null;
  const { mutationTelemetry, survivingMutants } = resolvePracticeMutationSnapshot(challenge, res);
  const stillborn = mutationTelemetry.stillbornCount ?? 0;
  let summary = '';

  if (!res.baselinePassed) {
    summary = `⚠️ [PITest Baseline Failed]: Тесты не прошли на исходном коде: ${res.error || 'ошибка'}`;
  } else if (res.survivedCount === 0 && stillborn === 0) {
    summary = `🏆 [PITest: ВСЕ МУТАНТЫ УНИЧТОЖЕНЫ!]: Скор 100% (${res.killedCount}/${res.totalMutants}), порог пройден.`;
  } else {
    const req = mutationTelemetry.requiredScore ?? res.requiredScore;
    summary = `⚠️ [РЕЗУЛЬТАТЫ PITest]: Скор ${res.mutationScore.toFixed(0)}% (порог >= ${req}%). Убито: ${res.killedCount}/${res.totalMutants}, выжило: ${res.survivedCount}, stillborn: ${stillborn}.`;
    if (Array.isArray(survivingMutants) && survivingMutants.length > 0) {
      summary +=
        '\nНеубитые мутанты:\n' +
        survivingMutants
          .slice(0, 3)
          .map((m: any) => `• Строка ${m.line}: ${m.name} (${m.description || m.mutatorType || m.status || 'мутация'})`)
          .join('\n');
    }
  }

  return { type: 'mutation_result_update', summary, mutationTelemetry, survivingMutants };
}

export function buildPracticeReportTelemetryFrame(
  report?: EvaluationResult | null
): Extract<PracticeTelemetryFrame, { type: 'practice_report_update' }> | null {
  const evaluationReport = extractPracticeEvaluationReport(report);
  if (!evaluationReport) return null;
  return {
    type: 'practice_report_update',
    evaluationReport,
    summary: formatEvaluationReportVoiceSummary(evaluationReport)
  };
}

export function buildTxTelemetryFrame(
  txEval?: ScenarioEvaluationResult | null
): { type: 'tx_evaluation_update'; summary: string } | null {
  if (!txEval) return null;
  let summary = '';
  if (txEval.isPassed) {
    summary = `🏆 [ТРАНЗАКЦИИ: READY FOR PRODUCTION]: Оценка ${txEval.overallScore}/100. Все аномалии устранены.`;
  } else {
    summary = `⚠️ [ДЕФЕКТЫ ТРАНЗАКЦИЙ (${txEval.overallScore}/100)]:\n${txEval.summary}`;
    const methodViolations = Object.values(txEval.methodResults || {})
      .flatMap((m) => m.violations.map((v) => `• Метод ${m.methodId}: ${v}`))
      .slice(0, 3);
    if (methodViolations.length > 0) summary += '\n' + methodViolations.join('\n');
  }
  return summary ? { type: 'tx_evaluation_update', summary } : null;
}

export type PracticeTelemetryFrameType =
  | 'sandbox_result_update'
  | 'mutation_result_update'
  | 'practice_report_update'
  | 'tx_evaluation_update';

export function shouldEmitTelemetryForArena(
  entityKey: string | null | undefined,
  frameType: PracticeTelemetryFrameType
): boolean {
  if (!entityKey) return false;
  if (entityKey.startsWith('practice_tx:')) {
    return frameType === 'tx_evaluation_update';
  }
  if (entityKey.startsWith('practice:')) {
    return (
      frameType === 'sandbox_result_update' ||
      frameType === 'mutation_result_update' ||
      frameType === 'practice_report_update'
    );
  }
  return false;
}

export function buildPracticeTelemetrySyncPayloads(input: PracticeTelemetrySyncInput): PracticeTelemetryFrame[] {
  const entityKey = input.custody?.liveEntityKey ?? null;
  if (input.custody) {
    const { boundEntityKey, liveEntityKey, isBoundMatch } = input.custody;
    if (!boundEntityKey || !liveEntityKey || boundEntityKey !== liveEntityKey) return [];
    if (isBoundMatch && !isBoundMatch()) return [];
  }
  const frames: Array<PracticeTelemetryFrame | null> = [
    buildSandboxTelemetryFrame(input.latestSandboxResult),
    buildMutationTelemetryFrame(input.activePracticeChallenge, input.latestMutationResult),
    buildPracticeReportTelemetryFrame(input.activePracticeReport),
    buildTxTelemetryFrame(input.latestTxEvaluation)
  ];
  return frames.filter(
    (f): f is PracticeTelemetryFrame =>
      Boolean(f) && (!input.custody || shouldEmitTelemetryForArena(entityKey, f.type))
  );
}

export interface TelemetrySyncSnapshot {
  session: LiveVoiceFrameSender;
  custody?: TelemetrySyncCustody;
  activePracticeChallenge?: CodingChallenge | null;
  latestSandboxResult?: SandboxExecutionResponse | null;
  latestMutationResult?: MutationExecutionResponse | null;
  activePracticeReport?: EvaluationResult | null;
  latestTxEvaluation?: ScenarioEvaluationResult | null;
}

export function createPracticeTelemetrySyncController(initial?: Partial<TelemetrySyncSnapshot>) {
  let prevConnected = false;
  let prevEntityKey: string | null = initial?.custody?.entityKey ?? null;
  let prevConnectEpoch = initial?.custody?.connectEpoch ?? 0;
  let lastSeenSandbox: SandboxExecutionResponse | null = initial?.latestSandboxResult ?? null;
  let lastSeenMutation: MutationExecutionResponse | null = initial?.latestMutationResult ?? null;
  let lastSeenReport: EvaluationResult | null = initial?.activePracticeReport ?? null;
  let lastSeenTx: ScenarioEvaluationResult | null = initial?.latestTxEvaluation ?? null;

  const isTransportReady = (session: LiveVoiceFrameSender, custody?: TelemetrySyncCustody): boolean =>
    custody?.isTransportReady ??
    Boolean(
      session.isConnected &&
        session.voiceState !== 'CONNECTING' &&
        session.voiceState !== 'IDLE' &&
        session.voiceState !== 'ERROR'
    );

  const resetBaselineIfNeeded = (snap: TelemetrySyncSnapshot): void => {
    const entityKey = snap.custody?.entityKey ?? null;
    const connectEpoch = snap.custody?.connectEpoch ?? 0;
    if (
      !snap.session.isConnected ||
      !prevConnected ||
      prevEntityKey !== entityKey ||
      prevConnectEpoch !== connectEpoch
    ) {
      prevConnected = snap.session.isConnected;
      prevEntityKey = entityKey;
      prevConnectEpoch = connectEpoch;
      lastSeenSandbox = snap.latestSandboxResult ?? null;
      lastSeenMutation = snap.latestMutationResult ?? null;
      lastSeenReport = snap.activePracticeReport ?? null;
      lastSeenTx = snap.latestTxEvaluation ?? null;
    }
  };

  const canSync = (snap: TelemetrySyncSnapshot, frameType: PracticeTelemetryFrameType): boolean => {
    if (!isTransportReady(snap.session, snap.custody)) return false;
    if (snap.custody?.isBoundMatch && !snap.custody.isBoundMatch()) return false;
    return shouldEmitTelemetryForArena(snap.custody?.entityKey ?? null, frameType);
  };

  const sync = (snap: TelemetrySyncSnapshot): void => {
    resetBaselineIfNeeded(snap);
    if (!snap.session.isConnected) return;

    const sandbox = snap.latestSandboxResult ?? null;
    if (sandbox !== lastSeenSandbox && canSync(snap, 'sandbox_result_update')) {
      lastSeenSandbox = sandbox;
      const frame = buildSandboxTelemetryFrame(sandbox);
      if (frame) snap.session.sendCustomFrame?.(frame);
    }

    const mutation = snap.latestMutationResult ?? null;
    if (mutation !== lastSeenMutation && canSync(snap, 'mutation_result_update')) {
      lastSeenMutation = mutation;
      const frame = buildMutationTelemetryFrame(snap.activePracticeChallenge, mutation);
      if (frame) snap.session.sendCustomFrame?.(frame);
    }

    const report = snap.activePracticeReport ?? null;
    if (report !== lastSeenReport && canSync(snap, 'practice_report_update')) {
      lastSeenReport = report;
      const frame = buildPracticeReportTelemetryFrame(report);
      if (frame) snap.session.sendCustomFrame?.(frame);
    }

    const txEval = snap.latestTxEvaluation ?? null;
    if (txEval !== lastSeenTx && canSync(snap, 'tx_evaluation_update')) {
      lastSeenTx = txEval;
      const frame = buildTxTelemetryFrame(txEval);
      if (frame) snap.session.sendCustomFrame?.(frame);
    }
  };

  return {
    resetBaselineIfNeeded,
    sync,
    getLastSeen: () => ({
      sandbox: lastSeenSandbox,
      mutation: lastSeenMutation,
      report: lastSeenReport,
      tx: lastSeenTx
    })
  };
}

export function usePracticeVoiceTelemetrySync(
  session: LiveVoiceFrameSender,
  custody?: TelemetrySyncCustody
): void {
  const activePracticeChallenge = useAppStore((s) => s.activePracticeChallenge);
  const latestSandboxResult = useAppStore((s) => s.latestSandboxResult);
  const latestMutationResult = useAppStore((s) => s.latestMutationResult);
  const activePracticeReport = useAppStore((s) => s.activePracticeReport);
  const latestTxEvaluation = useAppStore((s) => s.latestTxEvaluation);

  const controllerRef = useRef<ReturnType<typeof createPracticeTelemetrySyncController> | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createPracticeTelemetrySyncController({
      custody,
      latestSandboxResult,
      latestMutationResult,
      activePracticeReport,
      latestTxEvaluation
    });
  }

  useEffect(() => {
    controllerRef.current?.sync({
      session,
      custody,
      activePracticeChallenge,
      latestSandboxResult,
      latestMutationResult,
      activePracticeReport,
      latestTxEvaluation
    });
  }, [
    session,
    session.isConnected,
    session.voiceState,
    custody,
    activePracticeChallenge,
    latestSandboxResult,
    latestMutationResult,
    activePracticeReport,
    latestTxEvaluation
  ]);
}
