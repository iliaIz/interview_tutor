/**
 * catalogNavigationCodec.ts
 * Pure URLSearchParams codec for Spec 71 Unified Catalog & Arena navigation.
 * Preserves foreign/unregistered query keys and omits default values.
 */

import type { StudioTab } from '../store/slices/uiSlice';

export interface PracticeNavParams {
  task?: string; tx?: string; cat?: string; arch?: string;
  status?: 'all' | 'completed' | 'in_progress' | 'not_started'; q?: string; sel?: string;
}

export interface TheoryNavParams {
  view?: 'topics' | 'questions' | 'study' | 'quiz'; topic?: string; domain?: string;
  mode?: 'domains' | 'grid'; status?: 'all' | 'completed' | 'uncompleted'; q?: string;
}

export interface SystemDesignNavParams {
  scenario?: string; level?: 'all' | 'L3' | 'L4' | 'L5_L7'; cat?: string; q?: string; sel?: string;
}

export interface IncidentsNavParams { bugTopic?: string; cat?: string; q?: string; }

export interface TriageNavParams {
  incident?: string; level?: 'all' | 'L0' | 'L1' | 'L2'; sev?: string; q?: string;
}

export interface CompaniesNavParams {
  company?: string; sub?: string; sql?: string; cfilter?: string; mod?: string;
  status?: 'all' | 'mastered' | 'unmastered'; q?: string; sel?: string;
}

export interface AcademyNavParams {
  course?: string; step?: number; track?: 'all' | 'career' | 'domain'; filter?: string; q?: string;
}

export interface HrScreeningNavParams { hrTab?: string; hrQ?: string; hrMode?: string; }

export interface NavigationQuerySnapshot {
  tab?: StudioTab;
  practice?: PracticeNavParams;
  theory?: TheoryNavParams;
  system_design?: SystemDesignNavParams;
  incidents?: IncidentsNavParams;
  triage?: TriageNavParams;
  companies?: CompaniesNavParams;
  academy?: AcademyNavParams;
  hr_screening?: HrScreeningNavParams;
}

export const VALID_STUDIO_TABS = new Set<StudioTab>([
  'academy', 'roadmaps', 'theory', 'incidents', 'practice',
  'system_design', 'triage', 'hr_screening', 'live_debug', 'companies'
]);

export const MANAGED_QUERY_KEYS = [
  'tab', 'task', 'tx', 'cat', 'arch', 'status', 'q', 'sel',
  'view', 'topic', 'domain', 'mode',
  'scenario', 'level', 'bugTopic', 'incident', 'sev',
  'company', 'sub', 'sql', 'cfilter', 'mod',
  'course', 'step', 'track', 'filter', 'hrTab', 'hrQ', 'hrMode'
] as const;

type SliceKey = Exclude<keyof NavigationQuerySnapshot, 'tab'>;
interface FieldRule {
  key: string;
  omit?: readonly string[];
  allowed?: readonly string[];
  posInt?: boolean;
}

const SLICE_RULES: Record<SliceKey, readonly FieldRule[]> = {
  practice: [
    { key: 'task' }, { key: 'tx' }, { key: 'cat', omit: ['all'] }, { key: 'arch', omit: ['all'] },
    { key: 'status', omit: ['all'], allowed: ['all', 'completed', 'in_progress', 'not_started'] },
    { key: 'q' }, { key: 'sel' }
  ],
  theory: [
    { key: 'view', omit: ['topics'], allowed: ['topics', 'questions', 'study', 'quiz'] },
    { key: 'topic' }, { key: 'domain', omit: ['all'] },
    { key: 'mode', omit: ['domains'], allowed: ['domains', 'grid'] },
    { key: 'status', omit: ['all'], allowed: ['all', 'completed', 'uncompleted'] }, { key: 'q' }
  ],
  system_design: [
    { key: 'scenario' }, { key: 'level', omit: ['all'], allowed: ['all', 'L3', 'L4', 'L5_L7'] },
    { key: 'cat', omit: ['all'] }, { key: 'q' }, { key: 'sel' }
  ],
  incidents: [{ key: 'bugTopic' }, { key: 'cat', omit: ['all'] }, { key: 'q' }],
  triage: [
    { key: 'incident' }, { key: 'level', omit: ['all'], allowed: ['all', 'L0', 'L1', 'L2'] },
    { key: 'sev', omit: ['all'] }, { key: 'q' }
  ],
  companies: [
    { key: 'company' }, { key: 'sub', omit: ['pipeline'] }, { key: 'sql' },
    { key: 'cfilter', omit: ['all'] }, { key: 'mod', omit: ['all'] },
    { key: 'status', omit: ['all'], allowed: ['all', 'mastered', 'unmastered'] },
    { key: 'q' }, { key: 'sel' }
  ],
  academy: [
    { key: 'course' }, { key: 'step', posInt: true },
    { key: 'track', omit: ['all'], allowed: ['all', 'career', 'domain'] },
    { key: 'filter', omit: ['all'] }, { key: 'q' }
  ],
  hr_screening: [{ key: 'hrTab' }, { key: 'hrQ' }, { key: 'hrMode' }]
};

