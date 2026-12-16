/**
 * practiceSlice.ts
 * Practice Arena, Live-Coding Workspace, Sandbox Results & Transaction Lab Slice.
 * Cognitive Bounding Limit: <= 350 lines (Rule 8 compliant).
 */

import { StateCreator } from 'zustand';
import {
  CodingChallenge,
  FileNode,
  EvaluationResult,
  SandboxExecutionResponse,
  MutationExecutionResponse
} from '../../types/practice';
import { ScenarioEvaluationResult } from '../../types/transactionLab';
import { getCanonicalStarterFiles, resolvePracticeDraft } from '../../services/practiceDraftResolver';
import { urlNavigationCoordinator } from '../../services/urlNavigationSync';
import { useAuthStore } from '../useAuthStore';

let practiceLoadSeq = 0;

/**
 * Resolves the initial active file index for a workspace manifest:
 * 1) Explicit `isMainEntryPoint`
 * 2) First editable (`!readOnly`) file
 * 3) Fallback index 0
 */
export function resolveInitialWorkspaceFileIndex(files: FileNode[]): number {
  if (!Array.isArray(files) || files.length === 0) return 0;
  const mainIdx = files.findIndex((f) => f.isMainEntryPoint);
  if (mainIdx >= 0) return mainIdx;
  const editableIdx = files.findIndex((f) => !f.readOnly);
  return editableIdx >= 0 ? editableIdx : 0;
}

/**
 * Purely appends phase files whose paths are not already mounted in `existing`.
 */
export function mergePhaseFiles(existing: FileNode[], added: FileNode[]): FileNode[] {
  const existingPaths = new Set(existing.map((f) => f.path));
  const newEntries = added
    .filter((f) => f && f.path && !existingPaths.has(f.path))
    .map((f) => ({ ...f }));
  return [...existing, ...newEntries];
}

export interface OpenPracticeChallengeOptions {
  draftUpdatedAt?: string | null;
  alreadyResolved?: boolean;
  needsCloudSync?: boolean;
  activePhase?: number;
  activeWorkspaceFileIndex?: number;
  userId?: string | null;
}

export interface PracticeSlice {
  activePracticeChallenge: CodingChallenge | null;
  practiceWorkspaceFiles: FileNode[];
  activeWorkspaceFileIndex: number;
  activePracticePhase: number;
  practiceInitialNeedsCloudSync: boolean;
  isPracticeEvaluating: boolean;
  activePracticeReport: EvaluationResult | null;
  isPracticeReportModalOpen: boolean;
  practiceElapsedSeconds: number;

  latestSandboxResult: SandboxExecutionResponse | null;
  latestMutationResult: MutationExecutionResponse | null;
  latestTxEvaluation: ScenarioEvaluationResult | null;
  setLatestSandboxResult: (res: SandboxExecutionResponse | null) => void;
  setLatestMutationResult: (res: MutationExecutionResponse | null) => void;
  setLatestTxEvaluation: (res: ScenarioEvaluationResult | null) => void;

  openPracticeChallenge: (challenge: CodingChallenge, draftFiles?: FileNode[], options?: OpenPracticeChallengeOptions) => void;
  openPracticeChallengeById: (idOrSlug: string) => Promise<boolean>;
  setPracticeWorkspaceFiles: (files: FileNode[]) => void;
  closePracticeChallenge: () => void;
  updateWorkspaceFileContent: (index: number, content: string) => void;
  setActiveWorkspaceFileIndex: (index: number) => void;
  setActivePracticePhase: (phase: number) => void;
  setIsPracticeEvaluating: (isEval: boolean) => void;
  setActivePracticeReport: (report: EvaluationResult | null) => void;
  setIsPracticeReportModalOpen: (open: boolean) => void;
  setPracticeElapsedSeconds: (sec: number | ((prev: number) => number)) => void;

  activeTransactionLabScenarioId: string | null;
  openTransactionLab: (scenarioId?: string) => void;
  closeTransactionLab: () => void;
}

