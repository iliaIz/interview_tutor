/**
 * useTopicCatalog.ts
 * Headless controller for TopicSelector catalog, SWR cache, persistence, and batch preparation.
 * SLA: <= 230 lines (Rule 8 compliant).
 */

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useAppStore, type SwrCacheEntry } from '../../store/useAppStore';
import { useAuthStore } from '../../store/useAuthStore';
import { TopicCatalogEngine, DomainGroupSummary } from '../../services/topics/TopicCatalogEngine';
import {
  decodeNavigationQuery,
  resolveColdStartValue,
  type TheoryNavParams
} from '../../services/catalogNavigationCodec';
import { urlNavigationCoordinator } from '../../services/urlNavigationSync';
import { THEORY_TOPICS_CATALOG_KEY } from '../../services/navigation/theoryUrlAdapter';
import { FsrsQueueItemDTO } from '../../types/fsrs';

const EMPTY_COLLAPSED: Record<string, boolean> = {};

export function hasWarmTopicsCache(
  swrEntry: SwrCacheEntry<any> | undefined,
  currentUserId: string
): boolean {
  return Boolean(
    swrEntry &&
    Array.isArray(swrEntry.items) &&
    swrEntry.items.length > 0 &&
    (!currentUserId || swrEntry.userId === currentUserId)
  );
}

export function resolveInitialTopicsFilters(
  urlTheory: TheoryNavParams | undefined,
  sessionFilters: Record<string, any> | undefined
): { domain: string; mode: 'domains' | 'grid'; q: string } {
  const domain = resolveColdStartValue(urlTheory?.domain, sessionFilters?.domain, 'all');
  const mode = resolveColdStartValue(urlTheory?.mode, sessionFilters?.mode, 'domains');
  const urlQ = !urlTheory?.view || urlTheory.view === 'topics' ? urlTheory?.q : undefined;
  const q = resolveColdStartValue(urlQ, sessionFilters?.q, '');
  return {
    domain: typeof domain === 'string' && domain ? domain : 'all',
    mode: mode === 'grid' ? 'grid' : 'domains',
    q: typeof q === 'string' ? q : ''
  };
}

