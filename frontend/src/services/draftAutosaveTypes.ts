/**
 * draftAutosaveTypes.ts
 * Types and pure formatting helpers for DraftAutosaveCoordinator.
 * Cognitive bounding limit: <= 80 lines (Rule 8 compliant).
 */

export type DraftSyncStatus = 'saved' | 'saving' | 'dirty' | 'local_only' | 'error';

export interface DraftAutosaveState {
  syncStatus: DraftSyncStatus;
  isSaving: boolean;
  lastSavedTime: string | null;
  lastSavedEpoch: number;
}

export interface DraftCloudSaveResult {
  ok: boolean;
  savedAt?: string | number;
}

export interface DraftAutosaveCoordinatorOptions<T> {
  entityId: string;
  initialValue: T;
  starterValue: T;
  isInitialCloudSynced?: boolean;
  serialize: (value: T) => string;
  saveLocal: (entityId: string, value: T, meta: { updatedAt: number; dirty: boolean }) => void;
  saveCloud: (
    entityId: string,
    value: T,
    opts: { keepalive: boolean; signal?: AbortSignal; updatedAt: number }
  ) => Promise<DraftCloudSaveResult | { savedAt?: string | number } | boolean>;
  clearDraft?: (entityId: string) => Promise<void> | void;
  localDebounceMs?: number;
  cloudIdleMs?: number;
  cloudMaxWaitMs?: number;
  maxKeepaliveBytes?: number;
  onStatusChange?: (state: DraftAutosaveState) => void;
}

export function formatAutosaveClock(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function estimateUtf8Bytes(str: string): number {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str).length;
  return str.length * 2;
}

export function normalizeCloudSaveResult(
  raw: DraftCloudSaveResult | { savedAt?: string | number } | boolean
): { ok: boolean; savedAt?: string | number } {
  const ok = typeof raw === 'boolean' ? raw : 'ok' in raw ? raw.ok : true;
  const savedAt = typeof raw === 'object' && raw && 'savedAt' in raw ? raw.savedAt : undefined;
  return { ok, savedAt };
}
