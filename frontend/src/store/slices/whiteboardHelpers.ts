/**
 * whiteboardHelpers.ts
 * Pure selectors, Non-Eviction GC, and Spoiler Shield state transition helpers for whiteboardSlice.
 */

import type { WhiteboardSpoilerShieldMeta } from '@interview-prep/shared';

export type { WhiteboardSpoilerShieldMeta };

export interface WhiteboardState {
  action: 'write' | 'patch' | 'highlight' | 'clear';
  title?: string;
  language?: string;
  code?: string;
  explanation?: string;
  highlightLines?: number[];
  updatedAt?: number;
  spoilerShield?: WhiteboardSpoilerShieldMeta;
}

export interface CodeArtifactRevision {
  id: string;
  index: number;
  title: string;
  language: string;
  code: string;
  explanation?: string;
  highlightLines?: number[];
  timestamp: number;
  author: 'ai' | 'user';
  isPinned?: boolean;
  isIdeTracked?: boolean;
  spoilerShield?: WhiteboardSpoilerShieldMeta;
}

export interface ActiveWhiteboardArtifact {
  id: string;
  title: string;
  language: string;
  code: string;
  explanation?: string;
  highlightLines?: number[];
  action?: 'write' | 'patch' | 'highlight' | 'clear';
  spoilerShield?: WhiteboardSpoilerShieldMeta;
}

export function sanitizeIncomingSpoilerShield(
  meta?: WhiteboardSpoilerShieldMeta
): WhiteboardSpoilerShieldMeta | undefined {
  if (!meta) return undefined;
  return {
    flagged: Boolean(meta.flagged),
    similarityPercent: typeof meta.similarityPercent === 'number' ? meta.similarityPercent : 0,
    ...(meta.reason ? { reason: meta.reason } : {})
  };
}

export function buildRevealedSpoilerShield(
  existing?: WhiteboardSpoilerShieldMeta
): WhiteboardSpoilerShieldMeta {
  return {
    flagged: existing?.flagged ?? true,
    similarityPercent: existing?.similarityPercent ?? 0,
    ...(existing?.reason ? { reason: existing.reason } : {}),
    revealedByUser: true
  };
}

export function pruneCodeRevisionsWithNonEviction(
  allRevs: CodeArtifactRevision[],
  activeIdeRevisionId?: string | null
): CodeArtifactRevision[] {
  if (!Array.isArray(allRevs) || allRevs.length <= 10) return allRevs || [];
  const isProtected = (r: CodeArtifactRevision) =>
    Boolean(r.isPinned || (activeIdeRevisionId && r.id === activeIdeRevisionId));

  const pinned = allRevs.filter(isProtected);
  const unpinned = allRevs.filter((r) => !isProtected(r));
  const retainedUnpinned = unpinned.slice(-10);

  return [...pinned, ...retainedUnpinned].sort((a, b) => a.index - b.index);
}

export function selectActiveWhiteboardArtifact(state: {
  codeRevisions?: CodeArtifactRevision[];
  activeRevisionId?: string | null;
  activeWhiteboardState?: WhiteboardState | null;
}): ActiveWhiteboardArtifact | null {
  const revs = Array.isArray(state?.codeRevisions) ? state.codeRevisions : [];
  if (revs.length > 0) {
    const rev =
      (state?.activeRevisionId ? revs.find((r) => r && r.id === state.activeRevisionId) : null) ||
      revs[revs.length - 1];
    if (rev && typeof rev.code === 'string' && rev.code.trim().length > 0) {
      return {
        id: rev.id || 'rev_active',
        title: rev.title || 'Артефакт кода',
        language: rev.language || 'java',
        code: rev.code,
        explanation: rev.explanation || state?.activeWhiteboardState?.explanation,
        highlightLines: Array.isArray(rev.highlightLines)
          ? rev.highlightLines
          : Array.isArray(state?.activeWhiteboardState?.highlightLines)
          ? state.activeWhiteboardState.highlightLines
          : [],
        action: state?.activeWhiteboardState?.action || 'write',
        ...(rev.spoilerShield ? { spoilerShield: rev.spoilerShield } : {})
      };
    }
  }

  const wb = state?.activeWhiteboardState;
  if (wb && typeof wb.code === 'string' && wb.code.trim().length > 0) {
    return {
      id: state?.activeRevisionId || 'initial',
      title: wb.title || 'Демонстрация кода',
      language: wb.language || 'java',
      code: wb.code,
      explanation: wb.explanation,
      highlightLines: Array.isArray(wb.highlightLines) ? wb.highlightLines : [],
      action: wb.action || 'write',
      ...(wb.spoilerShield ? { spoilerShield: wb.spoilerShield } : {})
    };
  }

  return null;
}
