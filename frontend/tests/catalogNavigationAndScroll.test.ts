import assert from 'node:assert/strict';
import {
  decodeNavigationQuery,
  encodeNavigationQuery,
  resolveColdStartValue,
  type NavigationQuerySnapshot
} from '../src/services/catalogNavigationCodec';
import {
  buildCatalogViewStorageKey,
  loadCatalogViewSnapshot,
  MAX_CATALOG_VIEW_BYTES,
  purgeCatalogViewSnapshot,
  resolvePrecedence,
  saveCatalogViewSnapshot,
  type StoragePort
} from '../src/services/catalogViewStorage';
import { UrlNavigationCoordinator, type HistoryPort } from '../src/services/urlNavigationSync';
import { computeAnchorSnapshot, resolveNeighborFallbackId } from '../src/hooks/useCatalogScrollAnchor';
import { useAppStore } from '../src/store/useAppStore';
import { useAuthStore } from '../src/store/useAuthStore';

function createMemoryStorage(): StoragePort {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); }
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
    triggerPopstate: (url: string) => {
      currentUrl = url;
      for (const fn of listeners) fn();
    }
  };
}

async function testCodecRoundTrips(): Promise<void> {
  const cases: NavigationQuerySnapshot[] = [
    { tab: 'practice', practice: { task: 'lru-cache', cat: 'Concurrency', arch: 'LOCK_FREE', status: 'not_started', q: 'cas', sel: 'lru-cache' } },
    { tab: 'practice', practice: { tx: 'phantom-read' } },
    { tab: 'theory', theory: { view: 'questions', topic: 'java-gc', domain: 'jvm', mode: 'grid', status: 'uncompleted', q: 'zgc' } },
    { tab: 'system_design', system_design: { scenario: 'rate-limiter', level: 'L5_L7', cat: 'HIGHLOAD', q: 'token', sel: 'rate-limiter' } },
    { tab: 'incidents', incidents: { bugTopic: 'spring-tx', cat: 'DB', q: 'proxy' } },
    { tab: 'triage', triage: { incident: 'oom-pod-01', level: 'L2', sev: 'SEV1', q: 'heap' } },
    { tab: 'companies', companies: { company: 'alfa_digital', sub: 'challenges', sql: 'sql-01', cfilter: 'backend', mod: 'kafka', status: 'unmastered', q: 'outbox', sel: 'cr-alfa-01' } },
    { tab: 'academy', academy: { course: 'senior-bigtech-sprint-25', step: 7, track: 'career', filter: 'pending', q: 'jmm' } },
    { tab: 'roadmaps', academy: { course: 'staff-track', step: 3, track: 'domain' } },
    { tab: 'hr_screening', hr_screening: { hrTab: 'history', hrQ: 'hr-04', hrMode: 'voice' } },
    { tab: 'live_debug' }
  ];

  for (const snap of cases) {
    const encoded = encodeNavigationQuery(snap, '?utm_source=tg&keep=1&view=study&topic=old');
    assert.deepEqual(decodeNavigationQuery(encoded), snap, `Round-trip mismatch for tab=${snap.tab}`);
    const parsed = new URLSearchParams(encoded);
    assert.equal(parsed.get('utm_source'), 'tg');
    assert.equal(parsed.get('keep'), '1');
    if (snap.tab !== 'theory') {
      assert.equal(parsed.get('view'), null);
      assert.equal(parsed.get('topic'), null);
    }
  }

  assert.equal(encodeNavigationQuery({ tab: 'theory', theory: { view: 'topics', domain: 'all', mode: 'domains', status: 'all', q: '  ' } }), 'tab=theory');
  assert.equal(encodeNavigationQuery({ tab: 'companies', companies: { sub: 'pipeline', cfilter: 'all', mod: 'all', status: 'all', q: '' } }), 'tab=companies');
  assert.deepEqual(decodeNavigationQuery('?tab=practice&status=bogus&cat=Concurrency'), { tab: 'practice', practice: { cat: 'Concurrency' } });

  assert.equal(resolveColdStartValue('completed', 'not_started', 'all'), 'completed');
  assert.equal(resolveColdStartValue(undefined, 'not_started', 'all'), 'not_started');
  assert.equal(resolveColdStartValue(undefined, undefined, 'all'), 'all');
}

