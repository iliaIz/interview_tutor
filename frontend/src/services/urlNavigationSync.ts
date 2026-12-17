/**
 * urlNavigationSync.ts
 * Spec 71 Headless URL & Browser History Coordinator.
 * Pluggable TabNavigationAdapters (T2a-T5), push/replace semantics, debounced search,
 * foreign param preservation, and loop-free popstate hydration.
 */

import type { StudioTab } from '../store/slices/uiSlice';
import {
  decodeNavigationQuery,
  encodeNavigationQuery,
  VALID_STUDIO_TABS,
  type NavigationQuerySnapshot
} from './catalogNavigationCodec';

export interface HistoryLocationLike {
  pathname: string;
  search: string;
  hash?: string;
}

export interface HistoryPort {
  pushState: (state: unknown, title: string, url: string) => void;
  replaceState: (state: unknown, title: string, url: string) => void;
  getLocation: () => HistoryLocationLike;
  addPopstateListener: (listener: () => void) => () => void;
}

export interface TabNavigationAdapter<TStore = any> {
  encode: (state: TStore) => Partial<NavigationQuerySnapshot>;
  apply: (
    snapshot: NavigationQuerySnapshot,
    store: TStore,
    context?: { source: 'initial' | 'popstate' }
  ) => void | Promise<void>;
}

export interface UrlNavigationCoordinatorOptions<TStore = any> {
  history?: HistoryPort;
  getStore?: () => TStore;
  debounceMs?: number;
}

function createBrowserHistoryPort(): HistoryPort {
  if (typeof window === 'undefined' || typeof window.history === 'undefined') {
    return {
      pushState: () => undefined,
      replaceState: () => undefined,
      getLocation: () => ({ pathname: '/', search: '', hash: '' }),
      addPopstateListener: () => () => undefined
    };
  }
  return {
    pushState: (state, title, url) => window.history.pushState(state, title, url),
    replaceState: (state, title, url) => window.history.replaceState(state, title, url),
    getLocation: () => ({
      pathname: window.location.pathname,
      search: window.location.search,
      hash: window.location.hash
    }),
    addPopstateListener: (listener) => {
      window.addEventListener('popstate', listener);
      return () => window.removeEventListener('popstate', listener);
    }
  };
}

function isPromiseLike(val: unknown): val is Promise<unknown> {
  return Boolean(val && typeof (val as Promise<unknown>).then === 'function');
}

/**
 * For a tab without a registered adapter, preserve its own slice params from the
 * current URL while still dropping stale managed keys from other tabs and keeping
 * foreign query params untouched.
 */
function buildUnregisteredSnapshot(
  tab: StudioTab | undefined,
  search: string
): NavigationQuerySnapshot {
  if (!tab) return {};
  const snapshot: NavigationQuerySnapshot = { tab };
  const decoded = decodeNavigationQuery(search);
  const sliceKey = tab === 'roadmaps' ? 'academy' : tab;
  if (sliceKey === 'live_debug') return snapshot;
  if (decoded.tab !== undefined && decoded.tab !== tab) return snapshot;
  const slice = (decoded as Record<string, unknown>)[sliceKey];
  if (slice) (snapshot as Record<string, unknown>)[sliceKey] = slice;
  return snapshot;
}

const SLICE_TO_TAB_ORDER: ReadonlyArray<{
  key: Exclude<keyof NavigationQuerySnapshot, 'tab'>;
  tab: StudioTab;
}> = [
  { key: 'practice', tab: 'practice' },
  { key: 'theory', tab: 'theory' },
  { key: 'system_design', tab: 'system_design' },
  { key: 'incidents', tab: 'incidents' },
  { key: 'triage', tab: 'triage' },
  { key: 'companies', tab: 'companies' },
  { key: 'academy', tab: 'academy' },
  { key: 'hr_screening', tab: 'hr_screening' }
];

export class UrlNavigationCoordinator<TStore = any> {
  private history: HistoryPort;
  private getStore: () => TStore;
  private readonly defaultDebounceMs: number;
  private readonly adapters = new Map<StudioTab, TabNavigationAdapter<TStore>>();

  private hydrationDepth = 0;
  private unsubscribePopstate: (() => void) | null = null;
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingSnapshot: unknown = undefined;

  constructor(options: UrlNavigationCoordinatorOptions<TStore> = {}) {
    this.history = options.history ?? createBrowserHistoryPort();
    this.getStore = options.getStore ?? (() => undefined as unknown as TStore);
    this.defaultDebounceMs = options.debounceMs ?? 250;
  }

  setStoreGetter(getter: () => TStore): void {
    this.getStore = getter;
  }

  setHistoryPort(port: HistoryPort): void {
    this.history = port;
  }

  get isHydratingFromHistory(): boolean {
    return this.hydrationDepth > 0;
  }

  registerTabNavigationAdapter(tab: StudioTab, adapter: TabNavigationAdapter<TStore>): () => void {
    this.adapters.set(tab, adapter);
    return () => {
      if (this.adapters.get(tab) === adapter) this.adapters.delete(tab);
    };
  }

