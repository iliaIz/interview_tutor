import { useState, useMemo, useCallback } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { SandboxExecutionResponse } from './SandboxTestConsole';
import { MutationExecutionResponse } from '../../types/practice';
import { useWorkspaceAutosave } from './useWorkspaceAutosave';
import { getCanonicalStarterFiles } from '../../services/practiceDraftResolver';
import { useEvaluationPipeline } from './useEvaluationPipeline';
import { DEFAULT_REQUIRED_MUTATION_SCORE } from './mutationConstants';
import { ReviewProgressEvent } from '../../types/practice';

export type EvaluationStageState = ReviewProgressEvent;

export function useWorkspaceRunner() {
  const {
    activePracticeChallenge,
    practiceWorkspaceFiles,
    activeWorkspaceFileIndex,
    activePracticePhase,
    practiceInitialNeedsCloudSync,
    practiceElapsedSeconds,
    isPracticeEvaluating,
    setIsPracticeEvaluating,
    setActivePracticeReport,
    showToast,
    academyBreadcrumbContext,
    toggleAcademyStepProgress,
    setLatestSandboxResult,
    setLatestMutationResult,
    setPracticeWorkspaceFiles,
    setActivePracticePhase
  } = useAppStore();

  const starterFiles = useMemo(
    () => (activePracticeChallenge ? getCanonicalStarterFiles(activePracticeChallenge, activePracticePhase) : []),
    [activePracticeChallenge, activePracticePhase]
  );

  const autosave = useWorkspaceAutosave({
    challengeId: activePracticeChallenge?.id,
    files: practiceWorkspaceFiles,
    starterFiles,
    activePhase: activePracticePhase,
    activeWorkspaceFileIndex,
    timeSpentSeconds: practiceElapsedSeconds,
    isInitialCloudSynced: !practiceInitialNeedsCloudSync,
    enabled: Boolean(activePracticeChallenge)
  });

  const [isSandboxRunning, setIsSandboxRunning] = useState(false);
  const [sandboxResult, setSandboxResult] = useState<SandboxExecutionResponse | null>(null);
  const [mutationResult, setMutationResult] = useState<MutationExecutionResponse | null>(null);

  const evalPipeline = useEvaluationPipeline();

  const isWriteTheTestsMode = Boolean(
    activePracticeChallenge?.challengeMode === 'write_the_tests' ||
    activePracticeChallenge?.track === 'testing_mutation' ||
    (activePracticeChallenge?.mutants && activePracticeChallenge.mutants.length > 0)
  );

  const handleRunSandbox = useCallback(async () => {
    if (!activePracticeChallenge || isSandboxRunning) return;
    const runChallengeId = activePracticeChallenge.id;
    void autosave.flushNow();
    setIsSandboxRunning(true);
    setSandboxResult(null);
    setMutationResult(null);

    try {
      if (isWriteTheTestsMode) {
        const res = await fetch('/api/sandbox/execute-mutation', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            challengeId: runChallengeId,
            files: practiceWorkspaceFiles,
            mutants: activePracticeChallenge.mutants || [],
            requiredScore: activePracticeChallenge.requiredMutationScore ?? DEFAULT_REQUIRED_MUTATION_SCORE
          })
        });

        const data: MutationExecutionResponse = await res.json();
        if (useAppStore.getState().activePracticeChallenge?.id !== runChallengeId) return;
        setMutationResult(data);
        setLatestMutationResult(data);

      } else {
        const res = await fetch('/api/sandbox/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            challengeId: runChallengeId,
            files: practiceWorkspaceFiles,
            activePhase: activePracticePhase
          })
        });

        const data: SandboxExecutionResponse = await res.json();
        if (useAppStore.getState().activePracticeChallenge?.id !== runChallengeId) return;
        setSandboxResult(data);
        setLatestSandboxResult(data);
      }
    } catch (e: any) {
      console.error('Failed to run sandbox:', e);
      showToast({
        type: 'error',
        title: 'Ошибка запуска песочницы',
        message: e.message || 'Не удалось связаться с сервером исполнения.'
      });
    } finally {
      setIsSandboxRunning(false);
    }
  }, [
    activePracticeChallenge,
    isSandboxRunning,
    isWriteTheTestsMode,
    practiceWorkspaceFiles,
    activePracticePhase,
    setLatestMutationResult,
    setLatestSandboxResult,
    showToast
  ]);

  const handleStartEvaluation = evalPipeline.handleStartEvaluation;

  const handleSaveDraft = useCallback(async (): Promise<boolean> => {
    if (!activePracticeChallenge || autosave.isSaving) return false;
    try {
      const ok = await autosave.flushNow();
      showToast(
        ok
          ? { type: 'success', title: 'Черновик сохранен', message: 'Решение синхронизировано с базой данных' }
          : { type: 'warning', title: 'Сохранено локально', message: 'Сервер недоступен; черновик сохранён в браузере' }
      );
      return ok;
    } catch {
      showToast({
        type: 'error',
        title: 'Ошибка сохранения',
        message: 'Не удалось сохранить черновик'
      });
      return false;
    }
  }, [activePracticeChallenge, autosave, showToast]);

  const handleResetWorkspace = useCallback(async () => {
    if (!activePracticeChallenge) return;

    try {
      const initialFiles = getCanonicalStarterFiles(activePracticeChallenge, 1);
      setActivePracticePhase(1);
      setPracticeWorkspaceFiles(initialFiles);
      await autosave.reset(initialFiles);

      showToast({
        type: 'info',
        title: 'Воркспейс сброшен',
        message: 'Файлы возвращены к исходным шаблонам.'
      });
    } catch (e) {
      console.error('Error resetting workspace:', e);
    }
  }, [activePracticeChallenge, setActivePracticePhase, setPracticeWorkspaceFiles, autosave, showToast]);

  return {
    isSandboxRunning,
    sandboxResult,
    setSandboxResult,
    mutationResult,
    setMutationResult,
    isWriteTheTestsMode,
    isSavingDraft: autosave.isSaving,
    lastSavedTime: autosave.lastSavedTime,
    syncStatus: autosave.syncStatus,
    evaluationTimer: evalPipeline.evaluationTimer,
    evaluationStage: evalPipeline.currentStage,
    evalPipeline,
    handleRunSandbox,
    handleStartEvaluation,
    handleSaveDraft,
    handleResetWorkspace
  };
}
