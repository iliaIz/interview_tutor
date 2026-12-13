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
  sendCustomFrame?: (frame: any) => void;
}

export interface TelemetrySyncCustody {
  entityKey: string | null;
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

export function buildPracticeTelemetrySyncPayloads(input: PracticeTelemetrySyncInput): PracticeTelemetryFrame[] {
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
  return frames.filter((f): f is PracticeTelemetryFrame => Boolean(f));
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

  const entityKey = custody?.entityKey ?? null;
  const prevConnectedRef = useRef<boolean>(false);
  const prevEntityKeyRef = useRef<string | null>(entityKey);
  const lastSeenSandboxRef = useRef<SandboxExecutionResponse | null>(latestSandboxResult);
  const lastSeenMutationRef = useRef<MutationExecutionResponse | null>(latestMutationResult);
  const lastSeenReportRef = useRef<EvaluationResult | null>(activePracticeReport);
  const lastSeenTxRef = useRef<ScenarioEvaluationResult | null>(latestTxEvaluation);

  // Baseline reset on disconnect, initial connect, or entity switch so prior-challenge results are never re-emitted.
  useEffect(() => {
    if (!session.isConnected || !prevConnectedRef.current || prevEntityKeyRef.current !== entityKey) {
      prevConnectedRef.current = session.isConnected;
      prevEntityKeyRef.current = entityKey;
      lastSeenSandboxRef.current = latestSandboxResult;
      lastSeenMutationRef.current = latestMutationResult;
      lastSeenReportRef.current = activePracticeReport;
      lastSeenTxRef.current = latestTxEvaluation;
    }
  }, [session.isConnected, entityKey, latestSandboxResult, latestMutationResult, activePracticeReport, latestTxEvaluation]);

  const canSync = () => session.isConnected && (custody?.isBoundMatch ? custody.isBoundMatch() : true);

  useEffect(() => {
    if (!session.isConnected || latestSandboxResult === lastSeenSandboxRef.current) return;
    lastSeenSandboxRef.current = latestSandboxResult;
    if (!canSync()) return;
    const frame = buildSandboxTelemetryFrame(latestSandboxResult);
    if (frame) session.sendCustomFrame?.(frame);
  }, [session, latestSandboxResult, custody]);

  useEffect(() => {
    if (!session.isConnected || latestMutationResult === lastSeenMutationRef.current) return;
    lastSeenMutationRef.current = latestMutationResult;
    if (!canSync()) return;
    const frame = buildMutationTelemetryFrame(activePracticeChallenge, latestMutationResult);
    if (frame) session.sendCustomFrame?.(frame);
  }, [session, activePracticeChallenge, latestMutationResult, custody]);

  useEffect(() => {
    if (!session.isConnected || activePracticeReport === lastSeenReportRef.current) return;
    lastSeenReportRef.current = activePracticeReport;
    if (!canSync()) return;
    const frame = buildPracticeReportTelemetryFrame(activePracticeReport);
    if (frame) session.sendCustomFrame?.(frame);
  }, [session, activePracticeReport, custody]);

  useEffect(() => {
    if (!session.isConnected || latestTxEvaluation === lastSeenTxRef.current) return;
    lastSeenTxRef.current = latestTxEvaluation;
    if (!canSync()) return;
    const frame = buildTxTelemetryFrame(latestTxEvaluation);
    if (frame) session.sendCustomFrame?.(frame);
  }, [session, latestTxEvaluation, custody]);
}
