import { WebSocket } from 'ws';
import { HR_VOICE_EVENTS } from '@interview-prep/shared';
import { ProxySession, UpstreamTransportPort } from './liveSessionTypes';
import { liveSessionRegistry } from './liveSessionRegistry';
import { getHrQuestion } from './hrContextResolver';
import { LiveSessionBlueprintBuilder } from './LiveSessionBlueprintBuilder';
import { SessionTurnState } from './SessionTurnState';
import {
  resolveGuidedSessionBeats,
  createInitialGuidedState,
  buildStepStatePayload
} from './hrGuidedStepper';

export interface GreetingReplayOptions {
  session: ProxySession;
  upstream: UpstreamTransportPort;
  clientSocket: WebSocket;
  sessionType: 'interview' | 'tutor' | 'system_design' | 'hr_simulation' | 'hr_micro_drill' | 'hr_tutor';
  tutorMode: string;
  bugTitle: string;
  questionText: string;
  topic: string;
  isResumed: boolean;
  wasReconnecting: boolean;
  initialUserMessage?: string;
  questionIndex: number;
  totalQuestions: number;
  challengeCategory?: string;
  challengeTrack?: string;
}

export function dispatchReconnectContextReplay(
  session: ProxySession,
  upstream: UpstreamTransportPort,
  opts: { bugTitle?: string; questionText?: string; topic?: string } = {}
): void {
  const effectiveTitle = opts.bugTitle || session.bugTitle || opts.questionText || session.questionText || opts.topic || session.topic || 'Текущая тема';
  const mem = session.sessionId ? liveSessionRegistry.get(session.sessionId) : null;
  const recentTurns = (mem?.turns || []).slice(-4);

  if (upstream.isUpstreamOpen()) {
    const turnsToSeed: Array<{ role: 'user' | 'model'; parts: [{ text: string }] }> = [];

    for (const t of recentTurns) {
      turnsToSeed.push({
        role: t.role,
        parts: [{ text: t.text }]
      });
    }

    turnsToSeed.push({
      role: 'user',
      parts: [{
        text: `[СИСТЕМНОЕ УВЕДОМЛЕНИЕ]: Связь с кандидатом восстановлена после переключения канала. Приветствие Turn 0 УЖЕ БЫЛО ПРОИЗНЕДЕНО РАНЕЕ. КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО здороваться заново! Продолжай обсуждение задачи «${effectiveTitle}». Жди следующей реплики кандидата.`
      }]
    });

    upstream.sendUpstream(JSON.stringify({
      clientContent: {
        turns: turnsToSeed,
        turnComplete: false
      }
    }));
  }
}

/**
 * LiveGreetingReplay (SOTA Late 2026).
 * Handles Turn 0 greeting generation and multi-turn replay upon reconnect.
 * Cognitive bounding limit: <= 350 lines.
 */
