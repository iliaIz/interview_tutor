/**
 * taskWhiteboardStorage.ts
 * Tenant-scoped per-task whiteboard persistence in localStorage with 7-day TTL and 50-board LRU cap.
 * Cognitive bounding limit: <= 200 lines (Rule 8 & Ticket #273 compliant).
 */

import type { CodeArtifactRevision, WhiteboardState } from '../store/slices/whiteboardHelpers';

export const TASK_WHITEBOARD_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_TASK_WHITEBOARDS = 50;
const STORAGE_KEY_PREFIX = 'interview_tutor.task_whiteboard.v1:';

export interface TaskWhiteboardEntry {
  entityKey: string;
  lastOpenedAt: number;
  codeRevisions: CodeArtifactRevision[];
  activeRevisionId: string | null;
  activeWhiteboardState: WhiteboardState | null;
}

export interface TaskWhiteboardSnapshot {
  codeRevisions: CodeArtifactRevision[];
  activeRevisionId: string | null;
  activeWhiteboardState: WhiteboardState | null;
}

export type TaskWhiteboardMap = Record<string, TaskWhiteboardEntry>;

function getStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {}
  return null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number };
  return e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014;
}

function isValidRevision(raw: unknown): raw is CodeArtifactRevision {
  if (!isPlainObject(raw)) return false;
  return (
    typeof raw.id === 'string' &&
    raw.id.length > 0 &&
    typeof raw.code === 'string' &&
    typeof raw.index === 'number' &&
    Number.isFinite(raw.index)
  );
}

function capRevisions(revs: CodeArtifactRevision[], maxTotal: number = 30): CodeArtifactRevision[] {
  if (!Array.isArray(revs)) return [];
  const valid = revs.filter(isValidRevision);
  if (valid.length <= maxTotal) return valid;
  const pinned = valid.filter((r) => Boolean(r.isPinned)).slice(-20);
  const unpinnedBudget = Math.max(0, maxTotal - pinned.length);
  const unpinned = valid.filter((r) => !r.isPinned).slice(-unpinnedBudget);
  return [...pinned, ...unpinned].sort((a, b) => a.index - b.index);
}

function isValidEntry(raw: unknown, expectedKey: string): raw is TaskWhiteboardEntry {
  if (!isPlainObject(raw)) return false;
  if (typeof raw.entityKey !== 'string' || raw.entityKey !== expectedKey || !raw.entityKey.trim()) return false;
  if (typeof raw.lastOpenedAt !== 'number' || !Number.isFinite(raw.lastOpenedAt)) return false;
  if (!Array.isArray(raw.codeRevisions) || !raw.codeRevisions.every(isValidRevision)) return false;
  if (raw.activeRevisionId !== null && typeof raw.activeRevisionId !== 'string') return false;
  if (raw.activeWhiteboardState !== null && !isPlainObject(raw.activeWhiteboardState)) return false;
  return true;
}

function enforceLruCap(
  map: TaskWhiteboardMap,
  maxEntries: number,
  protectedEntityKey?: string
): { map: TaskWhiteboardMap; evicted: boolean } {
  const entries = Object.entries(map);
  if (entries.length <= maxEntries) return { map, evicted: false };

  entries.sort(([keyA, entryA], [keyB, entryB]) => {
    const diff = entryA.lastOpenedAt - entryB.lastOpenedAt;
    if (diff !== 0) return diff;
    if (protectedEntityKey) {
      if (keyA === protectedEntityKey && keyB !== protectedEntityKey) return 1;
      if (keyB === protectedEntityKey && keyA !== protectedEntityKey) return -1;
    }
    return 0;
  });

  const next: TaskWhiteboardMap = {};
  for (let i = entries.length - maxEntries; i < entries.length; i++) {
    next[entries[i][0]] = entries[i][1];
  }
  return { map: next, evicted: true };
}

