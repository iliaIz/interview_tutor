import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { useAppStore } from '../src/store/useAppStore';
import { useAuthStore } from '../src/store/useAuthStore';
import { UrlNavigationCoordinator, type HistoryPort } from '../src/services/urlNavigationSync';
import { practiceUrlAdapter, registerPracticeUrlAdapter } from '../src/services/navigation/practiceUrlAdapter';
import { ArenaWorkspaceCoordinator } from '../src/services/arenaNavigator';
import { computeAnchorSnapshot } from '../src/hooks/useCatalogScrollAnchor';
import {
  filterPracticeChallenges,
  hasWarmPracticeCache,
  resolveInitialPracticeFilters,
  resolvePracticeSelection
} from '../src/components/practice/hooks/usePracticeCatalogFilter';
import type { CodingChallenge } from '../src/types/practice';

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

function makeChallenge(id: string, overrides: Partial<CodingChallenge> = {}): CodingChallenge {
  return {
    id,
    slug: id,
    title: `Challenge ${id}`,
    category: 'testing_mutation',
    track: 'testing_mutation',
    badge: 'Mockito 5',
    difficulty: 'Middle',
    targetStack: 'Java 21',
    timeLimitMinutes: 25,
    shortDescription: `Desc ${id}`,
    instructionsMarkdown: '# Task',
    status: 'NOT_STARTED',
    isCompleted: false,
    ...overrides
  };
}

async function testSwrCacheSelectionAndNoClickRefetch(): Promise<void> {
  const challenges = [
    makeChallenge('c1'),
    makeChallenge('c2'),
    makeChallenge('c3')
  ];
  const store = useAppStore.getState();
  store.setSwrCache('practice', challenges, 'user-1');

  const warmEntry = useAppStore.getState().swrCaches.practice;
  assert.equal(hasWarmPracticeCache(warmEntry, 'user-1'), true);
  assert.equal(hasWarmPracticeCache(warmEntry, 'user-2'), false);
  assert.equal(hasWarmPracticeCache({ items: [], fetchedAt: 1, userId: 'user-1' }, 'user-1'), false);

  const cachedRefBefore = useAppStore.getState().swrCaches.practice.items;
  useAppStore.getState().setCatalogSelectedId('practice', 'c2');
  useAppStore.getState().setCatalogSelectedId('practice', 'c3');
  assert.equal(useAppStore.getState().swrCaches.practice.items, cachedRefBefore);
  assert.equal(useAppStore.getState().catalogStates.practice?.selectedId, 'c3');

  const resolved = resolveInitialPracticeFilters(
    { cat: 'testing_mutation', status: 'not_started' },
    { cat: 'lld_fintech', arch: 'mockito', status: 'in_progress', q: 'legacy' }
  );
  assert.deepEqual(resolved, {
    cat: 'testing_mutation',
    arch: 'mockito',
    status: 'not_started',
    q: 'legacy'
  });

  // Verify source-level contract: fetchChallenges has zero selectedId dependency and never wipes challenges
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const hookSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/components/practice/hooks/usePracticeCatalogFilter.ts'),
    'utf-8'
  );
  const fetchBlock = hookSrc.slice(hookSrc.indexOf('const fetchChallenges = useCallback'));
  const depsLine = fetchBlock.slice(0, fetchBlock.indexOf('useEffect(() => {\n    void fetchChallenges()'));
  assert.equal(depsLine.includes('selectedId'), false, 'fetchChallenges must not depend on selectedId');
  assert.equal(hookSrc.includes('setChallenges([])'), false, 'must never wipe challenges to []');
}

