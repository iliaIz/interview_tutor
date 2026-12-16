/**
 * catalogNavigationSlice.ts
 * Spec 71 Unified Catalog View-State, SWR Cache, Scroll Anchors & In-IDE Practice Queue.
 * Persisted per-user in sessionStorage via catalogViewStorage (never in localStorage).
 */

import { StateCreator } from 'zustand';
import { useAuthStore } from '../useAuthStore';
import {
  loadCatalogViewSnapshot,
  purgeCatalogViewSnapshot,
  saveCatalogViewSnapshot,
  type StoragePort
} from '../../services/catalogViewStorage';

export interface ScrollAnchorSnapshot {
  entityId: string | null;
  fallbackNextId: string | null;
  fallbackPrevId: string | null;
  listScrollTop: number;
  windowScrollY: number;
  capturedAt: number;
}

export interface CatalogSliceState<TFilters = Record<string, any>> {
  filters: TFilters;
  collapsedSections: Record<string, boolean>;
  selectedId: string | null;
  scrollAnchor: ScrollAnchorSnapshot | null;
}

export interface SwrCacheEntry<T = any> {
  items: T[];
  fetchedAt: number;
  userId: string;
}

export interface PracticeCatalogQueueState {
  activeQueueIds: string[];
  activeQueueLabel: string;
}

export interface CatalogNavigationSlice {
  catalogStates: Record<string, CatalogSliceState<any>>;
  swrCaches: Record<string, SwrCacheEntry<any>>;
  practiceQueue: PracticeCatalogQueueState;
  catalogHydratedUserId: string | null;

  setCatalogFilters: (catalogKey: string, partialFilters: Record<string, any>) => void;
  toggleCatalogSection: (catalogKey: string, sectionId: string) => void;
  setCatalogCollapsedSections: (catalogKey: string, collapsedSections: Record<string, boolean>) => void;
  setCatalogSelectedId: (catalogKey: string, selectedId: string | null) => void;
  setCatalogScrollAnchor: (catalogKey: string, anchor: ScrollAnchorSnapshot | null) => void;
  clearCatalogScrollAnchor: (catalogKey: string) => void;

  setSwrCache: <T = any>(cacheKey: string, items: T[], userId?: string) => void;
  patchSwrCacheItem: <T = any>(
    cacheKey: string,
    matchFnOrId: string | ((item: T) => boolean),
    patch: Partial<T> | ((item: T) => T)
  ) => void;

  setPracticeQueue: (activeQueueIds: string[], activeQueueLabel: string) => void;
  hydrateCatalogFromSession: (userId: string, storage?: StoragePort) => void;
  resetCatalogNavigation: (userId?: string, storage?: StoragePort) => void;
}

function defaultSliceState(): CatalogSliceState<any> {
  return {
    filters: {},
    collapsedSections: {},
    selectedId: null,
    scrollAnchor: null
  };
}

function getEffectiveUserId(hydratedUserId: string | null): string | null {
  return hydratedUserId ?? useAuthStore.getState().currentUser?.id ?? null;
}

function updateCatalogEntry(
  state: CatalogNavigationSlice,
  catalogKey: string,
  updater: (prev: CatalogSliceState<any>) => CatalogSliceState<any>
): Partial<CatalogNavigationSlice> {
  const prev = state.catalogStates[catalogKey] ?? defaultSliceState();
  const nextEntry = updater(prev);
  const nextCatalogStates = {
    ...state.catalogStates,
    [catalogKey]: nextEntry
  };
  const uid = getEffectiveUserId(state.catalogHydratedUserId);
  if (uid) {
    saveCatalogViewSnapshot(uid, nextCatalogStates);
  }
  return { catalogStates: nextCatalogStates };
}

