/**
 * urlNavigationSync.ts
 * Spec 71 Headless URL & Browser History Coordinator.
 * Pluggable TabNavigationAdapters (T2a-T5), push/replace semantics, debounced search,
 * foreign param preservation, and loop-free popstate hydration.
 */

import type { StudioTab } from '../store/slices/uiSlice';
import { useAppStore } from '../store/useAppStore';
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
  apply: (snapshot: NavigationQuerySnapshot, store: TStore) => void | Promise<void>;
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

export class UrlNavigationCoordinator<TStore = any> {
  private readonly history: HistoryPort;
  private readonly getStore: () => TStore;
  private readonly defaultDebounceMs: number;
  private readonly adapters = new Map<StudioTab, TabNavigationAdapter<TStore>>();

  private hydrationDepth = 0;
  private unsubscribePopstate: (() => void) | null = null;
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingSnapshot: unknown = undefined;

  constructor(options: UrlNavigationCoordinatorOptions<TStore> = {}) {
    this.history = options.history ?? createBrowserHistoryPort();
    this.getStore = options.getStore ?? (() => useAppStore.getState() as unknown as TStore);
    this.defaultDebounceMs = options.debounceMs ?? 250;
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
    if (mode === 'push') this.cancelPendingSync();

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
      const params = new URLSearchParams(loc.search || '');
      if (tab) params.set('tab', tab);
      nextSearch = params.toString();
    }

    if (nextSearch === new URLSearchParams(loc.search || '').toString()) return;

    const nextUrl = nextSearch
      ? `${loc.pathname}?${nextSearch}${loc.hash ?? ''}`
      : `${loc.pathname}${loc.hash ?? ''}`;
    if (mode === 'push') this.history.pushState(null, '', nextUrl);
    else this.history.replaceState(null, '', nextUrl);
  }

  hydrateInitialUrl(): void | Promise<void> {
    return this.applyFromCurrentLocation();
  }

  private handlePopstate(): void | Promise<void> {
    this.cancelPendingSync();
    return this.applyFromCurrentLocation();
  }

  private applyFromCurrentLocation(): void | Promise<void> {
    const snapshot = decodeNavigationQuery(this.history.getLocation().search);
    const store = this.getStore() as any;

    return this.runWithHydrationGuard(() => {
      if (snapshot.tab) {
        store?.setStudioTab?.(snapshot.tab);
        return this.adapters.get(snapshot.tab)?.apply(snapshot, store);
      }
      if (snapshot.system_design?.scenario) {
        store?.setStudioTab?.('system_design');
        return this.adapters.get('system_design')?.apply(snapshot, store);
      }
      const activeTab: StudioTab | undefined = store?.currentStudioTab;
      return activeTab ? this.adapters.get(activeTab)?.apply(snapshot, store) : undefined;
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
