/**
 * useWorkspaceAutosave.ts
 * Multi-tier autosave adapter for Java & Testing coding workspaces (Spec 64 T3).
 * Delegates scheduling, exact dirty comparison, SPA unmount flush, keepalive & reset barrier
 * to shared useDraftAutosave.
 * Cognitive bounding limit: <= 115 lines (Rule 8 compliant).
 */

import { useMemo, useRef } from 'react';
import { parseUtcEpochMs } from '@interview-prep/shared/tutor';
import type { FileNode } from '../../types/practice';
import { useDraftAutosave, type DraftSyncStatus } from '../../hooks/useDraftAutosave';
import { useAuthStore } from '../../store/useAuthStore';
import { getPracticeStarterFingerprint } from '../../services/practiceDraftResolver';
import { markLocalDraftSynced, removeLocalDraft, saveLocalDraft } from '../../services/practiceDraftStorage';

export type AutosaveSyncStatus = DraftSyncStatus;

interface UseWorkspaceAutosaveOptions {
  challengeId?: string;
  files: FileNode[];
  starterFiles?: FileNode[];
  activePhase?: number;
  activeWorkspaceFileIndex?: number;
  timeSpentSeconds?: number;
  enabled?: boolean;
}

function serializeFiles(files: FileNode[]): string {
  if (!files || files.length === 0) return '[]';
  return JSON.stringify(files.map((f) => [f.path, f.content]));
}

export function useWorkspaceAutosave({
  challengeId,
  files,
  starterFiles,
  activePhase = 1,
  activeWorkspaceFileIndex = 0,
  timeSpentSeconds = 0,
  enabled = true
}: UseWorkspaceAutosaveOptions) {
  const userId = useAuthStore((s) => s.currentUser?.id ?? 'default_user');
  const activePhaseRef = useRef(activePhase);
  const activeFileIndexRef = useRef(activeWorkspaceFileIndex);
  const timeSpentRef = useRef(timeSpentSeconds);
  activePhaseRef.current = activePhase;
  activeFileIndexRef.current = activeWorkspaceFileIndex;
  timeSpentRef.current = timeSpentSeconds;

  const starter = useMemo(() => starterFiles ?? files, [starterFiles, challengeId]);
  const starterFingerprint = useMemo(() => getPracticeStarterFingerprint(starter), [starter]);

  return useDraftAutosave<FileNode[]>({
    entityId: challengeId && files.length > 0 ? `${userId}:${challengeId}` : '',
    value: files,
    starterValue: starter,
    enabled: Boolean(enabled && challengeId && files.length > 0),
    serialize: serializeFiles,
    saveLocal: (entityKey, currentFiles, meta) => {
      const cid = entityKey.slice(userId.length + 1);
      if (!cid || currentFiles.length === 0) return;
      saveLocalDraft(cid, currentFiles, activePhaseRef.current, activeFileIndexRef.current, userId, {
        dirty: meta.dirty,
        updatedAt: meta.updatedAt,
        starterFingerprint
      });
    },
    saveCloud: async (entityKey, currentFiles, opts) => {
      const cid = entityKey.slice(userId.length + 1);
      if (!cid || currentFiles.length === 0) return { ok: false };
      const res = await fetch('/api/practice/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        keepalive: opts.keepalive,
        signal: opts.signal,
        body: JSON.stringify({
          challengeId: cid,
          files: currentFiles,
          activePhase: activePhaseRef.current,
          timeSpentSeconds: timeSpentRef.current
        })
      });
      if (!res.ok) return { ok: false };
      const data = await res.json().catch(() => null);
      const savedAt: string | undefined = data?.savedAt;
      markLocalDraftSynced(cid, parseUtcEpochMs(savedAt) || Date.now(), userId, opts.updatedAt);
      return { ok: true, savedAt };
    },
    clearDraft: async (entityKey) => {
      const cid = entityKey.slice(userId.length + 1);
      if (!cid) return;
      removeLocalDraft(cid, userId);
      await fetch(`/api/practice/reset/${encodeURIComponent(cid)}`, {
        method: 'POST',
        credentials: 'include'
      }).catch(() => {});
    }
  });
}
