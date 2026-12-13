import type { TutorEvaluationReportSummary, TutorMutationTelemetry } from '@interview-prep/shared';
import type { ProxySession } from './liveSessionTypes';

/**
 * liveTelemetrySync.ts
 * Pure helpers for hydrating initial testing_mutation telemetry, formatting gate/mutant
 * prompt sections, and forwarding runtime sandbox/mutation/report frames to Gemini Live
 * strictly when idle (Spec 69 T3 / #265 <= 160L).
 */

export function hydrateTelemetryFromInit(target: any, rawInit: any): void {
  if (!target || !rawInit || typeof rawInit !== 'object') return;
  const ch = rawInit.challenge && typeof rawInit.challenge === 'object' ? rawInit.challenge : null;
  const survivingMutants = Array.isArray(rawInit.survivingMutants) ? rawInit.survivingMutants : ch?.survivingMutants;
  if (Array.isArray(survivingMutants)) target.survivingMutants = survivingMutants;

  const mutationTelemetry = rawInit.mutationTelemetry ?? ch?.mutationTelemetry;
  if (mutationTelemetry && typeof mutationTelemetry === 'object') target.mutationTelemetry = mutationTelemetry;

  const evaluationReport = rawInit.evaluationReport ?? ch?.evaluationReport;
  if (evaluationReport && typeof evaluationReport === 'object') target.evaluationReport = evaluationReport;
}

export function isSessionIdleForTelemetrySync(session: ProxySession): boolean {
  return Boolean(
    session.isSetupComplete &&
    session.hasCandidateResponded &&
    !session.isAiGenerating &&
    !session.isToolCallPending &&
    !session.awaitingToolSpeech &&
    !session.isUpstreamReconnecting &&
    session.fsm?.state !== 'AI_THINKING' &&
    session.fsm?.state !== 'AI_SPEAKING' &&
    session.upstreamTransport?.isUpstreamOpen()
  );
}

function formatReportSummaryText(report: TutorEvaluationReportSummary | undefined): string {
  if (!report || typeof report !== 'object') return '';
  const parts: string[] = [];
  const scorePart = typeof report.overallScore === 'number' ? `, Gate 4: ${Math.round(report.overallScore)}/100` : '';
  parts.push(`Статус сдачи: ${report.status || 'UNKNOWN'}${scorePart}`);
  if (report.summaryReview) parts.push(`Заключение: ${report.summaryReview}`);
  if (Array.isArray(report.astViolations) && report.astViolations.length > 0) {
    parts.push(
      'Gate 2 AST-нарушения:\n' +
      report.astViolations.slice(0, 5).map((v) => `• [${v.rule}]${v.line ? ` (строка ${v.line})` : ''}: ${v.message}`).join('\n')
    );
  }
  if (Array.isArray(report.concurrencyFindings) && report.concurrencyFindings.length > 0) {
    parts.push('Замечания по многопоточности:\n' + report.concurrencyFindings.slice(0, 3).map((f) => `• ${f}`).join('\n'));
  }
  return parts.join('\n');
}

export function applyRuntimeTelemetryUpdate(session: ProxySession, parsed: any): boolean {
  if (!parsed || typeof parsed !== 'object') return false;
  let contextText = '';

  if (parsed.type === 'sandbox_result_update') {
    const summary = typeof parsed.summary === 'string' ? parsed.summary.trim() : '';
    if (summary) { session.latestSandboxSummary = summary; contextText = `[ТЕЛЕМЕТРИЯ SANDBOX]:\n${summary}`; }
  } else if (parsed.type === 'mutation_result_update') {
    if (parsed.mutationTelemetry && typeof parsed.mutationTelemetry === 'object') session.mutationTelemetry = parsed.mutationTelemetry;
    if (Array.isArray(parsed.survivingMutants)) session.survivingMutants = parsed.survivingMutants;
    const summary = typeof parsed.summary === 'string' ? parsed.summary.trim() : '';
    if (summary) { session.latestMutationSummary = summary; contextText = `[ТЕЛЕМЕТРИЯ PITest]:\n${summary}`; }
  } else if (parsed.type === 'practice_report_update') {
    if (parsed.evaluationReport && typeof parsed.evaluationReport === 'object') session.evaluationReport = parsed.evaluationReport;
    const summary = (typeof parsed.summary === 'string' ? parsed.summary.trim() : '') || formatReportSummaryText(parsed.evaluationReport);
    if (summary) { session.latestReportSummary = summary; contextText = `[ОТЧЁТ ПРОВЕРКИ ГЕЙТОВ (GATE 2 / GATE 4)]:\n${summary}`; }
  } else return false;

  if (contextText && isSessionIdleForTelemetrySync(session)) {
    session.upstreamTransport!.sendUpstream(JSON.stringify({
      clientContent: {
        turns: [{ role: 'user', parts: [{ text: contextText }] }],
        turnComplete: false
      }
    }));
  }
  return true;
}

