import React, { createContext, useContext, useCallback, useRef, useEffect, useState, useMemo } from 'react';
import type { TutorRole } from '@interview-prep/shared/tutor';
import { useLiveVoiceSession, AudioLevelSubscriber, type LiveAudioSessionParams } from '../../../audio/useLiveVoiceSession';
import { useAppStore, selectActiveWhiteboardArtifact } from '../../../store/useAppStore';
import { useInterviewConfig } from '../../../hooks/useInterviewConfig';
import { usePracticeTutorStore } from '../../../store/usePracticeTutorStore';
import { useSelectionFocusStore } from '../../../store/useSelectionFocusStore';
import type { BugChallenge } from '../../BugChallengeCard';
import { buildPracticeSessionParams } from './practiceSessionParamsBuilder';
import { buildBugHuntSessionParams } from './bugHuntSessionParamsBuilder';
import { buildSqlSessionParams } from './sqlSessionParamsBuilder';
import { buildCompanySessionParams } from './companySessionParamsBuilder';
import {
  resolveActiveVoiceEntity,
  doesBoundSessionMatchEntity,
  resolveLiveActiveWorkspaceMeta
} from './voiceEntityIdentity';
import { usePracticeVoiceTelemetrySync } from './usePracticeVoiceTelemetrySync';

interface PracticeVoiceContextType {
  isConnected: boolean;
  isAiSpeaking: boolean;
  isRecording: boolean;
  isMuted: boolean;
  isUserSpeaking: boolean;
  isPauseHolding: boolean;
  isError: boolean;
  lastError: string | null;
  statusMessage: string;
  activeEntityKey: string | null;
  activeEntityTitle: string | null;
  isContextSwitchDisconnect: boolean;
  disconnect: () => void;
  toggleMic: () => void;
  handleInteraction: () => void;
  sendTextMessage: (text: string, displayText?: string) => void;
  subscribeAudioLevel: AudioLevelSubscriber;
  startPracticeSession: () => Promise<void>;
  startPracticeSessionWithReview: (focusedFinding?: any) => Promise<void>;
  launchBugHuntSession: (challengeOverride?: BugChallenge | null, roleOverride?: TutorRole) => Promise<void>;
  syncEditorCode?: (
    code: string,
    fileName?: string,
    language?: string,
    immediate?: boolean,
    expectedChallengeId?: string
  ) => void;
  injectActiveFocusGroundingFrame?: () => void;
}

const PracticeVoiceContext = createContext<PracticeVoiceContextType | null>(null);

