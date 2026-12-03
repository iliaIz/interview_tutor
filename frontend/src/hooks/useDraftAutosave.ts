/**
 * useDraftAutosave.ts
 * Thin React adapter over DraftAutosaveCoordinator binding Page Lifecycle events
 * (visibilitychange, pagehide), SPA unmount flush, and entity switches.
 * Cognitive bounding limit: <= 140 lines (Rule 8 compliant).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DraftAutosaveCoordinator,
  type DraftAutosaveCoordinatorOptions,
  type DraftAutosaveState,
  type DraftSyncStatus
} from '../services/draftAutosaveCoordinator';

export type { DraftSyncStatus, DraftAutosaveState };

export interface UseDraftAutosaveOptions<T> {
  entityId?: string;
  value: T;
  starterValue: T;
  isInitialCloudSynced?: boolean;
  enabled?: boolean;
  serialize: (value: T) => string;
  saveLocal: DraftAutosaveCoordinatorOptions<T>['saveLocal'];
  saveCloud: DraftAutosaveCoordinatorOptions<T>['saveCloud'];
  clearDraft?: DraftAutosaveCoordinatorOptions<T>['clearDraft'];
  localDebounceMs?: number;
  cloudIdleMs?: number;
  cloudMaxWaitMs?: number;
}

export function useDraftAutosave<T>({
  entityId,
  value,
  starterValue,
  isInitialCloudSynced = true,
  enabled = true,
  serialize,
  saveLocal,
  saveCloud,
  clearDraft,
  localDebounceMs,
  cloudIdleMs,
  cloudMaxWaitMs
}: UseDraftAutosaveOptions<T>) {
  const [statusState, setStatusState] = useState<DraftAutosaveState>({
    syncStatus: 'saved',
    isSaving: false,
    lastSavedTime: null,
    lastSavedEpoch: 0
  });

  const callbacksRef = useRef({ serialize, saveLocal, saveCloud, clearDraft });
  callbacksRef.current = { serialize, saveLocal, saveCloud, clearDraft };

  const coordRef = useRef<DraftAutosaveCoordinator<T> | null>(null);
  if (!coordRef.current) {
    coordRef.current = new DraftAutosaveCoordinator<T>({
      entityId: enabled && entityId ? entityId : '',
      initialValue: value,
      starterValue,
      isInitialCloudSynced,
      serialize: (v) => callbacksRef.current.serialize(v),
      saveLocal: (id, v, meta) => callbacksRef.current.saveLocal(id, v, meta),
      saveCloud: (id, v, opts) => callbacksRef.current.saveCloud(id, v, opts),
      clearDraft: (id) => callbacksRef.current.clearDraft?.(id),
      localDebounceMs,
      cloudIdleMs,
      cloudMaxWaitMs,
      onStatusChange: (next) => setStatusState(next)
    });
  }

  const effectiveId = enabled && entityId ? entityId : '';

  useEffect(() => {
    coordRef.current?.setEntity(effectiveId, value, starterValue, isInitialCloudSynced);
  }, [effectiveId, isInitialCloudSynced]);

  useEffect(() => {
    if (!enabled || !entityId) return;
    coordRef.current?.update(value);
  }, [enabled, entityId, value]);

  useEffect(() => {
    if (!enabled) return;

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        coordRef.current?.flushForLifecycleExit();
      }
    };
    const handlePageHide = () => {
      coordRef.current?.flushForLifecycleExit();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [enabled]);

  useEffect(() => {
    return () => {
      coordRef.current?.destroy();
    };
  }, []);

  const flushNow = useCallback(async (): Promise<boolean> => {
    return (await coordRef.current?.flushNow()) ?? true;
  }, []);

  const markClean = useCallback((syncedValue?: T, savedAt?: string | number) => {
    coordRef.current?.markClean(syncedValue, savedAt);
  }, []);

  const hydrateBaseline = useCallback(
    (nextValue: T, nextStarterValue?: T, isCloudSynced = true, savedAt?: string | number) => {
      coordRef.current?.hydrateBaseline(nextValue, nextStarterValue, isCloudSynced, savedAt);
    },
    []
  );

  const reset = useCallback(async (nextValue: T) => {
    await coordRef.current?.reset(nextValue);
  }, []);

  return {
    lastSavedTime: statusState.lastSavedTime,
    lastSavedEpoch: statusState.lastSavedEpoch,
    syncStatus: statusState.syncStatus,
    isSaving: statusState.isSaving,
    flushNow,
    markClean,
    hydrateBaseline,
    reset
  };
}
