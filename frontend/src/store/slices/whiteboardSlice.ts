/**
 * whiteboardSlice.ts
 * AI Live Whiteboard State & Revision History (10-slot Ring Buffer with Non-Eviction GC).
 * Cognitive Bounding Limit: <= 350 lines (Rule 8 compliant).
 */

import { StateCreator } from 'zustand';
import {
  hydrateTaskWhiteboardEntry,
  normalizeTaskWhiteboardUserId,
  saveTaskWhiteboardEntry
} from '../../services/taskWhiteboardStorage';
import {
  buildRevealedSpoilerShield,
  pruneCodeRevisionsWithNonEviction,
  sanitizeIncomingSpoilerShield,
  selectActiveWhiteboardArtifact,
  type ActiveWhiteboardArtifact,
  type CodeArtifactRevision,
  type WhiteboardSpoilerShieldMeta,
  type WhiteboardState
} from './whiteboardHelpers';

export { pruneCodeRevisionsWithNonEviction, selectActiveWhiteboardArtifact };
export type {
  ActiveWhiteboardArtifact,
  CodeArtifactRevision,
  WhiteboardSpoilerShieldMeta,
  WhiteboardState
};

export interface WhiteboardSlice {
  activeWhiteboardState: WhiteboardState | null;
  isWhiteboardOpen: boolean;
  hasUnreadWhiteboard: boolean;
  codeRevisions: CodeArtifactRevision[];
  activeRevisionId: string | null;
  activeIdeRevisionId: string | null;
  activeWhiteboardUserId: string | null;
  activeWhiteboardEntityKey: string | null;

  hydrateTaskWhiteboard: (
    userId: string | null | undefined,
    entityKey: string | null,
    now?: number
  ) => void;
  setWhiteboardState: (wb: WhiteboardState | null) => void;
  setIsWhiteboardOpen: (open: boolean) => void;
  setHasUnreadWhiteboard: (unread: boolean) => void;
  markWhiteboardRead: () => void;
  revealWhiteboardRevision: (revisionId: string) => void;
  addCodeRevision: (rev: { title: string; language?: string; code: string; author?: 'ai' | 'user' }) => void;
  setActiveRevision: (id: string) => void;
  setActiveIdeRevisionId: (id: string | null) => void;
  updateIdeTrackedContent: (content: string) => void;
  checkoutRevisionToIde: (revisionId: string) => void;
  clearCodeRevisions: () => void;
}

