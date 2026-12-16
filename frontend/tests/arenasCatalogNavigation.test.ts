import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { useAppStore } from '../src/store/useAppStore';
import { useAuthStore } from '../src/store/useAuthStore';
import { UrlNavigationCoordinator, type HistoryPort } from '../src/services/urlNavigationSync';
import {
  registerArenasUrlAdapters,
  systemDesignUrlAdapter,
  incidentsUrlAdapter,
  triageUrlAdapter,
  resolveBugTopicName
} from '../src/services/navigation/arenasUrlAdapter';
import { computeAnchorSnapshot } from '../src/hooks/useCatalogScrollAnchor';
import {
  filterSystemDesignScenarios,
  resolveInitialSystemDesignFilters,
  resolveSystemDesignSelection
} from '../src/components/system_design/hooks/useScenarioCatalogFilters';
import type { SystemDesignScenario, ProductionIncident } from '../src/types/nextgen';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); }
  };
}

function createFakeHistory(initialUrl = '/') {
  let currentUrl = initialUrl;
  const pushes: string[] = [];
  const replaces: string[] = [];
  const listeners = new Set<() => void>();
  const parseUrl = (url: string) => {
    const hashIdx = url.indexOf('#');
    const hash = hashIdx >= 0 ? url.slice(hashIdx) : '';
    const beforeHash = hashIdx >= 0 ? url.slice(0, hashIdx) : url;
    const qIdx = beforeHash.indexOf('?');
    return {
      pathname: qIdx >= 0 ? beforeHash.slice(0, qIdx) : beforeHash,
      search: qIdx >= 0 ? beforeHash.slice(qIdx) : '',
      hash
    };
  };
  const port: HistoryPort = {
    pushState: (_s, _t, url) => { currentUrl = url; pushes.push(url); },
    replaceState: (_s, _t, url) => { currentUrl = url; replaces.push(url); },
    getLocation: () => parseUrl(currentUrl),
    addPopstateListener: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };
  return {
    port,
    pushes,
    replaces,
    getCurrentUrl: () => currentUrl,
    triggerPopstate: (url: string) => {
      currentUrl = url;
      for (const fn of listeners) fn();
    }
  };
}

function makeScenario(id: string, overrides: Partial<SystemDesignScenario> = {}): SystemDesignScenario {
  return {
    id,
    canonical_id: id,
    title: `Scenario ${id}`,
    archetype: 'HIGHLOAD',
    target_level: 'L5_SENIOR',
    ...overrides
  };
}

function makeIncident(id: string, overrides: Partial<ProductionIncident> = {}): ProductionIncident {
  return {
    id,
    incidentNumber: 1,
    slug: `slug-${id}`,
    title: `Incident ${id}`,
    category: 'Concurrency',
    severity: 'CRITICAL',
    level: 'L2',
    symptomsMarkdown: 'OOM',
    rawArtifactText: 'heap',
    rootCauseAnalysis: 'leak',
    remediationMarkdown: 'fix',
    keyMetricTrigger: 'GC',
    ...overrides
  };
}

