/**
 * academySlice.ts
 * Academy Studio Navigation, Step Launching & Roadmap Progress Slice.
 * Cognitive Bounding Limit: <= 350 lines (Rule 8 compliant).
 */

import { StateCreator } from 'zustand';
import { RoadmapStep } from '../../types/nextgen';
import { ArenaWorkspaceCoordinator, resolveAcademyStepTarget } from '../../services/arenaNavigator';
import '../../services/navigation/studiosUrlAdapter';
import { urlNavigationCoordinator } from '../../services/urlNavigationSync';
import { computeAnchorSnapshot } from '../../hooks/useCatalogScrollAnchor';

export interface AcademyBreadcrumbContext {
  courseId: string;
  courseTitle: string;
  stepNumber: number;
  stepTitle: string;
  moduleTitle?: string;
  learningObjective?: string;
  targetConcepts?: string[];
}

export interface AcademySlice {
  activeAcademyCourseId: string;
  activeAcademyStepNumber: number;
  activeAcademyStepModal: RoadmapStep | null;
  academyBreadcrumbContext: AcademyBreadcrumbContext | null;
  activeRoadmapId: string;
  activeRoadmapStep: RoadmapStep | null;
  completedRoadmapSteps: Record<string, number[]>;

  setActiveAcademyCourseId: (id: string) => void;
  setActiveAcademyStepNumber: (stepNumber: number) => void;
  openAcademyStepModal: (step: RoadmapStep) => void;
  closeAcademyStepModal: () => void;
  setAcademyBreadcrumb: (ctx: AcademyBreadcrumbContext | null) => void;
  returnToAcademyStep: () => void;
  toggleAcademyStepProgress: (courseId: string, stepNumber: number, isCompleted: boolean) => Promise<void>;
  launchAcademyStepTarget: (step: RoadmapStep, courseId: string, courseTitle: string) => Promise<void>;

  setActiveRoadmapId: (id: string) => void;
  setActiveRoadmapStep: (step: RoadmapStep | null) => void;
  toggleRoadmapStepCompleted: (roadmapId: string, stepNumber: number) => void;
}

export const createAcademySlice: StateCreator<any, [], [], AcademySlice> = (set, get) => ({
  activeAcademyCourseId: 'senior-bigtech-sprint-25',
  activeAcademyStepNumber: 1,
  activeAcademyStepModal: null,
  academyBreadcrumbContext: null,
  activeRoadmapId: 'senior-bigtech-sprint-25',
  activeRoadmapStep: null,
  completedRoadmapSteps: {},

  setActiveAcademyCourseId: (id) => {
    set({ activeAcademyCourseId: id, activeRoadmapId: id });
    if (!urlNavigationCoordinator.isHydratingFromHistory && (get().currentStudioTab === 'academy' || get().currentStudioTab === 'roadmaps')) {
      urlNavigationCoordinator.syncToUrl('push');
    }
  },
  setActiveAcademyStepNumber: (stepNumber) => {
    set({ activeAcademyStepNumber: stepNumber });
    if (!urlNavigationCoordinator.isHydratingFromHistory && (get().currentStudioTab === 'academy' || get().currentStudioTab === 'roadmaps')) {
      urlNavigationCoordinator.syncToUrl('push');
    }
  },
  openAcademyStepModal: (step) => {
    set({ activeAcademyStepModal: step, activeAcademyStepNumber: step.stepNumber });
    if (!urlNavigationCoordinator.isHydratingFromHistory && (get().currentStudioTab === 'academy' || get().currentStudioTab === 'roadmaps')) {
      urlNavigationCoordinator.syncToUrl('push');
    }
  },
  closeAcademyStepModal: () => set({ activeAcademyStepModal: null }),
  setAcademyBreadcrumb: (ctx) => set({ academyBreadcrumbContext: ctx }),

  returnToAcademyStep: () => {
    const ctx = get().academyBreadcrumbContext;
    if (ctx) {
      set({
        currentStudioTab: 'academy',
        activeAcademyCourseId: ctx.courseId,
        activeAcademyStepNumber: ctx.stepNumber
      });
    } else {
      set({ currentStudioTab: 'academy' });
    }
    if (!urlNavigationCoordinator.isHydratingFromHistory) {
      urlNavigationCoordinator.syncToUrl('push');
    }
  },

  toggleAcademyStepProgress: async (courseId, stepNumber, isCompleted) => {
    try {
      get().toggleRoadmapStepCompleted(courseId, stepNumber);
      await fetch('/api/roadmaps/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          roadmapId: courseId,
          completedStep: stepNumber,
          isCompleted
        })
      });
    } catch (e) {
      console.error('Error saving academy progress:', e);
    }
  },

  launchAcademyStepTarget: async (step, courseId, courseTitle) => {
    get().setCatalogScrollAnchor?.('academy', computeAnchorSnapshot([], String(step.stepNumber)));
    set({
      activeAcademyCourseId: courseId,
      activeRoadmapId: courseId,
      activeAcademyStepNumber: step.stepNumber,
      academyBreadcrumbContext: {
        courseId,
        courseTitle,
        stepNumber: step.stepNumber,
        stepTitle: step.title,
        moduleTitle: step.milestoneId || step.domain,
        learningObjective: step.seniorBarConcept || step.pedagogicalRationale,
        targetConcepts: step.masteryChecklist || []
      },
      activeAcademyStepModal: null
    });

    await ArenaWorkspaceCoordinator.launch(resolveAcademyStepTarget(step), undefined, {
      getStore: () => get()
    });
  },

  setActiveRoadmapId: (id) => set({ activeRoadmapId: id, activeAcademyCourseId: id }),
  setActiveRoadmapStep: (step) => set({ activeRoadmapStep: step }),
  toggleRoadmapStepCompleted: (roadmapId, stepNumber) => set((state: any) => {
    const current = state.completedRoadmapSteps[roadmapId] || [];
    const isCompleted = current.includes(stepNumber);
    const updated = isCompleted
      ? current.filter((s: number) => s !== stepNumber)
      : [...current, stepNumber];
    return {
      completedRoadmapSteps: {
        ...state.completedRoadmapSteps,
        [roadmapId]: updated
      }
    };
  })
});
