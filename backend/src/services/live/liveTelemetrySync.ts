import type { TutorEvaluationReportSummary, TutorMutationTelemetry } from '@interview-prep/shared';
import type { ProxySession } from './liveSessionTypes';

/**
 * liveTelemetrySync.ts
 * Pure helpers for hydrating initial testing_mutation telemetry, formatting gate/mutant
 * prompt sections, and queuing/flushing runtime sandbox/mutation/report frames to
 * Gemini Live strictly when idle (Spec 69 <= 180L).
 */

const MAX_PENDING_TELEMETRY_SYNCS = 4;

const clip = (val: unknown, max: number): string => (typeof val === 'string' ? val.trim().slice(0, max) : '');
const filterMutants = (list: unknown): any[] =>
  (Array.isArray(list) ? list.filter((m): m is Record<string, any> => Boolean(m && typeof m === 'object')) : []);

function buildClientContentFrame(text: string): string {
  return JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: false } });
}

export function hydrateTelemetryFromInit(target: any, rawInit: any): void {
  if (!target || !rawInit || typeof rawInit !== 'object') return;
  const ch = rawInit.challenge && typeof rawInit.challenge === 'object' ? rawInit.challenge : null;
  const survivingMutants = Array.isArray(rawInit.survivingMutants) ? rawInit.survivingMutants : ch?.survivingMutants;
  if (Array.isArray(survivingMutants)) target.survivingMutants = filterMutants(survivingMutants);

  const mutationTelemetry = rawInit.mutationTelemetry ?? ch?.mutationTelemetry;
  if (mutationTelemetry && typeof mutationTelemetry === 'object') target.mutationTelemetry = mutationTelemetry;

  const evaluationReport = rawInit.evaluationReport ?? ch?.evaluationReport;
  if (evaluationReport && typeof evaluationReport === 'object') target.evaluationReport = evaluationReport;
}

export function isSessionIdleForTelemetrySync(session: ProxySession): boolean {
  return Boolean(
    session.isSetupComplete &&
    session.hasCandidateResponded &&
    !session.isTerminated &&
    !session.isAiGenerating &&
    !session.isToolCallPending &&
    !session.awaitingToolSpeech &&
    !session.isUpstreamReconnecting &&
    !session.upstreamTransport?.isHandoffActive?.() &&
    (!session.fsm || session.fsm.state === 'CANDIDATE_LISTENING') &&
    session.upstreamTransport?.isUpstreamOpen()
  );
}

function formatReportSummaryText(report: TutorEvaluationReportSummary | undefined): string {
  if (!report || typeof report !== 'object') return '';
  const parts: string[] = [];
  const scorePart = typeof report.overallScore === 'number' ? `, Gate 4: ${Math.round(report.overallScore)}/100` : '';
  parts.push(`Статус сдачи: ${report.status || 'UNKNOWN'}${scorePart}`);
  const review = clip(report.summaryReview, 500);
  if (review) parts.push(`Заключение: ${review}`);
  const astList = Array.isArray(report.astViolations) ? report.astViolations.filter((v): v is NonNullable<typeof v> => Boolean(v && typeof v === 'object')) : [];
  if (astList.length > 0) {
    parts.push('Gate 2 AST-нарушения:\n' + astList.slice(0, 5).map((v) => `• [${v.rule || 'rule'}]${v.line ? ` (строка ${v.line})` : ''}: ${clip(v.message, 200)}`).join('\n'));
  }
  const concList = Array.isArray(report.concurrencyFindings) ? report.concurrencyFindings.filter((f): f is string => typeof f === 'string' && f.trim().length > 0) : [];
  if (concList.length > 0) parts.push('Замечания по многопоточности:\n' + concList.slice(0, 3).map((f) => `• ${clip(f, 200)}`).join('\n'));
  return parts.join('\n');
}

function upsertPendingTelemetry(session: ProxySession, key: string, text: string): void {
  const queue = session.pendingTelemetrySyncs ?? (session.pendingTelemetrySyncs = []);
  const idx = queue.findIndex((item) => item.key === key);
  if (idx >= 0) { queue[idx] = { key, text }; return; }
  if (queue.length >= MAX_PENDING_TELEMETRY_SYNCS) queue.shift();
  queue.push({ key, text });
}

export function flushPendingTelemetrySync(session: ProxySession): number {
  if (!isSessionIdleForTelemetrySync(session) || !session.pendingTelemetrySyncs?.length) return 0;
  const drained = session.pendingTelemetrySyncs.splice(0, session.pendingTelemetrySyncs.length);
  const combined = drained.map((item) => item.text).filter(Boolean).join('\n\n');
  if (!combined) return 0;
  if (!session.upstreamTransport!.sendUpstream(buildClientContentFrame(combined))) {
    session.pendingTelemetrySyncs.unshift(...drained.slice(-MAX_PENDING_TELEMETRY_SYNCS));
    return 0;
  }
  return drained.length;
}