async function testSystemDesignNavigationAndFilters(): Promise<void> {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const hookSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/components/system_design/hooks/useScenarioCatalogFilters.ts'),
    'utf-8'
  );
  assert.equal(hookSrc.includes('history.replaceState'), false, 'Legacy history.replaceState must be removed');

  const resolved = resolveInitialSystemDesignFilters(
    { level: 'L4', cat: 'STREAMING' },
    { level: 'L3', cat: 'STORAGE', q: 'kafka' }
  );
  assert.deepEqual(resolved, { level: 'L4', cat: 'STREAMING', q: 'kafka' });

  const scenarios = [
    makeScenario('sd-1', { level: 'L0', target_level: 'L3_JUNIOR' }),
    makeScenario('sd-2', { level: 'L2', target_level: 'L5_SENIOR' }),
    makeScenario('sd-3', { level: 'L2', target_level: 'L7_PRINCIPAL' })
  ];
  useAppStore.getState().setSwrCache('system_design', scenarios, 'user-1');
  assert.equal(useAppStore.getState().swrCaches.system_design.items.length, 3);

  const filtered = filterSystemDesignScenarios(scenarios, { selectedLevel: 'L5_L7', selectedCategory: 'all', searchQuery: '' });
  assert.deepEqual(filtered.map((s) => s.canonical_id), ['sd-2', 'sd-3']);
  const anchor = computeAnchorSnapshot(filtered, 'sd-2', { scrollTop: 180 }, { scrollY: 40 });
  assert.equal(resolveSystemDesignSelection([scenarios[2]], 'sd-2', anchor), 'sd-3');

  const prevFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    fetchCalls++;
    const id = decodeURIComponent(String(input).split('/').pop() || 'sd-2');
    return {
      ok: true,
      status: 200,
      json: async () => makeScenario(id)
    } as Response;
  }) as typeof fetch;

  try {
    const fakeHistory = createFakeHistory('/?tab=system_design');
    const coord = new UrlNavigationCoordinator({ history: fakeHistory.port, getStore: () => useAppStore.getState(), debounceMs: 20 });
    const unreg = registerArenasUrlAdapters(coord);
    const unmount = coord.mount();

    useAppStore.setState({ currentStudioTab: 'system_design', activeSystemDesignScenario: null });
    useAppStore.getState().setCatalogFilters('system_design', { level: 'L5_L7', cat: 'HIGHLOAD', q: 'rate' });
    useAppStore.getState().setCatalogSelectedId('system_design', 'sd-2');
    coord.syncToUrl('replace');
    const catalogUrl = fakeHistory.replaces[fakeHistory.replaces.length - 1];
    assert.equal(catalogUrl, '/?tab=system_design&level=L5_L7&cat=HIGHLOAD&q=rate&sel=sd-2');

    await useAppStore.getState().openSystemDesignById('sd-2');
    coord.syncToUrl('push');
    assert.equal(fakeHistory.pushes[fakeHistory.pushes.length - 1], '/?tab=system_design&scenario=sd-2&level=L5_L7&cat=HIGHLOAD&q=rate&sel=sd-2');
    assert.equal(fetchCalls, 1);

    // Popstate back to catalog closes scenario and preserves filters + sel
    fakeHistory.triggerPopstate(catalogUrl);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(useAppStore.getState().activeSystemDesignScenario, null);
    assert.equal(useAppStore.getState().catalogStates.system_design?.filters.level, 'L5_L7');
    assert.equal(useAppStore.getState().catalogStates.system_design?.selectedId, 'sd-2');

    // Cold-start hydration without ?tab= using ?scenario=
    const coldHistory = createFakeHistory('/?scenario=sd-3&level=L5_L7');
    const coldCoord = new UrlNavigationCoordinator({ history: coldHistory.port, getStore: () => useAppStore.getState() });
    const unregCold = registerArenasUrlAdapters(coldCoord);
    await coldCoord.hydrateInitialUrl();
    assert.equal(useAppStore.getState().currentStudioTab, 'system_design');
    assert.equal(useAppStore.getState().activeSystemDesignScenario?.canonical_id, 'sd-3');
    assert.equal(useAppStore.getState().catalogStates.system_design?.filters.level, 'L5_L7');

    // Direct encode check
    const encoded = systemDesignUrlAdapter.encode(useAppStore.getState());
    assert.equal(encoded.system_design?.scenario, 'sd-3');

    unregCold();
    unmount();
    unreg();
  } finally {
    globalThis.fetch = prevFetch;
  }
}