async function testNotStartedNeighborFallbackAndOptimisticPatch(): Promise<void> {
  const initial = [
    makeChallenge('c1', { status: 'NOT_STARTED' }),
    makeChallenge('c2', { status: 'NOT_STARTED' }),
    makeChallenge('c3', { status: 'NOT_STARTED' })
  ];
  useAppStore.getState().setSwrCache('practice', initial, 'user-1');

  const filteredBefore = filterPracticeChallenges(initial, {
    selectedCategory: 'all',
    selectedArchetype: 'all',
    statusFilter: 'not_started',
    searchQuery: ''
  });
  assert.deepEqual(filteredBefore.map((c) => c.id), ['c1', 'c2', 'c3']);

  const anchorMid = computeAnchorSnapshot(filteredBefore, 'c2', { scrollTop: 240 }, { scrollY: 80 });
  assert.equal(anchorMid.fallbackNextId, 'c3');
  assert.equal(anchorMid.fallbackPrevId, 'c1');

  // Optimistic pass patch on c2
  useAppStore.getState().patchSwrCacheItem('practice', 'c2', {
    status: 'COMPLETED',
    isCompleted: true,
    lastScore: 95
  });
  const afterPassItems = useAppStore.getState().swrCaches.practice.items as CodingChallenge[];
  const filteredAfterPass = filterPracticeChallenges(afterPassItems, {
    selectedCategory: 'all',
    selectedArchetype: 'all',
    statusFilter: 'not_started',
    searchQuery: ''
  });
  assert.deepEqual(filteredAfterPass.map((c) => c.id), ['c1', 'c3']);
  assert.equal(resolvePracticeSelection(filteredAfterPass, 'c2', anchorMid), 'c3');

  // Tail item completion falls back to previous neighbor c1
  const anchorTail = computeAnchorSnapshot(filteredAfterPass, 'c3', { scrollTop: 400 }, { scrollY: 0 });
  useAppStore.getState().patchSwrCacheItem('practice', 'c3', { status: 'COMPLETED', isCompleted: true, lastScore: 100 });
  const afterTailItems = useAppStore.getState().swrCaches.practice.items as CodingChallenge[];
  const filteredTail = filterPracticeChallenges(afterTailItems, {
    selectedCategory: 'all',
    selectedArchetype: 'all',
    statusFilter: 'not_started',
    searchQuery: ''
  });
  assert.equal(resolvePracticeSelection(filteredTail, 'c3', anchorTail), 'c1');

  // Optimistic reset restores c2 into not_started
  useAppStore.getState().patchSwrCacheItem('practice', 'c2', {
    status: 'NOT_STARTED',
    isCompleted: false,
    lastScore: undefined
  });
  const afterReset = filterPracticeChallenges(useAppStore.getState().swrCaches.practice.items, {
    selectedCategory: 'all',
    selectedArchetype: 'all',
    statusFilter: 'not_started',
    searchQuery: ''
  });
  assert.deepEqual(afterReset.map((c) => c.id), ['c1', 'c2']);
}

