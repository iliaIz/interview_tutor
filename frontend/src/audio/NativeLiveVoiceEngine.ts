/**
 * NativeLiveVoiceEngine.ts — Headless Native Voice Engine for Gemini 3.8 Live (Spec 53 / <= 300L).
 * Enforces Dual-Sided Handshake, Audio Mutex, Slim WS Handshake (?awaitInit=1), and Port seams.
 */

import { MicrophoneMetrics } from './MicrophoneCapture';
import { LiveVoiceStateMachine } from './LiveVoiceStateMachine';
import { LiveVoiceFrameParser, LiveDomainEvent, dispatchDomainEvents } from './LiveVoiceFrameParser';
import { LiveTransportSupervisor } from './LiveTransportSupervisor';
import { DialogueTurnManager } from './dialogueTurnManager';
import { WakeLockManager } from './wakeLockManager';
import { MicBargeInGate } from './MicBargeInGate';
import { createBrowserAudioIOPort, createBrowserTransportPort } from './browserVoicePorts';
import {
  VoiceEngineState, VoiceEngineConfig, VoiceEngineCallbacks,
  ILiveVoiceEngine, VoiceEvaluationResult, LiveTransportConnection,
  LiveTransportPort, LiveAudioIOPort, VoiceEnginePorts,
  VoiceEngineCommand, VoiceEngineSnapshot
} from './types';

export class NativeLiveVoiceEngine implements ILiveVoiceEngine {
  private fsm: LiveVoiceStateMachine;
  private transport: LiveTransportPort;
  private audio: LiveAudioIOPort;
  private connection: LiveTransportConnection | null = null;
  private turnManager: DialogueTurnManager;
  private wakeLock = new WakeLockManager();
  private micGate = new MicBargeInGate();
  private supervisor: LiveTransportSupervisor;

  private isServerTurnComplete = false;
  private isAudioMutexLocked = false;
  private isMuted = false;
  private isTurn0Lockdown = false;
  private isSessionReady = false;
  private connectEpoch = 0;
  private currentAiTurnAccumulator = '';
  private pendingEvaluation: VoiceEvaluationResult | null = null;
  private hasPendingEvaluationDrain = false;
  private lastTactileBargeInSentEpoch = 0;
  private suppressStaleInterruptEcho = false;

  constructor(private callbacks: VoiceEngineCallbacks = {}, ports: VoiceEnginePorts = {}) {
    this.fsm = new LiveVoiceStateMachine((pubState, internalState) => this.callbacks.onStateChange?.(pubState, internalState));
    this.turnManager = new DialogueTurnManager((turns) => this.callbacks.onDialogueTurnsUpdate?.(turns));
    this.transport = ports.transport ?? createBrowserTransportPort();
    this.audio = ports.audio ?? createBrowserAudioIOPort();
    this.audio.handlePlayoutFinished(() => this.handleAudioPlayoutFinished());

    this.supervisor = new LiveTransportSupervisor({
      onStatusMessage: (msg) => this.callbacks.onStatusMessage?.(msg),
      onDeadAirTimeout: () => {
        const state = this.fsm.getInternalState();
        if (state === 'COMMITTING' || state === 'AI_THINKING') this.handleDeadAirRecovery();
      },
      onDeadAirRecovery: () => this.handleDeadAirRecovery(),
      onFatalError: (msg, retryable, code) => this.handleFatalError(msg, retryable, code),
      getConnection: () => this.connection,
      isSessionReady: () => this.isSessionReady
    });
  }