async function testIncidentsAndTriageNavigation(): Promise<void> {
  const fakeHistory = createFakeHistory('/?tab=incidents');
  const coord = new UrlNavigationCoordinator({ history: fakeHistory.port, getStore: () => useAppStore.getState(), debounceMs: 20 });
  const unreg = registerArenasUrlAdapters(coord);
  const unmount = coord.mount();

  // 1. Bug Hunt (incidents) filter replaceState -> open pushState -> popstate back
  useAppStore.getState().setSwrCache('incidents', [{ id: 'b1', topicId: 'concurrency', topicName: 'Loom & Locks' }], 'user-1');
  assert.equal(resolveBugTopicName('concurrency', useAppStore.getState().swrCaches.incidents.items), 'Loom & Locks');
  assert.equal(resolveBugTopicName('spring'), 'Spring Boot & Transactions');

  useAppStore.setState({ currentStudioTab: 'incidents', activeTopicBugHunt: null });
  useAppStore.getState().setCatalogFilters('incidents', { cat: 'concurrency', q: 'pinning' });
  coord.syncToUrl('replace');
  const bugCatalogUrl = fakeHistory.getCurrentUrl();
  assert.equal(bugCatalogUrl, '/?tab=incidents&cat=concurrency&q=pinning');

  useAppStore.getState().openTopicBugHunt('concurrency', 'Многопоточность & Virtual Threads');
  coord.syncToUrl('push');
  assert.equal(fakeHistory.pushes[fakeHistory.pushes.length - 1], '/?tab=incidents&bugTopic=concurrency&cat=concurrency&q=pinning');

  fakeHistory.triggerPopstate(bugCatalogUrl);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(useAppStore.getState().activeTopicBugHunt, null);
  assert.equal(useAppStore.getState().catalogStates.incidents?.filters.cat, 'concurrency');
  assert.equal(useAppStore.getState().catalogStates.incidents?.filters.q, 'pinning');

  // Deep link hydration via incidentsUrlAdapter
  incidentsUrlAdapter.apply({ tab: 'incidents', incidents: { bugTopic: 'spring', cat: 'spring', q: 'aop' } }, useAppStore.getState());
  assert.equal(useAppStore.getState().activeTopicBugHunt?.topicId, 'spring');
  assert.equal(useAppStore.getState().activeTopicBugHunt?.topicName, 'Spring Boot & Transactions');

  // 2. Incident Triage: SWR hit (0 fetches) + cold-start fetch fallback + popstate
  const inc1 = makeIncident('triage-01', { slug: 'deadlock-hikari', level: 'L1', severity: 'HIGH' });
  const inc2 = makeIncident('triage-02', { slug: 'oom-metaspace', level: 'L2', severity: 'CRITICAL' });
  useAppStore.getState().setSwrCache('triage', [inc1], 'user-1');

  useAppStore.setState({ currentStudioTab: 'triage', activeTriageIncident: null });
  useAppStore.getState().setCatalogFilters('triage', { level: 'L1', sev: 'HIGH', q: 'hikari' });
  coord.syncToUrl('replace');
  const triageCatalogUrl = fakeHistory.getCurrentUrl();
  assert.equal(triageCatalogUrl, '/?tab=triage&level=L1&sev=HIGH&q=hikari');

  useAppStore.getState().openTriageIncident(inc1);
  coord.syncToUrl('push');
  assert.equal(fakeHistory.pushes[fakeHistory.pushes.length - 1], '/?tab=triage&incident=triage-01&level=L1&sev=HIGH&q=hikari');

  fakeHistory.triggerPopstate(triageCatalogUrl);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(useAppStore.getState().activeTriageIncident, null);
  assert.equal(useAppStore.getState().catalogStates.triage?.filters.level, 'L1');
  assert.equal(useAppStore.getState().catalogStates.triage?.filters.sev, 'HIGH');

  const prevFetch = globalThis.fetch;
  let triageFetchCount = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    triageFetchCount++;
    assert.equal(String(input), '/api/triage/challenges');
    return { ok: true, status: 200, json: async () => [inc1, inc2] } as Response;
  }) as typeof fetch;

  try {
    // SWR cache hit does not fetch
    await triageUrlAdapter.apply({ tab: 'triage', triage: { incident: 'deadlock-hikari' } }, useAppStore.getState());
    assert.equal(useAppStore.getState().activeTriageIncident?.id, 'triage-01');
    assert.equal(triageFetchCount, 0);

    // Cold-start miss fetches /api/triage/challenges and populates swrCaches.triage
    useAppStore.getState().setSwrCache('triage', [], 'user-1');
    useAppStore.getState().closeTriageIncident();
    await triageUrlAdapter.apply({ tab: 'triage', triage: { incident: 'oom-metaspace', level: 'L2', sev: 'CRITICAL', q: 'meta' } }, useAppStore.getState());
    assert.equal(triageFetchCount, 1);
    assert.equal(useAppStore.getState().activeTriageIncident?.id, 'triage-02');
    assert.equal(useAppStore.getState().swrCaches.triage.items.length, 2);
  } finally {
    globalThis.fetch = prevFetch;
  }

  unmount();
  unreg();
}

async function run(): Promise<void> {
  const fakeSession = createMemoryStorage();
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: fakeSession });
  try {
    useAuthStore.setState({ currentUser: { id: 'user-1', name: 'Test', role: 'candidate' }, isAuthChecking: false });
    useAppStore.getState().hydrateCatalogFromSession('user-1', fakeSession);

    await testSystemDesignNavigationAndFilters();
    await testIncidentsAndTriageNavigation();
    console.log('✅ All arenasCatalogNavigation unit tests passed!');
  } finally {
    useAppStore.getState().resetCatalogNavigation('user-1', fakeSession);
    if (prevDescriptor) Object.defineProperty(globalThis, 'sessionStorage', prevDescriptor);
    else delete (globalThis as any).sessionStorage;
  }
}

run().catch((err) => {
  console.error('❌ arenasCatalogNavigation tests failed:', err);
  process.exit(1);
});
