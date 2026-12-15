import type { WhiteboardSpoilerShieldMeta } from '@interview-prep/shared';
import { findSqlChallengeById } from '../companies/sqlChallengeCatalog';
import { normalizeUserId } from '../evaluation/QuestionEvaluationRepository';
import {
  ChallengeGroundTruthService,
  type GroundTruthChallengeStatus,
  type InspectGroundTruthArgs,
  type InspectGroundTruthResult
} from '../practice/ChallengeGroundTruthService';
import { TreeEditDistanceGuard } from '../sandbox/TreeEditDistanceGuard';

/**
 * whiteboardSpoilerGuard.ts
 * Shared differential anti-spoiler evaluator for Live Voice (`practice_pair`, `sql_pair`, `bug_hunt`)
 * and Text SSE (`practice`, `sql_arena`, `incidents`) whiteboard updates (Spec 70 T2 / #271).
 * Cognitive bounding limit: <= 160 lines (Rule 8).
 */

export const WHITEBOARD_SPOILER_SHIELD_DIRECTIVE =
  'Фрагмент доставлен кандидату под размытым спойлер-щитом (Spoiler Shield), так как содержит эталонную логику. Не утверждай, что ты уже показала готовый безопасный пример; сразу предложи альтернативу без спойлера: аналогию на другой предметной области (например, com.example.shop) или каркас с /* TODO: ... */.';

export const WHITEBOARD_SUCCESS_VOICE_DIRECTIVE =
  'Сразу голосом на русском языке (в 2-3 предложениях) объясни кандидату логику показанного фрагмента и ответь на его вопрос. Не произноси сервисных фраз вроде «я вывела код на доску».';

export interface WhiteboardGuardParams {
  action: string;
  language: string;
  code: string;
  targetSolutions: string[];
  starterSources?: string[];
  leakThreshold?: number;
  allowDisclosure?: boolean;
  reason?: string;
}

export interface WhiteboardSpoilerEvaluation {
  flagged: boolean;
  similarityPercent: number;
  spoilerShield?: WhiteboardSpoilerShieldMeta;
  status: 'SUCCESS' | 'DELIVERED_BEHIND_SPOILER_SHIELD';
  message: string;
  directive?: string;
}

export interface LiveWhiteboardGuardPort {
  inspectChallengeGroundTruth?(challengeId: string, userId: string, args: InspectGroundTruthArgs): InspectGroundTruthResult;
  getChallengeTargetSolutions?(challengeId: string): string[];
  getChallengeStarterSources?(challengeId: string): string[];
  getChallengeSubmissionStatus?(challengeId: string, userId: string): GroundTruthChallengeStatus;
  isBugChallengeSolved?(challengeId: string): boolean;
}

export interface LiveWhiteboardSessionLike {
  tutorMode?: string;
  sessionType?: string;
  questionId?: string;
  userId?: string;
  allowFullDisclosure?: boolean;
}

/** Evaluates a whiteboard snippet with differential AST/SQL token guard and returns progressive Spoiler Shield metadata. */
export function evaluateWhiteboardSpoiler(params: WhiteboardGuardParams): WhiteboardSpoilerEvaluation {
  const isClear = params.action === 'clear';
  const shouldEvaluate =
    !isClear &&
    String(params.language || '').toLowerCase() !== 'mermaid' &&
    typeof params.code === 'string' && params.code.trim().length > 0 &&
    !params.allowDisclosure && Array.isArray(params.targetSolutions) && params.targetSolutions.length > 0;

  if (shouldEvaluate) {
    const check = TreeEditDistanceGuard.guardRawSnippet(params.code, params.targetSolutions, {
      leakThreshold: params.leakThreshold ?? 0.40,
      isSocraticEnforced: true,
      starterSources: params.starterSources
    });
    if (check.leakDetected) {
      const reason = params.reason || 'Фрагмент содержит эталонную логику решения задачи';
      return {
        flagged: true,
        similarityPercent: check.similarityPercent,
        spoilerShield: { flagged: true, similarityPercent: check.similarityPercent, reason },
        status: 'DELIVERED_BEHIND_SPOILER_SHIELD',
        message: 'Фрагмент доставлен кандидату под размытым спойлер-щитом (Spoiler Shield).',
        directive: WHITEBOARD_SPOILER_SHIELD_DIRECTIVE
      };
    }
  }

  return {
    flagged: false,
    similarityPercent: 0,
    status: 'SUCCESS',
    message: 'Интерактивная доска обновлена на экране кандидата.',
    ...(isClear ? {} : { directive: WHITEBOARD_SUCCESS_VOICE_DIRECTIVE })
  };
}

