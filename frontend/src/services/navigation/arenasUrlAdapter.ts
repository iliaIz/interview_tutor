/**
 * arenasUrlAdapter.ts
 * Spec 71 TabNavigationAdapters for 'system_design', 'incidents' (Bug Hunt), and 'triage'.
 */

import type {
  NavigationQuerySnapshot,
  SystemDesignNavParams,
  TriageNavParams
} from '../catalogNavigationCodec';
import type { AppState } from '../../store/useAppStore';
import {
  urlNavigationCoordinator,
  type TabNavigationAdapter,
  type UrlNavigationCoordinator
} from '../urlNavigationSync';

export interface ArenasAdapterStore {
  currentStudioTab?: string;
  activeSystemDesignScenario?: { id?: string; canonical_id?: string; legacy_aliases?: string[] } | null;
  activeTopicBugHunt?: { topicId: string; topicName: string } | null;
  activeTriageIncident?: { id?: string; slug?: string } | null;
  catalogStates?: Record<string, { filters?: Record<string, any>; selectedId?: string | null }>;
  swrCaches?: Record<string, { items?: any[] }>;
  setCatalogFilters?: (catalogKey: string, partialFilters: Record<string, any>) => void;
  setCatalogSelectedId?: (catalogKey: string, selectedId: string | null) => void;
  setSwrCache?: (cacheKey: string, items: any[], userId?: string) => void;
  openSystemDesignById?: (scenarioIdOrAlias: string) => Promise<void>;
  closeSystemDesignScenario?: () => void;
  openTopicBugHunt?: (topicId: string, topicName: string) => void;
  closeTopicBugHunt?: () => void;
  openTriageIncident?: (incident: any) => void;
  closeTriageIncident?: () => void;
}

const VALID_SD_LEVELS = new Set(['all', 'L3', 'L4', 'L5_L7']);
const VALID_TRIAGE_LEVELS = new Set(['all', 'L0', 'L1', 'L2']);

export const BUG_HUNT_TOPIC_NAMES: Record<string, string> = {
  core: 'Java Core & Collections',
  concurrency: 'Многопоточность & Virtual Threads',
  spring: 'Spring Boot & Transactions',
  jpa: 'JPA & Hibernate ORM',
  kafka: 'Kafka & Distributed Streams',
  jvm: 'JVM Memory & Performance'
};

export function resolveBugTopicName(bugTopic: string, swrItems?: any[]): string {
  if (Array.isArray(swrItems)) {
    const match = swrItems.find(
      (item) => item && (item.topicId === bugTopic || item.id === bugTopic || item.topic === bugTopic)
    );
    if (typeof match?.topicName === 'string' && match.topicName) return match.topicName;
    if (typeof match?.name === 'string' && match.name) return match.name;
  }
  return BUG_HUNT_TOPIC_NAMES[bugTopic] ?? bugTopic;
}

export const systemDesignUrlAdapter: TabNavigationAdapter<ArenasAdapterStore> = {
  encode(state) {
    const sdState = state?.catalogStates?.system_design;
    const filters = sdState?.filters ?? {};
    const rawLevel = filters.level;
    const level: SystemDesignNavParams['level'] = VALID_SD_LEVELS.has(rawLevel) ? rawLevel : undefined;
    const active = state?.activeSystemDesignScenario;
    const scenario = active?.canonical_id || active?.id || undefined;
    return {
      tab: 'system_design',
      system_design: {
        scenario,
        level,
        cat: typeof filters.cat === 'string' ? filters.cat : undefined,
        q: typeof filters.q === 'string' ? filters.q : undefined,
        sel: sdState?.selectedId || undefined
      }
    };
  },
  async apply(snapshot: NavigationQuerySnapshot, store: ArenasAdapterStore) {
    const sd = snapshot.system_design;
    if (snapshot.tab === 'system_design' || sd) {
      store?.setCatalogFilters?.('system_design', {
        level: sd?.level ?? 'all',
        cat: sd?.cat ?? 'all',
        q: sd?.q ?? ''
      });
      store?.setCatalogSelectedId?.('system_design', sd?.sel ?? null);
    }
    if (sd?.scenario) {
      const cur = store?.activeSystemDesignScenario;
      const curId = cur?.canonical_id || cur?.id;
      const isSame = curId === sd.scenario || cur?.id === sd.scenario || Boolean(cur?.legacy_aliases?.includes(sd.scenario));
      if (!isSame) await store?.openSystemDesignById?.(sd.scenario);
      return;
    }
    if (store?.activeSystemDesignScenario) store.closeSystemDesignScenario?.();
  }
};

