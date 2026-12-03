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
  serverActivePhase?: number;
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

export function getCanonicalStarterFiles(challenge: CodingChallenge, activePhase = 1): FileNode[] {
  const base =
    challenge.workspaceFiles && challenge.workspaceFiles.length > 0
      ? challenge.workspaceFiles
      : challenge.phases?.[0]?.addedFiles || [];
  const merged = base.map((f) => ({ ...f }));
  if (activePhase >= 2) {
    const added: FileNode[] = challenge.phasedRequirements?.[0]?.addedFiles || [];
    const seen = new Set(merged.map((f) => f.path));
    for (const f of added) {
      if (f?.path && !seen.has(f.path)) {
        seen.add(f.path);
        merged.push({ ...f });
      }
    }
  }
  return merged;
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
  const phase1Starter = getCanonicalStarterFiles(input.challenge, 1);
  const fullStarter = getCanonicalStarterFiles(input.challenge, 2);
  const allCanonicalPaths = new Set(fullStarter.map((f) => f.path));
  const phase2OnlyPaths = new Set(
    (input.challenge.phasedRequirements?.[0]?.addedFiles || []).map((f) => f.path)
  );
  const starterFingerprint = getPracticeStarterFingerprint(phase1Starter);

  const isValidFiles = (files: FileNode[] | null | undefined): boolean =>
    Array.isArray(files) && files.length > 0 && files.some((df) => Boolean(df?.path && allCanonicalPaths.has(df.path)));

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
    starter: phase1Starter,
    currentStarterFingerprint: starterFingerprint,
    isValidPayload: isValidFiles
  });

  const hasPhase2Files =
    winner.source !== 'starter' && winner.payload.some((f) => Boolean(f?.path && phase2OnlyPaths.has(f.path)));
  let activePhase = 1;
  if (winner.source === 'local' && localDraft) {
    activePhase = Math.max(localDraft.activePhase || 1, hasPhase2Files ? 2 : 1);
  } else if (winner.source === 'server') {
    activePhase = Math.max(input.serverActivePhase || 1, hasPhase2Files ? 2 : 1);
  }

  const phaseStarter = getCanonicalStarterFiles(input.challenge, activePhase);
  const effectiveFiles =
    winner.source === 'starter' ? phaseStarter : mergeFilesOntoStarter(phaseStarter, winner.payload);

  const activeWorkspaceFileIndex =
    winner.source === 'local' && localDraft && typeof localDraft.activeWorkspaceFileIndex === 'number'
      ? localDraft.activeWorkspaceFileIndex
      : undefined;

  return {
    starterFiles: phaseStarter,
    effectiveFiles,
    isRestored: winner.source !== 'starter',
    needsCloudSync: winner.needsCloudSync,
    activePhase,
    activeWorkspaceFileIndex,
    resolvedUpdatedAt: winner.resolvedUpdatedAt
  };
}