export function applyRuntimeTelemetryUpdate(session: ProxySession, parsed: any): boolean {
  if (!parsed || typeof parsed !== 'object') return false;
  let contextText = '';

  if (parsed.type === 'sandbox_result_update') {
    const summary = clip(parsed.summary, 1200);
    if (summary) { session.latestSandboxSummary = summary; contextText = `[ТЕЛЕМЕТРИЯ SANDBOX]:\n${summary}`; }
  } else if (parsed.type === 'mutation_result_update') {
    if (parsed.mutationTelemetry && typeof parsed.mutationTelemetry === 'object') session.mutationTelemetry = parsed.mutationTelemetry;
    if (Array.isArray(parsed.survivingMutants)) session.survivingMutants = filterMutants(parsed.survivingMutants);
    const summary = clip(parsed.summary, 1200);
    if (summary) { session.latestMutationSummary = summary; contextText = `[ТЕЛЕМЕТРИЯ PITest]:\n${summary}`; }
  } else if (parsed.type === 'practice_report_update') {
    if (parsed.evaluationReport && typeof parsed.evaluationReport === 'object') session.evaluationReport = parsed.evaluationReport;
    const summary = clip(parsed.summary, 1200) || formatReportSummaryText(parsed.evaluationReport);
    if (summary) { session.latestReportSummary = summary; contextText = `[ОТЧЁТ ПРОВЕРКИ ГЕЙТОВ (GATE 2 / GATE 4)]:\n${summary}`; }
  } else return false;

  if (contextText) {
    if (isSessionIdleForTelemetrySync(session)) {
      if (session.pendingTelemetrySyncs?.length) {
        session.pendingTelemetrySyncs = session.pendingTelemetrySyncs.filter((item) => item.key !== parsed.type);
      }
      session.upstreamTransport!.sendUpstream(buildClientContentFrame(contextText));
    } else {
      upsertPendingTelemetry(session, parsed.type, contextText);
    }
  }
  return true;
}

function formatMutantBullet(m: any, idx: number): string {
  const loc = m.file ? `${m.file}${m.line !== undefined ? `:${m.line}` : ''}` : `строка ${m.line ?? '?'}`;
  const descText = clip(m.description, 200);
  const desc = descText ? ` — ${descText}` : '';
  const mutatedText = m.mutatedContent != null ? String(m.mutatedContent).slice(0, 240) : '';
  const mutated = mutatedText ? `\n  Мутация: ${mutatedText}` : '';
  return `[Мутант #${idx + 1}] ${m.id || 'm'} (${m.name || 'Mutant'}) @ ${loc}${desc}${mutated}`;
}

export function buildPracticeTelemetryPromptSection(params: {
  mutationTelemetry?: TutorMutationTelemetry;
  survivingMutants?: any[];
  evaluationReport?: TutorEvaluationReportSummary;
}): string {
  const sections: string[] = [];
  const { mutationTelemetry, survivingMutants, evaluationReport } = params;
  const cappedMutants = filterMutants(survivingMutants).slice(0, 10);

  if (evaluationReport && typeof evaluationReport === 'object') {
    sections.push(`=== ТЕКУЩИЙ ОТЧЁТ ПРОВЕРКИ ГЕЙТОВ (GATE 2 / GATE 4) ===\n${formatReportSummaryText(evaluationReport)}`);
  }

  if (mutationTelemetry && typeof mutationTelemetry === 'object') {
    if (!mutationTelemetry.hasRun) {
      const list = cappedMutants.length > 0 ? `\n${cappedMutants.map(formatMutantBullet).join('\n')}` : '';
      sections.push(`=== ЦЕЛЕВЫЕ МУТАНТЫ (ЕЩЁ НЕ ЗАПУСКАЛИСЬ) ===\nМутационное тестирование PITest ещё не запускалось.${list}`);
    } else {
      const survived = mutationTelemetry.survivedCount ?? 0;
      const stillborn = mutationTelemetry.stillbornCount ?? 0;
      const score = mutationTelemetry.mutationScore ?? 0;
      const req = mutationTelemetry.requiredScore ?? 100;
      const header = `=== СТАТУС МУТАЦИОННОГО ТЕСТИРОВАНИЯ (PITest) ===\nBaseline: ${mutationTelemetry.baselinePassed === false ? 'ПРОВАЛЕН' : 'ПРОЙДЕН'} | Скор: ${score}% (порог >= ${req}%) | Убито: ${mutationTelemetry.killedCount ?? 0}/${mutationTelemetry.totalMutants ?? 0} | Выжило: ${survived} | Stillborn: ${stillborn}`;
      if (survived === 0 && stillborn === 0 && mutationTelemetry.baselinePassed !== false) {
        sections.push(`${header}\n🏆 100% мутантов уничтожено! Если сдача отклонена — проверь Gate 2 (astViolations) и Gate 4 (overallScore / summaryReview) или вызови inspect_challenge_ground_truth.`);
      } else if (cappedMutants.length > 0) {
        sections.push(`${header}\nВЫЖИВШИЕ / НЕУБИТЫЕ МУТАНТЫ:\n${cappedMutants.map(formatMutantBullet).join('\n')}`);
      } else {
        sections.push(header);
      }
    }
  } else if (cappedMutants.length > 0) {
    sections.push(`=== ВЫЖИВШИЕ МУТАНТЫ (НЕУБИТЫЕ ТЕСТАМИ) ===\n${cappedMutants.map(formatMutantBullet).join('\n')}`);
  }

  return sections.length > 0 ? `\n\n${sections.join('\n\n')}` : '';
}
