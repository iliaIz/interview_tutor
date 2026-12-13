/**
 * practiceTelemetryMapper.ts
 * Shared pure telemetry mapper for Practice Text Tutor and Live Voice (Spec 69 T4 / #266 <= 160L).
 */

import type { TutorAstViolation, TutorEvaluationReportSummary, TutorMutationTelemetry } from '@interview-prep/shared/tutor';
import type { CodingChallenge, EvaluationResult, MutantDefinition, MutantResult, MutationExecutionResponse } from '../../../types/practice';
import { resolveEvaluationPassStatus } from '../evaluationReportBuilder';
import { resolveRequiredMutationScore } from '../mutationPolicy';

export interface PracticeMutationSnapshot {
  mutationTelemetry: TutorMutationTelemetry;
  survivingMutants: Array<MutantDefinition | MutantResult> | undefined;
}

/**
 * Resolves honest mutation gate telemetry and active non-killed mutants.
 * Pre-run yields `hasRun: false` with catalog targets; 100%-killed yields `survivingMutants: []`.
 */
export function resolvePracticeMutationSnapshot(
  challenge?: Pick<CodingChallenge, 'mutants' | 'mutantsCount' | 'requiredMutationScore'> | null,
  latestMutationResult?: MutationExecutionResponse | null
): PracticeMutationSnapshot {
  const requiredScore = resolveRequiredMutationScore(challenge);
  if (!latestMutationResult) {
    return {
      mutationTelemetry: {
        hasRun: false,
        requiredScore,
        totalMutants: challenge?.mutants?.length ?? challenge?.mutantsCount ?? 0
      },
      survivingMutants: challenge?.mutants
    };
  }

  const stillbornCount = latestMutationResult.stillbornCount ?? 0;
  const mutationTelemetry: TutorMutationTelemetry = {
    hasRun: true,
    baselinePassed: latestMutationResult.baselinePassed,
    mutationScore: latestMutationResult.mutationScore,
    requiredScore: latestMutationResult.requiredScore ?? requiredScore,
    killedCount: latestMutationResult.killedCount,
    survivedCount: latestMutationResult.survivedCount,
    stillbornCount,
    totalMutants: latestMutationResult.totalMutants
  };

  if (latestMutationResult.baselinePassed && latestMutationResult.survivedCount === 0 && stillbornCount === 0) {
    return { mutationTelemetry, survivingMutants: [] };
  }

  const catalogById = new Map<string, MutantDefinition>();
  for (const m of challenge?.mutants || []) {
    if (m?.id) catalogById.set(m.id, m);
  }

  const rawResults = Array.isArray(latestMutationResult.mutantResults) ? latestMutationResult.mutantResults : [];
  const nonKilled = rawResults
    .filter((m) => (m?.status as string) !== 'KILLED')
    .map((m) => {
      const mId = m.mutantId || m.id || '';
      const catalog = (mId ? catalogById.get(mId) : undefined) || (m.id ? catalogById.get(m.id) : undefined);
      return {
        ...catalog,
        ...m,
        id: mId || catalog?.id || '',
        mutantId: m.mutantId || mId || catalog?.id || '',
        name: m.name || catalog?.name || 'Mutant',
        description: m.description || catalog?.description,
        mutatorType: m.mutatorType || catalog?.mutatorType,
        file: m.file || catalog?.file || '',
        line: m.line ?? catalog?.line ?? 0,
        mutatedContent: m.mutatedContent || catalog?.mutatedContent
      };
    });

  return { mutationTelemetry, survivingMutants: nonKilled };
}

/**
 * Projects Gate 2 AST violations, Gate 4 overallScore/summaryReview, and concurrency findings.
 */
export function extractPracticeEvaluationReport(
  activePracticeReport?: EvaluationResult | null
): TutorEvaluationReportSummary | undefined {
  if (!activePracticeReport) return undefined;

  const rawViolations = Array.isArray(activePracticeReport.astViolations) ? activePracticeReport.astViolations : [];
  let astViolations: TutorAstViolation[] | undefined;
  if (rawViolations.length > 0) {
    astViolations = rawViolations
      .filter((v) => v && (v.message || v.rule))
      .map((v) => {
        const line = typeof v.line === 'number' ? v.line : typeof v.lineNumber === 'number' ? v.lineNumber : undefined;
        return { rule: v.rule || 'AST_INVARIANT', ...(line !== undefined ? { line } : {}), message: v.message || v.rule };
      });
  } else if (Array.isArray(activePracticeReport.astSignalsSummary) && activePracticeReport.astSignalsSummary.length > 0) {
    astViolations = activePracticeReport.astSignalsSummary
      .map((msg) => (typeof msg === 'string' ? msg.trim() : ''))
      .filter(Boolean)
      .map((message) => ({ rule: 'AST_INVARIANT', message }));
  }

  const rawFindings = activePracticeReport.concurrencyAnalysis?.findings;
  const concurrencyFindings = Array.isArray(rawFindings) && rawFindings.length > 0
    ? rawFindings
        .map((f: any) => (typeof f === 'string' ? f.trim() : f?.description ? `[${f.category || 'CONCURRENCY'}] ${f.location || 'workspace'}: ${f.description}` : ''))
        .filter(Boolean)
    : undefined;

  return {
    status: resolveEvaluationPassStatus(activePracticeReport) ? 'PASSED' : 'FAILED',
    overallScore: activePracticeReport.scoreBreakdown?.overallScore,
    summaryReview: activePracticeReport.scoreBreakdown?.summaryReview,
    ...(astViolations && astViolations.length > 0 ? { astViolations } : {}),
    ...(concurrencyFindings && concurrencyFindings.length > 0 ? { concurrencyFindings } : {})
  };
}

/**
 * Formats concise Russian evaluation report summary for Live Voice runtime context frames.
 */
export function formatEvaluationReportVoiceSummary(report: TutorEvaluationReportSummary): string {
  const scorePart = typeof report.overallScore === 'number' ? `, балл ${Math.round(report.overallScore)}/100` : '';
  const lines: string[] = [`Статус проверки гейтов: ${report.status || 'FAILED'}${scorePart}.`];
  if (report.astViolations && report.astViolations.length > 0) {
    const bullets = report.astViolations
      .slice(0, 3)
      .map((v) => `• [${v.rule}]${v.line !== undefined ? ` (строка ${v.line})` : ''}: ${v.message}`)
      .join('\n');
    lines.push(`Gate 2 AST-нарушения (${report.astViolations.length}):\n${bullets}`);
  }
  if (report.summaryReview) lines.push(`Резюме Gate 4: ${report.summaryReview}`);
  if (report.concurrencyFindings && report.concurrencyFindings.length > 0) {
    lines.push(`Замечания по конкурентности:\n${report.concurrencyFindings.slice(0, 3).map((f) => `• ${f}`).join('\n')}`);
  }
  return lines.join('\n');
}
