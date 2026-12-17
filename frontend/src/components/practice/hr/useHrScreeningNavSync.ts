/**
 * useHrScreeningNavSync.ts
 * Spec 71 URL & sessionStorage view-state synchronization hook for HrScreeningArena.
 */

import { useEffect, useRef } from 'react';
import type { HrSessionMode } from '@interview-prep/shared';
import { useAppStore } from '../../../store/useAppStore';
import { useHrSimulatorStore } from '../../../store/useHrSimulatorStore';
import '../../../services/navigation/studiosUrlAdapter';
import { urlNavigationCoordinator } from '../../../services/urlNavigationSync';

const VALID_HR_MODES = new Set<HrSessionMode>([
  'full_screening_simulation',
  'rapid_fire_micro_drill',
  'tutor_rehearsal',
  'guided_zero_start'
]);

export function resolveHrSessionMode(raw: unknown): HrSessionMode | null {
  return typeof raw === 'string' && VALID_HR_MODES.has(raw as HrSessionMode) ? (raw as HrSessionMode) : null;
}

export function useHrScreeningNavSync(
  mode: HrSessionMode,
  setMode: (nextMode: HrSessionMode) => void
): void {
  const hrFilters = useAppStore((s) => s.catalogStates.hr_screening?.filters);
  const setCatalogFilters = useAppStore((s) => s.setCatalogFilters);

  const activeTab = useHrSimulatorStore((s) => s.activeTab);
  const setActiveTab = useHrSimulatorStore((s) => s.setActiveTab);
  const selectedQuestionId = useHrSimulatorStore((s) => s.selectedQuestionId);
  const questionsList = useHrSimulatorStore((s) => s.questionsList);
  const selectQuestion = useHrSimulatorStore((s) => s.selectQuestion);

  const hrTab = hrFilters?.hrTab === 'voice' ? 'voice' : hrFilters?.hrTab === 'study' ? 'study' : '';
  const hrQ = typeof hrFilters?.hrQ === 'string' ? hrFilters.hrQ : '';
  const hrMode = resolveHrSessionMode(hrFilters?.hrMode) ?? '';
  const filtersSig = `${hrTab}|${hrQ}|${hrMode}`;

  const prevFiltersSigRef = useRef<string | null>(null);
  const pendingHrQRef = useRef<string | null>(null);
  const prevTabRef = useRef<'study' | 'voice' | null>(null);
  const hydratingUiRef = useRef<boolean>(false);

  // 1. Hydrate store/local state from catalogStates.hr_screening (on mount & popstate)
  useEffect(() => {
    if (prevFiltersSigRef.current !== filtersSig) {
      prevFiltersSigRef.current = filtersSig;
      if (hrTab && hrTab !== activeTab) {
        hydratingUiRef.current = true;
        prevTabRef.current = hrTab;
        setActiveTab(hrTab);
      }
      if (hrMode && hrMode !== mode) {
        hydratingUiRef.current = true;
        setMode(hrMode);
      }
      if (hrQ) {
        pendingHrQRef.current = hrQ;
      }
    }

    if (pendingHrQRef.current && questionsList.length > 0) {
      const targetId = pendingHrQRef.current;
      if (selectedQuestionId === targetId || !questionsList.some((q) => q.id === targetId)) {
        pendingHrQRef.current = null;
      } else {
        hydratingUiRef.current = true;
        selectQuestion(targetId);
      }
    }
  }, [filtersSig, hrTab, hrQ, hrMode, questionsList, activeTab, mode, selectedQuestionId, setActiveTab, setMode, selectQuestion]);

  // 2. Sync interactive UI changes back to catalogStates.hr_screening + URL
  useEffect(() => {
    if (urlNavigationCoordinator.isHydratingFromHistory) return;
    if (pendingHrQRef.current) return;
    if (hydratingUiRef.current) {
      hydratingUiRef.current = false;
      return;
    }

    const nextQ = selectedQuestionId ?? '';
    const nextSig = `${activeTab}|${nextQ}|${mode}`;
    if (nextSig === filtersSig) {
      prevTabRef.current = activeTab;
      return;
    }

    const navMode = prevTabRef.current !== null && prevTabRef.current !== activeTab ? 'push' : 'replace';
    prevTabRef.current = activeTab;
    prevFiltersSigRef.current = nextSig;

    setCatalogFilters('hr_screening', {
      hrTab: activeTab,
      hrQ: nextQ,
      hrMode: mode
    });
    urlNavigationCoordinator.syncToUrl(navMode);
  }, [activeTab, selectedQuestionId, mode, filtersSig, setCatalogFilters]);
}