export const createPracticeSlice: StateCreator<any, [], [], PracticeSlice> = (set, get) => ({
  activePracticeChallenge: null,
  practiceWorkspaceFiles: [],
  activeWorkspaceFileIndex: 0,
  activePracticePhase: 1,
  practiceInitialNeedsCloudSync: false,
  isPracticeEvaluating: false,
  activePracticeReport: null,
  isPracticeReportModalOpen: false,
  practiceElapsedSeconds: 0,

  latestSandboxResult: null,
  latestMutationResult: null,
  latestTxEvaluation: null,
  setLatestSandboxResult: (res) => set({ latestSandboxResult: res }),
  setLatestMutationResult: (res) => set({ latestMutationResult: res }),
  setLatestTxEvaluation: (res) => set({ latestTxEvaluation: res }),

  openPracticeChallenge: (challenge, draftFiles, options) => {
    practiceLoadSeq += 1;
    const resolvedPhase = options?.activePhase ?? 1;
    const starterFiles = getCanonicalStarterFiles(challenge, resolvedPhase);
    const resolved = options?.alreadyResolved
      ? {
          effectiveFiles: draftFiles && draftFiles.length > 0 ? draftFiles.map((f) => ({ ...f })) : starterFiles,
          activePhase: resolvedPhase,
          activeWorkspaceFileIndex: options.activeWorkspaceFileIndex,
          needsCloudSync: Boolean(options.needsCloudSync)
        }
      : resolvePracticeDraft({
          challenge,
          serverDraft: draftFiles,
          serverActivePhase: options?.activePhase,
          draftUpdatedAt: options?.draftUpdatedAt,
          userId: options?.userId ?? useAuthStore.getState().currentUser?.id ?? ''
        });

    const filesToUse = resolved.effectiveFiles;
    const hasSavedFileIndex =
      typeof resolved.activeWorkspaceFileIndex === 'number' &&
      resolved.activeWorkspaceFileIndex >= 0 &&
      resolved.activeWorkspaceFileIndex < filesToUse.length;
    const activeIndex = hasSavedFileIndex
      ? resolved.activeWorkspaceFileIndex!
      : resolveInitialWorkspaceFileIndex(filesToUse);

    set({
      activePracticeChallenge: challenge,
      activeTransactionLabScenarioId: null,
      currentStudioTab: 'practice',
      practiceWorkspaceFiles: filesToUse,
      activeWorkspaceFileIndex: activeIndex,
      activePracticePhase: resolved.activePhase,
      practiceInitialNeedsCloudSync: resolved.needsCloudSync,
      activePracticeReport: null,
      isPracticeReportModalOpen: false,
      latestSandboxResult: null,
      latestMutationResult: null,
      latestTxEvaluation: null,
      isPracticeEvaluating: false,
      practiceElapsedSeconds: 0
    });
    if (!urlNavigationCoordinator.isHydratingFromHistory) {
      urlNavigationCoordinator.syncToUrl('push');
    }
  },

  openPracticeChallengeById: async (idOrSlug: string): Promise<boolean> => {
    const reqSeq = ++practiceLoadSeq;
    try {
      const res = await fetch(`/api/practice/challenges/${encodeURIComponent(idOrSlug)}`, {
        credentials: 'include'
      });
      if (reqSeq !== practiceLoadSeq) return false;
      if (res.ok) {
        const data = await res.json();
        if (reqSeq !== practiceLoadSeq) return false;
        const challenge = data.challenge || data;
        const draft = data.savedDraft;
        get().openPracticeChallenge(challenge, draft, {
          draftUpdatedAt: data.draftUpdatedAt,
          activePhase: data.activePhase
        });
        return true;
      } else {
        console.warn(`[useAppStore] Challenge ${idOrSlug} returned HTTP ${res.status}`);
        set({ activePracticeChallenge: null, currentStudioTab: 'practice' });
        return false;
      }
    } catch (err) {
      if (reqSeq !== practiceLoadSeq) return false;
      console.error(`[useAppStore] Failed to load challenge ${idOrSlug}:`, err);
      set({ activePracticeChallenge: null, currentStudioTab: 'practice' });
      return false;
    }
  },

  setPracticeWorkspaceFiles: (files) => set({
    practiceWorkspaceFiles: files.map(f => ({ ...f })),
    activeWorkspaceFileIndex: 0
  }),

  closePracticeChallenge: () => {
    practiceLoadSeq += 1;
    set({
      activePracticeChallenge: null,
      practiceWorkspaceFiles: [],
      activeWorkspaceFileIndex: 0,
      activePracticeReport: null,
      isPracticeReportModalOpen: false,
      latestSandboxResult: null,
      latestMutationResult: null,
      latestTxEvaluation: null
    });
    if (!urlNavigationCoordinator.isHydratingFromHistory) {
      urlNavigationCoordinator.syncToUrl('push');
    }
  },

  activeTransactionLabScenarioId: null,
  openTransactionLab: (scenarioId) => {
    practiceLoadSeq += 1;
    set({
      activeTransactionLabScenarioId: scenarioId || 'self_invocation_bypass',
      activePracticeChallenge: null,
      currentStudioTab: 'practice',
      latestTxEvaluation: null
    });
    if (!urlNavigationCoordinator.isHydratingFromHistory) {
      urlNavigationCoordinator.syncToUrl('push');
    }
  },
  closeTransactionLab: () => {
    set({
      activeTransactionLabScenarioId: null,
      latestTxEvaluation: null
    });
    if (!urlNavigationCoordinator.isHydratingFromHistory) {
      urlNavigationCoordinator.syncToUrl('push');
    }
  },

  updateWorkspaceFileContent: (index, content) => set((state: any) => {
    const updated = [...state.practiceWorkspaceFiles];
    if (updated[index]) {
      updated[index] = { ...updated[index], content };
    }
    return { practiceWorkspaceFiles: updated };
  }),

  setActiveWorkspaceFileIndex: (idx) => set({ activeWorkspaceFileIndex: idx }),
  setActivePracticePhase: (phase) => set((state: any) => {
    if (phase !== 2) {
      return { activePracticePhase: phase };
    }
    const added: FileNode[] = state.activePracticeChallenge?.phasedRequirements?.[0]?.addedFiles || [];
    if (!Array.isArray(added) || added.length === 0) {
      return { activePracticePhase: 2 };
    }
    const existing: FileNode[] = state.practiceWorkspaceFiles || [];
    const merged = mergePhaseFiles(existing, added);
    const firstNewIdx = merged.length > existing.length ? existing.length : state.activeWorkspaceFileIndex;
    return {
      activePracticePhase: 2,
      practiceWorkspaceFiles: merged,
      activeWorkspaceFileIndex: firstNewIdx
    };
  }),
  setIsPracticeEvaluating: (isEval) => set({ isPracticeEvaluating: isEval }),
  setActivePracticeReport: (report) => set({
    activePracticeReport: report,
    isPracticeReportModalOpen: Boolean(report)
  }),
  setIsPracticeReportModalOpen: (open) => set({ isPracticeReportModalOpen: open }),
  setPracticeElapsedSeconds: (val) => set((state: any) => ({
    practiceElapsedSeconds: typeof val === 'function' ? val(state.practiceElapsedSeconds) : val
  }))
});
