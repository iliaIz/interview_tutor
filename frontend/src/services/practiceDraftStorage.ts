/**
 * practiceDraftStorage.ts
 * Multi-tenant Tier 1 LocalStorage persistence for coding/testing workspace drafts (Spec 64 T3).
 * Delegates to tenantDraftStorage with LRU eviction (max 15 entries) and userId isolation.
 * Cognitive bounding limit: <= 120 lines (Rule 8 compliant).
 */

import type { FileNode } from '../types/practice';
import {
  getTenantDraft,
  hasTenantDraft,
  markTenantDraftSynced,
  removeTenantDraft,
  saveTenantDraft
} from './tenantDraftStorage';

export interface PracticeLocalDraft {
  challengeId: string;
  files: FileNode[];
  activePhase: number;
  activeWorkspaceFileIndex: number;
  updatedAt: number;
  syncedServerEpoch?: number;
  dirty?: boolean;
  starterFingerprint?: string;
  clientVersion: string;
}

interface PracticeDraftPayload {
  files: FileNode[];
  activePhase: number;
  activeWorkspaceFileIndex: number;
}

export const PRACTICE_DRAFT_NAMESPACE = 'practice';
const MAX_LOCAL_DRAFTS = 15;

export function saveLocalDraft(
  challengeId: string,
  files: FileNode[],
  activePhase = 1,
  activeWorkspaceFileIndex = 0,
  userId?: string | null,
  meta?: { dirty?: boolean; starterFingerprint?: string; updatedAt?: number }
): boolean {
  if (!challengeId || !Array.isArray(files) || files.length === 0) return false;
  const saved = saveTenantDraft<PracticeDraftPayload>({
    namespace: PRACTICE_DRAFT_NAMESPACE,
    userId,
    entityId: challengeId,
    payload: { files, activePhase, activeWorkspaceFileIndex },
    dirty: meta?.dirty ?? true,
    starterFingerprint: meta?.starterFingerprint,
    updatedAt: meta?.updatedAt,
    maxEntries: MAX_LOCAL_DRAFTS
  });
  return saved !== null;
}

export function getLocalDraft(challengeId: string, userId?: string | null): PracticeLocalDraft | null {
  if (!challengeId) return null;
  const env = getTenantDraft<PracticeDraftPayload>(PRACTICE_DRAFT_NAMESPACE, challengeId, userId);
  if (!env?.payload || !Array.isArray(env.payload.files) || env.payload.files.length === 0) {
    return null;
  }
  return {
    challengeId,
    files: env.payload.files,
    activePhase: env.payload.activePhase ?? 1,
    activeWorkspaceFileIndex: env.payload.activeWorkspaceFileIndex ?? 0,
    updatedAt: env.updatedAt,
    syncedServerEpoch: env.syncedServerEpoch,
    dirty: env.dirty,
    starterFingerprint: env.starterFingerprint,
    clientVersion: env.version
  };
}

export function markLocalDraftSynced(
  challengeId: string,
  syncedServerEpoch: number,
  userId?: string | null,
  expectedUpdatedAt?: number
): void {
  markTenantDraftSynced(PRACTICE_DRAFT_NAMESPACE, challengeId, syncedServerEpoch, userId, expectedUpdatedAt);
}

export function removeLocalDraft(challengeId: string, userId?: string | null): void {
  if (!challengeId) return;
  removeTenantDraft(PRACTICE_DRAFT_NAMESPACE, challengeId, userId);
}

export function hasLocalDraft(challengeId: string, userId?: string | null): boolean {
  if (!challengeId) return false;
  return hasTenantDraft(PRACTICE_DRAFT_NAMESPACE, challengeId, userId);
}
