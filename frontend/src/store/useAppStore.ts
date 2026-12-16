/**
 * useAppStore.ts
 * Root Composite Store combining domain-bounded slices (SOTA Late 2026).
 * Slices: uiSlice, questionsSlice, academySlice, whiteboardSlice, practiceSlice.
 * Purged dead duplicate ghost auth state (useAuthStore is the authoritative auth SSOT).
 * Cognitive Bounding Limit: <= 350 lines (Rule 8 compliant).
 */

import { create } from 'zustand';
import { persist, createJSONStorage, type StateStorage } from 'zustand/middleware';

import { registerTenantResetListener, useAuthStore } from './useAuthStore';
import { UiSlice, StudioTab, ActiveAudioJob, ToastNotification, SystemHealth, RecapTarget, createUiSlice } from './slices/uiSlice';
import { QuestionsSlice, Question, TopicProgress, CheatSheetBookmark, QuestionEvaluationSummary, TopicAccessMeta, ActiveBatchSession, createQuestionsSlice } from './slices/questionsSlice';
import { AcademySlice, AcademyBreadcrumbContext, createAcademySlice } from './slices/academySlice';
import { WhiteboardSlice, WhiteboardState, WhiteboardSpoilerShieldMeta, CodeArtifactRevision, ActiveWhiteboardArtifact, selectActiveWhiteboardArtifact, pruneCodeRevisionsWithNonEviction, createWhiteboardSlice } from './slices/whiteboardSlice';
import { PracticeSlice, createPracticeSlice } from './slices/practiceSlice';
import { CompanySlice, CompanySubTab, createCompanySlice } from './slices/companySlice';
import {
  CatalogNavigationSlice,
  ScrollAnchorSnapshot,
  CatalogSliceState,
  SwrCacheEntry,
  PracticeCatalogQueueState,
  createCatalogNavigationSlice
} from './slices/catalogNavigationSlice';
import { purgeCatalogViewSnapshot } from '../services/catalogViewStorage';

// Re-export all domain types and canonical selectors for existing consumers
export type {
  StudioTab,
  ActiveAudioJob,
  ToastNotification,
  SystemHealth,
  RecapTarget,
  Question,
  TopicProgress,
  CheatSheetBookmark,
  QuestionEvaluationSummary,
  TopicAccessMeta,
  ActiveBatchSession,
  AcademyBreadcrumbContext,
  WhiteboardState,
  WhiteboardSpoilerShieldMeta,
  CodeArtifactRevision,
  ActiveWhiteboardArtifact,
  PracticeSlice,
  CompanySlice,
  CompanySubTab,
  CatalogNavigationSlice,
  ScrollAnchorSnapshot,
  CatalogSliceState,
  SwrCacheEntry,
  PracticeCatalogQueueState,
  UiSlice,
  QuestionsSlice,
  AcademySlice,
  WhiteboardSlice
};

export { selectActiveWhiteboardArtifact, pruneCodeRevisionsWithNonEviction };

export type AppState = UiSlice & QuestionsSlice & AcademySlice & WhiteboardSlice & PracticeSlice & CompanySlice & CatalogNavigationSlice;

type PersistedAppState = Pick<
  AppState,
  | 'currentStudioTab'
  | 'currentView'
  | 'selectedTopicId'
  | 'selectedTopicName'
  | 'activeAcademyCourseId'
  | 'evaluationsMap'
  | 'cheatSheetBookmarks'
  | 'topicAccessMap'
  | 'currentBatch'
  | 'currentQuestionIndex'
  | 'activeBatchSession'
>;

// Provides SSR/Node-safe fallback so Zustand always attaches store.persist APIs outside the DOM.
const noopStateStorage: StateStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined
};

export const useAppStore = create<AppState>()(
  persist(
    (...a) => ({
      ...createUiSlice(...a),
      ...createQuestionsSlice(...a),
      ...createAcademySlice(...a),
      ...createWhiteboardSlice(...a),
      ...createPracticeSlice(...a),
      ...createCompanySlice(...a),
      ...createCatalogNavigationSlice(...a)
    }),
    {
      name: 'interview-prep-storage-v2',
      storage: createJSONStorage<PersistedAppState>(() =>
        typeof localStorage !== 'undefined' ? localStorage : noopStateStorage
      ),
      partialize: (state): PersistedAppState => ({
        currentStudioTab: state.currentStudioTab,
        currentView: state.currentView,
        selectedTopicId: state.selectedTopicId,
        selectedTopicName: state.selectedTopicName,
        activeAcademyCourseId: state.activeAcademyCourseId,
        evaluationsMap: state.evaluationsMap,
        cheatSheetBookmarks: state.cheatSheetBookmarks,
        topicAccessMap: state.topicAccessMap,
        currentBatch: state.currentBatch,
        currentQuestionIndex: state.currentQuestionIndex,
        activeBatchSession: state.activeBatchSession
      }),
      merge: (persistedState, currentState) => {
        const incoming = (persistedState && typeof persistedState === 'object')
          ? { ...(persistedState as Record<string, unknown>) }
          : {};
        delete incoming.shuffleMap;
        delete incoming.batchSizeMap;
        delete incoming.codeRevisions;
        return { ...currentState, ...incoming } as AppState;
      },
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.topicsProgress = {};
          if (Array.isArray(state.currentBatch) && state.currentBatch.length > 0) {
            const maxIdx = state.currentBatch.length - 1;
            if (typeof state.currentQuestionIndex !== 'number' || state.currentQuestionIndex < 0) {
              state.currentQuestionIndex = 0;
            } else if (state.currentQuestionIndex > maxIdx) {
              state.currentQuestionIndex = maxIdx;
            }
          } else {
            state.currentBatch = [];
            state.currentQuestionIndex = 0;
          }
        }
      }
    }
  )
);

registerTenantResetListener(() => {
  const prevAuthUserId = useAuthStore.getState().currentUser?.id ?? null;
  const hydratedUserId = useAppStore.getState().catalogHydratedUserId;
  if (prevAuthUserId) purgeCatalogViewSnapshot(prevAuthUserId);
  if (hydratedUserId && hydratedUserId !== prevAuthUserId) purgeCatalogViewSnapshot(hydratedUserId);
  useAppStore.getState().resetCatalogNavigation();
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('interview-prep-storage-v2');
    }
  } catch {}
  useAppStore.setState({
    activePracticeChallenge: null,
    practiceWorkspaceFiles: [],
    activeWorkspaceFileIndex: 0,
    activePracticePhase: 1,
    activePracticeReport: null,
    isPracticeReportModalOpen: false,
    practiceElapsedSeconds: 0,
    latestSandboxResult: null,
    latestMutationResult: null,
    latestTxEvaluation: null,
    activeTransactionLabScenarioId: null,
    evaluationsMap: {},
    cheatSheetBookmarks: [],
    topicAccessMap: {},
    codeRevisions: [],
    activeRevisionId: null,
    activeIdeRevisionId: null,
    activeWhiteboardState: null,
    activeWhiteboardUserId: null,
    activeWhiteboardEntityKey: null,
    hasUnreadWhiteboard: false,
    currentBatch: [],
    currentQuestionIndex: 0,
    activeBatchSession: null,
    selectedTopicId: null,
    selectedTopicName: null
  });
});
