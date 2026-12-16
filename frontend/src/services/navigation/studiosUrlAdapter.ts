/**
 * studiosUrlAdapter.ts
 * Spec 71 TabNavigationAdapters for Companies Prep Studio, Academy/Roadmaps & HR Screening.
 */

import type {
  AcademyNavParams,
  CompaniesNavParams,
  HrScreeningNavParams,
  NavigationQuerySnapshot
} from '../catalogNavigationCodec';
import type { CompanySubTab } from '../../store/slices/companySlice';
import type { AppState } from '../../store/useAppStore';
import {
  urlNavigationCoordinator,
  type TabNavigationAdapter,
  type UrlNavigationCoordinator
} from '../urlNavigationSync';

export interface StudiosAdapterStore {
  currentStudioTab?: string;
  selectedCompanyProfileId?: string;
  activeCompanySubTab?: CompanySubTab;
  targetSqlChallengeId?: string;
  activeAcademyCourseId?: string;
  activeAcademyStepNumber?: number;
  catalogStates?: Record<string, { filters?: Record<string, any>; selectedId?: string | null }>;
  setSelectedCompanyProfileId?: (id: string) => void;
  setActiveCompanySubTab?: (subTab: CompanySubTab) => void;
  setTargetSqlChallengeId?: (id?: string) => void;
  setActiveAcademyCourseId?: (id: string) => void;
  setActiveAcademyStepNumber?: (stepNumber: number) => void;
  closeAcademyStepModal?: () => void;
  setCatalogFilters?: (catalogKey: string, partialFilters: Record<string, any>) => void;
  setCatalogSelectedId?: (catalogKey: string, selectedId: string | null) => void;
}

const VALID_COMPANY_SUB_TABS = new Set<CompanySubTab>([
  'pipeline',
  'theory',
  'challenges',
  'dossier',
  'runbook',
  'sql_arena',
  'take_home'
]);

const VALID_COMPANY_STATUS = new Set(['all', 'mastered', 'unmastered']);
const VALID_COMPANY_CFILTERS = new Set(['all', 'code_review', 'live_coding']);
const VALID_ACADEMY_TRACKS = new Set(['career', 'domain']);

export const companiesUrlAdapter: TabNavigationAdapter<StudiosAdapterStore> = {
  encode(state) {
    const companyId = state?.selectedCompanyProfileId || 'raiffeisen_dgtl';
    const sub = state?.activeCompanySubTab || 'pipeline';
    const sql = sub === 'sql_arena' ? (state?.targetSqlChallengeId || undefined) : undefined;
    const cState = state?.catalogStates?.[`companies:${companyId}`];
    const filters = cState?.filters ?? {};
    const rawStatus = filters.status;
    const status: CompaniesNavParams['status'] = VALID_COMPANY_STATUS.has(rawStatus) ? rawStatus : undefined;

    return {
      tab: 'companies',
      companies: {
        company: state?.selectedCompanyProfileId || undefined,
        sub,
        sql,
        cfilter: typeof filters.cfilter === 'string' ? filters.cfilter : undefined,
        mod: typeof filters.mod === 'string' ? filters.mod : undefined,
        status,
        q: typeof filters.q === 'string' ? filters.q : undefined,
        sel: cState?.selectedId || undefined
      }
    };
  },

  apply(snapshot: NavigationQuerySnapshot, store: StudiosAdapterStore) {
    const c = snapshot.companies;
    if (snapshot.tab !== 'companies' && !c) return;

    const targetCompany = c?.company || store?.selectedCompanyProfileId || 'raiffeisen_dgtl';
    if (c?.company) {
      store?.setSelectedCompanyProfileId?.(c.company);
    }

    const nextSub: CompanySubTab =
      c?.sub && VALID_COMPANY_SUB_TABS.has(c.sub as CompanySubTab)
        ? (c.sub as CompanySubTab)
        : 'pipeline';
    store?.setActiveCompanySubTab?.(nextSub);
    store?.setTargetSqlChallengeId?.(nextSub === 'sql_arena' ? c?.sql : undefined);

    const catalogKey = `companies:${targetCompany}`;
    store?.setCatalogFilters?.(catalogKey, {
      cfilter: c?.cfilter && VALID_COMPANY_CFILTERS.has(c.cfilter) ? c.cfilter : 'all',
      mod: c?.mod ?? 'all',
      status: c?.status ?? 'all',
      q: c?.q ?? ''
    });
    store?.setCatalogSelectedId?.(catalogKey, c?.sel ?? null);
  }
};