/** Resolves arena-specific ground truth, starter baselines, and solve/disclosure bypass for Live Voice whiteboard calls. */
export function evaluateLiveWhiteboardSpoiler(
  input: { action: string; language: string; code: string },
  session?: LiveWhiteboardSessionLike,
  port?: LiveWhiteboardGuardPort
): WhiteboardSpoilerEvaluation {
  if (!session || input.action === 'clear' || String(input.language).toLowerCase() === 'mermaid' || !String(input.code).trim()) {
    return evaluateWhiteboardSpoiler({ ...input, targetSolutions: [] });
  }
  const isSql = session.tutorMode === 'sql_pair' || session.sessionType === 'sql_pair';
  const isPractice = session.tutorMode === 'practice_pair' || session.sessionType === 'practice_pair';
  const isBugHunt = session.tutorMode === 'bug_hunt' || session.sessionType === 'bug_hunt';
  const challengeId = session.questionId || '';
  if (!challengeId || (!isSql && !isPractice && !isBugHunt)) {
    return evaluateWhiteboardSpoiler({ ...input, targetSolutions: [] });
  }

  let allowDisclosure = Boolean(session.allowFullDisclosure);
  let targetSolutions: string[] = [];
  let starterSources: string[] = [];
  let leakThreshold = 0.40;
  let reason = 'Фрагмент содержит эталонную логику решения задачи';

  if (isSql) {
    const sqlChallenge = findSqlChallengeById(challengeId);
    if (sqlChallenge?.expectedQuery) {
      targetSolutions = [sqlChallenge.expectedQuery];
      starterSources = [sqlChallenge.initialEditorSql, sqlChallenge.schemaSql, sqlChallenge.seedSql]
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
      leakThreshold = 0.72;
      reason = 'Фрагмент совпадает с эталонным SQL-запросом';
    }
  } else if (isPractice) {
    const userId = normalizeUserId(session.userId);
    let resolvedViaInspect = false;
    if (!allowDisclosure && port?.inspectChallengeGroundTruth) {
      const check = port.inspectChallengeGroundTruth(challengeId, userId, { disclosureIntent: 'internal_verification', includeMutants: false });
      if (check.available) {
        resolvedViaInspect = true;
        if (check.challengeStatus === 'PASSED') {
          allowDisclosure = session.allowFullDisclosure = true;
        } else {
          targetSolutions = Array.from(new Set(check.referenceSolutionFiles.map((f) => f.content)));
          starterSources = port?.getChallengeStarterSources ? port.getChallengeStarterSources(challengeId) : ChallengeGroundTruthService.getStarterSources(challengeId);
        }
      }
    }
    if (!allowDisclosure && !resolvedViaInspect) {
      const status = port?.getChallengeSubmissionStatus
        ? port.getChallengeSubmissionStatus(challengeId, userId)
        : !port ? ChallengeGroundTruthService.getSubmissionStatus(challengeId, userId) : 'NOT_STARTED';
      if (status === 'PASSED') allowDisclosure = session.allowFullDisclosure = true;
    }
    if (!allowDisclosure && !resolvedViaInspect) {
      targetSolutions = port?.getChallengeTargetSolutions ? port.getChallengeTargetSolutions(challengeId) : ChallengeGroundTruthService.getTargetSolutions(challengeId);
      starterSources = port?.getChallengeStarterSources ? port.getChallengeStarterSources(challengeId) : ChallengeGroundTruthService.getStarterSources(challengeId);
    }
  } else if (isBugHunt) {
    const solved = port?.isBugChallengeSolved ? port.isBugChallengeSolved(challengeId) : !port ? ChallengeGroundTruthService.isBugSolved(challengeId) : false;
    if (solved) {
      allowDisclosure = session.allowFullDisclosure = true;
    } else {
      targetSolutions = port?.getChallengeTargetSolutions ? port.getChallengeTargetSolutions(challengeId) : ChallengeGroundTruthService.getTargetSolutions(challengeId);
      starterSources = port?.getChallengeStarterSources ? port.getChallengeStarterSources(challengeId) : ChallengeGroundTruthService.getStarterSources(challengeId);
      reason = 'Фрагмент содержит эталонное исправление бага';
    }
  }

  return evaluateWhiteboardSpoiler({ ...input, targetSolutions, starterSources, leakThreshold, allowDisclosure, reason });
}
