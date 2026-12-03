/**
 * tenantDraftStorage.ts
 * Multi-tenant LRU localStorage persistence for workspace & SQL drafts.
 * Strictly namespaces every draft key by (namespace, userId, entityId) to prevent cross-tenant bleed.
 * Cognitive bounding limit: <= 210 lines (Rule 8 compliant).
 */

export interface StoredDraftEnvelope<T> {
  entityId: string;
  userId: string;
  payload: T;
  updatedAt: number; // Unix epoch ms (UTC)
  syncedServerEpoch: number; // Last acknowledged server savedAt epoch ms (UTC)
  dirty: boolean;
  starterFingerprint?: string;
  version: string;
}

export interface SaveTenantDraftOptions<T> {
  namespace: string;
  userId?: string | null;
  entityId: string;
  payload: T;
  dirty?: boolean;
  syncedServerEpoch?: number;
  starterFingerprint?: string;
  updatedAt?: number;
  maxEntries?: number;
}

const STORAGE_VERSION = '2026.2';
const DEFAULT_MAX_ENTRIES = 30;

function getStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {}
  return null;
}

export function normalizeTenantUserId(userId?: string | null): string | null {
  if (typeof userId !== 'string') return null;
  const trimmed = userId.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function splitTenantEntityKey(entityKey: string): { uid: string; entityId: string } {
  const sep = entityKey.indexOf(':');
  return sep >= 0
    ? { uid: entityKey.slice(0, sep), entityId: entityKey.slice(sep + 1) }
    : { uid: '', entityId: entityKey };
}

export function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function buildItemKey(namespace: string, userId: string, entityId: string): string {
  return `draft:${namespace}:${encodeURIComponent(userId)}:${encodeURIComponent(entityId)}`;
}

function buildIndexKey(namespace: string, userId: string): string {
  return `draft_idx:${namespace}:${encodeURIComponent(userId)}`;
}

function isQuotaError(err: any): boolean {
  return Boolean(
    err &&
      (err.name === 'QuotaExceededError' ||
        err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        err.code === 22 ||
        err.code === 1014)
  );
}

function readIndex(storage: Storage, namespace: string, userId: string): string[] {
  try {
    const raw = storage.getItem(buildIndexKey(namespace, userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeIndex(storage: Storage, namespace: string, userId: string, index: string[]): void {
  storage.setItem(buildIndexKey(namespace, userId), JSON.stringify(index));
}

function evictOldestFromList(
  storage: Storage,
  namespace: string,
  userId: string,
  index: string[],
  excludeEntityId?: string
): string[] | null {
  for (let i = index.length - 1; i >= 0; i--) {
    const candidate = index[i];
    if (excludeEntityId && candidate === excludeEntityId) continue;
    try {
      storage.removeItem(buildItemKey(namespace, userId, candidate));
    } catch {}
    const next = [...index];
    next.splice(i, 1);
    return next;
  }
  return null;
}

export function saveTenantDraft<T>(opts: SaveTenantDraftOptions<T>): StoredDraftEnvelope<T> | null {
  const storage = getStorage();
  const uid = normalizeTenantUserId(opts.userId);
  if (!storage || !uid || !opts.namespace || !opts.entityId) return null;

  const existing = getTenantDraft<T>(opts.namespace, opts.entityId, uid);
  const maxEntries = Math.max(1, opts.maxEntries ?? DEFAULT_MAX_ENTRIES);

  const envelope: StoredDraftEnvelope<T> = {
    entityId: opts.entityId,
    userId: uid,
    payload: opts.payload,
    updatedAt: opts.updatedAt ?? Date.now(),
    syncedServerEpoch: opts.syncedServerEpoch ?? existing?.syncedServerEpoch ?? 0,
    dirty: opts.dirty ?? true,
    starterFingerprint: opts.starterFingerprint ?? existing?.starterFingerprint,
    version: STORAGE_VERSION
  };

  let serialized: string;
  try {
    serialized = JSON.stringify(envelope);
  } catch {
    return null;
  }

  const itemKey = buildItemKey(opts.namespace, uid, opts.entityId);
  let index = readIndex(storage, opts.namespace, uid).filter((id) => id !== opts.entityId);
  index.unshift(opts.entityId);
  if (index.length > maxEntries) {
    const evicted = index.slice(maxEntries);
    for (const id of evicted) {
      try {
        storage.removeItem(buildItemKey(opts.namespace, uid, id));
      } catch {}
    }
    index = index.slice(0, maxEntries);
  }

  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      storage.setItem(itemKey, serialized);
      writeIndex(storage, opts.namespace, uid, index);
      return envelope;
    } catch (err: any) {
      if (isQuotaError(err)) {
        const reduced = evictOldestFromList(storage, opts.namespace, uid, index, opts.entityId);
        if (reduced) {
          index = reduced;
          continue;
        }
      }
      console.warn(`[tenantDraftStorage] Failed to save ${opts.namespace}:${opts.entityId}:`, err);
      return null;
    }
  }
  return null;
}

export function getTenantDraft<T>(
  namespace: string,
  entityId: string,
  userId?: string | null
): StoredDraftEnvelope<T> | null {
  const storage = getStorage();
  const uid = normalizeTenantUserId(userId);
  if (!storage || !uid || !namespace || !entityId) return null;

  try {
    const raw = storage.getItem(buildItemKey(namespace, uid, entityId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDraftEnvelope<T>;
    if (!parsed || parsed.entityId !== entityId) return null;
    if (parsed.userId !== uid) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function markTenantDraftSynced(
  namespace: string,
  entityId: string,
  syncedServerEpoch: number,
  userId?: string | null,
  expectedUpdatedAt?: number
): void {
  const storage = getStorage();
  const uid = normalizeTenantUserId(userId);
  if (!storage || !uid || !namespace || !entityId) return;

  const existing = getTenantDraft<unknown>(namespace, entityId, uid);
  if (!existing) return;

  const stillClean = expectedUpdatedAt === undefined || existing.updatedAt <= expectedUpdatedAt;
  const updated: StoredDraftEnvelope<unknown> = {
    ...existing,
    syncedServerEpoch: Math.max(existing.syncedServerEpoch || 0, syncedServerEpoch || 0),
    dirty: stillClean ? false : true
  };
  try {
    storage.setItem(buildItemKey(namespace, uid, entityId), JSON.stringify(updated));
  } catch {}
}

export function removeTenantDraft(
  namespace: string,
  entityId: string,
  userId?: string | null
): void {
  const storage = getStorage();
  const uid = normalizeTenantUserId(userId);
  if (!storage || !uid || !namespace || !entityId) return;

  try {
    storage.removeItem(buildItemKey(namespace, uid, entityId));
    const nextIndex = readIndex(storage, namespace, uid).filter((id) => id !== entityId);
    writeIndex(storage, namespace, uid, nextIndex);
  } catch {}
}

export function hasTenantDraft(
  namespace: string,
  entityId: string,
  userId?: string | null
): boolean {
  return getTenantDraft(namespace, entityId, userId) !== null;
}

export function listTenantDraftEntityIds(
  namespace: string,
  userId?: string | null
): string[] {
  const storage = getStorage();
  const uid = normalizeTenantUserId(userId);
  if (!storage || !uid || !namespace) return [];
  return readIndex(storage, namespace, uid).filter((id) => getTenantDraft(namespace, id, uid) !== null);
}
