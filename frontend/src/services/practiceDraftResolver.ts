/**
 * practiceDraftResolver.ts
 * Canonical Practice/Testing workspace draft resolver shared across PracticeCatalog and practiceSlice.
 * Eliminates split-brain restore and prevents catalog server-boot timestamps from wiping local drafts.
 * Cognitive bounding limit: <= 120 lines (Rule 8 compliant).
 */

import type { CodingChallenge, FileNode } from '../types/practice';
import { fnv1aHash } from './tenantDraftStorage';
import { resolveDraftWinner } from './draftArbitration';
import { getLocalDraft, removeLocalDraft } from './practiceDraftStorage';

export interface ResolvePracticeDraftInput {
  challenge: CodingChallenge;
  serverDraft?: FileNode[] | null;
  draftUpdatedAt?: string | number | null;
  userId?: string | null;
}

export interface ResolvedPracticeDraft {
  starterFiles: FileNode[];
  effectiveFiles: FileNode[];
  isRestored: boolean;
  needsCloudSync: boolean;
  activePhase: number;
  activeWorkspaceFileIndex?: number;
  resolvedUpdatedAt: number;
}

export function getCanonicalStarterFiles(challenge: CodingChallenge): FileNode[] {
  const base =
    challenge.workspaceFiles && challenge.workspaceFiles.length > 0
      ? challenge.workspaceFiles
      : challenge.phases?.[0]?.addedFiles || [];
  return base.map((f) => ({ ...f }));
}

export function getPracticeStarterFingerprint(starterFiles: FileNode[]): string {
  return fnv1aHash(JSON.stringify(starterFiles.map((f) => [f.path, f.content])));
}

export function mergeFilesOntoStarter(canonicalFiles: FileNode[], draftFiles: FileNode[]): FileNode[] {
  const draftMap = new Map(draftFiles.filter((df) => df && df.path).map((df) => [df.path, df]));
  return canonicalFiles.map((cf) => {
    const df = draftMap.get(cf.path);
    if (df && !cf.readOnly && typeof df.content === 'string') {
      return { ...cf, content: df.content };
    }
    return { ...cf };
  });
}

export function resolvePracticeDraft(input: ResolvePracticeDraftInput): ResolvedPracticeDraft {
  const starterFiles = getCanonicalStarterFiles(input.challenge);
  const canonicalPaths = new Set(starterFiles.map((f) => f.path));
  const starterFingerprint = getPracticeStarterFingerprint(starterFiles);

  const isValidFiles = (files: FileNode[] | null | undefined): boolean =>
    Array.isArray(files) && files.length > 0 && files.some((df) => Boolean(df?.path && canonicalPaths.has(df.path)));

  const localDraft = getLocalDraft(input.challenge.id, input.userId);
  if (localDraft && !isValidFiles(localDraft.files)) {
    removeLocalDraft(input.challenge.id, input.userId);
  }

  const validServerFiles = isValidFiles(input.serverDraft) ? (input.serverDraft as FileNode[]) : null;
  const winner = resolveDraftWinner<FileNode[]>({
    local:
      localDraft && isValidFiles(localDraft.files)
        ? {
            payload: localDraft.files,
            updatedAt: localDraft.updatedAt,
            syncedServerEpoch: localDraft.syncedServerEpoch,
            dirty: localDraft.dirty,
            starterFingerprint: localDraft.starterFingerprint
          }
        : null,
    server: validServerFiles
      ? {
          payload: validServerFiles,
          updatedAt: input.draftUpdatedAt
        }
      : null,
    starter: starterFiles,
    currentStarterFingerprint: starterFingerprint,
    isValidPayload: isValidFiles
  });

  const effectiveFiles =
    winner.source === 'starter' ? starterFiles : mergeFilesOntoStarter(starterFiles, winner.payload);

  const activePhase = winner.source === 'local' && localDraft ? localDraft.activePhase : 1;
  const activeWorkspaceFileIndex =
    winner.source === 'local' && localDraft && typeof localDraft.activeWorkspaceFileIndex === 'number'
      ? localDraft.activeWorkspaceFileIndex
      : undefined;

  return {
    starterFiles,
    effectiveFiles,
    isRestored: winner.source !== 'starter',
    needsCloudSync: winner.needsCloudSync,
    activePhase,
    activeWorkspaceFileIndex,
    resolvedUpdatedAt: winner.resolvedUpdatedAt
  };
}
