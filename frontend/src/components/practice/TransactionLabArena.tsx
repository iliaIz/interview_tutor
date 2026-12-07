import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { BookOpen } from 'lucide-react';
import { TRANSACTION_LAB_SCENARIOS } from '../../data/transactionLabCatalog';
import {
  TransactionScenario,
  TransactionAnnotationConfig,
  ScenarioEvaluationResult
} from '../../types/transactionLab';
import { TransactionValidator } from '../../services/transactionValidator';
import {
  buildTxStarterState,
  clearTxLabDraftEverywhere,
  fetchTxLabDraftFromCloud,
  getTxLabLocalDraft,
  removeTxLabLocalDraft,
  saveTxLabLocalDraft,
  serializeCanonicalTxDraft,
  syncTxLabDraftWithCloud
} from '../../services/transactionLabDraftStorage';
import { resolveDraftWinner } from '../../services/draftArbitration';
import { splitTenantEntityKey } from '../../services/tenantDraftStorage';
import { useDraftAutosave } from '../../hooks/useDraftAutosave';
import { useAuthStore } from '../../store/useAuthStore';
import { TransactionLabHeader } from './TransactionLabHeader';
import { TransactionServiceEditor } from './TransactionServiceEditor';
import { TransactionScenarioSelector } from './TransactionScenarioSelector';
import { TransactionTimelineScrubber } from './TransactionTimelineScrubber';
import { HikariPoolSlotMeter } from './HikariPoolSlotMeter';
import { TransactionVerdictCard } from './TransactionVerdictCard';
import { CompassDialogShell } from './compass/CompassDialogShell';
import { PracticeTutorDrawer } from './tutor/PracticeTutorDrawer';
import { WhiteboardDrawer } from '../WhiteboardDrawer';
import { normalizePracticeContext } from '@interview-prep/shared';
import { usePracticeTutorStore } from '../../store/usePracticeTutorStore';
import { useAppStore } from '../../store/useAppStore';
import { usePracticeVoice } from './tutor/PracticeVoiceContext';

interface TransactionLabArenaProps {
  initialScenarioId?: string;
  onBack: () => void;
  onStartVoiceDefense?: (scenario: TransactionScenario, question: string) => void;
}

/**
 * TransactionLabArena.tsx (SOTA Late 2026 Decomposed).
 * Single responsibility: layout coordinator and interactive workbench for Spring Transactions Lab.
 * Cognitive bounding limit: <= 350 lines.
 */
