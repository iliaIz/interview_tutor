/**
 * catalogViewStorage.ts
 * Tenant-scoped sessionStorage persistence for Spec 71 catalog view-state.
 * Capped at <= 64 KiB per userId; never stores full catalog item payloads.
 */

import type { CatalogSliceState, ScrollAnchorSnapshot } from '../store/slices/catalogNavigationSlice';
import { resolveColdStartValue } from './catalogNavigationCodec';

export type StoragePort = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type CatalogViewSnapshotMap = Record<string, CatalogSliceState<any>>;

export const MAX_CATALOG_VIEW_BYTES = 64 * 1024; // 65536 bytes
const KEY_PREFIX = 'interview_tutor.catalog_view.v1:';

function getDefaultSessionStorage(): StoragePort | null {
  try {
    if (typeof globalThis !== 'undefined' && 'sessionStorage' in globalThis && globalThis.sessionStorage) {
      return globalThis.sessionStorage;
    }
  } catch {}
  return null;
}

export function buildCatalogViewStorageKey(userId?: string | null): string | null {
  if (typeof userId !== 'string') return null;
  const uid = userId.trim();
  return uid.length > 0 ? `${KEY_PREFIX}${uid}` : null;
}

function utf8ByteLength(text: string): number {
  return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(text).length : text.length * 2;
}

function sanitizeAnchor(raw: unknown): ScrollAnchorSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Record<string, unknown>;
  const num = (v: unknown, min = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, v) : 0);
  return {
    entityId: typeof a.entityId === 'string' ? a.entityId : null,
    fallbackNextId: typeof a.fallbackNextId === 'string' ? a.fallbackNextId : null,
    fallbackPrevId: typeof a.fallbackPrevId === 'string' ? a.fallbackPrevId : null,
    listScrollTop: num(a.listScrollTop),
    windowScrollY: num(a.windowScrollY),
    capturedAt: num(a.capturedAt, -Infinity)
  };
}

function sanitizeSliceState(raw: unknown): CatalogSliceState<any> | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const filters = obj.filters && typeof obj.filters === 'object' && !Array.isArray(obj.filters)
    ? { ...(obj.filters as Record<string, unknown>) }
    : {};
  const collapsedSections: Record<string, boolean> = {};
  if (obj.collapsedSections && typeof obj.collapsedSections === 'object') {
    for (const [k, v] of Object.entries(obj.collapsedSections as Record<string, unknown>)) {
      if (typeof v === 'boolean') collapsedSections[k] = v;
    }
  }
  return {
    filters,
    collapsedSections,
    selectedId: typeof obj.selectedId === 'string' ? obj.selectedId : null,
    scrollAnchor: sanitizeAnchor(obj.scrollAnchor)
  };
}

function sanitizeSnapshotMap(snapshot: CatalogViewSnapshotMap): CatalogViewSnapshotMap {
  const clean: CatalogViewSnapshotMap = {};
  if (!snapshot || typeof snapshot !== 'object') return clean;
  for (const [catalogKey, state] of Object.entries(snapshot)) {
    if (!catalogKey) continue;
    const normalized = sanitizeSliceState(state);
    if (normalized) clean[catalogKey] = normalized;
  }
  return clean;
}

function pruneToByteBudget(snapshot: CatalogViewSnapshotMap, maxBytes: number): string {
  const working = sanitizeSnapshotMap(snapshot);
  let serialized = JSON.stringify(working);
  if (utf8ByteLength(serialized) <= maxBytes) return serialized;

  const keysByAge = Object.keys(working).sort((a, b) => {
    const ageA = working[a]?.scrollAnchor?.capturedAt ?? 0;
    const ageB = working[b]?.scrollAnchor?.capturedAt ?? 0;
    return ageA !== ageB ? ageA - ageB : a.localeCompare(b);
  });

  for (const key of keysByAge) {
    if (working[key]?.scrollAnchor) {
      working[key] = { ...working[key], scrollAnchor: null };
      serialized = JSON.stringify(working);
      if (utf8ByteLength(serialized) <= maxBytes) return serialized;
    }
  }

  for (const key of keysByAge) {
    delete working[key];
    serialized = JSON.stringify(working);
    if (utf8ByteLength(serialized) <= maxBytes) return serialized;
  }

  return '{}';
}

export function loadCatalogViewSnapshot(
  userId?: string | null,
  storage?: StoragePort | null
): CatalogViewSnapshotMap {
  const key = buildCatalogViewStorageKey(userId);
  const store = storage ?? getDefaultSessionStorage();
  if (!key || !store) return {};
  try {
    const raw = store.getItem(key);
    return raw ? sanitizeSnapshotMap(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export function saveCatalogViewSnapshot(
  userId: string | null | undefined,
  snapshot: CatalogViewSnapshotMap,
  storage?: StoragePort | null
): boolean {
  const key = buildCatalogViewStorageKey(userId);
  const store = storage ?? getDefaultSessionStorage();
  if (!key || !store) return false;
  try {
    store.setItem(key, pruneToByteBudget(snapshot, MAX_CATALOG_VIEW_BYTES));
    return true;
  } catch {
    return false;
  }
}

export function purgeCatalogViewSnapshot(
  userId?: string | null,
  storage?: StoragePort | null
): void {
  const key = buildCatalogViewStorageKey(userId);
  const store = storage ?? getDefaultSessionStorage();
  if (!key || !store) return;
  try {
    store.removeItem(key);
  } catch {}
}

export function resolvePrecedence<T>(urlVal: T | undefined, sessionVal: T | undefined, defaultVal: T): T {
  return resolveColdStartValue(urlVal, sessionVal, defaultVal);
}
