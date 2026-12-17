import { useState, useEffect, useMemo, useCallback } from 'react';
import { CodingChallenge, ChallengeCategory } from '../../../types/practice';
import {
  GRADE_CONFIG,
  StatusFilter,
  isChallengeInCategory,
  isChallengeInArchetype
} from '../PracticeCatalogConstants';
import { useAppStore, type ScrollAnchorSnapshot, type SwrCacheEntry } from '../../../store/useAppStore';
import { useAuthStore } from '../../../store/useAuthStore';
import { resolveNeighborFallbackId } from '../../../hooks/useCatalogScrollAnchor';
import {
  decodeNavigationQuery,
  resolveColdStartValue,
  type PracticeNavParams
} from '../../../services/catalogNavigationCodec';
import { urlNavigationCoordinator } from '../../../services/urlNavigationSync';

const PRACTICE_CATALOG_KEY = 'practice';
const EMPTY_COLLAPSED: Record<string, boolean> = {};

export interface PracticeFilterValues {
  cat: ChallengeCategory;
  arch: string;
  status: StatusFilter;
  q: string;
}

export function hasWarmPracticeCache(
  swrEntry: SwrCacheEntry<CodingChallenge> | undefined,
  currentUserId: string
): boolean {
  return Boolean(
    swrEntry &&
    Array.isArray(swrEntry.items) &&
    swrEntry.items.length > 0 &&
    (!currentUserId || swrEntry.userId === currentUserId)
  );
}

export function resolveInitialPracticeFilters(
  urlPractice: PracticeNavParams | undefined,
  sessionFilters: Record<string, any> | undefined
): PracticeFilterValues {
  return {
    cat: resolveColdStartValue(
      urlPractice?.cat as ChallengeCategory | undefined,
      sessionFilters?.cat as ChallengeCategory | undefined,
      'all'
    ),
    arch: resolveColdStartValue(urlPractice?.arch, sessionFilters?.arch, 'all'),
    status: resolveColdStartValue(urlPractice?.status, sessionFilters?.status, 'all'),
    q: resolveColdStartValue(urlPractice?.q, sessionFilters?.q, '')
  };
}

export function filterPracticeChallenges(
  challenges: CodingChallenge[],
  filters: {
    selectedCategory: ChallengeCategory;
    selectedArchetype: string;
    statusFilter: StatusFilter;
    searchQuery: string;
  }
): CodingChallenge[] {
  const { selectedCategory, selectedArchetype, statusFilter, searchQuery } = filters;
  return challenges.filter((c) => {
    if (!isChallengeInCategory(c, selectedCategory)) return false;
    if (!isChallengeInArchetype(c, selectedCategory, selectedArchetype)) return false;

    if (statusFilter !== 'all') {
      if (statusFilter === 'completed' && c.status !== 'COMPLETED') return false;
      if (statusFilter === 'in_progress' && c.status !== 'IN_PROGRESS' && c.status !== 'FAILED') return false;
      if (
        statusFilter === 'not_started' &&
        (c.status === 'COMPLETED' || c.status === 'IN_PROGRESS' || c.status === 'FAILED')
      ) {
        return false;
      }
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const inTitle = c.title.toLowerCase().includes(q);
      const inDesc = (c.shortDescription || '').toLowerCase().includes(q);
      const inStack = (c.targetStack || '').toLowerCase().includes(q);
      const inCode = (c.taskCode || c.id || '').toLowerCase().includes(q);
      if (!inTitle && !inDesc && !inStack && !inCode) return false;
    }

    return true;
  });
}

export function resolvePracticeSelection(
  filteredChallenges: CodingChallenge[],
  selectedId: string | null,
  scrollAnchor: ScrollAnchorSnapshot | null
): string | null {
  if (filteredChallenges.length === 0) return selectedId;
  if (selectedId && filteredChallenges.some((c) => c.id === selectedId)) return selectedId;
  return resolveNeighborFallbackId(
    filteredChallenges,
    scrollAnchor?.entityId ?? selectedId,
    scrollAnchor?.fallbackNextId ?? null,
    scrollAnchor?.fallbackPrevId ?? null
  );
}