function formatMutantBullet(m: any, idx: number): string {
  const loc = m.file ? `${m.file}${m.line !== undefined ? `:${m.line}` : ''}` : `строка ${m.line ?? '?'}`;
  const desc = m.description ? ` — ${m.description}` : '';
  const mutated = m.mutatedContent ? `\n  Мутация: ${String(m.mutatedContent).slice(0, 260)}` : '';
  return `[Мутант #${idx + 1}] ${m.id || 'm'} (${m.name || 'Mutant'}) @ ${loc}${desc}${mutated}`;
}

export function buildPracticeTelemetryPromptSection(params: {
  mutationTelemetry?: TutorMutationTelemetry;
  survivingMutants?: any[];
  evaluationReport?: TutorEvaluationReportSummary;
}): string {
  const sections: string[] = [];
  const { mutationTelemetry, survivingMutants, evaluationReport } = params;

  if (evaluationReport && typeof evaluationReport === 'object') {
    sections.push(`=== ТЕКУЩИЙ ОТЧЁТ ПРОВЕРКИ ГЕЙТОВ (GATE 2 / GATE 4) ===\n${formatReportSummaryText(evaluationReport)}`);
  }

  if (mutationTelemetry && typeof mutationTelemetry === 'object') {
    if (!mutationTelemetry.hasRun) {
      const list = Array.isArray(survivingMutants) && survivingMutants.length > 0
        ? `\n${survivingMutants.map(formatMutantBullet).join('\n')}`
        : '';
      sections.push(`=== ЦЕЛЕВЫЕ МУТАНТЫ (ЕЩЁ НЕ ЗАПУСКАЛИСЬ) ===\nМутационное тестирование PITest ещё не запускалось.${list}`);
    } else {
      const survived = mutationTelemetry.survivedCount ?? 0;
      const stillborn = mutationTelemetry.stillbornCount ?? 0;
      const score = mutationTelemetry.mutationScore ?? 0;
      const req = mutationTelemetry.requiredScore ?? 100;
      const header = `=== СТАТУС МУТАЦИОННОГО ТЕСТИРОВАНИЯ (PITest) ===\nBaseline: ${mutationTelemetry.baselinePassed === false ? 'ПРОВАЛЕН' : 'ПРОЙДЕН'} | Скор: ${score}% (порог >= ${req}%) | Убито: ${mutationTelemetry.killedCount ?? 0}/${mutationTelemetry.totalMutants ?? 0} | Выжило: ${survived} | Stillborn: ${stillborn}`;
      if (survived === 0 && stillborn === 0 && mutationTelemetry.baselinePassed !== false) {
        sections.push(`${header}\n🏆 100% мутантов уничтожено! Если сдача отклонена — проверь Gate 2 (astViolations) и Gate 4 (overallScore / summaryReview) или вызови inspect_challenge_ground_truth.`);
      } else if (Array.isArray(survivingMutants) && survivingMutants.length > 0) {
        sections.push(`${header}\nВЫЖИВШИЕ / НЕУБИТЫЕ МУТАНТЫ:\n${survivingMutants.map(formatMutantBullet).join('\n')}`);
      } else {
        sections.push(header);
      }
    }
  } else if (Array.isArray(survivingMutants) && survivingMutants.length > 0) {
    sections.push(`=== ВЫЖИВШИЕ МУТАНТЫ (НЕУБИТЫЕ ТЕСТАМИ) ===\n${survivingMutants.map(formatMutantBullet).join('\n')}`);
  }

  return sections.length > 0 ? `\n\n${sections.join('\n\n')}` : '';
}
