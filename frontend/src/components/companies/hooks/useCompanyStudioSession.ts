import { useEffect, useMemo, useCallback, useRef } from 'react';
import { useAppStore } from '../../../store/useAppStore';
import { CompanyProfile, CompanyPipelineStage, TargetArena } from '@interview-prep/shared';
import { usePracticeTutorStore } from '../../../store/usePracticeTutorStore';
import { normalizeCompanyContext } from '@interview-prep/shared';
import { launchArenaTask, resolveStageTarget, resolveRunbookTaskTarget } from '../../../services/arenaNavigator';
import { urlNavigationCoordinator } from '../../../services/urlNavigationSync';
import { computeAnchorSnapshot } from '../../../hooks/useCatalogScrollAnchor';

export interface UseCompanyStudioSessionReturn {
  profile: CompanyProfile | null;
  readinessIndex: number;
  isAlfa: boolean;
  completedSet: Set<string>;
  fetchProfiles: () => Promise<void>;
  fetchReadiness: () => Promise<void>;
  handleLaunchStage: (stage: CompanyPipelineStage) => void;
  handleNavigateToTask: (taskId: string, explicitArena?: TargetArena) => void;
  openCopilot: () => void;
}

export function useCompanyStudioSession(): UseCompanyStudioSessionReturn {
  const companyProfiles = useAppStore((s) => s.companyProfiles);
  const selectedCompanyProfileId = useAppStore((s) => s.selectedCompanyProfileId);
  const activeCompanySubTab = useAppStore((s) => s.activeCompanySubTab);
  const completedCompanyStageIds = useAppStore((s) => s.completedCompanyStageIds);
  const companyReadinessData = useAppStore((s) => s.companyReadinessData);
  const setCompanyProfiles = useAppStore((s) => s.setCompanyProfiles);
  const setSelectedCompanyProfileId = useAppStore((s) => s.setSelectedCompanyProfileId);
  const setActiveCompanySubTab = useAppStore((s) => s.setActiveCompanySubTab);
  const setCompletedCompanyStageIds = useAppStore((s) => s.setCompletedCompanyStageIds);
  const setCompanyReadinessData = useAppStore((s) => s.setCompanyReadinessData);
  const setTargetSqlChallengeId = useAppStore((s) => s.setTargetSqlChallengeId);
  const setIsCompanyVoiceOpen = useAppStore((s) => s.setIsCompanyVoiceOpen);
  const setIsCompanyLoading = useAppStore((s) => s.setIsCompanyLoading);
  const setCompanyLoadError = useAppStore((s) => s.setCompanyLoadError);

  const fetchReadiness = useCallback(async () => {
    try {
      const res = await fetch(`/api/companies/${selectedCompanyProfileId}/readiness`, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setCompanyReadinessData(data);
      }
    } catch {}
  }, [selectedCompanyProfileId, setCompanyReadinessData]);

  const fetchProfiles = useCallback(async () => {
    setIsCompanyLoading(true);
    setCompanyLoadError(null);
    try {
      const res = await fetch('/api/companies', { credentials: 'include' });
      if (!res.ok) throw new Error(`Ошибка сервера (${res.status}): не удалось получить профили`);
      const data: CompanyProfile[] = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        setCompanyProfiles(data);
        if (!data.some((p) => p.id === selectedCompanyProfileId)) {
          setSelectedCompanyProfileId(data[0].id);
        }
      } else {
        throw new Error('Список профилей компаний пуст');
      }
    } catch (err: any) {
      console.error('[CompanyPrepStudio] Failed to load profiles:', err);
      setCompanyLoadError(err.message || 'Ошибка загрузки профиля компании');
    } finally {
      setIsCompanyLoading(false);
    }
  }, [selectedCompanyProfileId, setCompanyProfiles, setSelectedCompanyProfileId, setIsCompanyLoading, setCompanyLoadError]);

  useEffect(() => {
    void fetchProfiles();
  }, [fetchProfiles]);

  useEffect(() => {
    void fetchReadiness();
  }, [fetchReadiness]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(`company_stages_${selectedCompanyProfileId}`);
      setCompletedCompanyStageIds(saved ? JSON.parse(saved) : []);
    } catch {
      setCompletedCompanyStageIds([]);
    }
  }, [selectedCompanyProfileId, setCompletedCompanyStageIds]);

  const profile = useMemo(() => {
    return companyProfiles.find((p) => p.id === selectedCompanyProfileId) || companyProfiles[0] || null;
  }, [companyProfiles, selectedCompanyProfileId]);

  useEffect(() => {
    if (!profile) return;
    const hasTheory = Boolean(profile.readinessConfig?.questionCatalogFile);
    const hasChallenges = Boolean(profile.curatedChallenges && profile.curatedChallenges.length > 0);
    if ((activeCompanySubTab === 'theory' && !hasTheory) || (activeCompanySubTab === 'challenges' && !hasChallenges)) {
      setActiveCompanySubTab('pipeline');
    }
  }, [profile, activeCompanySubTab, setActiveCompanySubTab]);

  const setActiveContext = usePracticeTutorStore((s) => s.setActiveContext);
  const toggleOpen = usePracticeTutorStore((s) => s.toggleOpen);

  const prevCompanyIdRef = useRef(selectedCompanyProfileId);
  useEffect(() => {
    if (prevCompanyIdRef.current !== selectedCompanyProfileId) {
      prevCompanyIdRef.current = selectedCompanyProfileId;
      if (!urlNavigationCoordinator.isHydratingFromHistory) {
        setTargetSqlChallengeId(undefined);
      }
    }
  }, [selectedCompanyProfileId, setTargetSqlChallengeId]);

  useEffect(() => {
    if (!profile) {
      setActiveContext(null);
      return;
    }
    if (activeCompanySubTab !== 'sql_arena') {
      setActiveContext(
        normalizeCompanyContext({
          profile,
          activeStage: profile.stages[0],
          activeTaskTitle: `Целевая подготовка: ${profile.name} [${activeCompanySubTab}]`
        })
      );
    }
  }, [profile, activeCompanySubTab, setActiveContext]);

  useEffect(() => {
    return () => {
      setActiveContext(null);
    };
  }, [setActiveContext]);

  const readinessIndex = useMemo(() => {
    if (companyReadinessData?.overallPercentage !== undefined) {
      return companyReadinessData.overallPercentage;
    }
    if (!profile) return 0;
    let score = 0;
    const completedSet = new Set(completedCompanyStageIds);
    for (const stage of profile.stages) {
      if (completedSet.has(stage.id)) score += stage.weight * 100;
    }
    return Math.min(100, Math.round(score));
  }, [profile, completedCompanyStageIds, companyReadinessData]);

  const captureSubTabAnchor = useCallback(() => {
    const catalogKey = `companies:${selectedCompanyProfileId}`;
    const existing = useAppStore.getState().catalogStates[catalogKey];
    if (existing?.scrollAnchor && Date.now() - existing.scrollAnchor.capturedAt < 500) return;
    useAppStore.getState().setCatalogScrollAnchor(
      catalogKey,
      computeAnchorSnapshot([], existing?.selectedId ?? null)
    );
  }, [selectedCompanyProfileId]);

  const handleLaunchStage = useCallback((stage: CompanyPipelineStage) => {
    const target = resolveStageTarget(stage);
    if (target.arena !== 'voice_modal') captureSubTabAnchor();
    void launchArenaTask(target, {
      setActiveSubTab: (tab: any) => setActiveCompanySubTab(tab),
      setTargetSqlChallengeId,
      setIsVoiceOpen: setIsCompanyVoiceOpen
    });
  }, [captureSubTabAnchor, setActiveCompanySubTab, setTargetSqlChallengeId, setIsCompanyVoiceOpen]);

  const handleNavigateToTask = useCallback((taskId: string, explicitArena?: TargetArena) => {
    if (!profile) return;
    const target = resolveRunbookTaskTarget(taskId, profile, explicitArena);
    if (target.arena !== 'voice_modal') captureSubTabAnchor();
    void launchArenaTask(target, {
      setActiveSubTab: (tab: any) => setActiveCompanySubTab(tab),
      setTargetSqlChallengeId,
      setIsVoiceOpen: setIsCompanyVoiceOpen
    });
  }, [profile, captureSubTabAnchor, setActiveCompanySubTab, setTargetSqlChallengeId, setIsCompanyVoiceOpen]);

  const openCopilot = useCallback(() => {
    if (!profile) return;
    if (activeCompanySubTab === 'sql_arena') {
      const store = usePracticeTutorStore.getState();
      if (store.isCopilotStealth) {
        store.exitStealthMode('tutor');
      } else {
        store.setRightDockTab('tutor');
        toggleOpen(true);
      }
      return;
    }
    setActiveContext(
      normalizeCompanyContext({
        profile,
        activeStage: profile.stages[0],
        activeTaskTitle: `Целевая подготовка: ${profile.name} (${activeCompanySubTab})`
      })
    );
    toggleOpen(true);
  }, [profile, activeCompanySubTab, setActiveContext, toggleOpen]);

  const isAlfa = profile?.id === 'alfa_digital';
  const completedSet = useMemo(() => new Set(completedCompanyStageIds), [completedCompanyStageIds]);

  return {
    profile,
    readinessIndex,
    isAlfa,
    completedSet,
    fetchProfiles,
    fetchReadiness,
    handleLaunchStage,
    handleNavigateToTask,
    openCopilot
  };
}