function writeMapSafe(
  storage: Storage,
  storageKey: string,
  initialMap: TaskWhiteboardMap,
  protectedEntityKey?: string
): boolean {
  const working: TaskWhiteboardMap = { ...initialMap };
  for (let attempt = 0; attempt < MAX_TASK_WHITEBOARDS + 1; attempt++) {
    try {
      storage.setItem(storageKey, JSON.stringify(working));
      return true;
    } catch (err) {
      if (!isQuotaError(err)) return false;
      const oldest = Object.entries(working)
        .filter(([k]) => !protectedEntityKey || k !== protectedEntityKey)
        .sort(([, a], [, b]) => a.lastOpenedAt - b.lastOpenedAt)[0];
      if (!oldest) {
        const active = protectedEntityKey ? working[protectedEntityKey] : undefined;
        if (active && active.codeRevisions.length > 3) {
          working[protectedEntityKey!] = { ...active, codeRevisions: active.codeRevisions.slice(-3) };
          continue;
        }
        return false;
      }
      delete working[oldest[0]];
    }
  }
  return false;
}

export function normalizeTaskWhiteboardUserId(userId?: string | null): string {
  return (userId || '').trim() || 'anonymous';
}

export function getStorageKey(userId?: string | null): string {
  return `${STORAGE_KEY_PREFIX}${normalizeTaskWhiteboardUserId(userId)}`;
}

export function loadTaskWhiteboardMap(userId?: string | null, now: number = Date.now()): TaskWhiteboardMap {
  const storage = getStorage();
  if (!storage) return {};

  const effectiveNow = Number.isFinite(now) ? now : Date.now();
  const storageKey = getStorageKey(userId);
  let parsed: unknown = null;
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return {};
    parsed = JSON.parse(raw);
  } catch {
    try { storage.removeItem(storageKey); } catch {}
    return {};
  }

  if (!isPlainObject(parsed)) {
    try { storage.removeItem(storageKey); } catch {}
    return {};
  }

  const pruned: TaskWhiteboardMap = {};
  let dirty = false;
  for (const [key, value] of Object.entries(parsed)) {
    if (!isValidEntry(value, key) || effectiveNow - value.lastOpenedAt > TASK_WHITEBOARD_TTL_MS) {
      dirty = true;
      continue;
    }
    pruned[key] = value;
  }

  const capped = enforceLruCap(pruned, MAX_TASK_WHITEBOARDS);
  if (dirty || capped.evicted) {
    writeMapSafe(storage, storageKey, capped.map);
  }
  return capped.map;
}

export function hydrateTaskWhiteboardEntry(
  userId: string | null | undefined,
  entityKey: string,
  now: number = Date.now()
): TaskWhiteboardEntry | null {
  const trimmedKey = (entityKey || '').trim();
  if (!trimmedKey) return null;
  const effectiveNow = Number.isFinite(now) ? now : Date.now();
  const map = loadTaskWhiteboardMap(userId, effectiveNow);
  const existing = map[trimmedKey];
  if (!existing) return null;
  const refreshed: TaskWhiteboardEntry = { ...existing, lastOpenedAt: effectiveNow };
  const storage = getStorage();
  if (storage) {
    map[trimmedKey] = refreshed;
    writeMapSafe(storage, getStorageKey(userId), map, trimmedKey);
  }
  return refreshed;
}

export function saveTaskWhiteboardEntry(
  userId: string | null | undefined,
  entityKey: string,
  snapshot: TaskWhiteboardSnapshot,
  now: number = Date.now()
): TaskWhiteboardEntry | null {
  const trimmedKey = (entityKey || '').trim();
  const storage = getStorage();
  if (!trimmedKey || !storage) return null;
  const effectiveNow = Number.isFinite(now) ? now : Date.now();
  const map = loadTaskWhiteboardMap(userId, effectiveNow);
  const entry: TaskWhiteboardEntry = {
    entityKey: trimmedKey,
    lastOpenedAt: effectiveNow,
    codeRevisions: capRevisions(snapshot.codeRevisions),
    activeRevisionId: snapshot.activeRevisionId ?? null,
    activeWhiteboardState: snapshot.activeWhiteboardState ?? null
  };
  map[trimmedKey] = entry;
  const capped = enforceLruCap(map, MAX_TASK_WHITEBOARDS, trimmedKey);
  writeMapSafe(storage, getStorageKey(userId), capped.map, trimmedKey);
  return entry;
}
