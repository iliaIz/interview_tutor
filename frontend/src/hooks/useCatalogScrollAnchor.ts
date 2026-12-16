/**
 * useCatalogScrollAnchor.ts
 * Hybrid anchor-based scroll restoration & neighbor continuity for Spec 71 catalogs.
 */

import { useEffect, useRef, type RefObject } from 'react';
import { useAppStore, type ScrollAnchorSnapshot } from '../store/useAppStore';
import {
  computeAnchorSnapshot,
  itemMatchesCatalogAnchorId,
  resolveNeighborFallbackId,
  type CatalogAnchorItem
} from './catalogScrollUtils';

export { computeAnchorSnapshot, resolveNeighborFallbackId, type CatalogAnchorItem };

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
      const stillPresent = Boolean(
        scrollAnchor.entityId && items.some((it) => itemMatchesCatalogAnchorId(it, scrollAnchor.entityId))
      );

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
