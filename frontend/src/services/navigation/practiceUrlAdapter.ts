/**
 * practiceUrlAdapter.ts
 * Spec 71 TabNavigationAdapter for the Practice Arena & Transaction Lab.
 */

import {
  resolveColdStartValue,
  type NavigationQuerySnapshot,
  type PracticeNavParams
} from '../catalogNavigationCodec';
import type { AppState } from '../../store/useAppStore';
import {
  urlNavigationCoordinator,
  type TabNavigationAdapter,
  type UrlNavigationCoordinator
} from '../urlNavigationSync';

export interface PracticeAdapterStore {
  currentStudioTab?: string;
  activePracticeChallenge?: { id?: string; slug?: string } | null;
  activeTransactionLabScenarioId?: string | null;
  catalogStates?: Record<string, { filters?: Record<string, any>; selectedId?: string | null }>;
  setCatalogFilters?: (catalogKey: string, partialFilters: Record<string, any>) => void;
  setCatalogSelectedId?: (catalogKey: string, selectedId: string | null) => void;
  openPracticeChallengeById?: (idOrSlug: string) => Promise<boolean>;
  closePracticeChallenge?: () => void;
  openTransactionLab?: (scenarioId?: string) => void;
  closeTransactionLab?: () => void;
}

const VALID_STATUS_VALUES = new Set(['all', 'completed', 'in_progress', 'not_started']);

export const practiceUrlAdapter: TabNavigationAdapter<PracticeAdapterStore> = {
  encode(state) {
    const pState = state?.catalogStates?.practice;
    const filters = pState?.filters ?? {};
    const rawStatus = filters.status;
    const status: PracticeNavParams['status'] = VALID_STATUS_VALUES.has(rawStatus) ? rawStatus : undefined;
    const tx = state?.activeTransactionLabScenarioId || undefined;
    const task = tx ? undefined : (state?.activePracticeChallenge?.id || undefined);

    return {
      tab: 'practice',
      practice: {
        task,
        tx,
        cat: typeof filters.cat === 'string' ? filters.cat : undefined,
        arch: typeof filters.arch === 'string' ? filters.arch : undefined,
        status,
        q: typeof filters.q === 'string' ? filters.q : undefined,
        sel: pState?.selectedId || undefined
      }
    };
  },

  async apply(
    snapshot: NavigationQuerySnapshot,
    store: PracticeAdapterStore,
    context?: { source: 'initial' | 'popstate' }
  ) {
    const isInitial = context?.source === 'initial';
    const p = snapshot.practice;
    const isBareEmpty = !snapshot.tab && !p;

    if (isInitial && isBareEmpty) {
      const existing = store?.catalogStates?.practice;
      const ef = existing?.filters ?? {};
      store?.setCatalogFilters?.('practice', {
        cat: resolveColdStartValue(undefined, ef.cat, 'all'),
        arch: resolveColdStartValue(undefined, ef.arch, 'all'),
        status: resolveColdStartValue(undefined, ef.status, 'all'),
        q: resolveColdStartValue(undefined, ef.q, '')
      });
      if (existing?.selectedId !== undefined) {
        store?.setCatalogSelectedId?.('practice', existing.selectedId);
      }
      return;
    }

    if (snapshot.tab === 'practice' || p) {
      const existing = store?.catalogStates?.practice;
      const ef = existing?.filters ?? {};
      store?.setCatalogFilters?.('practice', {
        cat: isInitial ? resolveColdStartValue(p?.cat, ef.cat, 'all') : (p?.cat ?? 'all'),
        arch: isInitial ? resolveColdStartValue(p?.arch, ef.arch, 'all') : (p?.arch ?? 'all'),
        status: isInitial ? resolveColdStartValue(p?.status, ef.status, 'all') : (p?.status ?? 'all'),
        q: isInitial ? resolveColdStartValue(p?.q, ef.q, '') : (p?.q ?? '')
      });
      store?.setCatalogSelectedId?.(
        'practice',
        isInitial ? resolveColdStartValue(p?.sel, existing?.selectedId ?? undefined, null) : (p?.sel ?? null)
      );
    }

    if (p?.tx) {
      if (store?.activePracticeChallenge) {
        store.closePracticeChallenge?.();
      }
      if (store?.activeTransactionLabScenarioId !== p.tx) {
        store?.openTransactionLab?.(p.tx);
      }
      return;
    }

    if (p?.task) {
      if (store?.activeTransactionLabScenarioId !== null && store?.activeTransactionLabScenarioId !== undefined) {
        store.closeTransactionLab?.();
      }
      const cur = store?.activePracticeChallenge;
      if (cur && (cur.id === p.task || cur.slug === p.task)) {
        return;
      }
      await store?.openPracticeChallengeById?.(p.task);
      return;
    }

    if (store?.activePracticeChallenge) {
      store.closePracticeChallenge?.();
    }
    if (store?.activeTransactionLabScenarioId !== null && store?.activeTransactionLabScenarioId !== undefined) {
      store.closeTransactionLab?.();
    }
  }
};

export function registerPracticeUrlAdapter<TStore extends PracticeAdapterStore = AppState>(
  coordinator: UrlNavigationCoordinator<TStore> = urlNavigationCoordinator as unknown as UrlNavigationCoordinator<TStore>
): () => void {
  return coordinator.registerTabNavigationAdapter(
    'practice',
    practiceUrlAdapter as unknown as TabNavigationAdapter<TStore>
  );
}

registerPracticeUrlAdapter();