async function testUrlNavigationCoordinator(): Promise<void> {
  const fakeHistory = createFakeHistory('/?utm=keep&tab=system_design&scenario=legacy&level=L4');
  const store: any = {
    currentStudioTab: 'system_design',
    cat: 'all',
    q: '',
    setStudioTab: (t: string) => { store.currentStudioTab = t; }
  };

  const coord = new UrlNavigationCoordinator({ history: fakeHistory.port, getStore: () => store, debounceMs: 25 });

  // Unregistered tab preserves foreign & unregistered params
  coord.syncToUrl('replace', store);
  assert.equal(fakeHistory.replaces.length, 0);

  let appliedSnap: NavigationQuerySnapshot | null = null;
  let syncBlockedDuringPopstate = false;
  coord.registerTabNavigationAdapter('practice', {
    encode: (s) => ({ tab: 'practice', practice: { cat: s.cat, q: s.q } }),
    apply: (snap) => {
      appliedSnap = snap;
      coord.syncToUrl('push', { currentStudioTab: 'practice', cat: 'SHOULD_NOT_PUSH' });
      coord.scheduleReplaceSync({ currentStudioTab: 'practice', q: 'SHOULD_NOT_SCHEDULE' });
      syncBlockedDuringPopstate = coord.isHydratingFromHistory;
    }
  });

  const unmount = coord.mount();
  store.currentStudioTab = 'practice';
  store.cat = 'Concurrency';
  coord.syncToUrl('push', store);
  assert.equal(fakeHistory.pushes.length, 1);
  assert.equal(fakeHistory.pushes[0], '/?utm=keep&tab=practice&cat=Concurrency');

  coord.syncToUrl('push', store);
  assert.equal(fakeHistory.pushes.length, 1);

  store.cat = 'Streams';
  coord.syncToUrl('replace', store);
  assert.equal(fakeHistory.replaces.length, 1);
  assert.equal(fakeHistory.replaces[0], '/?utm=keep&tab=practice&cat=Streams');

  store.q = 'forkjoin';
  coord.scheduleReplaceSync(store, 5000);
  coord.flushPendingSync();
  assert.equal(fakeHistory.replaces.length, 2);
  assert.equal(fakeHistory.replaces[1], '/?utm=keep&tab=practice&cat=Streams&q=forkjoin');

  const pushesBeforePop = fakeHistory.pushes.length;
  const replacesBeforePop = fakeHistory.replaces.length;
  fakeHistory.triggerPopstate('/?utm=keep&tab=practice&cat=Transactions&q=acid');
  assert.equal(syncBlockedDuringPopstate, true);
  assert.equal(coord.isHydratingFromHistory, false);
  assert.deepEqual(appliedSnap, { tab: 'practice', practice: { cat: 'Transactions', q: 'acid' } });
  assert.equal(fakeHistory.pushes.length, pushesBeforePop);
  assert.equal(fakeHistory.replaces.length, replacesBeforePop);

  let resolveAsync!: () => void;
  coord.registerTabNavigationAdapter('theory', {
    encode: () => ({ tab: 'theory' }),
    apply: () => new Promise<void>((r) => { resolveAsync = r; })
  });
  fakeHistory.triggerPopstate('/?tab=theory&view=quiz&topic=jvm');
  assert.equal(coord.isHydratingFromHistory, true);
  coord.syncToUrl('push', { currentStudioTab: 'practice', cat: 'Blocked' });
  assert.equal(fakeHistory.pushes.length, pushesBeforePop);
  resolveAsync();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(coord.isHydratingFromHistory, false);

  unmount();
}

async function testTenantStorageAndBudget(): Promise<void> {
  const storage = createMemoryStorage();
  assert.equal(buildCatalogViewStorageKey(''), null);
  assert.equal(buildCatalogViewStorageKey('user-a'), 'interview_tutor.catalog_view.v1:user-a');
  assert.deepEqual(loadCatalogViewSnapshot('', storage), {});
  assert.equal(saveCatalogViewSnapshot('', { practice: { filters: {}, collapsedSections: {}, selectedId: null, scrollAnchor: null } }, storage), false);

  const hugeSnapshot: Record<string, any> = {};
  for (let i = 0; i < 40; i++) {
    hugeSnapshot[`cat_${String(i).padStart(2, '0')}`] = {
      filters: { q: 'x'.repeat(1800) },
      collapsedSections: { sec: true },
      selectedId: `item-${i}`,
      scrollAnchor: { entityId: `item-${i}`, fallbackNextId: `item-${i + 1}`, fallbackPrevId: null, listScrollTop: i * 10, windowScrollY: 0, capturedAt: 1000 + i }
    };
  }
  assert.equal(saveCatalogViewSnapshot('user-a', hugeSnapshot, storage), true);
  const raw = storage.getItem('interview_tutor.catalog_view.v1:user-a')!;
  const byteLen = new TextEncoder().encode(raw).length;
  assert.ok(byteLen <= MAX_CATALOG_VIEW_BYTES, `Expected <= ${MAX_CATALOG_VIEW_BYTES}, got ${byteLen}`);

  const loaded = loadCatalogViewSnapshot('user-a', storage);
  assert.ok(Object.keys(loaded).length > 0 && Boolean(loaded['cat_39']));

  assert.equal(resolvePrecedence('url', 'session', 'def'), 'url');
  assert.equal(resolvePrecedence(undefined, 'session', 'def'), 'session');
  assert.equal(resolvePrecedence(undefined, undefined, 'def'), 'def');

  purgeCatalogViewSnapshot('user-a', storage);
  assert.deepEqual(loadCatalogViewSnapshot('user-a', storage), {});
}

