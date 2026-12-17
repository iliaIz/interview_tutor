import { useMemo, useEffect, useCallback } from 'react';
import { SystemDesignScenario } from '../../../types/nextgen';
import { LevelFilter, getScenarioRung } from '../utils/scenarioLevel';
import { useAppStore, type ScrollAnchorSnapshot } from '../../../store/useAppStore';
import { resolveNeighborFallbackId } from '../../../hooks/useCatalogScrollAnchor';
import {
  decodeNavigationQuery,
  resolveColdStartValue,
  type SystemDesignNavParams
} from '../../../services/catalogNavigationCodec';
import { urlNavigationCoordinator } from '../../../services/urlNavigationSync';

const SD_CATALOG_KEY = 'system_design';

export interface SystemDesignFilterValues {
  level: LevelFilter;
  cat: string;
  q: string;
}

export function resolveInitialSystemDesignFilters(
  urlSd: SystemDesignNavParams | undefined,
  sessionFilters: Record<string, any> | undefined
): SystemDesignFilterValues {
  return {
    level: resolveColdStartValue(urlSd?.level as LevelFilter | undefined, sessionFilters?.level as LevelFilter | undefined, 'all'),
    cat: resolveColdStartValue(urlSd?.cat, sessionFilters?.cat, 'all'),
    q: resolveColdStartValue(urlSd?.q, sessionFilters?.q, '')
  };
}

export function filterSystemDesignScenarios(
  scenarios: SystemDesignScenario[],
  filters: { selectedLevel: LevelFilter; selectedCategory: string; searchQuery: string }
): SystemDesignScenario[] {
  const { selectedLevel, selectedCategory, searchQuery } = filters;
  const q = searchQuery.trim().toLowerCase();
  return scenarios.filter((s) => {
    const matchesLevel = selectedLevel === 'all' || getScenarioRung(s) === selectedLevel;
    const matchesCat =
      selectedCategory === 'all' || s.archetype === selectedCategory || s.category === selectedCategory;
    const matchesSearch =
      !q ||
      s.title.toLowerCase().includes(q) ||
      (s.subtitle || '').toLowerCase().includes(q) ||
      (s.archetype || '').toLowerCase().includes(q) ||
      (s.category || '').toLowerCase().includes(q) ||
      (s.canonical_id || s.id || '').toLowerCase().includes(q) ||
      (s.problem_statement || s.contextMarkdown || '').toLowerCase().includes(q);
    return matchesLevel && matchesCat && matchesSearch;
  });
}

export function resolveSystemDesignSelection(
  filteredScenarios: SystemDesignScenario[],
  selectedScenarioId: string | null,
  scrollAnchor: ScrollAnchorSnapshot | null
): string | null {
  if (filteredScenarios.length === 0) return selectedScenarioId;
  if (selectedScenarioId && filteredScenarios.some((s) => (s.canonical_id || s.id) === selectedScenarioId)) {
    return selectedScenarioId;
  }
  return resolveNeighborFallbackId(
    filteredScenarios,
    scrollAnchor?.entityId ?? selectedScenarioId,
    scrollAnchor?.fallbackNextId ?? null,
    scrollAnchor?.fallbackPrevId ?? null
  );
}

export interface UseScenarioCatalogFiltersReturn {
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  selectedCategory: string;
  setSelectedCategory: (cat: string) => void;
  selectedLevel: LevelFilter;
  setSelectedLevel: (lvl: LevelFilter) => void;
  selectedScenarioId: string | null;
  setSelectedScenarioId: (id: string | null) => void;
  categories: string[];
  levelCounts: { all: number; L3: number; L4: number; L5_L7: number };
  filteredScenarios: SystemDesignScenario[];
  activeScenario: SystemDesignScenario | null;
  resetFilters: () => void;
}