export function useTopicCatalog() {
  const startStudyWithQuestions = useAppStore((s) => s.startStudyWithQuestions);
  const topicsProgress = useAppStore((s) => s.topicsProgress);
  const syncTopicProgress = useAppStore((s) => s.syncTopicProgress);
  const resetTopicProgress = useAppStore((s) => s.resetTopicProgress);
  const showToast = useAppStore((s) => s.showToast);
  const setCatalogFilters = useAppStore((s) => s.setCatalogFilters);
  const toggleCatalogSection = useAppStore((s) => s.toggleCatalogSection);
  const setSwrCache = useAppStore((s) => s.setSwrCache);
  const catalogSlice = useAppStore((s) => s.catalogStates[THEORY_TOPICS_CATALOG_KEY]);
  const swrEntry = useAppStore((s) => s.swrCaches[THEORY_TOPICS_CATALOG_KEY]);
  const currentUserId = useAuthStore((s) => s.currentUser?.id ?? '');

  const hasWarmCache = hasWarmTopicsCache(swrEntry, currentUserId);
  const topics: any[] = useMemo(
    () => (hasWarmCache ? swrEntry!.items : []),
    [hasWarmCache, swrEntry]
  );
  const [isFetching, setIsFetching] = useState<boolean>(() => !hasWarmCache);
  const loading = !hasWarmCache && isFetching;

  const [startingTopicId, setStartingTopicId] = useState<string | null>(null);
  const [isGlobalShuffle, setIsGlobalShuffle] = useState(false);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isRadarOpen, setIsRadarOpen] = useState(false);

  const viewMode: 'domains' | 'grid' = catalogSlice?.filters?.mode === 'grid' ? 'grid' : 'domains';
  const selectedDomain =
    typeof catalogSlice?.filters?.domain === 'string' && catalogSlice.filters.domain
      ? catalogSlice.filters.domain
      : 'all';
  const searchQuery = typeof catalogSlice?.filters?.q === 'string' ? catalogSlice.filters.q : '';
  const collapsedDomains = catalogSlice?.collapsedSections ?? EMPTY_COLLAPSED;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const snap = decodeNavigationQuery(window.location.search);
    if ((snap.tab === 'theory' || snap.theory) && snap.theory?.view && snap.theory.view !== 'topics') {
      void urlNavigationCoordinator.hydrateInitialUrl();
      return;
    }
    const cur = useAppStore.getState().catalogStates[THEORY_TOPICS_CATALOG_KEY];
    const resolved = resolveInitialTopicsFilters(snap.theory, cur?.filters);
    const curFilters = cur?.filters ?? {};
    if (
      resolved.domain !== (curFilters.domain ?? 'all') ||
      resolved.mode !== (curFilters.mode ?? 'domains') ||
      resolved.q !== (curFilters.q ?? '')
    ) {
      setCatalogFilters(THEORY_TOPICS_CATALOG_KEY, resolved);
    }
    if (!urlNavigationCoordinator.isHydratingFromHistory && useAppStore.getState().currentView === 'topics') {
      urlNavigationCoordinator.syncToUrl('replace');
    }
  }, [setCatalogFilters]);

  const fetchTopics = useCallback(async () => {
    const warm = hasWarmTopicsCache(useAppStore.getState().swrCaches[THEORY_TOPICS_CATALOG_KEY], currentUserId);
    if (!warm) {
      setIsFetching(true);
    }
    try {
      const res = await fetch('/api/topics');
      if (res.ok) {
        const data = await res.json();
        const loaded = Array.isArray(data) ? data : [];
        setSwrCache(THEORY_TOPICS_CATALOG_KEY, loaded, currentUserId);
        loaded.forEach((t: any) => {
          syncTopicProgress(t.id, t.completedCount || 0, t.percentage || 0, t.total || 0);
        });
      }
    } catch (e) {
      console.error('Error fetching topics:', e);
    } finally {
      setIsFetching(false);
    }
  }, [currentUserId, setSwrCache, syncTopicProgress]);

  useEffect(() => {
    void fetchTopics();
  }, [fetchTopics]);

  const setViewMode = useCallback((mode: 'domains' | 'grid') => {
    setCatalogFilters(THEORY_TOPICS_CATALOG_KEY, { mode });
    urlNavigationCoordinator.syncToUrl('replace');
  }, [setCatalogFilters]);

  const setSelectedDomain = useCallback((domain: string) => {
    setCatalogFilters(THEORY_TOPICS_CATALOG_KEY, { domain });
    urlNavigationCoordinator.syncToUrl('replace');
  }, [setCatalogFilters]);

  const setSearchQuery = useCallback((q: string) => {
    setCatalogFilters(THEORY_TOPICS_CATALOG_KEY, { q });
    urlNavigationCoordinator.scheduleReplaceSync(undefined, 250);
  }, [setCatalogFilters]);

  const toggleDomainCollapse = useCallback((domainId: string) => {
    toggleCatalogSection(THEORY_TOPICS_CATALOG_KEY, domainId);
    urlNavigationCoordinator.syncToUrl('replace');
  }, [toggleCatalogSection]);

  const domainOptions = useMemo(() => {
    return TopicCatalogEngine.computeDomainOptions(topics);
  }, [topics]);

  const activeDomainMeta = useMemo(() => {
    return domainOptions.find((d) => d.id === selectedDomain) || domainOptions[0];
  }, [domainOptions, selectedDomain]);

  const filteredTopics = useMemo(() => {
    return TopicCatalogEngine.filterTopics(topics, selectedDomain, searchQuery);
  }, [topics, selectedDomain, searchQuery]);

  const groupedDomains: DomainGroupSummary[] = useMemo(() => {
    return TopicCatalogEngine.computeDomainGroups(filteredTopics, topicsProgress);
  }, [filteredTopics, topicsProgress]);

  const handleStartTopic = useCallback(async (topicId: string, topicName: string, reset: boolean = false) => {
    setStartingTopicId(topicId);

    if (reset) {
      resetTopicProgress(topicId);
      try {
        await fetch(`/api/topics/${topicId}/reset`, { method: 'POST' });
      } catch (e) {
        console.warn('Error resetting topic progress on backend:', e);
      }
    }

    try {
      const isShuffle = isGlobalShuffle;
      const res = await fetch(`/api/topics/${topicId}/questions`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      }
      const data = await res.json();
      const allQuestions = data.questions || [];

      if (!allQuestions || allQuestions.length === 0) {
        showToast({
          type: 'warning',
          title: 'Вопросы не найдены',
          message: `Для темы "${topicName}" пока нет доступных вопросов.`
        });
        return;
      }

      const progress = topicsProgress[topicId];
      const localCompletedSet = new Set<string>(progress?.completedIds || []);

      const batchPortion = TopicCatalogEngine.prepareBlitzBatch(allQuestions, localCompletedSet, {
        reset,
        isShuffle
      });

      startStudyWithQuestions(topicId, topicName, batchPortion);
    } catch (e: any) {
      console.error('Error starting topic batch:', e);
      showToast({
        type: 'error',
        title: 'Ошибка загрузки вопросов',
        message: e?.message || 'Не удалось загрузить вопросы по выбранной теме.'
      });
    } finally {
      setStartingTopicId(null);
    }
  }, [isGlobalShuffle, topicsProgress, resetTopicProgress, showToast, startStudyWithQuestions]);

  const handleStartBlitzReview = useCallback((queueItems: FsrsQueueItemDTO[]) => {
    if (!queueItems || queueItems.length === 0) return;
    const questionsForStudy = TopicCatalogEngine.transformFsrsQueue(queueItems);
    startStudyWithQuestions('fsrs_blitz', '⚡ Блиц-повторение (FSRS-5)', questionsForStudy as any);
  }, [startStudyWithQuestions]);

  return {
    topics,
    loading,
    startingTopicId,
    viewMode,
    setViewMode,
    selectedDomain,
    setSelectedDomain,
    searchQuery,
    setSearchQuery,
    collapsedDomains,
    toggleDomainCollapse,
    isGlobalShuffle,
    setIsGlobalShuffle,
    isDropdownOpen,
    setIsDropdownOpen,
    isRadarOpen,
    setIsRadarOpen,
    domainOptions,
    activeDomainMeta,
    filteredTopics,
    groupedDomains,
    handleStartTopic,
    handleStartBlitzReview,
    refetch: fetchTopics
  };
}