async function testStoreSliceSwrAndTenantIsolation(): Promise<void> {
  const fakeSession = createMemoryStorage();
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: fakeSession });

  try {
    saveCatalogViewSnapshot('user-a', {
      practice: { filters: { cat: 'Concurrency', status: 'not_started' }, collapsedSections: { 'group-1': true }, selectedId: 'task-2', scrollAnchor: null }
    }, fakeSession);

    const store = useAppStore.getState();
    store.hydrateCatalogFromSession('user-a', fakeSession);
    assert.equal(useAppStore.getState().catalogHydratedUserId, 'user-a');
    assert.equal(useAppStore.getState().catalogStates.practice?.filters.cat, 'Concurrency');

    store.toggleCatalogSection('practice', 'group-2');
    assert.equal(loadCatalogViewSnapshot('user-a', fakeSession).practice?.collapsedSections['group-2'], true);

    store.setPracticeQueue(['task-1', 'task-2', 'task-3'], 'Concurrency');
    assert.deepEqual(useAppStore.getState().practiceQueue, { activeQueueIds: ['task-1', 'task-2', 'task-3'], activeQueueLabel: 'Concurrency' });

    const originalItems = [
      { id: 'task-1', status: 'NOT_STARTED', score: 0 },
      { id: 'task-2', status: 'IN_PROGRESS', score: 40 }
    ];
    store.setSwrCache('practice', originalItems, 'user-a');
    const beforeRef = useAppStore.getState().swrCaches.practice.items;
    useAppStore.getState().patchSwrCacheItem('practice', 'task-2', { status: 'COMPLETED', score: 100 });
    const afterRef = useAppStore.getState().swrCaches.practice.items;
    assert.notEqual(afterRef, beforeRef);
    assert.equal(beforeRef[1].status, 'IN_PROGRESS');
    assert.equal(afterRef[1].status, 'COMPLETED');
    assert.equal(afterRef[0], beforeRef[0]);

    useAppStore.getState().patchSwrCacheItem('practice', 'missing-id', { score: 99 });
    assert.equal(useAppStore.getState().swrCaches.practice.items, afterRef);

    const persistPartialize = (useAppStore as any).persist.getOptions().partialize(useAppStore.getState());
    assert.equal('catalogStates' in persistPartialize, false);
    assert.equal('swrCaches' in persistPartialize, false);
    assert.equal('practiceQueue' in persistPartialize, false);

    useAuthStore.setState({ currentUser: { id: 'user-a', name: 'A', role: 'candidate' }, isAuthChecking: false });
    await useAuthStore.getState().logout();
    assert.equal(fakeSession.getItem('interview_tutor.catalog_view.v1:user-a'), null);
    assert.deepEqual(useAppStore.getState().catalogStates, {});
    assert.deepEqual(useAppStore.getState().swrCaches, {});
    assert.equal(useAppStore.getState().catalogHydratedUserId, null);

    useAppStore.getState().hydrateCatalogFromSession('user-b', fakeSession);
    assert.deepEqual(useAppStore.getState().catalogStates, {});
  } finally {
    if (prevDescriptor) Object.defineProperty(globalThis, 'sessionStorage', prevDescriptor);
    else delete (globalThis as any).sessionStorage;
  }
}

function testScrollAnchorHelpers(): void {
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const midSnap = computeAnchorSnapshot(items, 'b', { scrollTop: 320 }, { scrollY: 140 });
  assert.equal(midSnap.entityId, 'b');
  assert.equal(midSnap.fallbackNextId, 'c');
  assert.equal(midSnap.fallbackPrevId, 'a');
  assert.equal(midSnap.listScrollTop, 320);
  assert.equal(midSnap.windowScrollY, 140);

  assert.equal(resolveNeighborFallbackId([{ id: 'a' }, { id: 'c' }], 'b', midSnap.fallbackNextId, midSnap.fallbackPrevId), 'c');

  const tailSnap = computeAnchorSnapshot(items, 'c', { scrollTop: 400 }, { scrollY: 0 });
  assert.equal(tailSnap.fallbackNextId, null);
  assert.equal(tailSnap.fallbackPrevId, 'b');
  assert.equal(resolveNeighborFallbackId([{ id: 'a' }, { id: 'b' }], 'c', tailSnap.fallbackNextId, tailSnap.fallbackPrevId), 'b');

  assert.equal(resolveNeighborFallbackId(items, 'b', 'c', 'a'), 'b');
  assert.equal(resolveNeighborFallbackId([], 'b', 'c', 'a'), null);
  assert.equal(resolveNeighborFallbackId([{ canonical_id: 'sd-2' }], 'sd-1', 'sd-2', null), 'sd-2');
}

async function run(): Promise<void> {
  await testCodecRoundTrips();
  await testUrlNavigationCoordinator();
  await testTenantStorageAndBudget();
  await testStoreSliceSwrAndTenantIsolation();
  testScrollAnchorHelpers();
  console.log('✅ All catalogNavigationAndScroll unit tests passed!');
}

run().catch((err) => {
  console.error('❌ catalogNavigationAndScroll tests failed:', err);
  process.exit(1);
});
