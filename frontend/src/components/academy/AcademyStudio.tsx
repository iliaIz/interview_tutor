import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { AcademyCourse, AcademyStep } from '../../types/nextgen';
import { AcademyStepModal } from './AcademyStepModal';
import { NextBestActionCard } from './NextBestActionCard';
import { AcademyHeader } from './studio/AcademyHeader';
import { AcademyCourseGrid } from './studio/AcademyCourseGrid';
import { AcademyReadinessRadar } from './studio/AcademyReadinessRadar';
import { AcademyOmniToolbar, StepFilterType } from './studio/AcademyOmniToolbar';
import { AcademyMilestoneAccordion } from './studio/AcademyMilestoneAccordion';
import { Search } from 'lucide-react';
import '../../services/navigation/studiosUrlAdapter';
import { urlNavigationCoordinator } from '../../services/urlNavigationSync';
import { useCatalogScrollAnchor } from '../../hooks/useCatalogScrollAnchor';

const VALID_STEP_FILTERS = new Set<StepFilterType>([
  'all', 'uncompleted', 'transactions', 'testing_mutation', 'lld', 'hld', 'triage', 'theory'
]);

export const AcademyStudio: React.FC = () => {
  const {
    activeAcademyCourseId,
    setActiveAcademyCourseId,
    activeAcademyStepNumber,
    activeAcademyStepModal,
    openAcademyStepModal,
    closeAcademyStepModal,
    toggleAcademyStepProgress,
    setCatalogFilters,
    setCatalogCollapsedSections,
    setSwrCache
  } = useAppStore();

  const academySlice = useAppStore((s) => s.catalogStates.academy);
  const cachedCourses = useAppStore((s) => s.swrCaches['academy:courses']?.items as AcademyCourse[] | undefined);
  const cachedCourse = useAppStore(
    (s) => s.swrCaches[`academy:course:${activeAcademyCourseId}`]?.items?.[0] as AcademyCourse | undefined
  );

  const [courses, setCourses] = useState<AcademyCourse[]>(() => cachedCourses ?? []);
  const [currentCourse, setCurrentCourse] = useState<AcademyCourse | null>(() => cachedCourse ?? null);
  const [isLoading, setIsLoading] = useState<boolean>(() => !(cachedCourses && cachedCourses.length > 0));
  const deepLinkedCourseRef = useRef<string | null>(null);

  const selectedCategory: 'career' | 'domain' = academySlice?.filters?.track === 'domain' ? 'domain' : 'career';
  const rawFilter = academySlice?.filters?.filter as StepFilterType | undefined;
  const filterType: StepFilterType = rawFilter && VALID_STEP_FILTERS.has(rawFilter) ? rawFilter : 'all';
  const searchQuery: string = typeof academySlice?.filters?.q === 'string' ? academySlice.filters.q : '';
  const collapsedSections = academySlice?.collapsedSections ?? {};

  const setSelectedCategory = (track: 'career' | 'domain') => {
    setCatalogFilters('academy', { track });
    urlNavigationCoordinator.syncToUrl('replace');
  };

  const setFilterType = (filter: StepFilterType) => {
    setCatalogFilters('academy', { filter });
    urlNavigationCoordinator.syncToUrl('replace');
  };

  const setSearchQuery = (q: string) => {
    setCatalogFilters('academy', { q });
    if (q.trim() && currentCourse?.milestones?.length) {
      const next: Record<string, boolean> = { ...collapsedSections };
      currentCourse.milestones.forEach((m) => { next[m.id] = false; });
      setCatalogCollapsedSections('academy', next);
    }
    urlNavigationCoordinator.scheduleReplaceSync(undefined, 250);
  };

  const fetchCourses = async () => {
    try {
      if (!useAppStore.getState().swrCaches['academy:courses']?.items?.length) setIsLoading(true);
      const res = await fetch('/api/roadmaps', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setCourses(data);
          setSwrCache('academy:courses', data);
        }
      }
    } catch (e) {
      console.error('Failed to load academy courses:', e);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchActiveCourseDetails = async (courseId: string) => {
    try {
      const res = await fetch(`/api/roadmaps/${courseId}`, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setCurrentCourse(data);
        setSwrCache(`academy:course:${courseId}`, [data]);

        const existing = useAppStore.getState().catalogStates.academy?.collapsedSections ?? {};
        if (data.milestones && data.milestones.length > 0) {
          const hasSaved = data.milestones.some((m: { id: string }) => m.id in existing);
          if (!hasSaved) {
            let activeMid = data.milestones[0].id;
            if (activeAcademyStepNumber) {
              const step = (data.steps || []).find((s: AcademyStep) => s.stepNumber === activeAcademyStepNumber);
              if (step?.milestoneId) activeMid = step.milestoneId;
            } else {
              const firstUncompleted = (data.steps || []).find((s: AcademyStep) => !s.isCompleted);
              if (firstUncompleted) activeMid = firstUncompleted.milestoneId;
            }
            const nextMap: Record<string, boolean> = { ...existing };
            const qActive = Boolean(useAppStore.getState().catalogStates.academy?.filters?.q?.trim?.());
            data.milestones.forEach((m: { id: string }) => {
              nextMap[m.id] = qActive ? false : m.id !== activeMid;
            });
            setCatalogCollapsedSections('academy', nextMap);
          }
        } else if (!('default_milestone' in existing)) {
          setCatalogCollapsedSections('academy', { ...existing, default_milestone: false });
        }
      }
    } catch (e) {
      console.error('Failed to load course details:', e);
    }
  };

  useEffect(() => {
    void fetchCourses();
  }, []);

  useEffect(() => {
    if (activeAcademyCourseId) {
      const cached = useAppStore.getState().swrCaches[`academy:course:${activeAcademyCourseId}`]?.items?.[0];
      if (cached) setCurrentCourse(cached);
      void fetchActiveCourseDetails(activeAcademyCourseId);
    }
  }, [activeAcademyCourseId]);

  useEffect(() => {
    if (isLoading || !activeAcademyStepNumber || !currentCourse) return;
    if (useAppStore.getState().catalogStates.academy?.scrollAnchor) return;
    const key = `${currentCourse.id}:${activeAcademyStepNumber}`;
    if (deepLinkedCourseRef.current === key) return;
    deepLinkedCourseRef.current = key;
    const el = document.getElementById(`academy-step-${activeAcademyStepNumber}`);
    if (el) {
      const timer = setTimeout(() => {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 180);
      return () => clearTimeout(timer);
    }
  }, [isLoading, activeAcademyStepNumber, currentCourse]);

  const handleCourseChange = (id: string) => {
    if (id === activeAcademyCourseId) return;
    setCatalogCollapsedSections('academy', {});
    setCatalogFilters('academy', { filter: 'all', q: '' });
    setActiveAcademyCourseId(id);
  };

  const handleToggleStep = async (stepNumber: number, isCompleted: boolean) => {
    if (!currentCourse) return;
    setCurrentCourse((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        steps: (prev.steps || []).map((s) =>
          s.stepNumber === stepNumber ? { ...s, isCompleted } : s
        )
      };
    });

    try {
      await toggleAcademyStepProgress(currentCourse.id, stepNumber, isCompleted);
      void fetchActiveCourseDetails(currentCourse.id);
      void fetchCourses();
    } catch (e) {
      console.error('Failed to toggle academy step:', e);
      void fetchActiveCourseDetails(currentCourse.id);
    }
  };

  const toggleMilestone = (mid: string) => {
    const isOpen = collapsedSections[mid] === false;
    setCatalogCollapsedSections('academy', { ...collapsedSections, [mid]: isOpen });
    urlNavigationCoordinator.syncToUrl('replace');
  };

  const expandAllMilestones = () => {
    if (!currentCourse?.milestones) return;
    const next: Record<string, boolean> = { ...collapsedSections };
    currentCourse.milestones.forEach((m) => { next[m.id] = false; });
    setCatalogCollapsedSections('academy', next);
    urlNavigationCoordinator.syncToUrl('replace');
  };

  const collapseAllMilestones = () => {
    if (!currentCourse?.milestones) return;
    const next: Record<string, boolean> = { ...collapsedSections };
    currentCourse.milestones.forEach((m) => { next[m.id] = true; });
    setCatalogCollapsedSections('academy', next);
    urlNavigationCoordinator.syncToUrl('replace');
  };

  const filteredCourses = courses.filter((c) => c.category === selectedCategory);
  const steps = useMemo(() => currentCourse?.steps || [], [currentCourse]);

  const filterCounts = useMemo(() => {
    let uncompleted = 0;
    let transactions = 0;
    let testingMutation = 0;
    let lld = 0;
    let hld = 0;
    let triage = 0;
    let theory = 0;

    steps.forEach((s) => {
      if (!s.isCompleted) uncompleted++;
      if (s.targetArena === 'transactions') transactions++;
      if (s.targetArena === 'testing_mutation') testingMutation++;
      if (s.targetArena === 'machine_coding' || s.coreRequirements?.lldChallengeSlug) lld++;
      if (s.targetArena === 'system_design' || s.coreRequirements?.hldScenarioId) hld++;
      if (s.targetArena === 'incident_triage' || s.coreRequirements?.triageIncidentId) triage++;
      if (s.targetArena === 'theory' || s.targetArena === 'oral_interview' || s.coreRequirements?.theoryTitle) theory++;
    });

    return { total: steps.length, uncompleted, transactions, testingMutation, lld, hld, triage, theory };
  }, [steps]);

  const filteredSteps = useMemo(() => {
    return steps.filter((step) => {
      if (filterType === 'uncompleted' && step.isCompleted) return false;
      if (filterType === 'transactions' && step.targetArena !== 'transactions') return false;
      if (filterType === 'testing_mutation' && step.targetArena !== 'testing_mutation') return false;
      if (filterType === 'lld' && step.targetArena !== 'machine_coding' && !step.coreRequirements?.lldChallengeSlug) return false;
      if (filterType === 'hld' && step.targetArena !== 'system_design' && !step.coreRequirements?.hldScenarioId) return false;
      if (filterType === 'triage' && step.targetArena !== 'incident_triage' && !step.coreRequirements?.triageIncidentId) return false;
      if (filterType === 'theory' && step.targetArena !== 'theory' && step.targetArena !== 'oral_interview' && !step.coreRequirements?.theoryTitle) return false;

      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      const numMatch = `#${step.stepNumber}` === q || String(step.stepNumber) === q;
      const titleMatch = step.title.toLowerCase().includes(q);
      const conceptMatch = step.seniorBarConcept.toLowerCase().includes(q);
      const theoryMatch = step.coreRequirements?.theoryTitle?.toLowerCase().includes(q) || false;

      return numMatch || titleMatch || conceptMatch || theoryMatch;
    });
  }, [steps, filterType, searchQuery]);

  const anchorItems = useMemo(
    () => filteredSteps.map((s) => ({ id: String(s.stepNumber) })),
    [filteredSteps]
  );
  useCatalogScrollAnchor({ catalogKey: 'academy', items: anchorItems });

  const progress = currentCourse?.userProgress || {
    completedSteps: [],
    currentStep: 1,
    percentage: 0,
    rank: '🌱 Начало подготовки',
    pillars: { concurrency: 0, databases: 0, systemDesign: 0, forensics: 0 }
  };

  const careerCount = courses.filter((c) => c.category === 'career').length;
  const domainCount = courses.filter((c) => c.category === 'domain').length;

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-4 py-6 sm:py-8 space-y-8 animate-fade-in relative z-10 font-sans">
      <AcademyHeader
        coursesCount={courses.length}
        selectedCategory={selectedCategory}
        onSelectCategory={setSelectedCategory}
        careerCount={careerCount}
        domainCount={domainCount}
      />

      <AcademyCourseGrid
        courses={filteredCourses}
        activeCourseId={activeAcademyCourseId}
        onSelectCourse={handleCourseChange}
      />

      {currentCourse && (
        <>
          <NextBestActionCard
            courseId={currentCourse.id}
            courseTitle={currentCourse.title}
            onStepStarted={() => fetchActiveCourseDetails(currentCourse.id)}
          />

          <AcademyReadinessRadar
            rank={progress.rank}
            percentage={progress.percentage}
            pillars={progress.pillars}
          />

          <AcademyOmniToolbar
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            onExpandAll={expandAllMilestones}
            onCollapseAll={collapseAllMilestones}
            filterType={filterType}
            setFilterType={setFilterType}
            filterCounts={filterCounts}
          />

          <div className="space-y-6">
            {(
              (currentCourse.milestones && currentCourse.milestones.length > 0)
                ? currentCourse.milestones
                : [{ id: 'default_milestone', title: 'Программа курса', stepRange: `Шаги 1–${steps.length}` }]
            ).map((milestone, mIdx) => {
              const milestoneAllSteps =
                currentCourse.milestones && currentCourse.milestones.length > 0
                  ? steps.filter((s) => s.milestoneId === milestone.id)
                  : steps;
              const milestoneVisibleSteps =
                currentCourse.milestones && currentCourse.milestones.length > 0
                  ? filteredSteps.filter((s) => s.milestoneId === milestone.id)
                  : filteredSteps;

              if ((searchQuery.trim() || filterType !== 'all') && milestoneVisibleSteps.length === 0) {
                return null;
              }

              return (
                <AcademyMilestoneAccordion
                  key={milestone.id}
                  milestone={milestone}
                  mIdx={mIdx}
                  isOpen={collapsedSections[milestone.id] === false}
                  onToggle={() => toggleMilestone(milestone.id)}
                  milestoneAllSteps={milestoneAllSteps}
                  milestoneVisibleSteps={milestoneVisibleSteps}
                  activeStepNumber={activeAcademyStepNumber}
                  onOpenStepModal={openAcademyStepModal}
                  onToggleStep={handleToggleStep}
                />
              );
            })}

            {filteredSteps.length === 0 && (
              <div className="p-8 rounded-3xl bg-white border border-pastel-border text-center space-y-3 shadow-xs">
                <div className="w-12 h-12 rounded-2xl bg-pastel-rose/50 text-pastel-accentRose flex items-center justify-center mx-auto">
                  <Search className="w-6 h-6" />
                </div>
                <h3 className="font-bold text-base text-pastel-text">Шаги не найдены</h3>
                <p className="text-xs text-pastel-muted max-w-md mx-auto">
                  По запросу «{searchQuery}» с фильтром «{filterType}» ничего не найдено.
                </p>
                <button
                  onClick={() => {
                    setSearchQuery('');
                    setFilterType('all');
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-pastel-accentRose text-white hover:opacity-90 transition cursor-pointer"
                >
                  Сбросить фильтры
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {activeAcademyStepModal && currentCourse && (
        <AcademyStepModal
          step={activeAcademyStepModal}
          courseId={currentCourse.id}
          courseTitle={currentCourse.title}
          onClose={closeAcademyStepModal}
          onToggleCompleted={handleToggleStep}
        />
      )}
    </div>
  );
};