const UNIQUE_SLICE_TRIGGERS: Record<SliceKey, readonly string[]> = {
  practice: ['task', 'tx', 'arch'],
  theory: ['view', 'topic', 'domain', 'mode'],
  system_design: ['scenario', 'level'],
  incidents: ['bugTopic'],
  triage: ['incident', 'sev', 'level'],
  companies: ['company', 'sub', 'sql', 'cfilter', 'mod'],
  academy: ['course', 'step', 'track', 'filter'],
  hr_screening: ['hrTab', 'hrQ', 'hrMode']
};

function tabToSliceKey(tab: StudioTab | undefined): SliceKey | undefined {
  if (!tab || tab === 'live_debug') return undefined;
  return tab === 'roadmaps' ? 'academy' : tab;
}

function getTrimmed(params: URLSearchParams, key: string): string | undefined {
  const raw = params.get(key);
  const trimmed = raw !== null ? raw.trim() : '';
  return trimmed.length > 0 ? trimmed : undefined;
}

export function encodeNavigationQuery(snapshot: NavigationQuerySnapshot, existingSearch = ''): string {
  const params = new URLSearchParams(existingSearch);
  for (const key of MANAGED_QUERY_KEYS) params.delete(key);

  if (snapshot.tab && VALID_STUDIO_TABS.has(snapshot.tab)) {
    params.set('tab', snapshot.tab);
  }

  const targetSlice = tabToSliceKey(snapshot.tab);
  const slicesToEncode: SliceKey[] = targetSlice
    ? [targetSlice]
    : (snapshot.tab ? [] : (Object.keys(SLICE_RULES) as SliceKey[]).filter((k) => Boolean(snapshot[k])));

  for (const sliceKey of slicesToEncode) {
    const sliceObj = snapshot[sliceKey] as Record<string, unknown> | undefined;
    if (!sliceObj) continue;
    for (const rule of SLICE_RULES[sliceKey]) {
      const val = sliceObj[rule.key];
      if (val === undefined || val === null) continue;
      if (rule.posInt) {
        if (typeof val === 'number' && Number.isInteger(val) && val > 0) params.set(rule.key, String(val));
        continue;
      }
      const str = String(val).trim();
      if (str && !rule.omit?.includes(str)) params.set(rule.key, str);
    }
  }

  return params.toString();
}

export function decodeNavigationQuery(search: string): NavigationQuerySnapshot {
  const params = new URLSearchParams(search || '');
  const rawTab = getTrimmed(params, 'tab');
  const tab = rawTab && VALID_STUDIO_TABS.has(rawTab as StudioTab) ? (rawTab as StudioTab) : undefined;
  const out: NavigationQuerySnapshot = {};
  if (tab) out.tab = tab;

  const targetSlice = tabToSliceKey(tab);
  const candidateSlices: SliceKey[] = targetSlice
    ? [targetSlice]
    : (tab ? [] : (Object.keys(SLICE_RULES) as SliceKey[]).filter((s) => UNIQUE_SLICE_TRIGGERS[s].some((k) => params.has(k))));

  for (const sliceKey of candidateSlices) {
    const decoded: Record<string, unknown> = {};
    for (const rule of SLICE_RULES[sliceKey]) {
      const raw = getTrimmed(params, rule.key);
      if (!raw) continue;
      if (rule.posInt) {
        if (/^\d+$/.test(raw)) {
          const n = Number.parseInt(raw, 10);
          if (Number.isSafeInteger(n) && n > 0) decoded[rule.key] = n;
        }
      } else if (!rule.allowed || rule.allowed.includes(raw)) {
        decoded[rule.key] = raw;
      }
    }
    if (Object.keys(decoded).length > 0) {
      (out as Record<string, unknown>)[sliceKey] = decoded;
    }
  }

  return out;
}

/**
 * Enforces Spec 71 cold-start precedence: URL query params > sessionStorage per-user snapshot > default.
 */
export function resolveColdStartValue<T>(urlVal: T | undefined, sessionVal: T | undefined, defaultVal: T): T {
  if (urlVal !== undefined) return urlVal;
  if (sessionVal !== undefined) return sessionVal;
  return defaultVal;
}
