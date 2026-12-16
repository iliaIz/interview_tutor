/**
 * useQuestionExplorerState.ts
 * Persisted filters, expanded answers, SWR question cache, URL sync & scroll anchor capture for QuestionExplorer.
 * SLA: <= 160 lines (Rule 8 compliant).
 */

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { useAuthStore } from '../../store/useAuthStore';
import type { QuestionWithStatus, FilterStatus } from '../../services/QuestionCatalogEngine';
import { decodeNavigationQuery, resolveColdStartValue, type TheoryNavParams } from '../../services/catalogNavigationCodec';
import { urlNavigationCoordinator } from '../../services/urlNavigationSync';
import { getTheoryQuestionsCatalogKey, THEORY_TOPICS_CATALOG_KEY } from '../../services/navigation/theoryUrlAdapter';
import { computeAnchorSnapshot } from '../../hooks/useCatalogScrollAnchor';

const EMPTY_SECTIONS: Record<string, boolean> = {};
const VALID_FILTERS = new Set<FilterStatus>(['all', 'uncompleted', 'completed', 'mastered']);

export function resolveInitialQuestionFilters(
  urlTheory: TheoryNavParams | undefined,
  sessionFilters: Record<string, any> | undefined
): { status: FilterStatus; q: string } {
  const rawStatus = resolveColdStartValue(urlTheory?.status, sessionFilters?.status, 'all');
  const status: FilterStatus = VALID_FILTERS.has(rawStatus as FilterStatus) ? (rawStatus as FilterStatus) : 'all';
  const urlQ = urlTheory?.view === 'questions' ? urlTheory?.q : undefined;
  const q = resolveColdStartValue(urlQ, sessionFilters?.q, '');
  return { status, q: typeof q === 'string' ? q : '' };
}

function isWarmCache(entry: { items?: any[]; userId?: string } | undefined, userId: string): boolean {
  return Boolean(entry && Array.isArray(entry.items) && entry.items.length > 0 && (!userId || entry.userId === userId));
}