  public async connect(config: VoiceEngineConfig): Promise<void> {
    this.disconnect();
    const epoch = this.connectEpoch;
    this.isSessionReady = false;
    this.isAudioMutexLocked = false;
    this.currentAiTurnAccumulator = '';
    this.isTurn0Lockdown = !config.isResumed && !config.initialUserMessage && config.turn0Lockdown !== false;
    this.fsm.transition({ type: 'CONNECT' });
    this.callbacks.onStatusMessage?.('⚡ Подключение к нативному голосовому шлюзу...');

    try {
      void this.wakeLock.acquire();
      this.audio.setMuted(this.isMuted);
      await this.audio.startCapture(
        (base64Pcm, metrics) => this.handleMicrophoneChunk(base64Pcm, metrics),
        (db) => this.callbacks.onAudioLevel?.(db)
      );
      if (epoch !== this.connectEpoch) { this.audio.stopCapture(); return; }

      let conn: LiveTransportConnection | null = null;
      conn = this.transport.connect(LiveTransportSupervisor.buildWsUrl(config), {
        onOpen: () => {
          if (conn && this.connection === null) this.connection = conn;
          this.supervisor.onTransportOpen(config);
          this.callbacks.onStatusMessage?.('🔊 Ожидание приветствия...');
        },
        onMessage: (data) => this.handleServerFrame(data),
        onError: (err) => console.error('[NativeLiveVoiceEngine] WebSocket error:', err),
        onClose: (code) => {
          if (!conn || this.connection !== conn) return;
          this.connection = null;
          this.supervisor.dispose();
          this.isSessionReady = false;
          const curState = this.getState();
          if (curState !== 'COMPLETED' && curState !== 'IDLE' && curState !== 'ERROR') {
            this.fsm.transition({ type: 'DISCONNECT' });
            this.callbacks.onStatusMessage?.(LiveTransportSupervisor.formatCloseStatus(code));
          }
        }
      });
      this.connection = conn;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.handleFatalError(`Не удалось запустить аудио: ${msg}`, true);
    }
  }

  public disconnect(): void {
    this.connectEpoch++;
    this.teardownTransport();
    this.pendingEvaluation = null;
    this.hasPendingEvaluationDrain = false;
    this.isAudioMutexLocked = false;
    this.lastTactileBargeInSentEpoch = 0;
    this.suppressStaleInterruptEcho = false;
    this.fsm.transition({ type: 'DISCONNECT' });
  }

  private teardownTransport(reason = 'Normal Closure'): void {
    this.wakeLock.release();
    this.supervisor.dispose();
    this.isSessionReady = false;
    const conn = this.connection;
    this.connection = null;
    if (conn) {
      try { conn.close(1000, reason); } catch {}
    }
    this.audio.stopCapture();
    this.audio.clearPlayout();
  }

  public dispatch(command: VoiceEngineCommand): void {
    switch (command.type) {
      case 'COMMIT_TURN': this.commitSpokenTurn(); break;
      case 'BARGE_IN': this.handleBargeInInterruption(command.source ?? 'tactile'); break;
      case 'CENTRAL_ACTION': {
        const internal = this.fsm.getInternalState();
        if (this.getState() === 'AI_SPEAKING' || internal === 'COMMITTING' || internal === 'AI_THINKING') {
          this.handleBargeInInterruption('tactile');
        } else if (this.getState() === 'LISTENING') {
          this.commitSpokenTurn();
        }
        break;
      }
      case 'SEND_TEXT': this.sendTextMessage(command.text, command.displayText); break;
      case 'SEND_FRAME': if (this.connection?.isOpen()) this.connection.send(JSON.stringify(command.frame)); break;
      case 'SET_MUTED': this.isMuted = command.muted; this.audio.setMuted(command.muted); break;
    }
  }

  public getSnapshot(): VoiceEngineSnapshot {
    return {
      state: this.fsm.getPublicState(),
      internalState: this.fsm.getInternalState(),
      isCandidateTurnActive: this.fsm.isCandidateTurnActive(),
      isSessionReady: this.isSessionReady,
      isMuted: this.isMuted,
      isTurn0Lockdown: this.isTurn0Lockdown,
      isAudioMutexLocked: this.isAudioMutexLocked,
      dialogueTurns: this.turnManager.getTurns()
    };
  }

  public getState(): VoiceEngineState { return this.fsm.getPublicState(); }

  private commitSpokenTurn(): void {
    if (!this.fsm.isCandidateTurnActive()) return;
    this.micGate.resetCounters();
    this.isServerTurnComplete = false;
    this.fsm.transition({ type: 'COMMIT_TRIGGERED' });
    if (this.connection?.isOpen()) this.connection.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
    this.callbacks.onStatusMessage?.('🧠 ИИ формулирует ответ...');
    this.supervisor.armSafetyTimer(22000);
  }