async function testPracticeAdapterSpringTxAndArenaLaunch(): Promise<void> {
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    const id = decodeURIComponent(url.split('/').pop() || 'task-1');
    return {
      ok: true,
      status: 200,
      json: async () => ({ challenge: makeChallenge(id, { category: 'testing_mutation' }), savedDraft: [] })
    } as Response;
  }) as typeof fetch;

  try {
    const fakeHistory = createFakeHistory('/?tab=practice');
    const coord = new UrlNavigationCoordinator({
      history: fakeHistory.port,
      getStore: () => useAppStore.getState(),
      debounceMs: 25
    });
    const unreg = registerPracticeUrlAdapter(coord);
    const unmount = coord.mount();

    // 1. Encode & apply round-trip for practice challenge + all filter params
    useAppStore.setState({ currentStudioTab: 'practice' });
    useAppStore.getState().setCatalogFilters('practice', {
      cat: 'testing_mutation',
      arch: 'mockito',
      status: 'not_started',
      q: 'order'
    });
    useAppStore.getState().setCatalogSelectedId('practice', 'strict_in_order_audit');
    coord.syncToUrl('replace');
    assert.equal(
      fakeHistory.replaces[fakeHistory.replaces.length - 1],
      '/?tab=practice&cat=testing_mutation&arch=mockito&status=not_started&q=order&sel=strict_in_order_audit'
    );

    await useAppStore.getState().openPracticeChallengeById('strict_in_order_audit');
    coord.syncToUrl('push');
    const taskUrl = fakeHistory.pushes[fakeHistory.pushes.length - 1];
    assert.ok(taskUrl.includes('task=strict_in_order_audit'));
    assert.ok(taskUrl.includes('cat=testing_mutation'));
    assert.ok(taskUrl.includes('arch=mockito'));

    // 2. Spring Transactions pushState + popstate round-trip
    useAppStore.getState().closePracticeChallenge();
    useAppStore.getState().setCatalogFilters('practice', {
      cat: 'spring_transactions',
      arch: 'all',
      status: 'all',
      q: ''
    });
    useAppStore.getState().setCatalogSelectedId('practice', 'phantom_read');
    coord.syncToUrl('replace');
    const txCatalogUrl = fakeHistory.getCurrentUrl();
    assert.equal(txCatalogUrl, '/?tab=practice&cat=spring_transactions&sel=phantom_read');

    useAppStore.getState().openTransactionLab('phantom_read');
    coord.syncToUrl('push');
    const txOpenUrl = fakeHistory.pushes[fakeHistory.pushes.length - 1];
    assert.equal(txOpenUrl, '/?tab=practice&tx=phantom_read&cat=spring_transactions&sel=phantom_read');

    fakeHistory.triggerPopstate(txCatalogUrl);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(useAppStore.getState().activeTransactionLabScenarioId, null);
    assert.equal(useAppStore.getState().catalogStates.practice?.filters.cat, 'spring_transactions');
    assert.equal(useAppStore.getState().catalogStates.practice?.selectedId, 'phantom_read');

    // 3. Direct practiceUrlAdapter encode/apply check for task & tx
    const encodedTask = practiceUrlAdapter.encode({
      currentStudioTab: 'practice',
      activePracticeChallenge: { id: 'kata-1' },
      activeTransactionLabScenarioId: null,
      catalogStates: { practice: { filters: { cat: 'lld_fintech', arch: 'all', status: 'in_progress', q: 'led' }, selectedId: 'kata-1' } }
    });
    assert.deepEqual(encodedTask, {
      tab: 'practice',
      practice: { task: 'kata-1', tx: undefined, cat: 'lld_fintech', arch: 'all', status: 'in_progress', q: 'led', sel: 'kata-1' }
    });

    await practiceUrlAdapter.apply(
      { tab: 'practice', practice: { task: 'kata-2', cat: 'lld_bigtech', arch: 'all', status: 'completed', q: 'lru', sel: 'kata-2' } },
      useAppStore.getState()
    );
    assert.equal(useAppStore.getState().activePracticeChallenge?.id, 'kata-2');
    assert.equal(useAppStore.getState().catalogStates.practice?.filters.cat, 'lld_bigtech');
    assert.equal(useAppStore.getState().catalogStates.practice?.filters.status, 'completed');

    // 4. ArenaWorkspaceCoordinator.launch preserves previously saved catalogStates.practice filters
    useAppStore.getState().closePracticeChallenge();
    useAppStore.getState().setCatalogFilters('practice', {
      cat: 'refactoring_kata',
      arch: 'l2_senior',
      status: 'not_started',
      q: 'loom'
    });
    await ArenaWorkspaceCoordinator.launch({ arena: 'practice', entityId: 'l2-ref-01' });
    assert.equal(useAppStore.getState().activePracticeChallenge?.id, 'l2-ref-01');
    assert.deepEqual(useAppStore.getState().catalogStates.practice?.filters, {
      cat: 'refactoring_kata',
      arch: 'l2_senior',
      status: 'not_started',
      q: 'loom'
    });

    await ArenaWorkspaceCoordinator.launch({ arena: 'transactions', entityId: 'self_invocation_bypass' });
    assert.equal(useAppStore.getState().activeTransactionLabScenarioId, 'self_invocation_bypass');
    assert.equal(useAppStore.getState().activePracticeChallenge, null);
    assert.deepEqual(useAppStore.getState().catalogStates.practice?.filters, {
      cat: 'refactoring_kata',
      arch: 'l2_senior',
      status: 'not_started',
      q: 'loom'
    });

    unmount();
    unreg();
  } finally {
    globalThis.fetch = prevFetch;
  }
}

async function run(): Promise<void> {
  const fakeSession = createMemoryStorage();
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: fakeSession });
  try {
    useAuthStore.setState({ currentUser: { id: 'user-1', name: 'Test', role: 'candidate' }, isAuthChecking: false });
    useAppStore.getState().hydrateCatalogFromSession('user-1', fakeSession);

    await testSwrCacheSelectionAndNoClickRefetch();
    await testNotStartedNeighborFallbackAndOptimisticPatch();
    await testPracticeAdapterSpringTxAndArenaLaunch();
    console.log('✅ All practiceCatalogQueue unit tests passed!');
  } finally {
    useAppStore.getState().resetCatalogNavigation('user-1', fakeSession);
    if (prevDescriptor) Object.defineProperty(globalThis, 'sessionStorage', prevDescriptor);
    else delete (globalThis as any).sessionStorage;
  }
}

run().catch((err) => {
  console.error('❌ practiceCatalogQueue tests failed:', err);
  process.exit(1);
});