export const academyUrlAdapter: TabNavigationAdapter<StudiosAdapterStore> = {
  encode(state) {
    const tab = state?.currentStudioTab === 'roadmaps' ? 'roadmaps' : 'academy';
    const aState = state?.catalogStates?.academy;
    const filters = aState?.filters ?? {};
    const rawTrack = filters.track;
    const track: AcademyNavParams['track'] = VALID_ACADEMY_TRACKS.has(rawTrack) ? rawTrack : undefined;
    const rawStep = state?.activeAcademyStepNumber;
    const step = typeof rawStep === 'number' && Number.isInteger(rawStep) && rawStep > 0 ? rawStep : undefined;

    return {
      tab,
      academy: {
        course: state?.activeAcademyCourseId || undefined,
        step,
        track,
        filter: typeof filters.filter === 'string' ? filters.filter : undefined,
        q: typeof filters.q === 'string' ? filters.q : undefined
      }
    };
  },

  apply(snapshot: NavigationQuerySnapshot, store: StudiosAdapterStore) {
    const a = snapshot.academy;
    if (snapshot.tab !== 'academy' && snapshot.tab !== 'roadmaps' && !a) return;

    store?.closeAcademyStepModal?.();
    if (a?.course) {
      store?.setActiveAcademyCourseId?.(a.course);
    }
    const nextStep = typeof a?.step === 'number' && Number.isInteger(a.step) && a.step > 0 ? a.step : 1;
    store?.setActiveAcademyStepNumber?.(nextStep);
    store?.setCatalogFilters?.('academy', {
      track: a?.track === 'domain' ? 'domain' : 'career',
      filter: a?.filter ?? 'all',
      q: a?.q ?? ''
    });
  }
};

export const hrScreeningUrlAdapter: TabNavigationAdapter<StudiosAdapterStore> = {
  encode(state) {
    const f = state?.catalogStates?.hr_screening?.filters ?? {};
    const hr: HrScreeningNavParams = {
      hrTab: typeof f.hrTab === 'string' && f.hrTab ? f.hrTab : undefined,
      hrQ: typeof f.hrQ === 'string' && f.hrQ ? f.hrQ : undefined,
      hrMode: typeof f.hrMode === 'string' && f.hrMode ? f.hrMode : undefined
    };

    return {
      tab: 'hr_screening',
      hr_screening: hr
    };
  },

  apply(snapshot: NavigationQuerySnapshot, store: StudiosAdapterStore) {
    const hr = snapshot.hr_screening;
    if (snapshot.tab !== 'hr_screening' && !hr) return;

    store?.setCatalogFilters?.('hr_screening', {
      hrTab: hr?.hrTab === 'voice' ? 'voice' : 'study',
      hrQ: hr?.hrQ ?? '',
      hrMode: hr?.hrMode ?? ''
    });
  }
};

export function registerStudiosUrlAdapters<TStore extends StudiosAdapterStore = AppState>(
  coordinator: UrlNavigationCoordinator<TStore> = urlNavigationCoordinator as unknown as UrlNavigationCoordinator<TStore>
): () => void {
  const unregCompanies = coordinator.registerTabNavigationAdapter(
    'companies',
    companiesUrlAdapter as unknown as TabNavigationAdapter<TStore>
  );
  const unregAcademy = coordinator.registerTabNavigationAdapter(
    'academy',
    academyUrlAdapter as unknown as TabNavigationAdapter<TStore>
  );
  const unregRoadmaps = coordinator.registerTabNavigationAdapter(
    'roadmaps',
    academyUrlAdapter as unknown as TabNavigationAdapter<TStore>
  );
  const unregHr = coordinator.registerTabNavigationAdapter(
    'hr_screening',
    hrScreeningUrlAdapter as unknown as TabNavigationAdapter<TStore>
  );

  return () => {
    unregCompanies();
    unregAcademy();
    unregRoadmaps();
    unregHr();
  };
}

registerStudiosUrlAdapters();
