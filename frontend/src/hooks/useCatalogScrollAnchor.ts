/**
 * useCatalogScrollAnchor.ts
 * Hybrid anchor-based scroll restoration & neighbor continuity for Spec 71 catalogs.
 */

import { useEffect, useRef, type RefObject } from 'react';
import { useAppStore, type ScrollAnchorSnapshot } from '../store/useAppStore';

export interface CatalogAnchorItem {
  id?: string;
  canonical_id?: string;
}

function getItemId(item: CatalogAnchorItem | null | undefined): string | null {
  return item ? (item.canonical_id || item.id || null) : null;
}

function itemMatchesId(item: CatalogAnchorItem | null | undefined, targetId: string | null): boolean {
  return Boolean(item && targetId && (item.canonical_id === targetId || item.id === targetId));
}

export function resolveNeighborFallbackId(
  items: CatalogAnchorItem[],
  entityId: string | null,
  fallbackNextId: string | null,
  fallbackPrevId: string | null
): string | null {
  if (!Array.isArray(items) || items.length === 0) return null;
  if (entityId && items.some((it) => itemMatchesId(it, entityId))) return entityId;
  if (fallbackNextId && items.some((it) => itemMatchesId(it, fallbackNextId))) return fallbackNextId;
  if (fallbackPrevId && items.some((it) => itemMatchesId(it, fallbackPrevId))) return fallbackPrevId;
  return getItemId(items[0]);
}

export function computeAnchorSnapshot(
  items: CatalogAnchorItem[],
  entityId: string | null,
  listEl?: { scrollTop?: number } | null,
  win?: { scrollY?: number } | null
): ScrollAnchorSnapshot {
  const safeItems = Array.isArray(items) ? items : [];
  const idx = entityId ? safeItems.findIndex((it) => itemMatchesId(it, entityId)) : -1;
  const w = win !== undefined ? win : (typeof window !== 'undefined' ? window : null);
  return {
    entityId,
    fallbackNextId: idx >= 0 && idx + 1 < safeItems.length ? getItemId(safeItems[idx + 1]) : null,
    fallbackPrevId: idx > 0 ? getItemId(safeItems[idx - 1]) : null,
    listScrollTop: typeof listEl?.scrollTop === 'number' && Number.isFinite(listEl.scrollTop) ? Math.max(0, listEl.scrollTop) : 0,
    windowScrollY: typeof w?.scrollY === 'number' && Number.isFinite(w.scrollY) ? Math.max(0, w.scrollY) : 0,
    capturedAt: Date.now()
  };
}

function findCatalogCard(container: HTMLElement | null, itemId: string): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(itemId)
    : itemId.replace(/["\\]/g, '\\$&');
  return (container ?? document).querySelector<HTMLElement>(`[data-catalog-item-id="${escaped}"]`);
}

export interface UseCatalogScrollAnchorOptions {
  catalogKey: string;
  items: CatalogAnchorItem[];
  listContainerRef?: RefObject<HTMLElement | null>;
  onSelectFallback?: (resolvedId: string) => void;
}

export function useCatalogScrollAnchor({
  catalogKey,
  items,
  listContainerRef,
  onSelectFallback
}: UseCatalogScrollAnchorOptions): { scrollAnchor: ScrollAnchorSnapshot | null } {
  const scrollAnchor = useAppStore((s) => s.catalogStates[catalogKey]?.scrollAnchor ?? null);
  const setCatalogSelectedId = useAppStore((s) => s.setCatalogSelectedId);
  const clearCatalogScrollAnchor = useAppStore((s) => s.clearCatalogScrollAnchor);
  const onSelectFallbackRef = useRef(onSelectFallback);
  onSelectFallbackRef.current = onSelectFallback;

  useEffect(() => {
    if (!scrollAnchor || !Array.isArray(items) || items.length === 0) return;
    if (typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') return;

    let raf1 = 0;
    let raf2 = 0;

    raf1 = requestAnimationFrame(() => {
      const listEl = listContainerRef?.current ?? null;
      const stillPresent = Boolean(scrollAnchor.entityId && items.some((it) => itemMatchesId(it, scrollAnchor.entityId)));

      if (stillPresent && scrollAnchor.entityId) {
        if (listEl) {
          listEl.scrollTop = Math.min(scrollAnchor.listScrollTop, Math.max(0, listEl.scrollHeight - listEl.clientHeight));
        }
        if (typeof document !== 'undefined') {
          const maxWinScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
          window.scrollTo({ top: Math.min(scrollAnchor.windowScrollY, maxWinScroll), behavior: 'auto' });
        }
        const targetId = scrollAnchor.entityId;
        raf2 = requestAnimationFrame(() => {
          const cardEl = findCatalogCard(listEl, targetId);
          if (cardEl) {
            const cardRect = cardEl.getBoundingClientRect();
            const isListScrollable = Boolean(listEl && listEl.scrollHeight > listEl.clientHeight);
            const boundsTop = isListScrollable && listEl ? listEl.getBoundingClientRect().top : 0;
            const boundsBottom = isListScrollable && listEl ? listEl.getBoundingClientRect().bottom : window.innerHeight;
            if (cardRect.bottom < boundsTop || cardRect.top > boundsBottom) {
              cardEl.scrollIntoView({ block: 'nearest' });
            }
          }
          clearCatalogScrollAnchor(catalogKey);
        });
      } else {
        const resolvedId = resolveNeighborFallbackId(items, scrollAnchor.entityId, scrollAnchor.fallbackNextId, scrollAnchor.fallbackPrevId);
        if (resolvedId) {
          setCatalogSelectedId(catalogKey, resolvedId);
          onSelectFallbackRef.current?.(resolvedId);
        }
        raf2 = requestAnimationFrame(() => {
          if (resolvedId) findCatalogCard(listEl, resolvedId)?.scrollIntoView({ block: 'nearest' });
          clearCatalogScrollAnchor(catalogKey);
        });
      }
    });

    return () => {
      if (raf1) cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [catalogKey, scrollAnchor, items, listContainerRef, setCatalogSelectedId, clearCatalogScrollAnchor]);

  return { scrollAnchor };
}