export const createWhiteboardSlice: StateCreator<any, [], [], WhiteboardSlice> = (set, get) => {
  const updateAndPersist = (updater: (state: any) => any) => {
    const prev = get();
    set(updater);
    const next = get();
    if (next !== prev && next.activeWhiteboardEntityKey) {
      saveTaskWhiteboardEntry(next.activeWhiteboardUserId, next.activeWhiteboardEntityKey, {
        codeRevisions: next.codeRevisions,
        activeRevisionId: next.activeRevisionId,
        activeWhiteboardState: next.activeWhiteboardState
      });
    }
  };

  return {
    activeWhiteboardState: null,
    isWhiteboardOpen: false,
    hasUnreadWhiteboard: false,
    codeRevisions: [],
    activeRevisionId: null,
    activeIdeRevisionId: null,
    activeWhiteboardUserId: null,
    activeWhiteboardEntityKey: null,

    hydrateTaskWhiteboard: (userId, entityKey, now) => {
      const trimmedKey = typeof entityKey === 'string' ? entityKey.trim() : '';
      if (!trimmedKey) {
        set({
          codeRevisions: [],
          activeRevisionId: null,
          activeIdeRevisionId: null,
          activeWhiteboardState: null,
          isWhiteboardOpen: false,
          hasUnreadWhiteboard: false,
          activeWhiteboardUserId: null,
          activeWhiteboardEntityKey: null
        });
        return;
      }

      const normalizedUserId = normalizeTaskWhiteboardUserId(userId);
      const entry = hydrateTaskWhiteboardEntry(normalizedUserId, trimmedKey, now);
      const restoredRevisions = Array.isArray(entry?.codeRevisions) ? entry.codeRevisions : [];
      const restoredWhiteboardState = entry?.activeWhiteboardState ?? null;
      const restoredActiveRevisionId = entry?.activeRevisionId ?? null;

      set({
        codeRevisions: restoredRevisions,
        activeRevisionId: restoredActiveRevisionId,
        activeIdeRevisionId: null,
        activeWhiteboardState: restoredWhiteboardState,
        isWhiteboardOpen: Boolean(restoredWhiteboardState && restoredWhiteboardState.action !== 'clear'),
        hasUnreadWhiteboard: false,
        activeWhiteboardUserId: normalizedUserId,
        activeWhiteboardEntityKey: trimmedKey
      });
    },

    setWhiteboardState: (wb) => {
      updateAndPersist((state: any) => {
      if (!wb) {
        return {
          activeWhiteboardState: null,
          isWhiteboardOpen: false,
          hasUnreadWhiteboard: false
        };
      }

      const nextSpoilerShield = sanitizeIncomingSpoilerShield(wb.spoilerShield);
      const normalizedWb: WhiteboardState = {
        ...wb,
        spoilerShield: nextSpoilerShield
      };

      const newState = {
        activeWhiteboardState: normalizedWb,
        isWhiteboardOpen: wb.action !== 'clear',
        ...(wb.action === 'clear' ? { hasUnreadWhiteboard: false } : {})
      };

      if (wb.code && wb.code.trim().length > 0) {
        const currentRevs: CodeArtifactRevision[] = state.codeRevisions || [];
        const lastRev = currentRevs[currentRevs.length - 1];
        const prevFlagged = Boolean(lastRev?.spoilerShield?.flagged);
        const nextFlagged = Boolean(nextSpoilerShield?.flagged);
        const isReFlagAfterReveal = Boolean(nextFlagged && lastRev?.spoilerShield?.revealedByUser);

        if (!lastRev || lastRev.code !== wb.code || prevFlagged !== nextFlagged || isReFlagAfterReveal) {
          const nextIndex = (lastRev ? lastRev.index : 0) + 1;
          const revId = `rev_${Date.now().toString(36)}_${nextIndex}`;
          const newRev: CodeArtifactRevision = {
            id: revId,
            index: nextIndex,
            title: wb.title || `v${nextIndex}`,
            language: wb.language || 'java',
            code: wb.code,
            explanation: wb.explanation,
            highlightLines: wb.highlightLines,
            timestamp: Date.now(),
            author: 'ai',
            ...(nextSpoilerShield ? { spoilerShield: nextSpoilerShield } : {})
          };
          const updatedRevs = pruneCodeRevisionsWithNonEviction([...currentRevs, newRev], state.activeIdeRevisionId);
          return {
            ...newState,
            codeRevisions: updatedRevs,
            activeRevisionId: revId
          };
        }

        return {
          ...newState,
          activeRevisionId: lastRev.id,
          ...(lastRev.spoilerShield
            ? { activeWhiteboardState: { ...normalizedWb, spoilerShield: lastRev.spoilerShield } }
            : {})
        };
      }
      return newState;
    });
  },

  setIsWhiteboardOpen: (open) => set({ isWhiteboardOpen: open }),
  setHasUnreadWhiteboard: (unread) => set({ hasUnreadWhiteboard: Boolean(unread) }),
  markWhiteboardRead: () => set({ hasUnreadWhiteboard: false }),

  revealWhiteboardRevision: (revisionId) => {
    updateAndPersist((state: any) => {
      const currentRevs: CodeArtifactRevision[] = state.codeRevisions || [];
      let matchedRev: CodeArtifactRevision | null = null;

      const updatedRevs = currentRevs.map((rev) => {
        if (rev.id !== revisionId) return rev;
        matchedRev = { ...rev, spoilerShield: buildRevealedSpoilerShield(rev.spoilerShield) };
        return matchedRev;
      });

      if (matchedRev) {
        const hasActiveMatch = currentRevs.some((r) => r.id === state.activeRevisionId);
        const isActive =
          state.activeRevisionId === revisionId ||
          (!hasActiveMatch && currentRevs[currentRevs.length - 1]?.id === revisionId);
        const nextActiveWb: WhiteboardState | null =
          isActive && state.activeWhiteboardState
            ? { ...state.activeWhiteboardState, spoilerShield: (matchedRev as CodeArtifactRevision).spoilerShield }
            : state.activeWhiteboardState;
        return {
          codeRevisions: updatedRevs,
          activeWhiteboardState: nextActiveWb
        };
      }

      if (
        currentRevs.length === 0 &&
        state.activeWhiteboardState &&
        (revisionId === '__active__' || revisionId === 'initial' || revisionId === state.activeRevisionId)
      ) {
        return {
          activeWhiteboardState: {
            ...state.activeWhiteboardState,
            spoilerShield: buildRevealedSpoilerShield(state.activeWhiteboardState.spoilerShield)
          }
        };
      }

      return state;
    });
  },

  addCodeRevision: ({ title, language = 'java', code, author = 'ai' }) => {
    if (!code || !code.trim()) return;
    updateAndPersist((state: any) => {
      const currentRevs = state.codeRevisions || [];
      const lastRev = currentRevs[currentRevs.length - 1];
      if (lastRev && lastRev.code === code) return state;

      const nextIndex = (lastRev ? lastRev.index : 0) + 1;
      const revId = `rev_${Date.now().toString(36)}_${nextIndex}`;
      const newRev: CodeArtifactRevision = {
        id: revId,
        index: nextIndex,
        title: title || `v${nextIndex}`,
        language,
        code,
        timestamp: Date.now(),
        author
      };
      const updatedRevs = pruneCodeRevisionsWithNonEviction([...currentRevs, newRev], state.activeIdeRevisionId);
      return {
        codeRevisions: updatedRevs,
        activeRevisionId: revId
      };
    });
  },

  setActiveRevision: (id) => {
    updateAndPersist((state: any) => {
      const revs = state.codeRevisions || [];
      const targetRev = revs.find((r: any) => r.id === id);
      if (!targetRev) {
        return { activeRevisionId: id };
      }
      const updatedWb: WhiteboardState = {
        action: 'write',
        title: targetRev.title,
        language: targetRev.language || 'java',
        code: targetRev.code,
        explanation: targetRev.explanation ?? state.activeWhiteboardState?.explanation,
        highlightLines: targetRev.highlightLines ?? [],
        updatedAt: Date.now(),
        ...(targetRev.spoilerShield ? { spoilerShield: targetRev.spoilerShield } : {})
      };
      return {
        activeRevisionId: id,
        activeWhiteboardState: updatedWb
      };
    });
  },

  setActiveIdeRevisionId: (id) => set({ activeIdeRevisionId: id }),

  updateIdeTrackedContent: (content) => {
    if (typeof content !== 'string') return;
    updateAndPersist((state: any) => {
      const currentRevs = state.codeRevisions || [];
      const trackedId = state.activeIdeRevisionId;
      const existingIdx = trackedId ? currentRevs.findIndex((r: any) => r.id === trackedId) : -1;

      if (existingIdx !== -1) {
        const existing = currentRevs[existingIdx];
        if (existing.code === content) return state;

        const updated = [...currentRevs];
        updated[existingIdx] = {
          ...existing,
          code: content,
          timestamp: Date.now(),
          author: 'user',
          isPinned: true,
          isIdeTracked: true
        };

        const updatedWb: WhiteboardState | null = state.activeRevisionId === trackedId
          ? {
              action: 'write',
              title: existing.title || `v${existing.index}`,
              language: existing.language || 'java',
              code: content,
              updatedAt: Date.now()
            }
          : state.activeWhiteboardState;

        return {
          codeRevisions: updated,
          activeWhiteboardState: updatedWb
        };
      } else {
        const lastRev = currentRevs[currentRevs.length - 1];
        const nextIndex = (lastRev ? lastRev.index : 0) + 1;
        const revId = `rev_${Date.now().toString(36)}_${nextIndex}`;
        const newRev: CodeArtifactRevision = {
          id: revId,
          index: nextIndex,
          title: `v${nextIndex}`,
          language: 'java',
          code: content,
          timestamp: Date.now(),
          author: 'user',
          isPinned: true,
          isIdeTracked: true
        };

        const allRevs = pruneCodeRevisionsWithNonEviction([...currentRevs, newRev], revId);
        const updatedWb: WhiteboardState = {
          action: 'write',
          title: `v${nextIndex}`,
          language: 'java',
          code: content,
          updatedAt: Date.now()
        };

        return {
          codeRevisions: allRevs,
          activeRevisionId: revId,
          activeIdeRevisionId: revId,
          activeWhiteboardState: updatedWb
        };
      }
    });
  },

  checkoutRevisionToIde: (revisionId) => {
    updateAndPersist((state: any) => {
      const revs = state.codeRevisions || [];
      const target = revs.find((r: any) => r.id === revisionId);
      if (!target) return state;

      const updated = revs.map((r: any) => ({
        ...r,
        isIdeTracked: r.id === revisionId,
        isPinned: r.id === revisionId ? true : r.isPinned
      }));

      return {
        codeRevisions: updated,
        activeIdeRevisionId: revisionId,
        activeRevisionId: revisionId
      };
    });
  },

  clearCodeRevisions: () => set({
    codeRevisions: [],
    activeRevisionId: null,
    activeIdeRevisionId: null,
    activeWhiteboardState: null,
    hasUnreadWhiteboard: false
  })
  };
};
