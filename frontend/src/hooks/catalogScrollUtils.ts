/**
 * catalogScrollUtils.ts
 * Pure anchor snapshot & neighbor fallback utilities for Spec 71 catalogs.
 * Zero store imports to prevent ESM circular dependencies with slices.
 */

import type { ScrollAnchorSnapshot } from '../store/slices/catalogNavigationSlice';

export interface CatalogAnchorItem {
  id?: string;
  canonical_id?: string;
}

export function getCatalogAnchorItemId(item: CatalogAnchorItem | null | undefined): string | null {
  return item ? (item.canonical_id || item.id || null) : null;
}

export function itemMatchesCatalogAnchorId(
  item: CatalogAnchorItem | null | undefined,
  targetId: string | null
): boolean {
  return Boolean(item && targetId && (item.canonical_id === targetId || item.id === targetId));
}

export function resolveNeighborFallbackId(
  items: CatalogAnchorItem[],
  entityId: string | null,
  fallbackNextId: string | null,
  fallbackPrevId: string | null
): string | null {
  if (!Array.isArray(items) || items.length === 0) return null;
  if (entityId && items.some((it) => itemMatchesCatalogAnchorId(it, entityId))) return entityId;
  if (fallbackNextId && items.some((it) => itemMatchesCatalogAnchorId(it, fallbackNextId))) return fallbackNextId;
  if (fallbackPrevId && items.some((it) => itemMatchesCatalogAnchorId(it, fallbackPrevId))) return fallbackPrevId;
  return getCatalogAnchorItemId(items[0]);
}

export function computeAnchorSnapshot(
  items: CatalogAnchorItem[],
  entityId: string | null,
  listEl?: { scrollTop?: number } | null,
  win?: { scrollY?: number } | null
): ScrollAnchorSnapshot {
  const safeItems = Array.isArray(items) ? items : [];
  const idx = entityId ? safeItems.findIndex((it) => itemMatchesCatalogAnchorId(it, entityId)) : -1;
  const w = win !== undefined ? win : (typeof window !== 'undefined' ? window : null);
  return {
    entityId,
    fallbackNextId: idx >= 0 && idx + 1 < safeItems.length ? getCatalogAnchorItemId(safeItems[idx + 1]) : null,
    fallbackPrevId: idx > 0 ? getCatalogAnchorItemId(safeItems[idx - 1]) : null,
    listScrollTop:
      typeof listEl?.scrollTop === 'number' && Number.isFinite(listEl.scrollTop)
        ? Math.max(0, listEl.scrollTop)
        : 0,
    windowScrollY:
      typeof w?.scrollY === 'number' && Number.isFinite(w.scrollY) ? Math.max(0, w.scrollY) : 0,
    capturedAt: Date.now()
  };
}
