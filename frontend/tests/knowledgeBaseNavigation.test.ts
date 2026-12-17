import assert from 'node:assert/strict';
import { useAppStore } from '../src/store/useAppStore';
import { useAuthStore } from '../src/store/useAuthStore';
import { encodeNavigationQuery } from '../src/services/catalogNavigationCodec';
import {
  UrlNavigationCoordinator,
  urlNavigationCoordinator,
  type HistoryPort
} from '../src/services/urlNavigationSync';
import {
  theoryUrlAdapter,
  registerTheoryUrlAdapter,
  THEORY_TOPICS_CATALOG_KEY,
  getTheoryQuestionsCatalogKey
} from '../src/services/navigation/theoryUrlAdapter';
import {
  hasWarmTopicsCache,
  resolveInitialTopicsFilters
} from '../src/components/topics/useTopicCatalog';
import { resolveInitialQuestionFilters } from '../src/components/topics/useQuestionExplorerState';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); }
  };
}

function createFakeHistory(initialUrl = '/?tab=theory') {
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

async function testAdapterEncodeAndApplyAcrossViews(): Promise<void> {
  const store = useAppStore.getState();
  store.setSwrCache(THEORY_TOPICS_CATALOG_KEY, [
    { id: 'java-gc', name: 'Garbage Collection & JVM', category: 'Core Java & JVM', total: 20 },
    { id: 'spring-tx', name: 'Spring Transactions', category: 'Data & Storage', total: 15 }
  ], 'user-kb');

  // 1. Topics view encode (defaults omitted, custom domain/mode/q included)
  const topicsEncoded = theoryUrlAdapter.encode({
    currentStudioTab: 'theory',
    currentView: 'topics',
    selectedTopicId: 'java-gc',
    catalogStates: {
      [THEORY_TOPICS_CATALOG_KEY]: { filters: { domain: 'Core Java & JVM', mode: 'grid', q: 'zgc' } }
    }
  });
  assert.equal(encodeNavigationQuery(topicsEncoded), 'tab=theory&domain=Core+Java+%26+JVM&mode=grid&q=zgc');

  // 2. Questions view encode (uses questions search q and status, keeps topics domain/mode)
  const questionsEncoded = theoryUrlAdapter.encode({
    currentStudioTab: 'theory',
    currentView: 'questions',
    selectedTopicId: 'java-gc',
    catalogStates: {
      [THEORY_TOPICS_CATALOG_KEY]: { filters: { domain: 'Core Java & JVM', mode: 'grid', q: 'gc-topic-search' } },
      [getTheoryQuestionsCatalogKey('java-gc')]: { filters: { status: 'uncompleted', q: 'g1' } }
    }
  });
  assert.equal(
    encodeNavigationQuery(questionsEncoded),
    'tab=theory&view=questions&topic=java-gc&domain=Core+Java+%26+JVM&mode=grid&status=uncompleted&q=g1'
  );

  // 3. Study & Quiz encode (omits status & q)
  const studyEncoded = theoryUrlAdapter.encode({
    currentStudioTab: 'theory',
    currentView: 'study',
    selectedTopicId: 'java-gc',
    catalogStates: {
      [THEORY_TOPICS_CATALOG_KEY]: { filters: { domain: 'Core Java & JVM', mode: 'domains', q: 'topic-q' } },
      [getTheoryQuestionsCatalogKey('java-gc')]: { filters: { status: 'completed', q: 'question-q' } }
    }
  });
  assert.equal(encodeNavigationQuery(studyEncoded), 'tab=theory&view=study&topic=java-gc&domain=Core+Java+%26+JVM');

  const quizEncoded = theoryUrlAdapter.encode({
    currentStudioTab: 'theory',
    currentView: 'quiz',
    selectedTopicId: 'spring-tx',
    catalogStates: {}
  });
  assert.equal(encodeNavigationQuery(quizEncoded), 'tab=theory&view=quiz&topic=spring-tx');

  // 4. Apply across quiz -> questions -> topics preserves topics q while restoring topic name
  theoryUrlAdapter.apply(
    { tab: 'theory', theory: { view: 'quiz', topic: 'spring-tx', domain: 'Data & Storage', mode: 'grid' } },
    useAppStore.getState()
  );
  assert.equal(useAppStore.getState().currentView, 'quiz');
  assert.equal(useAppStore.getState().selectedTopicId, 'spring-tx');
  assert.equal(useAppStore.getState().selectedTopicName, 'Spring Transactions');

  theoryUrlAdapter.apply(
    { tab: 'theory', theory: { view: 'topics', domain: 'all', mode: 'domains', q: 'restored-topic' } },
    useAppStore.getState()
  );
  assert.equal(useAppStore.getState().currentView, 'topics');
  assert.equal(useAppStore.getState().catalogStates[THEORY_TOPICS_CATALOG_KEY]?.filters.q, 'restored-topic');
}

async function testDrillDownPushReplaceAndDoublePopstate(): Promise<void> {
  const fakeHistory = createFakeHistory('/?tab=theory');
  const coord = new UrlNavigationCoordinator({
    history: fakeHistory.port,
    getStore: () => useAppStore.getState(),
    debounceMs: 25
  });
  const unreg = registerTheoryUrlAdapter(coord);
  const unmount = coord.mount();

  try {
    useAppStore.setState({ currentStudioTab: 'theory', currentView: 'topics', selectedTopicId: null, selectedTopicName: null });

    // Filter tweaks & collapsed domains in TopicSelector -> replaceState
    useAppStore.getState().setCatalogFilters(THEORY_TOPICS_CATALOG_KEY, {
      domain: 'Core Java & JVM',
      mode: 'grid',
      q: 'threads'
    });
    useAppStore.getState().toggleCatalogSection(THEORY_TOPICS_CATALOG_KEY, 'Data & Storage');
    coord.syncToUrl('replace');
    const topicsUrl = fakeHistory.getCurrentUrl();
    assert.equal(topicsUrl, '/?tab=theory&domain=Core+Java+%26+JVM&mode=grid&q=threads');
    assert.equal(fakeHistory.pushes.length, 0);
    assert.equal(fakeHistory.replaces.length, 1);

    // Drill down: topics -> questions (pushState)
    useAppStore.getState().openTopicQuestions('java-gc', 'Garbage Collection & JVM');
    coord.syncToUrl('push');
    assert.equal(fakeHistory.pushes.length, 1);
    assert.equal(
      fakeHistory.pushes[0],
      '/?tab=theory&view=questions&topic=java-gc&domain=Core+Java+%26+JVM&mode=grid'
    );

    // QuestionExplorer filter tweaks + expanded answer -> replaceState
    const qKey = getTheoryQuestionsCatalogKey('java-gc');
    useAppStore.getState().setCatalogFilters(qKey, { status: 'uncompleted', q: 'zgc' });
    useAppStore.getState().toggleCatalogSection(qKey, 'q-gc-2');
    coord.syncToUrl('replace');
    const questionsUrl = fakeHistory.getCurrentUrl();
    assert.equal(
      questionsUrl,
      '/?tab=theory&view=questions&topic=java-gc&domain=Core+Java+%26+JVM&mode=grid&status=uncompleted&q=zgc'
    );
    assert.equal(fakeHistory.pushes.length, 1);

    // Drill down: questions -> study (pushState)
    useAppStore.getState().startStudyWithQuestions('java-gc', 'Garbage Collection & JVM', [
      { id: 'q-gc-1', global_id: 1, num: 1, topic: 'java-gc', question: 'Q1', answer: 'A1' }
    ]);
    coord.syncToUrl('push');
    assert.equal(fakeHistory.pushes.length, 2);
    assert.equal(
      fakeHistory.pushes[1],
      '/?tab=theory&view=study&topic=java-gc&domain=Core+Java+%26+JVM&mode=grid'
    );

    // Browser Back #1: StudyDeck -> QuestionExplorer (topic, status, q, expanded answer preserved)
    fakeHistory.triggerPopstate(questionsUrl);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(useAppStore.getState().currentView, 'questions');
    assert.equal(useAppStore.getState().selectedTopicId, 'java-gc');
    assert.equal(useAppStore.getState().catalogStates[qKey]?.filters.status, 'uncompleted');
    assert.equal(useAppStore.getState().catalogStates[qKey]?.filters.q, 'zgc');
    assert.equal(useAppStore.getState().catalogStates[qKey]?.collapsedSections['q-gc-2'], true);
    assert.equal(fakeHistory.pushes.length, 2);

    // Browser Back #2: QuestionExplorer -> TopicSelector (domain, mode, q, collapsedDomains preserved)
    fakeHistory.triggerPopstate(topicsUrl);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(useAppStore.getState().currentView, 'topics');
    assert.equal(useAppStore.getState().catalogStates[THEORY_TOPICS_CATALOG_KEY]?.filters.domain, 'Core Java & JVM');
    assert.equal(useAppStore.getState().catalogStates[THEORY_TOPICS_CATALOG_KEY]?.filters.mode, 'grid');
    assert.equal(useAppStore.getState().catalogStates[THEORY_TOPICS_CATALOG_KEY]?.filters.q, 'threads');
    assert.equal(useAppStore.getState().catalogStates[THEORY_TOPICS_CATALOG_KEY]?.collapsedSections['Data & Storage'], true);
    assert.equal(fakeHistory.pushes.length, 2);
  } finally {
    unmount();
    unreg();
  }
}

async function testQuestionsSlicePushGuardAndColdStart(): Promise<void> {
  const pushModes: string[] = [];
  const origSync = urlNavigationCoordinator.syncToUrl.bind(urlNavigationCoordinator);
  (urlNavigationCoordinator as any).syncToUrl = (mode: 'replace' | 'push', snap?: unknown) => {
    pushModes.push(mode);
    return origSync(mode, snap);
  };

  try {
    useAppStore.setState({ currentStudioTab: 'theory', currentView: 'topics' });
    useAppStore.getState().openTopicQuestions('spring-tx', 'Spring Transactions');
    useAppStore.getState().startStudyWithQuestions('spring-tx', 'Spring Transactions', []);
    useAppStore.getState().startQuizWithQuestions('spring-tx', 'Spring Transactions', []);
    useAppStore.getState().setView('topics');
    assert.deepEqual(pushModes, ['push', 'push', 'push', 'push']);

    // When not on theory tab (e.g., ArenaWorkspaceCoordinator launch from academy), must not push wrong tab
    pushModes.length = 0;
    useAppStore.setState({ currentStudioTab: 'academy' });
    useAppStore.getState().openTopicQuestions('spring-tx', 'Spring Transactions');
    assert.equal(pushModes.length, 0);
  } finally {
    (urlNavigationCoordinator as any).syncToUrl = origSync;
  }

  // Cold-start URL hydration on ?tab=theory&view=questions&topic=spring-tx
  const coldHistory = createFakeHistory('/?tab=theory&view=questions&topic=spring-tx&status=completed&q=proxy');
  const coldCoord = new UrlNavigationCoordinator({
    history: coldHistory.port,
    getStore: () => useAppStore.getState()
  });
  const unreg = registerTheoryUrlAdapter(coldCoord);
  try {
    useAppStore.setState({ currentStudioTab: 'practice', currentView: 'topics', selectedTopicId: null, selectedTopicName: null });
    useAppStore.getState().setSwrCache(THEORY_TOPICS_CATALOG_KEY, [
      { id: 'spring-tx', name: 'Spring Transactions', category: 'Data & Storage', total: 15 }
    ], 'user-kb');

    await coldCoord.hydrateInitialUrl();
    assert.equal(useAppStore.getState().currentStudioTab, 'theory');
    assert.equal(useAppStore.getState().currentView, 'questions');
    assert.equal(useAppStore.getState().selectedTopicId, 'spring-tx');
    assert.equal(useAppStore.getState().selectedTopicName, 'Spring Transactions');
    assert.deepEqual(useAppStore.getState().catalogStates[getTheoryQuestionsCatalogKey('spring-tx')]?.filters, {
      status: 'completed',
      q: 'proxy'
    });
  } finally {
    unreg();
  }

  // Cold-start precedence helpers (URL > sessionStorage > default)
  assert.deepEqual(
    resolveInitialTopicsFilters({ domain: 'Core Java & JVM', q: 'jmm' }, { domain: 'Data & Storage', mode: 'grid', q: 'old' }),
    { domain: 'Core Java & JVM', mode: 'grid', q: 'jmm' }
  );
  assert.deepEqual(
    resolveInitialQuestionFilters({ view: 'questions', status: 'uncompleted' }, { status: 'completed', q: 'tx' }),
    { status: 'uncompleted', q: 'tx' }
  );
}

function testSwrCacheBehavior(): void {
  const store = useAppStore.getState();
  store.setCatalogFilters(THEORY_TOPICS_CATALOG_KEY, { domain: 'Data & Storage', mode: 'grid', q: 'acid' });
  store.setSwrCache(THEORY_TOPICS_CATALOG_KEY, [{ id: 'spring-tx', name: 'Spring Transactions' }], 'user-kb');

  const entry = useAppStore.getState().swrCaches[THEORY_TOPICS_CATALOG_KEY];
  assert.equal(hasWarmTopicsCache(entry, 'user-kb'), true);
  assert.equal(hasWarmTopicsCache(entry, 'other-user'), false);
  assert.equal(hasWarmTopicsCache({ items: [], fetchedAt: 1, userId: 'user-kb' }, 'user-kb'), false);

  // Revalidating SWR cache must not reset filters
  store.setSwrCache(THEORY_TOPICS_CATALOG_KEY, [
    { id: 'spring-tx', name: 'Spring Transactions', completedCount: 5 },
    { id: 'java-gc', name: 'Garbage Collection', completedCount: 2 }
  ], 'user-kb');
  assert.deepEqual(useAppStore.getState().catalogStates[THEORY_TOPICS_CATALOG_KEY]?.filters, {
    domain: 'Data & Storage',
    mode: 'grid',
    q: 'acid'
  });
}

async function run(): Promise<void> {
  const fakeSession = createMemoryStorage();
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: fakeSession });
  try {
    useAuthStore.setState({ currentUser: { id: 'user-kb', name: 'KB Tester', role: 'candidate' }, isAuthChecking: false });
    useAppStore.getState().hydrateCatalogFromSession('user-kb', fakeSession);

    await testAdapterEncodeAndApplyAcrossViews();
    await testDrillDownPushReplaceAndDoublePopstate();
    await testQuestionsSlicePushGuardAndColdStart();
    testSwrCacheBehavior();
    console.log('✅ All knowledgeBaseNavigation unit tests passed!');
  } finally {
    useAppStore.getState().resetCatalogNavigation('user-kb', fakeSession);
    if (prevDescriptor) Object.defineProperty(globalThis, 'sessionStorage', prevDescriptor);
    else delete (globalThis as any).sessionStorage;
  }
}

run().catch((err) => {
  console.error('❌ knowledgeBaseNavigation tests failed:', err);
  process.exit(1);
});