export function useScenarioCatalogFilters(
  scenarios: SystemDesignScenario[],
  onLaunchScenario: (scenario: SystemDesignScenario) => void
): UseScenarioCatalogFiltersReturn {
  const setCatalogFilters = useAppStore((s) => s.setCatalogFilters);
  const setCatalogSelectedId = useAppStore((s) => s.setCatalogSelectedId);
  const catalogSlice = useAppStore((s) => s.catalogStates[SD_CATALOG_KEY]);

  const searchQuery = (catalogSlice?.filters?.q as string) ?? '';
  const selectedCategory = (catalogSlice?.filters?.cat as string) ?? 'all';
  const selectedLevel = (catalogSlice?.filters?.level as LevelFilter) ?? 'all';
  const selectedScenarioId = catalogSlice?.selectedId ?? null;

  // Enforce URL > sessionStorage > default precedence on direct/standalone mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const snap = decodeNavigationQuery(window.location.search);
    if (!snap.system_design) return;
    const cur = useAppStore.getState().catalogStates[SD_CATALOG_KEY];
    const resolved = resolveInitialSystemDesignFilters(snap.system_design, cur?.filters);
    const curFilters = cur?.filters ?? {};
    if (
      resolved.level !== (curFilters.level ?? 'all') ||
      resolved.cat !== (curFilters.cat ?? 'all') ||
      resolved.q !== (curFilters.q ?? '')
    ) {
      setCatalogFilters(SD_CATALOG_KEY, resolved);
    }
    const resolvedSel = resolveColdStartValue(
      snap.system_design.sel ?? snap.system_design.scenario,
      cur?.selectedId ?? undefined,
      null
    );
    if (resolvedSel !== (cur?.selectedId ?? null)) {
      setCatalogSelectedId(SD_CATALOG_KEY, resolvedSel);
    }
  }, [setCatalogFilters, setCatalogSelectedId]);

  const safeScenarios = useMemo(() => (Array.isArray(scenarios) ? scenarios : []), [scenarios]);

  const setSearchQuery = useCallback((q: string) => {
    setCatalogFilters(SD_CATALOG_KEY, { q });
    urlNavigationCoordinator.scheduleReplaceSync(undefined, 250);
  }, [setCatalogFilters]);

  const setSelectedCategory = useCallback((cat: string) => {
    setCatalogFilters(SD_CATALOG_KEY, { cat });
    urlNavigationCoordinator.syncToUrl('replace');
  }, [setCatalogFilters]);

  const setSelectedLevel = useCallback((level: LevelFilter) => {
    setCatalogFilters(SD_CATALOG_KEY, { level });
    urlNavigationCoordinator.syncToUrl('replace');
  }, [setCatalogFilters]);

  const setSelectedScenarioId = useCallback((id: string | null) => {
    setCatalogSelectedId(SD_CATALOG_KEY, id);
    urlNavigationCoordinator.syncToUrl('replace');
  }, [setCatalogSelectedId]);

  const categories = useMemo(() => {
    const cats = new Set<string>();
    safeScenarios.forEach((s) => {
      if (s.archetype) cats.add(s.archetype);
      else if (s.category) cats.add(s.category);
    });
    return ['all', ...Array.from(cats)];
  }, [safeScenarios]);

  const levelCounts = useMemo(() => {
    const counts = { all: safeScenarios.length, L3: 0, L4: 0, L5_L7: 0 };
    safeScenarios.forEach((s) => {
      const rung = getScenarioRung(s);
      counts[rung]++;
    });
    return counts;
  }, [safeScenarios]);

  const filteredScenarios = useMemo(
    () => filterSystemDesignScenarios(safeScenarios, { selectedLevel, selectedCategory, searchQuery }),
    [safeScenarios, selectedLevel, selectedCategory, searchQuery]
  );

  useEffect(() => {
    if (filteredScenarios.length === 0) return;
    const anchor = useAppStore.getState().catalogStates[SD_CATALOG_KEY]?.scrollAnchor ?? null;
    const nextSelected = resolveSystemDesignSelection(filteredScenarios, selectedScenarioId, anchor);
    if (nextSelected && nextSelected !== selectedScenarioId) {
      setCatalogSelectedId(SD_CATALOG_KEY, nextSelected);
      urlNavigationCoordinator.syncToUrl('replace');
    }
  }, [filteredScenarios, selectedScenarioId, setCatalogSelectedId]);

  const activeScenario = useMemo(() => {
    return (
      filteredScenarios.find((s) => (s.canonical_id || s.id) === selectedScenarioId) ||
      safeScenarios.find((s) => (s.canonical_id || s.id) === selectedScenarioId) ||
      filteredScenarios[0] ||
      null
    );
  }, [safeScenarios, selectedScenarioId, filteredScenarios]);

  const resetFilters = useCallback(() => {
    setCatalogFilters(SD_CATALOG_KEY, { q: '', cat: 'all', level: 'all' });
    urlNavigationCoordinator.syncToUrl('replace');
  }, [setCatalogFilters]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) {
        return;
      }
      if (filteredScenarios.length === 0) return;

      const currentIndex = filteredScenarios.findIndex(
        (s) => (s.canonical_id || s.id) === selectedScenarioId
      );

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextIdx = Math.min(currentIndex + 1, filteredScenarios.length - 1);
        setSelectedScenarioId(filteredScenarios[nextIdx].canonical_id || filteredScenarios[nextIdx].id || null);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prevIdx = Math.max(currentIndex - 1, 0);
        setSelectedScenarioId(filteredScenarios[prevIdx].canonical_id || filteredScenarios[prevIdx].id || null);
      } else if (e.key === 'Enter' && activeScenario) {
        e.preventDefault();
        onLaunchScenario(activeScenario);
      }
    },
    [filteredScenarios, selectedScenarioId, activeScenario, onLaunchScenario, setSelectedScenarioId]
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  return {
    searchQuery,
    setSearchQuery,
    selectedCategory,
    setSelectedCategory,
    selectedLevel,
    setSelectedLevel,
    selectedScenarioId,
    setSelectedScenarioId,
    categories,
    levelCounts,
    filteredScenarios,
    activeScenario,
    resetFilters
  };
}