export const TransactionLabArena: React.FC<TransactionLabArenaProps> = ({
  initialScenarioId,
  onBack,
  onStartVoiceDefense
}) => {
  const {
    academyBreadcrumbContext,
    toggleAcademyStepProgress,
    activeWhiteboardState,
    isWhiteboardOpen,
    setIsWhiteboardOpen,
    setLatestTxEvaluation,
    openTransactionLab
  } = useAppStore();

  const {
    isConnected: isVoiceConnected,
    startPracticeSession,
    disconnect: disconnectVoiceSession
  } = usePracticeVoice();

  const togglePracticeVoice = useCallback(() => {
    if (isVoiceConnected) {
      disconnectVoiceSession();
    } else {
      void startPracticeSession();
    }
  }, [isVoiceConnected, disconnectVoiceSession, startPracticeSession]);

  const [isFocusMode, setIsFocusMode] = useState<boolean>(false);

  // Practice Tutor Store (Socratic AI Tutor & Compass)
  const {
    isCompassOpen,
    toggleCompass,
    toggleOpen,
    exitStealthMode,
    sendMessage
  } = usePracticeTutorStore();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === '/') {
        e.preventDefault();
        toggleCompass();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleCompass]);

  const [activeScenarioId, setActiveScenarioId] = useState<string>(() => {
    return initialScenarioId || TRANSACTION_LAB_SCENARIOS[0].id;
  });

  const [selectedLevel, setSelectedLevel] = useState<'all' | 'L0' | 'L1' | 'L2' | 'L3'>('all');
  const [selectedMethodId, setSelectedMethodId] = useState<string | undefined>(undefined);

  const filteredScenarios = useMemo(() => {
    if (selectedLevel === 'all') return TRANSACTION_LAB_SCENARIOS;
    return TRANSACTION_LAB_SCENARIOS.filter((s) => s.level === selectedLevel);
  }, [selectedLevel]);

  const scenario = useMemo(() => {
    return (
      TRANSACTION_LAB_SCENARIOS.find((s) => s.id === activeScenarioId) ||
      TRANSACTION_LAB_SCENARIOS[0]
    );
  }, [activeScenarioId]);

  const currentUserId = useAuthStore((s) => s.currentUser?.id ?? '');
  const starterState = useMemo(() => buildTxStarterState(scenario), [scenario]);
  const [threads, setThreadsState] = useState<number>(starterState.threads);
  const [userConfigs, setUserConfigs] = useState<Record<string, TransactionAnnotationConfig>>(starterState.userConfigs);
  const [hydratedKey, setHydratedKey] = useState<string>('');
  const editSeqRef = useRef<number>(0);
  const lastSubmittedKeyRef = useRef<string>('');

  const txValue = useMemo(() => ({ userConfigs, threads }), [userConfigs, threads]);
  const currentScopeKey = `${currentUserId}:${scenario.id}`;

  const autosave = useDraftAutosave<{ userConfigs: Record<string, TransactionAnnotationConfig>; threads: number }>({
    entityId: currentUserId && Object.keys(userConfigs).length > 0 ? currentScopeKey : '',
    value: txValue,
    starterValue: starterState,
    enabled: Boolean(currentUserId && hydratedKey === currentScopeKey && Object.keys(userConfigs).length > 0),
    serialize: serializeCanonicalTxDraft,
    saveLocal: (entityKey, val, meta) => {
      const { uid, entityId: sid } = splitTenantEntityKey(entityKey);
      if (uid && sid) saveTxLabLocalDraft(sid, val.userConfigs, val.threads, uid, meta);
    },
    saveCloud: async (entityKey, val, opts) => {
      const { uid, entityId: sid } = splitTenantEntityKey(entityKey);
      if (!uid || !sid) return { ok: false };
      return syncTxLabDraftWithCloud(sid, val.userConfigs, val.threads, {
        userId: uid,
        keepalive: opts.keepalive,
        signal: opts.signal,
        updatedAt: opts.updatedAt
      });
    },
    clearDraft: async (entityKey) => {
      const { uid, entityId: sid } = splitTenantEntityKey(entityKey);
      if (uid && sid) await clearTxLabDraftEverywhere(sid, uid);
    }
  });

  const hydrateBaseline = autosave.hydrateBaseline;

  useEffect(() => {
    let active = true;
    const localDraft = getTxLabLocalDraft(scenario.id, currentUserId);
    const initialWinner = resolveDraftWinner({
      local: localDraft
        ? {
            payload: { userConfigs: localDraft.userConfigs, threads: localDraft.threads },
            updatedAt: localDraft.updatedAt,
            syncedServerEpoch: localDraft.syncedServerEpoch,
            dirty: localDraft.dirty
          }
        : null,
      server: null,
      serverKnown: false,
      starter: starterState
    });

    setUserConfigs(initialWinner.payload.userConfigs);
    setThreadsState(initialWinner.payload.threads);
    setSelectedMethodId(scenario.services[0]?.methods[0]?.id);
    setHydratedKey(currentScopeKey);
    hydrateBaseline(initialWinner.payload, starterState, !initialWinner.needsCloudSync, initialWinner.resolvedUpdatedAt);

    const startEditSeq = editSeqRef.current;
    void fetchTxLabDraftFromCloud(scenario.id).then(({ known, draft: cloud }) => {
      if (!active || !known || editSeqRef.current !== startEditSeq) return;
      const latestLocal = getTxLabLocalDraft(scenario.id, currentUserId);
      const merged = resolveDraftWinner({
        local: latestLocal
          ? {
              payload: { userConfigs: latestLocal.userConfigs, threads: latestLocal.threads },
              updatedAt: latestLocal.updatedAt,
              syncedServerEpoch: latestLocal.syncedServerEpoch,
              dirty: latestLocal.dirty
            }
          : null,
        server: cloud ? { payload: { userConfigs: cloud.userConfigs, threads: cloud.threads }, updatedAt: cloud.updatedAt } : null,
        serverKnown: true,
        starter: starterState
      });

      if (merged.source === 'server') {
        setUserConfigs(merged.payload.userConfigs);
        setThreadsState(merged.payload.threads);
        hydrateBaseline(merged.payload, starterState, true, merged.resolvedUpdatedAt);
        saveTxLabLocalDraft(scenario.id, merged.payload.userConfigs, merged.payload.threads, currentUserId, {
          dirty: false,
          updatedAt: merged.resolvedUpdatedAt,
          syncedServerEpoch: merged.resolvedUpdatedAt
        });
      } else if (merged.source === 'starter' && latestLocal) {
        removeTxLabLocalDraft(scenario.id, currentUserId);
        setUserConfigs(starterState.userConfigs);
        setThreadsState(starterState.threads);
        hydrateBaseline(starterState, starterState, true, 0);
      }
    });

    return () => {
      active = false;
    };
  }, [scenario, starterState, currentUserId, currentScopeKey, hydrateBaseline]);

  const setThreads = useCallback((nextThreads: number) => {
    editSeqRef.current++;
    setThreadsState(nextThreads);
  }, []);

  const handleResetScenario = useCallback(() => {
    if (!window.confirm('Сбросить конфигурацию транзакций к исходным значениям (NONE)?')) return;
    editSeqRef.current++;
    setUserConfigs(starterState.userConfigs);
    setThreadsState(starterState.threads);
    void autosave.reset(starterState);
  }, [starterState, autosave]);

  const handleMethodConfigChange = useCallback((methodId: string, cfg: TransactionAnnotationConfig) => {
    editSeqRef.current++;
    setUserConfigs((prev) => ({
      ...prev,
      [methodId]: cfg
    }));
  }, []);

  // Real-time evaluation only after active scenario state finishes hydrating
  const isScenarioSynced = hydratedKey === currentScopeKey;
  const evalResult: ScenarioEvaluationResult = useMemo(() => {
    const cfg = isScenarioSynced ? userConfigs : starterState.userConfigs;
    const thr = isScenarioSynced ? threads : starterState.threads;
    return TransactionValidator.evaluateScenario(scenario, cfg, thr);
  }, [isScenarioSynced, scenario, userConfigs, threads, starterState]);

  useEffect(() => {
    if (!isScenarioSynced) return;
    setLatestTxEvaluation(evalResult);
    if (evalResult.isPassed) {
      if (academyBreadcrumbContext) {
        toggleAcademyStepProgress(
          academyBreadcrumbContext.courseId,
          academyBreadcrumbContext.stepNumber,
          true
        );
      }
      const dedupeKey = `${currentScopeKey}:${serializeCanonicalTxDraft({ userConfigs, threads })}`;
      if (lastSubmittedKeyRef.current === dedupeKey) return;
      lastSubmittedKeyRef.current = dedupeKey;
      void fetch('/api/roadmaps/transactions/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          scenarioId: scenario.id,
          passed: 1,
          score: evalResult.overallScore,
          userConfigs
        })
      }).catch((e) => console.warn('[TransactionLabArena] Failed to save submission:', e));
    }
  }, [isScenarioSynced, evalResult, currentScopeKey, scenario.id, userConfigs, threads, academyBreadcrumbContext, toggleAcademyStepProgress, setLatestTxEvaluation]);

  const handleAskTutorAboutRule = useCallback((ruleTitle: string, ruleSummary: string) => {
    toggleOpen(true);
    const { persona, assistanceLevel } = usePracticeTutorStore.getState();
    void sendMessage(
      `Разъясни подробно правило транзакций «${ruleTitle}»:\n${ruleSummary}\nКак это связано с текущим сценарием «${scenario.title}»?`,
      normalizePracticeContext({
        kataId: scenario.id,
        kataTitle: scenario.title,
        kataCategory: 'Spring Transactions',
        kataInstructions: scenario.problemStatement,
        activeFilePath: 'src/main/java/TransactionScenario.java',
        activeFileContent: scenario.services.map((s) => s.methods.map((m) => m.codeSnippet).join('\n')).join('\n'),
        persona,
        assistanceLevel
      })
    );
  }, [scenario, sendMessage, toggleOpen]);

  const handleSelectScenario = useCallback((id: string) => {
    setActiveScenarioId(id);
    openTransactionLab(id);
  }, [openTransactionLab]);

  return (
    <div className="flex flex-col h-[calc(100dvh-4rem)] overflow-hidden bg-pastel-bg text-pastel-text relative">
      {/* Top Workspace Navigation Bar */}
      <TransactionLabHeader
        scenario={scenario}
        onBack={onBack}
        lastSavedTime={autosave.lastSavedTime}
        isVoiceConnected={isVoiceConnected}
        onToggleVoice={togglePracticeVoice}
        isFocusMode={isFocusMode}
        onToggleFocusMode={() => setIsFocusMode(!isFocusMode)}
        onToggleCompass={() => toggleCompass()}
        onReset={handleResetScenario}
      />

      {/* Main Workspace Body */}
      <main className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-7xl mx-auto w-full space-y-4">
        {/* Scenario Selector & Problem Statement (Collapsible in Focus Mode) */}
        {!isFocusMode && (
          <>
            <TransactionScenarioSelector
              scenarios={filteredScenarios}
              activeScenarioId={scenario.id}
              selectedLevel={selectedLevel}
              onSelectLevel={setSelectedLevel}
              onSelectScenario={handleSelectScenario}
            />

            <div className="p-4 rounded-2xl bg-white/95 border border-pastel-border/80 shadow-xs space-y-2 text-pastel-text">
              <div className="flex items-center gap-2 font-bold text-xs uppercase tracking-wide text-violet-700">
                <BookOpen className="w-4 h-4" />
                <span>Постановка задачи и бизнес-инварианты</span>
              </div>
              <p className="text-xs text-pastel-text leading-relaxed bg-pastel-bg/60 p-3 rounded-xl border border-pastel-border/60">
                {scenario.problemStatement}
              </p>
            </div>
          </>
        )}

        {/* Services & Methods Implementation Cards */}
        <TransactionServiceEditor
          services={scenario.services}
          userConfigs={userConfigs}
          selectedMethodId={selectedMethodId}
          onSelectMethod={setSelectedMethodId}
          onMethodConfigChange={handleMethodConfigChange}
        />

        {/* Step-by-Step Interactive Timeline Scrubber & Concurrency Swimlanes */}
        <TransactionTimelineScrubber
          scenario={scenario}
          userConfigs={userConfigs}
          activeMethodId={selectedMethodId}
          onSelectMethod={setSelectedMethodId}
        />

        {/* HikariCP Slot Bay Meter */}
        <HikariPoolSlotMeter
          scenario={scenario}
          userConfigs={userConfigs}
          threads={threads}
          onThreadsChange={setThreads}
        />

        {/* Evaluation Verdict Card */}
        {evalResult && (
          <TransactionVerdictCard
            evalResult={evalResult}
            scenario={scenario}
            onStartVoiceDefense={onStartVoiceDefense}
          />
        )}
      </main>

      {/* Transaction Compass Dialog (Ctrl + /) */}
      <CompassDialogShell
        isOpen={isCompassOpen}
        onClose={() => toggleCompass(false)}
        domain="transaction"
        onGroundRule={(rule) => {
          toggleCompass(false);
          exitStealthMode('tutor');
          handleAskTutorAboutRule(rule.title, rule.shortFormula);
        }}
      />

      {/* Socratic AI Tutor & Whiteboard */}
      <WhiteboardDrawer
        isOpen={isWhiteboardOpen}
        onClose={() => setIsWhiteboardOpen(false)}
        state={activeWhiteboardState}
      />
    </div>
  );
};