export function useQuestionExplorerState() {
  const selectedTopicId = useAppStore((s) => s.selectedTopicId);
  const selectedTopicName = useAppStore((s) => s.selectedTopicName);
  const currentUserId = useAuthStore((s) => s.currentUser?.id ?? '');
  const {
    setSelectedTopic, fetchTopicEvaluations, showToast, setCatalogFilters,
    toggleCatalogSection, setCatalogSelectedId, setCatalogScrollAnchor, setSwrCache
  } = useAppStore.getState();

  const catalogKey = selectedTopicId ? getTheoryQuestionsCatalogKey(selectedTopicId) : 'theory:questions:__none__';
  const catalogSlice = useAppStore((s) => s.catalogStates[catalogKey]);
  const swrEntry = useAppStore((s) => s.swrCaches[catalogKey]);
  const cachedTopicMeta = useAppStore((s) =>
    selectedTopicId ? s.swrCaches[THEORY_TOPICS_CATALOG_KEY]?.items?.find((t: any) => t?.id === selectedTopicId) ?? null : null
  );

  const hasWarmCache = Boolean(selectedTopicId && isWarmCache(swrEntry, currentUserId));
  const questions: QuestionWithStatus[] = useMemo(
    () => (hasWarmCache ? (swrEntry!.items as QuestionWithStatus[]) : []),
    [hasWarmCache, swrEntry]
  );
  const [isFetching, setIsFetching] = useState<boolean>(() => !hasWarmCache);
  const loading = Boolean(selectedTopicId) && !hasWarmCache && isFetching;
  const [topicMetaState, setTopicMetaState] = useState<any>(null);
  const topicMeta = topicMetaState ?? cachedTopicMeta;

  const searchQuery = typeof catalogSlice?.filters?.q === 'string' ? catalogSlice.filters.q : '';
  const rawStatus = catalogSlice?.filters?.status;
  const statusFilter: FilterStatus = VALID_FILTERS.has(rawStatus) ? rawStatus : 'all';

  const expandedAnswers = useMemo(() => {
    const sections = catalogSlice?.collapsedSections ?? EMPTY_SECTIONS;
    const next = new Set<string>();
    for (const [id, open] of Object.entries(sections)) {
      if (open) next.add(id);
    }
    return next;
  }, [catalogSlice?.collapsedSections]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const snap = decodeNavigationQuery(window.location.search);
    if (
      (snap.tab === 'theory' || snap.theory) &&
      ((snap.theory?.view && snap.theory.view !== 'questions') ||
        (snap.theory?.topic && snap.theory.topic !== selectedTopicId))
    ) {
      void urlNavigationCoordinator.hydrateInitialUrl();
      return;
    }
    if (!selectedTopicId) return;
    const cur = useAppStore.getState().catalogStates[catalogKey];
    const resolved = resolveInitialQuestionFilters(snap.theory, cur?.filters);
    const curFilters = cur?.filters ?? {};
    if (resolved.status !== (curFilters.status ?? 'all') || resolved.q !== (curFilters.q ?? '')) {
      setCatalogFilters(catalogKey, resolved);
    }
    if (!urlNavigationCoordinator.isHydratingFromHistory && useAppStore.getState().currentView === 'questions') {
      urlNavigationCoordinator.syncToUrl('replace');
    }
  }, [selectedTopicId, catalogKey, setCatalogFilters]);

  useEffect(() => {
    if (!selectedTopicId) return;
    let cancelled = false;
    const warm = isWarmCache(useAppStore.getState().swrCaches[catalogKey], currentUserId);
    if (!warm) setIsFetching(true);

    (async () => {
      try {
        const res = await fetch(`/api/topics/${selectedTopicId}/questions`);
        if (cancelled) return;
        if (res.ok) {
          const data = await res.json();
          if (cancelled) return;
          setSwrCache(catalogKey, data.questions || [], currentUserId);
          setTopicMetaState(data.meta || null);
          const curTopicName = useAppStore.getState().selectedTopicName;
          if (data.meta?.name && (!curTopicName || curTopicName === selectedTopicId)) {
            setSelectedTopic(selectedTopicId, data.meta.name);
          }
        } else {
          showToast({ type: 'error', title: 'Ошибка загрузки вопросов', message: 'Не удалось получить список вопросов с сервера.' });
        }
      } catch (e: any) {
        if (!cancelled) showToast({ type: 'error', title: 'Сбой сети', message: e?.message || 'Проверьте соединение с сервером.' });
      } finally {
        if (!cancelled) setIsFetching(false);
      }
    })();

    void fetchTopicEvaluations(selectedTopicId);
    return () => { cancelled = true; };
  }, [selectedTopicId, catalogKey, currentUserId, setSwrCache, fetchTopicEvaluations, showToast, setSelectedTopic]);

  const setSearchQuery = useCallback((q: string) => {
    if (!selectedTopicId) return;
    setCatalogFilters(catalogKey, { q });
    urlNavigationCoordinator.scheduleReplaceSync(undefined, 250);
  }, [selectedTopicId, catalogKey, setCatalogFilters]);

  const setStatusFilter = useCallback((status: FilterStatus) => {
    if (!selectedTopicId) return;
    setCatalogFilters(catalogKey, { status });
    urlNavigationCoordinator.syncToUrl('replace');
  }, [selectedTopicId, catalogKey, setCatalogFilters]);

  const toggleAnswer = useCallback((id: string) => {
    if (!selectedTopicId) return;
    toggleCatalogSection(catalogKey, id);
    urlNavigationCoordinator.syncToUrl('replace');
  }, [selectedTopicId, catalogKey, toggleCatalogSection]);

  const captureAnchor = useCallback((entityId: string | null, items: QuestionWithStatus[], listEl?: HTMLElement | null) => {
    if (!selectedTopicId) return;
    setCatalogScrollAnchor(catalogKey, computeAnchorSnapshot(items, entityId, listEl));
    if (entityId) setCatalogSelectedId(catalogKey, entityId);
  }, [selectedTopicId, catalogKey, setCatalogScrollAnchor, setCatalogSelectedId]);

  return {
    catalogKey, selectedTopicId, selectedTopicName, questions, loading, topicMeta,
    searchQuery, setSearchQuery, statusFilter, setStatusFilter, expandedAnswers, toggleAnswer, captureAnchor
  };
}