export function handleSetupCompleteGreeting(options: GreetingReplayOptions): void {
  const {
    session,
    upstream,
    clientSocket,
    sessionType,
    tutorMode,
    bugTitle,
    questionText,
    topic,
    isResumed,
    wasReconnecting,
    initialUserMessage,
    questionIndex,
    totalQuestions,
    challengeCategory = '',
    challengeTrack = ''
  } = options;

  if (wasReconnecting) {
    console.log(`🔄 [HOT_RECONNECT] Upstream connected for session ${session.sessionId || 'anon'}. Resuming conversation.`);

    const stallRecoveryReason = session.pendingStallRecoveryReason;
    session.pendingStallRecoveryReason = undefined;

    // Avoid polluting native KV-cache with text replay when cryptographic resumption handle is active
    if (!session.resumptionHandle) {
      dispatchReconnectContextReplay(session, upstream, { bugTitle, questionText, topic });
    }

    session.isGreetingSent = true;
    session.hasCandidateResponded = true;

    if (stallRecoveryReason && upstream.isUpstreamOpen()) {
      session.frameQueue = [];
      if (session.announceStallRecovery) {
        const recoveryPrompt = stallRecoveryReason === 'mid_generation_stall'
          ? '[СИСТЕМНОЕ УВЕДОМЛЕНИЕ]: Связь кратковременно прервалась во время твоего ответа. Кратко (1–2 фразы на русском языке) продолжи свою мысль, не здоровайся заново.'
          : '[СИСТЕМНОЕ УВЕДОМЛЕНИЕ]: Связь с кандидатом кратковременно подвисла и была переподключена. Скажи 1 короткую живую фразу на русском языке (например: «Прости, связь на секунду подвисла — повтори, пожалуйста, последнюю мысль»), не здоровайся заново.';
        upstream.sendUpstream(JSON.stringify({
          clientContent: {
            turns: [{ role: 'user', parts: [{ text: recoveryPrompt }] }],
            turnComplete: true
          }
        }));
        session.isAiGenerating = true;
        SessionTurnState.armTurnWatchdogs(session, clientSocket);
      } else {
        session.isAiGenerating = false;
        session.fsm?.transition('CANDIDATE_LISTENING');
        console.log(`🤫 [HOT_RECONNECT] Silent stall recovery complete for ${session.sessionId || 'anon'} (reason=${stallRecoveryReason}).`);
      }
    }

    if (clientSocket.readyState === WebSocket.OPEN) {
      clientSocket.send(JSON.stringify({ type: 'upstream_ready' }));
      if (sessionType === 'hr_tutor' && session.hrMode === 'guided_zero_start' && session.hrGuidedState) {
        const activeQuestion = getHrQuestion(session.questionId);
        const beats = resolveGuidedSessionBeats(activeQuestion, {
          startBeatId: session.startBeatId,
          beatScope: session.beatScope
        });
        if (beats.length > 0) {
          clientSocket.send(
            JSON.stringify({
              type: HR_VOICE_EVENTS.HR_STEP_STATE,
              payload: buildStepStatePayload(session.hrGuidedState, beats, 'session_init', 'hot_reconnect')
            })
          );
        }
      }
      const spokeRecovery = Boolean(stallRecoveryReason && session.announceStallRecovery);
      clientSocket.send(JSON.stringify({
        type: 'setupComplete',
        hasInitialUserMessage: !!initialUserMessage,
        reconnected: true,
        silent: !spokeRecovery
      }));
    }
    return;
  }

  if (isResumed) {
    console.log(`🤫 Resumption active for session ${session.sessionId || 'anon'}: AI remains quiet, microphone immediately unlocked for candidate.`);
    session.fsm?.transition('CANDIDATE_LISTENING');
    if (clientSocket.readyState === WebSocket.OPEN) {
      clientSocket.send(JSON.stringify({ type: 'setupComplete', silent: true, isResumed: true }));
    }
    return;
  }

  if (initialUserMessage) {
    session.hasCandidateResponded = true;
    console.log(`💬 User initiated session with direct prompt turn: "${initialUserMessage.slice(0, 80)}..."`);
  }

  let activeHrQuestion: ReturnType<typeof getHrQuestion> | undefined;
  if (!initialUserMessage && sessionType === 'hr_tutor') {
    activeHrQuestion = getHrQuestion(session.questionId);
    if (session.hrMode === 'guided_zero_start') {
      const beatOpts = { startBeatId: session.startBeatId, beatScope: session.beatScope };
      const beats = resolveGuidedSessionBeats(activeHrQuestion, beatOpts);
      const initialState = createInitialGuidedState(activeHrQuestion, beatOpts);
      session.hrGuidedState = initialState;
      if (initialState && beats.length > 0 && clientSocket.readyState === WebSocket.OPEN) {
        const initPayload = buildStepStatePayload(initialState, beats, 'session_init');
        clientSocket.send(JSON.stringify({ type: HR_VOICE_EVENTS.HR_STEP_STATE, payload: initPayload }));
      }
    }
  }

  const greetingText = LiveSessionBlueprintBuilder.resolveTurn0GreetingText({
    sessionType,
    tutorMode,
    bugTitle: bugTitle || session.bugTitle,
    questionText,
    topic,
    questionId: session.questionId,
    questionIndex,
    totalQuestions,
    isRetry: session.isRetry,
    initialUserMessage,
    challengeCategory: challengeCategory || session.challengeCategory,
    challengeTrack: challengeTrack || session.challengeTrack,
    seniorReview: session.seniorReview,
    hrMode: session.hrMode,
    startBeatId: session.startBeatId,
    beatScope: session.beatScope,
    hrGuidedState: session.hrGuidedState,
    hrQuestion: activeHrQuestion
  });

  const initialGreetingTurn = {
    clientContent: {
      turns: [{ role: 'user' as const, parts: [{ text: greetingText }] }],
      turnComplete: true
    }
  };

  if (upstream.isUpstreamOpen()) {
    upstream.sendUpstream(JSON.stringify(initialGreetingTurn));
  }
  session.isGreetingSent = true;
  session.fsm?.transition('AI_SPEAKING');

  if (clientSocket.readyState === WebSocket.OPEN) {
    clientSocket.send(JSON.stringify({
      type: 'setupComplete',
      hasInitialUserMessage: !!initialUserMessage
    }));
  }
}