export const createCatalogNavigationSlice: StateCreator<any, [], [], CatalogNavigationSlice> = (set, get) => ({
  catalogStates: {},
  swrCaches: {},
  practiceQueue: { activeQueueIds: [], activeQueueLabel: '' },
  catalogHydratedUserId: null,

  setCatalogFilters: (catalogKey, partialFilters) =>
    set((state: CatalogNavigationSlice) =>
      updateCatalogEntry(state, catalogKey, (prev) => ({
        ...prev,
        filters: { ...prev.filters, ...partialFilters }
      }))
    ),

  toggleCatalogSection: (catalogKey, sectionId) =>
    set((state: CatalogNavigationSlice) =>
      updateCatalogEntry(state, catalogKey, (prev) => ({
        ...prev,
        collapsedSections: {
          ...prev.collapsedSections,
          [sectionId]: !prev.collapsedSections[sectionId]
        }
      }))
    ),

  setCatalogCollapsedSections: (catalogKey, collapsedSections) =>
    set((state: CatalogNavigationSlice) =>
      updateCatalogEntry(state, catalogKey, (prev) => ({
        ...prev,
        collapsedSections: { ...collapsedSections }
      }))
    ),

  setCatalogSelectedId: (catalogKey, selectedId) =>
    set((state: CatalogNavigationSlice) =>
      updateCatalogEntry(state, catalogKey, (prev) => ({
        ...prev,
        selectedId
      }))
    ),

  setCatalogScrollAnchor: (catalogKey, anchor) =>
    set((state: CatalogNavigationSlice) =>
      updateCatalogEntry(state, catalogKey, (prev) => ({
        ...prev,
        scrollAnchor: anchor
      }))
    ),

  clearCatalogScrollAnchor: (catalogKey) =>
    set((state: CatalogNavigationSlice) => {
      const existing = state.catalogStates[catalogKey];
      if (!existing || existing.scrollAnchor === null) return state;
      return updateCatalogEntry(state, catalogKey, (prev) => ({
        ...prev,
        scrollAnchor: null
      }));
    }),

  setSwrCache: (cacheKey, items, userId) =>
    set((state: CatalogNavigationSlice) => {
      const rawUid = userId !== undefined ? userId : getEffectiveUserId(state.catalogHydratedUserId);
      const uid = typeof rawUid === 'string' ? rawUid.trim() : '';
      if (!uid) return state;
      return {
        swrCaches: {
          ...state.swrCaches,
          [cacheKey]: {
            items: Array.isArray(items) ? items : [],
            fetchedAt: Date.now(),
            userId: uid
          }
        }
      };
    }),

  patchSwrCacheItem: (cacheKey, matchFnOrId, patch) =>
    set((state: CatalogNavigationSlice) => {
      const entry = state.swrCaches[cacheKey];
      if (!entry || !Array.isArray(entry.items)) return state;
      const effectiveUid = getEffectiveUserId(state.catalogHydratedUserId);
      if (entry.userId && effectiveUid && entry.userId !== effectiveUid) return state;

      const matcher = typeof matchFnOrId === 'function'
        ? matchFnOrId
        : (item: any) => Boolean(item && (item.id === matchFnOrId || item.canonical_id === matchFnOrId || item.slug === matchFnOrId));

      let changed = false;
      const nextItems = entry.items.map((item) => {
        if (!matcher(item)) return item;
        changed = true;
        return typeof patch === 'function' ? (patch as (x: any) => any)(item) : { ...item, ...patch };
      });

      if (!changed) return state;
      return {
        swrCaches: {
          ...state.swrCaches,
          [cacheKey]: {
            ...entry,
            items: nextItems
          }
        }
      };
    }),

  setPracticeQueue: (activeQueueIds, activeQueueLabel) =>
    set({
      practiceQueue: {
        activeQueueIds: Array.isArray(activeQueueIds) ? [...activeQueueIds] : [],
        activeQueueLabel: activeQueueLabel || ''
      }
    }),

  hydrateCatalogFromSession: (userId, storage) => {
    const trimmed = typeof userId === 'string' ? userId.trim() : '';
    if (!trimmed) {
      set({ catalogStates: {}, swrCaches: {}, catalogHydratedUserId: null });
      return;
    }
    const loaded = loadCatalogViewSnapshot(trimmed, storage);
    set((state: CatalogNavigationSlice) => {
      const nextSwrCaches: Record<string, SwrCacheEntry<any>> = {};
      for (const [key, entry] of Object.entries(state.swrCaches)) {
        if (entry && entry.userId === trimmed) {
          nextSwrCaches[key] = entry;
        }
      }
      return {
        catalogStates: loaded,
        swrCaches: nextSwrCaches,
        catalogHydratedUserId: trimmed
      };
    });
  },

  resetCatalogNavigation: (userId, storage) => {
    const prevHydrated = get().catalogHydratedUserId;
    if (userId) purgeCatalogViewSnapshot(userId, storage);
    if (prevHydrated && prevHydrated !== userId) purgeCatalogViewSnapshot(prevHydrated, storage);
    set({
      catalogStates: {},
      swrCaches: {},
      practiceQueue: { activeQueueIds: [], activeQueueLabel: '' },
      catalogHydratedUserId: null
    });
  }
});