export const incidentsUrlAdapter: TabNavigationAdapter<ArenasAdapterStore> = {
  encode(state) {
    const incState = state?.catalogStates?.incidents;
    const filters = incState?.filters ?? {};
    return {
      tab: 'incidents',
      incidents: {
        bugTopic: state?.activeTopicBugHunt?.topicId || undefined,
        cat: typeof filters.cat === 'string' ? filters.cat : undefined,
        q: typeof filters.q === 'string' ? filters.q : undefined
      }
    };
  },
  apply(snapshot: NavigationQuerySnapshot, store: ArenasAdapterStore) {
    const inc = snapshot.incidents;
    if (snapshot.tab === 'incidents' || inc) {
      store?.setCatalogFilters?.('incidents', {
        cat: inc?.cat ?? 'all',
        q: inc?.q ?? ''
      });
    }
    if (inc?.bugTopic) {
      if (store?.activeTopicBugHunt?.topicId !== inc.bugTopic) {
        const topicName = resolveBugTopicName(inc.bugTopic, store?.swrCaches?.incidents?.items);
        store?.openTopicBugHunt?.(inc.bugTopic, topicName);
      }
      return;
    }
    if (store?.activeTopicBugHunt) store.closeTopicBugHunt?.();
  }
};

export const triageUrlAdapter: TabNavigationAdapter<ArenasAdapterStore> = {
  encode(state) {
    const tState = state?.catalogStates?.triage;
    const filters = tState?.filters ?? {};
    const rawLevel = filters.level;
    const level: TriageNavParams['level'] = VALID_TRIAGE_LEVELS.has(rawLevel) ? rawLevel : undefined;
    const active = state?.activeTriageIncident;
    return {
      tab: 'triage',
      triage: {
        incident: active?.id || active?.slug || undefined,
        level,
        sev: typeof filters.sev === 'string' ? filters.sev : undefined,
        q: typeof filters.q === 'string' ? filters.q : undefined
      }
    };
  },
  async apply(snapshot: NavigationQuerySnapshot, store: ArenasAdapterStore) {
    const t = snapshot.triage;
    if (snapshot.tab === 'triage' || t) {
      store?.setCatalogFilters?.('triage', {
        level: t?.level ?? 'all',
        sev: t?.sev ?? 'all',
        q: t?.q ?? ''
      });
    }
    if (t?.incident) {
      const cur = store?.activeTriageIncident;
      if (cur && (cur.id === t.incident || cur.slug === t.incident)) return;
      const cached = store?.swrCaches?.triage?.items;
      let found = Array.isArray(cached)
        ? cached.find((item: any) => item?.id === t.incident || item?.slug === t.incident)
        : undefined;
      if (!found && typeof fetch === 'function') {
        try {
          const res = await fetch('/api/triage/challenges', { credentials: 'include' });
          if (res.ok) {
            const list = await res.json();
            if (Array.isArray(list)) {
              store?.setSwrCache?.('triage', list);
              found = list.find((item: any) => item?.id === t.incident || item?.slug === t.incident);
            }
          }
        } catch (err) {
          console.error('[arenasUrlAdapter] Failed to resolve triage incident:', err);
        }
      }
      if (found) store?.openTriageIncident?.(found);
      else if (store?.activeTriageIncident) store.closeTriageIncident?.();
      return;
    }
    if (store?.activeTriageIncident) store.closeTriageIncident?.();
  }
};

export function registerArenasUrlAdapters<TStore extends ArenasAdapterStore = AppState>(
  coordinator: UrlNavigationCoordinator<TStore> = urlNavigationCoordinator as unknown as UrlNavigationCoordinator<TStore>
): () => void {
  const unregSd = coordinator.registerTabNavigationAdapter('system_design', systemDesignUrlAdapter as unknown as TabNavigationAdapter<TStore>);
  const unregInc = coordinator.registerTabNavigationAdapter('incidents', incidentsUrlAdapter as unknown as TabNavigationAdapter<TStore>);
  const unregTriage = coordinator.registerTabNavigationAdapter('triage', triageUrlAdapter as unknown as TabNavigationAdapter<TStore>);
  return () => {
    unregSd();
    unregInc();
    unregTriage();
  };
}

registerArenasUrlAdapters();
