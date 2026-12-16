/**
 * studiosUrlAdapter.ts
 * Spec 71 TabNavigationAdapters for Companies Prep Studio, Academy/Roadmaps & HR Screening.
 */

import {
  resolveColdStartValue,
  type AcademyNavParams,
  type CompaniesNavParams,
  type HrScreeningNavParams,
  type NavigationQuerySnapshot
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
    const challengesState = state?.catalogStates?.[`companies:${companyId}:challenges`];
    const challengesFilters = challengesState?.filters ?? {};
    const theoryState = state?.catalogStates?.[`companies:${companyId}:theory`];
    const theoryFilters = theoryState?.filters ?? {};
    const rawStatus = theoryFilters.status;
    const status: CompaniesNavParams['status'] = VALID_COMPANY_STATUS.has(rawStatus) ? rawStatus : undefined;
    const sel = sub === 'theory'
      ? (theoryState?.selectedId || undefined)
      : sub === 'challenges'
        ? (challengesState?.selectedId || undefined)
        : (challengesState?.selectedId || theoryState?.selectedId || undefined);

    return {
      tab: 'companies',
      companies: {
        company: state?.selectedCompanyProfileId || undefined,
        sub,
        sql,
        cfilter: typeof challengesFilters.cfilter === 'string' ? challengesFilters.cfilter : undefined,
        mod: typeof theoryFilters.mod === 'string' ? theoryFilters.mod : undefined,
        status,
        q: typeof theoryFilters.q === 'string' ? theoryFilters.q : undefined,
        sel
      }
    };
  },

  apply(
    snapshot: NavigationQuerySnapshot,
    store: StudiosAdapterStore,
    context?: { source: 'initial' | 'popstate' }
  ) {
    const isInitial = context?.source === 'initial';
    const c = snapshot.companies;
    if (isInitial && !snapshot.tab && !c) return;
    if (snapshot.tab !== 'companies' && !c) return;

    const targetCompany = isInitial
      ? resolveColdStartValue(c?.company, store?.selectedCompanyProfileId, 'raiffeisen_dgtl')
      : (c?.company || store?.selectedCompanyProfileId || 'raiffeisen_dgtl');
    if (c?.company && store?.selectedCompanyProfileId !== c.company) {
      store?.setSelectedCompanyProfileId?.(c.company);
    }

    const urlSub = c?.sub && VALID_COMPANY_SUB_TABS.has(c.sub as CompanySubTab) ? (c.sub as CompanySubTab) : undefined;
    const sessionSub = store?.activeCompanySubTab && VALID_COMPANY_SUB_TABS.has(store.activeCompanySubTab)
      ? store.activeCompanySubTab
      : undefined;
    const nextSub: CompanySubTab = isInitial
      ? resolveColdStartValue(urlSub, sessionSub, 'pipeline')
      : (urlSub ?? 'pipeline');
    store?.setActiveCompanySubTab?.(nextSub);
    const nextSql = nextSub === 'sql_arena'
      ? (isInitial ? resolveColdStartValue(c?.sql, store?.targetSqlChallengeId, undefined) : c?.sql)
      : undefined;
    store?.setTargetSqlChallengeId?.(nextSql);

    const challengesKey = `companies:${targetCompany}:challenges`;
    const existingChallenges = store?.catalogStates?.[challengesKey];
    const cf = existingChallenges?.filters ?? {};
    const urlCfilter = c?.cfilter && VALID_COMPANY_CFILTERS.has(c.cfilter) ? c.cfilter : undefined;
    const sessionCfilter = VALID_COMPANY_CFILTERS.has(cf.cfilter) ? cf.cfilter : undefined;
    store?.setCatalogFilters?.(challengesKey, {
      cfilter: isInitial ? resolveColdStartValue(urlCfilter, sessionCfilter, 'all') : (urlCfilter ?? 'all')
    });
    if (nextSub === 'challenges') {
      store?.setCatalogSelectedId?.(
        challengesKey,
        isInitial ? resolveColdStartValue(c?.sel, existingChallenges?.selectedId ?? undefined, null) : (c?.sel ?? null)
      );
    } else if (c?.sel && nextSub !== 'theory') {
      store?.setCatalogSelectedId?.(challengesKey, c.sel);
    }

    const theoryKey = `companies:${targetCompany}:theory`;
    const existingTheory = store?.catalogStates?.[theoryKey];
    const tf = existingTheory?.filters ?? {};
    const urlStatus = c?.status && VALID_COMPANY_STATUS.has(c.status) ? c.status : undefined;
    const sessionStatus = VALID_COMPANY_STATUS.has(tf.status) ? tf.status : undefined;
    store?.setCatalogFilters?.(theoryKey, {
      mod: isInitial ? resolveColdStartValue(c?.mod, tf.mod, 'all') : (c?.mod ?? 'all'),
      status: isInitial ? resolveColdStartValue(urlStatus, sessionStatus, 'all') : (urlStatus ?? 'all'),
      q: isInitial ? resolveColdStartValue(c?.q, tf.q, '') : (c?.q ?? '')
    });
    if (nextSub === 'theory') {
      store?.setCatalogSelectedId?.(
        theoryKey,
        isInitial ? resolveColdStartValue(c?.sel, existingTheory?.selectedId ?? undefined, null) : (c?.sel ?? null)
      );
    }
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

  apply(
    snapshot: NavigationQuerySnapshot,
    store: StudiosAdapterStore,
    context?: { source: 'initial' | 'popstate' }
  ) {
    const isInitial = context?.source === 'initial';
    const a = snapshot.academy;
    if (isInitial && !snapshot.tab && !a) return;
    if (snapshot.tab !== 'academy' && snapshot.tab !== 'roadmaps' && !a && (isInitial || Boolean(snapshot.tab))) return;

    store?.closeAcademyStepModal?.();
    const ef = store?.catalogStates?.academy?.filters ?? {};
    const nextCourse = isInitial
      ? resolveColdStartValue(a?.course, store?.activeAcademyCourseId, undefined)
      : a?.course;
    if (nextCourse) {
      store?.setActiveAcademyCourseId?.(nextCourse);
    }
    const urlStep = typeof a?.step === 'number' && Number.isInteger(a.step) && a.step > 0 ? a.step : undefined;
    const sessionStep = typeof store?.activeAcademyStepNumber === 'number' && Number.isInteger(store.activeAcademyStepNumber) && store.activeAcademyStepNumber > 0
      ? store.activeAcademyStepNumber
      : undefined;
    const nextStep = isInitial ? resolveColdStartValue(urlStep, sessionStep, 1) : (urlStep ?? 1);
    store?.setActiveAcademyStepNumber?.(nextStep);

    const urlTrack = a?.track === 'domain' || a?.track === 'career' ? a.track : undefined;
    const sessionTrack = ef.track === 'domain' || ef.track === 'career' ? ef.track : undefined;
    store?.setCatalogFilters?.('academy', {
      track: isInitial ? resolveColdStartValue(urlTrack, sessionTrack, 'career') : (urlTrack ?? 'career'),
      filter: isInitial ? resolveColdStartValue(a?.filter, ef.filter, 'all') : (a?.filter ?? 'all'),
      q: isInitial ? resolveColdStartValue(a?.q, ef.q, '') : (a?.q ?? '')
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

  apply(
    snapshot: NavigationQuerySnapshot,
    store: StudiosAdapterStore,
    context?: { source: 'initial' | 'popstate' }
  ) {
    const isInitial = context?.source === 'initial';
    const hr = snapshot.hr_screening;
    if (isInitial && !snapshot.tab && !hr) return;
    if (snapshot.tab !== 'hr_screening' && !hr) return;

    const ef = store?.catalogStates?.hr_screening?.filters ?? {};
    const urlHrTab = hr?.hrTab === 'voice' || hr?.hrTab === 'study' ? hr.hrTab : undefined;
    const sessionHrTab = ef.hrTab === 'voice' || ef.hrTab === 'study' ? ef.hrTab : undefined;

    store?.setCatalogFilters?.('hr_screening', {
      hrTab: isInitial ? resolveColdStartValue(urlHrTab, sessionHrTab, 'study') : (urlHrTab ?? 'study'),
      hrQ: isInitial ? resolveColdStartValue(hr?.hrQ, ef.hrQ, '') : (hr?.hrQ ?? ''),
      hrMode: isInitial ? resolveColdStartValue(hr?.hrMode, ef.hrMode, '') : (hr?.hrMode ?? '')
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