  mount(): () => void {
    if (!this.unsubscribePopstate) {
      this.unsubscribePopstate = this.history.addPopstateListener(() => {
        void this.handlePopstate();
      });
    }
    return () => this.unmount();
  }

  unmount(): void {
    this.cancelPendingSync();
    if (this.unsubscribePopstate) {
      this.unsubscribePopstate();
      this.unsubscribePopstate = null;
    }
  }

  cancelPendingSync(): void {
    if (this.pendingTimer !== null) {
      globalThis.clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    this.pendingSnapshot = undefined;
  }

  flushPendingSync(): void {
    if (this.pendingTimer === null) return;
    const snap = this.pendingSnapshot;
    this.cancelPendingSync();
    this.syncToUrl('replace', snap);
  }

  scheduleReplaceSync(stateSnapshot?: unknown, delayMs = this.defaultDebounceMs): void {
    if (this.isHydratingFromHistory) return;
    this.cancelPendingSync();
    this.pendingSnapshot = stateSnapshot;
    this.pendingTimer = globalThis.setTimeout(() => {
      const snap = this.pendingSnapshot;
      this.pendingTimer = null;
      this.pendingSnapshot = undefined;
      this.syncToUrl('replace', snap);
    }, delayMs);
  }

  syncToUrl(mode: 'replace' | 'push', stateSnapshot?: unknown): void {
    if (this.isHydratingFromHistory) return;
    this.cancelPendingSync();

    const state = (stateSnapshot ?? this.getStore()) as any;
    const loc = this.history.getLocation();
    const rawTab = state?.currentStudioTab ?? state?.tab;
    const tab: StudioTab | undefined = rawTab && VALID_STUDIO_TABS.has(rawTab) ? rawTab : undefined;
    const adapter = tab ? this.adapters.get(tab) : undefined;

    let nextSearch: string;
    if (adapter) {
      const partial = adapter.encode(state as TStore);
      nextSearch = encodeNavigationQuery({ ...partial, tab: partial.tab ?? tab }, loc.search);
    } else {
      nextSearch = encodeNavigationQuery(buildUnregisteredSnapshot(tab, loc.search), loc.search);
    }

    if (nextSearch === new URLSearchParams(loc.search || '').toString()) return;

    const nextUrl = nextSearch
      ? `${loc.pathname}?${nextSearch}${loc.hash ?? ''}`
      : `${loc.pathname}${loc.hash ?? ''}`;
    if (mode === 'push') this.history.pushState(null, '', nextUrl);
    else this.history.replaceState(null, '', nextUrl);
  }

  hydrateInitialUrl(): void | Promise<void> {
    this.cancelPendingSync();
    return this.applyFromCurrentLocation('initial');
  }

  private handlePopstate(): void | Promise<void> {
    this.cancelPendingSync();
    return this.applyFromCurrentLocation('popstate');
  }

  private applyFromCurrentLocation(source: 'initial' | 'popstate'): void | Promise<void> {
    const snapshot = decodeNavigationQuery(this.history.getLocation().search);
    const store = this.getStore() as any;

    return this.runWithHydrationGuard(() => {
      if (snapshot.tab) {
        store?.setStudioTab?.(snapshot.tab);
        return this.adapters.get(snapshot.tab)?.apply(snapshot, store, { source });
      }
      const inferred = SLICE_TO_TAB_ORDER.find(({ key }) => Boolean(snapshot[key]));
      if (inferred) {
        store?.setStudioTab?.(inferred.tab);
        return this.adapters.get(inferred.tab)?.apply(snapshot, store, { source });
      }
      if (source === 'popstate') {
        if (store?.activePracticeChallenge) store.closePracticeChallenge?.();
        if (store?.activeTransactionLabScenarioId !== null && store?.activeTransactionLabScenarioId !== undefined) {
          store.closeTransactionLab?.();
        }
        if (store?.activeSystemDesignScenario) store.closeSystemDesignScenario?.();
        if (store?.activeTriageIncident) store.closeTriageIncident?.();
        if (store?.activeTopicBugHunt) store.closeTopicBugHunt?.();
        store?.setStudioTab?.('academy');
        return this.adapters.get('academy')?.apply(snapshot, store, { source });
      }
      const activeTab: StudioTab | undefined = store?.currentStudioTab;
      return activeTab ? this.adapters.get(activeTab)?.apply(snapshot, store, { source }) : undefined;
    });
  }

  private runWithHydrationGuard(fn: () => void | Promise<void>): void | Promise<void> {
    this.hydrationDepth += 1;
    try {
      const result = fn();
      if (isPromiseLike(result)) {
        return result.finally(() => {
          this.hydrationDepth = Math.max(0, this.hydrationDepth - 1);
        });
      }
      this.hydrationDepth = Math.max(0, this.hydrationDepth - 1);
      return undefined;
    } catch (err) {
      this.hydrationDepth = Math.max(0, this.hydrationDepth - 1);
      throw err;
    }
  }
}

export const urlNavigationCoordinator = new UrlNavigationCoordinator();