export interface UsePracticeCatalogFilterReturn {
  challenges: CodingChallenge[];
  filteredChallenges: CodingChallenge[];
  loading: boolean;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  selectedCategory: ChallengeCategory;
  setSelectedCategory: (cat: ChallengeCategory) => void;
  selectedArchetype: string;
  setSelectedArchetype: (arch: string) => void;
  statusFilter: StatusFilter;
  setStatusFilter: (filter: StatusFilter) => void;
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  activeChallenge: CodingChallenge | null;
  collapsedGrades: Record<string, boolean>;
  toggleGrade: (gradeId: string) => void;
  categoryStats: {
    total: number;
    completed: number;
    inProgress: number;
    notStarted: number;
    percent: number;
  };
  groupedSections: Array<{
    grade: any;
    items: CodingChallenge[];
    completedCount: number;
    totalCount: number;
    progressPercent: number;
  }>;
  fetchChallenges: () => Promise<void>;
}

export function usePracticeCatalogFilter(): UsePracticeCatalogFilterReturn {
  const showToast = useAppStore((s) => s.showToast);
  const setCatalogFilters = useAppStore((s) => s.setCatalogFilters);
  const toggleCatalogSection = useAppStore((s) => s.toggleCatalogSection);
  const setCatalogSelectedId = useAppStore((s) => s.setCatalogSelectedId);
  const setSwrCache = useAppStore((s) => s.setSwrCache);
  const catalogSlice = useAppStore((s) => s.catalogStates[PRACTICE_CATALOG_KEY]);
  const swrEntry = useAppStore((s) => s.swrCaches[PRACTICE_CATALOG_KEY]);
  const currentUserId = useAuthStore((s) => s.currentUser?.id ?? '');

  const hasWarmCache = hasWarmPracticeCache(swrEntry, currentUserId);
  const challenges: CodingChallenge[] = useMemo(
    () => (hasWarmCache ? (swrEntry!.items as CodingChallenge[]) : []),
    [hasWarmCache, swrEntry]
  );
  const [isFetching, setIsFetching] = useState<boolean>(() => !hasWarmCache);
  const loading = !hasWarmCache && isFetching;

  const selectedCategory = (catalogSlice?.filters?.cat as ChallengeCategory) ?? 'all';
  const selectedArchetype = (catalogSlice?.filters?.arch as string) ?? 'all';
  const statusFilter = (catalogSlice?.filters?.status as StatusFilter) ?? 'all';
  const searchQuery = (catalogSlice?.filters?.q as string) ?? '';
  const selectedId = catalogSlice?.selectedId ?? null;
  const collapsedGrades = catalogSlice?.collapsedSections ?? EMPTY_COLLAPSED;

  // Enforce URL > sessionStorage > default precedence on direct/standalone mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const snap = decodeNavigationQuery(window.location.search);
    if (!snap.practice) return;
    const cur = useAppStore.getState().catalogStates[PRACTICE_CATALOG_KEY];
    const resolved = resolveInitialPracticeFilters(snap.practice, cur?.filters);
    const curFilters = cur?.filters ?? {};
    if (
      resolved.cat !== (curFilters.cat ?? 'all') ||
      resolved.arch !== (curFilters.arch ?? 'all') ||
      resolved.status !== (curFilters.status ?? 'all') ||
      resolved.q !== (curFilters.q ?? '')
    ) {
      setCatalogFilters(PRACTICE_CATALOG_KEY, resolved);
    }
    const resolvedSel = resolveColdStartValue(snap.practice.sel, cur?.selectedId ?? undefined, null);
    if (resolvedSel !== (cur?.selectedId ?? null)) {
      setCatalogSelectedId(PRACTICE_CATALOG_KEY, resolvedSel);
    }
  }, [setCatalogFilters, setCatalogSelectedId]);

  // Note: selectedId MUST NOT be in dependencies so clicking/ArrowUp/Down triggers 0 refetches.
  const fetchChallenges = useCallback(async () => {
    const warm = hasWarmPracticeCache(useAppStore.getState().swrCaches[PRACTICE_CATALOG_KEY], currentUserId);
    if (!warm) {
      setIsFetching(true);
    }
    try {
      const res = await fetch('/api/practice/challenges', { credentials: 'include' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const loaded: CodingChallenge[] = Array.isArray(data) ? data : (data.challenges || []);
      setSwrCache(PRACTICE_CATALOG_KEY, loaded, currentUserId);
    } catch (err: any) {
      console.error('Failed to load challenges:', err);
      showToast({
        type: 'error',
        title: 'Ошибка каталога',
        message: 'Не удалось загрузить каталог практических задач.'
      });
    } finally {
      setIsFetching(false);
    }
  }, [currentUserId, setSwrCache, showToast]);

  useEffect(() => {
    void fetchChallenges();
  }, [fetchChallenges]);

  const setSearchQuery = useCallback((q: string) => {
    setCatalogFilters(PRACTICE_CATALOG_KEY, { q });
    urlNavigationCoordinator.scheduleReplaceSync(undefined, 250);
  }, [setCatalogFilters]);

  const setSelectedCategory = useCallback((cat: ChallengeCategory) => {
    setCatalogFilters(PRACTICE_CATALOG_KEY, { cat });
    urlNavigationCoordinator.syncToUrl('replace');
  }, [setCatalogFilters]);

  const setSelectedArchetype = useCallback((arch: string) => {
    setCatalogFilters(PRACTICE_CATALOG_KEY, { arch });
    urlNavigationCoordinator.syncToUrl('replace');
  }, [setCatalogFilters]);

  const setStatusFilter = useCallback((status: StatusFilter) => {
    setCatalogFilters(PRACTICE_CATALOG_KEY, { status });
    urlNavigationCoordinator.syncToUrl('replace');
  }, [setCatalogFilters]);

  const setSelectedId = useCallback((id: string | null) => {
    setCatalogSelectedId(PRACTICE_CATALOG_KEY, id);
    urlNavigationCoordinator.syncToUrl('replace');
  }, [setCatalogSelectedId]);

  const toggleGrade = useCallback((gradeId: string) => {
    toggleCatalogSection(PRACTICE_CATALOG_KEY, gradeId);
  }, [toggleCatalogSection]);

  const filteredChallenges = useMemo(
    () => filterPracticeChallenges(challenges, { selectedCategory, selectedArchetype, statusFilter, searchQuery }),
    [challenges, selectedCategory, selectedArchetype, statusFilter, searchQuery]
  );

  useEffect(() => {
    if (filteredChallenges.length === 0) return;
    const anchor = useAppStore.getState().catalogStates[PRACTICE_CATALOG_KEY]?.scrollAnchor ?? null;
    const nextSelected = resolvePracticeSelection(filteredChallenges, selectedId, anchor);
    if (nextSelected && nextSelected !== selectedId) {
      setCatalogSelectedId(PRACTICE_CATALOG_KEY, nextSelected);
      urlNavigationCoordinator.syncToUrl('replace');
    }
  }, [filteredChallenges, selectedId, setCatalogSelectedId]);

  const activeChallenge = useMemo(() => {
    return filteredChallenges.find((c) => c.id === selectedId) || filteredChallenges[0] || null;
  }, [filteredChallenges, selectedId]);

  const categoryStats = useMemo(() => {
    const relevant = challenges.filter((c) => isChallengeInCategory(c, selectedCategory));
    const completed = relevant.filter((c) => c.status === 'COMPLETED').length;
    const inProgress = relevant.filter((c) => c.status === 'IN_PROGRESS' || c.status === 'FAILED').length;
    const total = relevant.length;
    return {
      total,
      completed,
      inProgress,
      notStarted: total - completed - inProgress,
      percent: total > 0 ? Math.round((completed / total) * 100) : 0
    };
  }, [challenges, selectedCategory]);

  const groupedSections = useMemo(() => {
    return GRADE_CONFIG.map((grade) => {
      const allForGrade = challenges.filter((c) => {
        if (!isChallengeInCategory(c, selectedCategory)) return false;
        return c.difficulty === grade.id;
      });
      const items = filteredChallenges.filter((c) => c.difficulty === grade.id);
      const completedCount = allForGrade.filter((c) => c.status === 'COMPLETED').length;
      const totalCount = allForGrade.length;
      const progressPercent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
      return { grade, items, completedCount, totalCount, progressPercent };
    }).filter((sec) => sec.items.length > 0);
  }, [challenges, filteredChallenges, selectedCategory]);

  return {
    challenges,
    filteredChallenges,
    loading,
    searchQuery,
    setSearchQuery,
    selectedCategory,
    setSelectedCategory,
    selectedArchetype,
    setSelectedArchetype,
    statusFilter,
    setStatusFilter,
    selectedId,
    setSelectedId,
    activeChallenge,
    collapsedGrades,
    toggleGrade,
    categoryStats,
    groupedSections,
    fetchChallenges
  };
}