  private handleBargeInInterruption(source: 'tactile' | 'acoustic' = 'tactile'): void {
    this.audio.interruptPlayout();
    this.isServerTurnComplete = true;
    this.suppressStaleInterruptEcho = false;
    if (this.connection?.isOpen()) {
      this.connection.send(JSON.stringify({ type: 'barge_in', bargeIn: true, bargeInType: source, source }));
      if (source === 'tactile') this.lastTactileBargeInSentEpoch = Date.now();
    }
    this.resetTurnCustody({ type: 'BARGE_IN_TRIGGERED', source }, '🎙️ Перебивание активно: говорите в микрофон...');
  }

  private sendTextMessage(text: string, displayText?: string): void {
    if (!text.trim()) return;
    if (this.lastTactileBargeInSentEpoch > 0 && Date.now() - this.lastTactileBargeInSentEpoch < 2000) {
      this.suppressStaleInterruptEcho = true;
    }
    this.lastTactileBargeInSentEpoch = 0;
    this.isServerTurnComplete = false;
    this.turnManager.appendTurn('user', displayText || text);
    this.fsm.transition({ type: 'COMMIT_TRIGGERED' });
    if (this.connection?.isOpen()) {
      this.connection.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true } }));
    }
    this.callbacks.onStatusMessage?.('🧠 ИИ отвечает...');
    this.supervisor.armSafetyTimer(22000);
  }

  private handleMicrophoneChunk(base64Pcm: string, metrics?: MicrophoneMetrics): void {
    this.micGate.processChunk(
      base64Pcm,
      metrics,
      {
        state: this.getState(),
        isMuted: this.isMuted,
        isAudioMutexLocked: this.isAudioMutexLocked,
        isTurn0Lockdown: this.isTurn0Lockdown,
        isSessionReady: this.isSessionReady,
        connection: this.connection
      },
      {
        onTransientFiltered: () => this.callbacks.onTransientFiltered?.(),
        onBargeIn: (source) => this.handleBargeInInterruption(source)
      }
    );
  }

  private handleServerFrame(rawData: unknown): void {
    const parsed = LiveVoiceFrameParser.parse(rawData);
    if (!parsed) return;

    if (parsed.toolLifecycle === 'executing' || parsed.domainEvents.some((e) => e.kind === 'tool_call')) {
      this.isAudioMutexLocked = true;
    }
    if (parsed.toolLifecycle === 'complete' || parsed.domainEvents.some((e) => e.kind === 'whiteboard_update')) {
      this.isAudioMutexLocked = false;
    }

    if (parsed.control && this.supervisor.handleControlSignal(parsed.control)) return;

    if (parsed.control?.kind === 'setup_complete') {
      this.isSessionReady = true;
      if (parsed.control.reconnected || parsed.control.silent) this.isTurn0Lockdown = false;
      this.fsm.transition({ type: 'SETUP_COMPLETE', isTurn0: this.isTurn0Lockdown });
      if (!this.isTurn0Lockdown) {
        const resumeMsg = parsed.control.reconnected && parsed.control.silent
          ? '🎙️ Связь бесшовно восстановлена — можете продолжать...'
          : undefined;
        this.unlockCandidateTurn(resumeMsg);
      }
      return;
    }

    const evalEvent = parsed.domainEvents.find(
      (e): e is Extract<LiveDomainEvent, { kind: 'evaluation' }> => e.kind === 'evaluation'
    );
    if (evalEvent) {
      this.supervisor.clearSafetyTimer();
      this.pendingEvaluation = evalEvent.payload;
      if (!this.audio.isPlaying() && this.isServerTurnComplete) this.flushPendingEvaluation();
      else this.hasPendingEvaluationDrain = true;
      return;
    }

    if (parsed.domainEvents.length > 0) {
      dispatchDomainEvents(this.callbacks, parsed.domainEvents);
      return;
    }

    const turn = parsed.modelTurn;
    if (!turn) return;

    if (turn.hasText) {
      for (const textChunk of turn.textDeltas) {
        this.currentAiTurnAccumulator += textChunk;
        this.callbacks.onTranscriptDelta?.('ai', textChunk);
        this.turnManager.updateLastAiTurn(this.currentAiTurnAccumulator);
      }
    }

    if ((turn.hasAudio && turn.audioChunks.length > 0) || turn.hasModelTurn) {
      this.isSessionReady = true;
      this.isServerTurnComplete = false;
      this.suppressStaleInterruptEcho = false;
      this.supervisor.setAwaitingToolSpeech(false);
      this.supervisor.clearSafetyTimer();
      this.fsm.transition({ type: 'FIRST_AUDIO_RECEIVED' });
      this.callbacks.onStatusMessage?.('🔊 ИИ говорит...');
      for (const pcm of turn.audioChunks) this.audio.enqueuePcm(pcm);
    }

    if (turn.isInterrupted) {
      if (this.suppressStaleInterruptEcho && this.fsm.getInternalState() === 'COMMITTING') {
        this.suppressStaleInterruptEcho = false;
        return;
      }
      this.suppressStaleInterruptEcho = false;
      this.audio.interruptPlayout();
      this.isServerTurnComplete = true;
      this.unlockCandidateTurn();
      return;
    }

    if (turn.isTurnDone) {
      this.suppressStaleInterruptEcho = false;
      this.isSessionReady = true;
      if (turn.interactionStatus === 'IN_PROGRESS') return;
      this.isServerTurnComplete = true;
      this.audio.notifyTurnComplete();
      this.currentAiTurnAccumulator = '';

      if (this.hasPendingEvaluationDrain && !this.audio.isPlaying() && this.flushPendingEvaluation()) return;

      if (!this.audio.isPlaying()) {
        if (this.supervisor.isAwaitingToolSpeech()) this.fsm.transition({ type: 'THINKING_START' });
        else this.unlockCandidateTurn();
      } else {
        this.callbacks.onDrainingStateChange?.(true);
      }
    }
  }

  private flushPendingEvaluation(): boolean {
    if (!this.pendingEvaluation) return false;
    const evaluation = this.pendingEvaluation;
    this.pendingEvaluation = null;
    this.hasPendingEvaluationDrain = false;
    this.fsm.transition({ type: 'EVALUATION_COMPLETED' });
    this.callbacks.onEvaluationReceived?.(evaluation);
    return true;
  }

  private handleAudioPlayoutFinished(): void {
    if (this.hasPendingEvaluationDrain && this.flushPendingEvaluation()) return;
    if (this.isServerTurnComplete) {
      if (this.supervisor.isAwaitingToolSpeech()) this.fsm.transition({ type: 'THINKING_START' });
      else this.unlockCandidateTurn();
    }
  }

  private unlockCandidateTurn(msg = '🎙️ Ваша очередь: говорите в микрофон...'): void {
    this.resetTurnCustody({ type: 'PLAYOUT_FINISHED' }, msg);
  }

  private handleDeadAirRecovery(): void {
    this.resetTurnCustody({ type: 'DEAD_AIR_RECOVERED' }, '🎙️ ИИ завершил размышление. Ваша очередь говорить...');
  }

  private resetTurnCustody(
    event: { type: 'PLAYOUT_FINISHED' } | { type: 'DEAD_AIR_RECOVERED' } | { type: 'BARGE_IN_TRIGGERED'; source: 'tactile' | 'acoustic' },
    msg: string
  ): void {
    this.isTurn0Lockdown = false;
    this.supervisor.setAwaitingToolSpeech(false);
    this.supervisor.clearSafetyTimer();
    this.isAudioMutexLocked = false;
    this.callbacks.onDrainingStateChange?.(false);
    this.fsm.transition(event);
    this.callbacks.onStatusMessage?.(msg);
  }

  private handleFatalError(msg: string, retryable: boolean, errorCode?: string): void {
    this.teardownTransport('Upstream error handled');
    this.fsm.transition({ type: 'ERROR_OCCURRED' });
    this.callbacks.onError?.(msg, retryable, errorCode);
    this.callbacks.onStatusMessage?.(`❌ Ошибка: ${msg}`);
  }
}