export const PracticeVoiceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const currentStudioTab = useAppStore((s) => s.currentStudioTab);
  const activeCompanySubTab = useAppStore((s) => s.activeCompanySubTab);
  const activeTopicBugHunt = useAppStore((s) => s.activeTopicBugHunt);
  const activeBugHuntChallenge = useAppStore((s) => s.activeBugHuntChallenge);
  const activePracticeChallenge = useAppStore((s) => s.activePracticeChallenge);
  const practiceWorkspaceFiles = useAppStore((s) => s.practiceWorkspaceFiles);
  const activeWorkspaceFileIndex = useAppStore((s) => s.activeWorkspaceFileIndex);
  const activeTransactionLabScenarioId = useAppStore((s) => s.activeTransactionLabScenarioId);
  const { config: interviewConfig } = useInterviewConfig();
  const tutorPersona = usePracticeTutorStore((s) => s.persona);
  const activeTutorContext = usePracticeTutorStore((s) => s.activeContext);
  const setModality = usePracticeTutorStore((s) => s.setModality);
  const visitedBugIdsRef = useRef<Set<string>>(new Set());
  const boundSessionRef = useRef<{ entityKey: string | null; challengeId: string | null }>({ entityKey: null, challengeId: null });
  const [isContextSwitchDisconnect, setIsContextSwitchDisconnect] = useState(false);
  const connectEpochRef = useRef(0);
  const [connectEpoch, setConnectEpoch] = useState(0);

  const currentEntity = useMemo(
    () =>
      resolveActiveVoiceEntity(
        {
          currentStudioTab,
          activeCompanySubTab,
          activeTopicBugHunt,
          activeBugHuntChallenge,
          activeTransactionLabScenarioId,
          activePracticeChallenge
        },
        activeTutorContext
      ),
    [
      currentStudioTab,
      activeCompanySubTab,
      activeTopicBugHunt,
      activeBugHuntChallenge,
      activeTransactionLabScenarioId,
      activePracticeChallenge,
      activeTutorContext
    ]
  );

  const session = useLiveVoiceSession({
    onError: (err) => console.error('Practice voice error:', err),
    onWhiteboardUpdate: (payload) => {
      useAppStore.getState().setWhiteboardState(payload);
    },
    onBugSolved: () => {
      const bugId = useAppStore.getState().activeBugHuntChallenge?.id;
      if (bugId) {
        useAppStore.getState().notifyBugHuntSolved(bugId);
      }
    },
    getActiveCode: () =>
      resolveLiveActiveWorkspaceMeta(useAppStore.getState(), usePracticeTutorStore.getState().activeContext).code,
    getActiveFileName: () =>
      resolveLiveActiveWorkspaceMeta(useAppStore.getState(), usePracticeTutorStore.getState().activeContext).fileName,
    getActiveLanguage: () =>
      resolveLiveActiveWorkspaceMeta(useAppStore.getState(), usePracticeTutorStore.getState().activeContext).language,
    enableGlobalSelection: true
  });

  const { connect, disconnect: rawDisconnect, toggleMic, handleInteraction, sendTextMessage, sendCustomFrame, subscribeAudioLevel } = session;

  const isBoundTelemetryMatch = useCallback(() => {
    const liveEntity = resolveActiveVoiceEntity(useAppStore.getState(), usePracticeTutorStore.getState().activeContext);
    return doesBoundSessionMatchEntity(boundSessionRef.current.entityKey, boundSessionRef.current.challengeId, liveEntity.entityKey);
  }, []);
  const isTransportReady = session.isConnected && session.voiceState !== 'CONNECTING' && session.voiceState !== 'IDLE' && session.voiceState !== 'ERROR';
  const telemetryCustody = useMemo(
    () => ({ entityKey: currentEntity.entityKey, arena: currentEntity.arena, connectEpoch, isTransportReady, isBoundMatch: isBoundTelemetryMatch }),
    [currentEntity.entityKey, currentEntity.arena, connectEpoch, isTransportReady, isBoundTelemetryMatch]
  );
  usePracticeVoiceTelemetrySync(session, telemetryCustody);

  const codeSyncDebounceRef = useRef<NodeJS.Timeout | null>(null);
  const cancelPendingCodeSync = useCallback(() => {
    if (codeSyncDebounceRef.current) {
      clearTimeout(codeSyncDebounceRef.current);
      codeSyncDebounceRef.current = null;
    }
  }, []);

  useEffect(() => () => cancelPendingCodeSync(), [cancelPendingCodeSync]);

  const terminateBoundSession = useCallback((fromContextSwitch: boolean) => {
    connectEpochRef.current += 1;
    cancelPendingCodeSync();
    boundSessionRef.current = { entityKey: null, challengeId: null };
    setIsContextSwitchDisconnect(fromContextSwitch);
    rawDisconnect();
  }, [cancelPendingCodeSync, rawDisconnect]);

  const disconnect = useCallback(() => {
    terminateBoundSession(false);
  }, [terminateBoundSession]);

  // Global entity-custody invariant: Gemini Live `setup` & KV-cache are immutable per session.
  // Switching challenge, scenario, or workbench MUST terminate any session bound to another entity.
  useEffect(() => {
    const boundKey = boundSessionRef.current.entityKey;
    if (!boundKey) return;
    if (currentEntity.entityKey !== boundKey) {
      terminateBoundSession(Boolean(currentEntity.entityKey));
    }
  }, [currentEntity.entityKey, terminateBoundSession]);

  const connectWithEntityCustody = useCallback(async (params: LiveAudioSessionParams, targetEntityKey: string | null) => {
    if (!targetEntityKey) {
      console.warn('[PracticeVoiceContext] Refusing Live Voice connection without resolved entityKey.');
      return;
    }
    if (boundSessionRef.current.entityKey && boundSessionRef.current.entityKey !== targetEntityKey) {
      terminateBoundSession(false);
    } else {
      cancelPendingCodeSync();
    }
    const myEpoch = ++connectEpochRef.current;
    setConnectEpoch(myEpoch);
    setIsContextSwitchDisconnect(false);
    boundSessionRef.current = { entityKey: targetEntityKey, challengeId: params.questionId || null };
    await connect(params);
    if (connectEpochRef.current !== myEpoch) return;
    const liveEntity = resolveActiveVoiceEntity(useAppStore.getState(), usePracticeTutorStore.getState().activeContext);
    if (liveEntity.entityKey !== targetEntityKey) {
      terminateBoundSession(Boolean(liveEntity.entityKey));
      return;
    }
    setModality('voice');
  }, [connect, cancelPendingCodeSync, terminateBoundSession, setModality]);

  const launchBugHuntSession = useCallback(async (challengeOverride?: BugChallenge | null, roleOverride?: TutorRole) => {
    try {
      const state = useAppStore.getState();
      const targetChallenge = challengeOverride ?? state.activeBugHuntChallenge;
      if (!targetChallenge?.id) return;
      const role = roleOverride ?? usePracticeTutorStore.getState().tutorRole;
      const focus = useSelectionFocusStore.getState().activeFocus;
      const bugId = targetChallenge.id;
      const isRevisit = visitedBugIdsRef.current.has(bugId);
      visitedBugIdsRef.current.add(bugId);

      const params = buildBugHuntSessionParams({
        challenge: targetChallenge,
        tutorRole: role,
        interviewConfig,
        tutorPersona,
        activeArtifact: selectActiveWhiteboardArtifact(state),
        codeRevisions: state.codeRevisions || [],
        selectedCodeSnippet: focus?.text || null,
        cursorLine: focus?.startLine || null,
        isRevisit
      });
      await connectWithEntityCustody(params, `incidents:${bugId}`);
    } catch (err) {
      console.error('Failed to start Bug Hunt Voice session:', err);
    }
  }, [interviewConfig, tutorPersona, connectWithEntityCustody]);

  const launchPracticeSession = useCallback(async (seniorReviewPayload?: any) => {
    try {
      const state = useAppStore.getState();
      const activeCtx = usePracticeTutorStore.getState().activeContext;
      const focus = useSelectionFocusStore.getState().activeFocus;
      if (state.currentStudioTab === 'incidents') {
        if (state.activeBugHuntChallenge) {
          await launchBugHuntSession(state.activeBugHuntChallenge);
        }
        return;
      }
      if (state.currentStudioTab === 'companies' && state.activeCompanySubTab === 'sql_arena') {
        if (activeCtx?.arena !== 'sql_arena' || !activeCtx.entityId) return;
        const params = buildSqlSessionParams({
          activeContext: activeCtx,
          interviewConfig,
          tutorPersona,
          activeArtifact: selectActiveWhiteboardArtifact(state),
          codeRevisions: state.codeRevisions || [],
          selectedCodeSnippet: focus?.text || null,
          cursorLine: focus?.startLine || null
        });
        await connectWithEntityCustody(params, `sql_arena:${activeCtx.entityId}`);
        return;
      }
      if (state.currentStudioTab === 'companies' || activeCtx?.arena === 'companies') {
        if (activeCtx?.arena !== 'companies' || !activeCtx.entityId) return;
        const params = buildCompanySessionParams({
          activeContext: activeCtx,
          interviewConfig,
          tutorPersona,
          activeArtifact: selectActiveWhiteboardArtifact(state),
          codeRevisions: state.codeRevisions || []
        });
        await connectWithEntityCustody(params, `companies:${activeCtx.entityId}`);
        return;
      }
      const challengeEntity = activePracticeChallenge || state.activePracticeChallenge;
      const txScenarioId = activeTransactionLabScenarioId || state.activeTransactionLabScenarioId;
      if (!challengeEntity && !txScenarioId) return;
      const files = state.practiceWorkspaceFiles.length > 0 ? state.practiceWorkspaceFiles : practiceWorkspaceFiles;
      const activeIndex = typeof state.activeWorkspaceFileIndex === 'number' ? state.activeWorkspaceFileIndex : activeWorkspaceFileIndex;
      const targetEntityKey = txScenarioId
        ? `practice_tx:${txScenarioId}`
        : `practice:${challengeEntity!.id || challengeEntity!.slug}`;
      const params = buildPracticeSessionParams({
        activePracticeChallenge: challengeEntity,
        files,
        activeFileIndex: activeIndex,
        activeTransactionLabScenarioId: txScenarioId,
        activeArtifact: selectActiveWhiteboardArtifact(state),
        codeRevisions: state.codeRevisions || [],
        interviewConfig,
        tutorPersona,
        seniorReviewPayload,
        latestMutationResult: state.latestMutationResult,
        activePracticeReport: state.activePracticeReport,
        academyBreadcrumbContext: state.academyBreadcrumbContext
      });
      await connectWithEntityCustody(params, targetEntityKey);
    } catch (err) {
      console.error('Failed to start Live Tutor session:', err);
    }
  }, [
    activePracticeChallenge,
    practiceWorkspaceFiles,
    activeWorkspaceFileIndex,
    activeTransactionLabScenarioId,
    interviewConfig,
    tutorPersona,
    connectWithEntityCustody,
    launchBugHuntSession
  ]);

  const startPracticeSession = useCallback(async () => launchPracticeSession(undefined), [launchPracticeSession]);

  const startPracticeSessionWithReview = useCallback(async (focusedFinding?: any) => {
    const report = useAppStore.getState().activePracticeReport;
    const seniorReviewPayload = report ? {
      overallScore: report.scoreBreakdown?.overallScore ?? 0,
      summaryReview: report.scoreBreakdown?.summaryReview || '',
      findings: report.concurrencyAnalysis?.findings || [],
      focusedFinding: focusedFinding || null
    } : undefined;
    return launchPracticeSession(seniorReviewPayload);
  }, [launchPracticeSession]);

  const syncEditorCode = useCallback((
    code: string,
    fileName?: string,
    language: string = 'java',
    immediate: boolean = false,
    expectedChallengeId?: string
  ) => {
    if (!session.isConnected) return;
    const isBoundSafe = () => {
      const liveEntity = resolveActiveVoiceEntity(useAppStore.getState(), usePracticeTutorStore.getState().activeContext);
      return doesBoundSessionMatchEntity(
        boundSessionRef.current.entityKey,
        boundSessionRef.current.challengeId,
        liveEntity.entityKey,
        expectedChallengeId
      );
    };
    if (!isBoundSafe()) {
      cancelPendingCodeSync();
      return;
    }
    cancelPendingCodeSync();
    const performSync = () => {
      if (!isBoundSafe()) return;
      sendCustomFrame({
        type: 'workspace_file_update',
        path: fileName || 'Solution.java',
        content: code,
        language
      });
    };
    if (immediate) performSync();
    else codeSyncDebounceRef.current = setTimeout(performSync, 1000);
  }, [session.isConnected, sendCustomFrame, cancelPendingCodeSync]);

  const injectActiveFocusGroundingFrame = useCallback(() => {
    if (!session.isConnected) return;
    const state = useAppStore.getState();
    const liveEntity = resolveActiveVoiceEntity(state, usePracticeTutorStore.getState().activeContext);
    if (!doesBoundSessionMatchEntity(boundSessionRef.current.entityKey, boundSessionRef.current.challengeId, liveEntity.entityKey)) {
      return;
    }
    const current = state.practiceWorkspaceFiles[state.activeWorkspaceFileIndex] || state.practiceWorkspaceFiles[0];
    if (!current) return;
    const fileName = current.path.split('/').pop() || current.path;
    sendCustomFrame({ type: 'workspace_active_file_changed', path: fileName });
  }, [session.isConnected, sendCustomFrame]);

  useEffect(() => {
    if (!session.isConnected) return;
    const handleWorkspaceFileUpdated = (e: Event) => {
      const customEvent = e as CustomEvent<{ path: string; content: string; language?: string }>;
      if (customEvent.detail) {
        const { path, content, language = 'java' } = customEvent.detail;
        syncEditorCode(content, path, language, true, boundSessionRef.current.challengeId ?? undefined);
      }
    };
    window.addEventListener('workspace_file_updated', handleWorkspaceFileUpdated);
    return () => { window.removeEventListener('workspace_file_updated', handleWorkspaceFileUpdated); };
  }, [session.isConnected, syncEditorCode]);

  return (
    <PracticeVoiceContext.Provider
      value={{
        isConnected: session.isConnected,
        isAiSpeaking: session.isAiSpeaking,
        isRecording: session.isRecording,
        isMuted: session.isMuted,
        isUserSpeaking: session.isUserSpeaking,
        isPauseHolding: session.isPauseHolding,
        isError: session.isError,
        lastError: session.lastError,
        statusMessage: session.statusMessage,
        activeEntityKey: currentEntity.entityKey,
        activeEntityTitle: currentEntity.displayTitle,
        isContextSwitchDisconnect,
        disconnect,
        toggleMic,
        handleInteraction,
        sendTextMessage,
        subscribeAudioLevel,
        startPracticeSession,
        startPracticeSessionWithReview,
        launchBugHuntSession,
        syncEditorCode,
        injectActiveFocusGroundingFrame
      }}
    >
      {children}
    </PracticeVoiceContext.Provider>
  );
};

export const usePracticeVoice = (): PracticeVoiceContextType => {
  const ctx = useContext(PracticeVoiceContext);
  if (!ctx) throw new Error('usePracticeVoice must be used within a PracticeVoiceProvider');
  return ctx;
};
