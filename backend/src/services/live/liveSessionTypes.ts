import { WebSocket, RawData } from 'ws';
import { InterviewPersonaId, TargetGrade } from '../../prompts/personas';
import {
  TurnTelemetryEvent,
  HrSessionMode,
  TutorEvaluationReportSummary,
  TutorMutationTelemetry
} from '@interview-prep/shared';
import { WatchdogManager } from './WatchdogManager';
import { SessionFsm } from './sessionFsm';
import type { LiveDeadAirGuard } from './LiveDeadAirGuard';
import type { ToolAudioMutex } from './ToolAudioMutex';
import type { SessionResumptionManager } from './SessionResumptionManager';
import type { LiveStreamSentinel } from './LiveStreamSentinel';
import type { HrGuidedSessionState } from './hrGuidedStepper';

export function toRawBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

export interface UpstreamTransportPort {
  connect(): void;
  sendUpstream(payload: string | Buffer): boolean;
  isUpstreamOpen(): boolean;
  isHandoffActive?(): boolean;
  reconnect(reason?: string): void;
  close(code?: number, reason?: string): void;
}

export const CLOSED_UPSTREAM_TRANSPORT: UpstreamTransportPort = {
  connect: () => {},
  sendUpstream: () => false,
  isUpstreamOpen: () => false,
  isHandoffActive: () => false,
  reconnect: () => {},
  close: () => {}
};

export interface CurrentTurnMetrics {
  turnIndex: number;
  candidateSpeechStartedAt?: number;
  candidateSpeechEndedAt?: number;
  vadPauseSettingMs: number;
  speechDurationMs: number;
  firstThoughtAt?: number;
  firstTextAt?: number;
  firstAudioAt?: number;
  audioBytesReceived: number;
  textChars: number;
  droppedEchoChunksCount: number;
  wasBargeIn: boolean;
  bargeInType?: 'tactile' | 'acoustic' | null;
  lastRttMs?: number | null;
}

export interface ProxySession {
  clientSocket: WebSocket;
  upstreamTransport?: UpstreamTransportPort;
  aggregate?: any;
  isSetupComplete: boolean;
  frameQueue: Buffer[];
  sessionId?: string;
  questionId?: string;
  userId?: string;
  topic?: string;
  questionText?: string;
  referenceAnswer?: string;
  relevantGapIds?: string[];
  probesCount?: number;
  isRetry?: boolean;
  questionIndex?: number;
  totalQuestions?: number;
  hasCandidateResponded?: boolean;
  isOnHold?: boolean;
  lastActivityAt: number;
  heartbeatInterval?: NodeJS.Timeout | null;
  deadAirTimeoutMs?: number;
  watchdogs?: WatchdogManager;
  fsm?: SessionFsm;
  currentAiTurnText?: string;
  persona?: InterviewPersonaId | string;
  targetGrade?: TargetGrade;
  isToolCallPending?: boolean;
  sessionType?: 'interview' | 'tutor' | 'system_design' | 'hr_simulation' | 'hr_micro_drill' | 'hr_tutor';
  hrMode?: HrSessionMode;
  dossierId?: string;
  jobId?: string;
  questionMatrixId?: string;
  chunkId?: string;
  startBeatId?: string;
  beatScope?: 'all_from_beat' | 'single_beat';
  hrGuidedState?: HrGuidedSessionState | null;
  tutorMode?: string;
  liveModel?: string;
  resolvedLiveModel?: string;
  currentArchitectureMermaid?: string;
  currentGraphIr?: string;
  isUpstreamReconnecting?: boolean;
  reconnectAttempts?: number;
  reconnectTimer?: NodeJS.Timeout | null;
  toolCallSafetyTimeout?: NodeJS.Timeout | null;
  lastToolCallHash?: string;
  lastToolCallTime?: number;
  toolDedupCache?: Record<string, { hash: string; timestamp: number }>;
  isGreetingSent?: boolean;
  isTerminated?: boolean;
  audioChunksCount?: number;
  lastTurnCommitTime?: number;
  firstAudioChunkLogged?: boolean;
  challengeCategory?: string;
  challengeTrack?: string;
  bugTitle?: string;
  bugExplanation?: string;
  codeSnippet?: string;
  activeFilePath?: string;
  strategy?: 'adaptive_probing' | 'socratic_tutoring';
  workspaceManifest?: any;
  activeCodeArtifact?: any;
  seniorReview?: any;
  isAiGenerating?: boolean;
  hasTerminalError?: boolean;
  terminalErrorCode?: string;
  currentTurnIndex?: number;
  currentTurnMetrics?: CurrentTurnMetrics | null;
  turnTelemetryHistory?: TurnTelemetryEvent[];
  vadPauseMs?: number;
  lastRttMs?: number | null;
  sessionStartedAt?: number;
  aiPlayoutEstimatedEndEpoch?: number;
  currentTurnAudioBytes?: number;
  firstAudioChunkTime?: number;
  isCannedErrorTurn?: boolean;
  cannedErrorType?: 'non_speech' | 'system_canned' | 'turn0_empty';
  lastBargeInEpoch?: number;
  enableSilenceClarification?: boolean;
  announceStallRecovery?: boolean;
  debugStep?: number;
  latestSandboxSummary?: string;
  latestMutationSummary?: string;
  latestReportSummary?: string;
  latestTxSummary?: string;
  survivingMutants?: any[];
  mutationTelemetry?: TutorMutationTelemetry;
  evaluationReport?: TutorEvaluationReportSummary;
  allowFullDisclosure?: boolean;
  academyCourse?: string;
  academyStep?: string;
  academyBridgeContext?: {
    courseId?: string;
    stepId?: string;
    moduleTitle?: string;
    learningObjective?: string;
    targetConcepts?: string[];
  };
  deadAirGuard?: LiveDeadAirGuard;
  toolAudioMutex?: ToolAudioMutex;
  resumptionManager?: SessionResumptionManager;
  resumptionHandle?: string;
  streamSentinel?: LiveStreamSentinel;
  awaitingToolSpeech?: boolean;
  pendingStallRecoveryReason?: 'auto_vad_stream_stall' | 'mid_generation_stall';
  cancelledToolCallIds?: Set<string>;
  pendingTelemetrySyncs?: Array<{ key: string; text: string }>;
}
