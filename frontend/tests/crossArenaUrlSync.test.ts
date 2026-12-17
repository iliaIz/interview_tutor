import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { useAppStore } from '../src/store/useAppStore';
import { useAuthStore } from '../src/store/useAuthStore';
import { UrlNavigationCoordinator, type HistoryPort } from '../src/services/urlNavigationSync';
import { registerPracticeUrlAdapter } from '../src/services/navigation/practiceUrlAdapter';
import { getTheoryQuestionsCatalogKey, registerTheoryUrlAdapter, THEORY_TOPICS_CATALOG_KEY } from '../src/services/navigation/theoryUrlAdapter';
import { registerArenasUrlAdapters } from '../src/services/navigation/arenasUrlAdapter';
import { registerStudiosUrlAdapters } from '../src/services/navigation/studiosUrlAdapter';
import { loadCatalogViewSnapshot, saveCatalogViewSnapshot, type StoragePort } from '../src/services/catalogViewStorage';
import { ArenaWorkspaceCoordinator, resolveStageTarget } from '../src/services/arenaNavigator';
import { resolveInitialPracticeFilters } from '../src/components/practice/hooks/usePracticeCatalogFilter';
import { resolveInitialTopicsFilters } from '../src/components/topics/useTopicCatalog';
import { resolveInitialSystemDesignFilters } from '../src/components/system_design/hooks/useScenarioCatalogFilters';

function createMemoryStorage(): StoragePort {
  const map = new Map<string, string>();
  return { getItem: (k) => (map.has(k) ? map.get(k)! : null), setItem: (k, v) => { map.set(k, v); }, removeItem: (k) => { map.delete(k); } };
}

function createFakeHistory(initialUrl = '/') {
  let currentUrl = initialUrl;
  const pushes: string[] = [];
  const replaces: string[] = [];
  const listeners = new Set<() => void>();
  const parseUrl = (url: string) => {
    const h = url.indexOf('#');
    const hash = h >= 0 ? url.slice(h) : '';
    const base = h >= 0 ? url.slice(0, h) : url;
    const q = base.indexOf('?');
    return { pathname: q >= 0 ? base.slice(0, q) : base, search: q >= 0 ? base.slice(q) : '', hash };
  };
  const port: HistoryPort = {
    pushState: (_s, _t, url) => { currentUrl = url; pushes.push(url); },
    replaceState: (_s, _t, url) => { currentUrl = url; replaces.push(url); },
    getLocation: () => parseUrl(currentUrl),
    addPopstateListener: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }
  };
  return {
    port, pushes, replaces,
    async triggerPopstate(url: string): Promise<void> {
      currentUrl = url;
      for (const fn of listeners) fn();
      await new Promise((r) => setTimeout(r, 0));
    }
  };
}

function registerAllAdapters(coord: UrlNavigationCoordinator): () => void {
  const unregs = [registerPracticeUrlAdapter(coord), registerTheoryUrlAdapter(coord), registerArenasUrlAdapters(coord), registerStudiosUrlAdapters(coord)];
  return () => { for (const unreg of unregs) unreg(); };
}

function installFetchMock() {
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('/api/practice/challenges/')) {
      const id = decodeURIComponent(url.split('/').pop() || 'kata-1');
      return {
        ok: true, status: 200,
        json: async () => ({
          challenge: {
            id, slug: id, title: `Challenge ${id}`, category: 'testing_mutation', badge: 'Mockito 5', difficulty: 'Middle',
            targetStack: 'Java 21', timeLimitMinutes: 25, shortDescription: 'Desc', instructionsMarkdown: '# Task',
            status: 'NOT_STARTED', isCompleted: false, files: [{ name: 'Main.java', path: 'Main.java', content: '', language: 'java', readOnly: false }]
          },
          savedDraft: []
        })
      } as Response;
    }
    if (url.startsWith('/api/system-design/scenarios/')) {
      const id = decodeURIComponent(url.split('/').pop() || 'rate-limiter');
      return { ok: true, status: 200, json: async () => ({ id, canonical_id: id, title: `Scenario ${id}`, archetype: 'HIGHLOAD', target_level: 'L5_SENIOR' }) } as Response;
    }
    if (url === '/api/triage/challenges') {
      return { ok: true, status: 200, json: async () => [{ id: 'triage-01', slug: 'oom-pod-01', title: 'OOM Pod', category: 'JVM', severity: 'CRITICAL', level: 'L2' }] } as Response;
    }
    return { ok: true, status: 200, json: async () => ({}) } as Response;
  }) as typeof fetch;
  return () => { globalThis.fetch = prevFetch; };
}

function testAppEagerRegistrationAndLegacyHistoryAudit(): void {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const srcRoot = path.resolve(__dirname, '../src');
  const appSrc = fs.readFileSync(path.join(srcRoot, 'App.tsx'), 'utf-8');

  const syncImportIdx = appSrc.indexOf("from './services/urlNavigationSync'");
  assert.ok(syncImportIdx > 0, 'App.tsx must import urlNavigationSync');
  for (const mod of ['practiceUrlAdapter', 'theoryUrlAdapter', 'arenasUrlAdapter', 'studiosUrlAdapter']) {
    const idx = appSrc.indexOf(`./services/navigation/${mod}`);
    assert.ok(idx > 0 && idx < syncImportIdx, `App.tsx must eagerly import ${mod} before urlNavigationSync`);
  }

  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : (/\.(ts|tsx)$/.test(entry.name) ? [full] : []);
    });
  for (const file of walk(srcRoot)) {
    const rel = path.relative(srcRoot, file).replace(/\\/g, '/');
    if (rel === 'services/urlNavigationSync.ts') continue;
    const content = fs.readFileSync(file, 'utf-8');
    assert.equal(/window\.history\.(pushState|replaceState)|\bhistory\.(pushState|replaceState)/.test(content), false, `Duplicate history API in ${rel}`);
  }
}

async function testColdStartAndPopstateAcrossAllStudioTabs(): Promise<void> {
  const restoreFetch = installFetchMock();
  try {
    useAppStore.getState().setSwrCache(THEORY_TOPICS_CATALOG_KEY, [{ id: 'java-gc', name: 'Garbage Collection & JVM', category: 'Core Java & JVM', total: 20 }], 'user-a');

    const scenarios: Array<{ initialUrl: string; popUrl: string; assertInitial: () => void; assertPop: () => void }> = [
      {
        initialUrl: '/?tab=practice&task=kata-rate&cat=testing_mutation&arch=mockito&status=not_started&q=order&sel=kata-rate',
        popUrl: '/?tab=practice&cat=testing_mutation&arch=mockito&status=not_started&q=order&sel=kata-rate',
        assertInitial: () => {
          const s = useAppStore.getState();
          assert.equal(s.currentStudioTab, 'practice');
          assert.equal(s.activePracticeChallenge?.id, 'kata-rate');
          assert.deepEqual(s.catalogStates.practice?.filters, { cat: 'testing_mutation', arch: 'mockito', status: 'not_started', q: 'order' });
          assert.equal(s.catalogStates.practice?.selectedId, 'kata-rate');
        },
        assertPop: () => {
          const s = useAppStore.getState();
          assert.equal(s.activePracticeChallenge, null);
          assert.equal(s.catalogStates.practice?.filters.cat, 'testing_mutation');
          assert.equal(s.catalogStates.practice?.selectedId, 'kata-rate');
        }
      },
      {
        initialUrl: '/?tab=theory&view=questions&topic=java-gc&domain=Core+Java+%26+JVM&mode=grid&status=uncompleted&q=zgc',
        popUrl: '/?tab=theory&domain=Core+Java+%26+JVM&mode=grid&q=gc',
        assertInitial: () => {
          const s = useAppStore.getState();
          assert.equal(s.currentStudioTab, 'theory');
          assert.equal(s.currentView, 'questions');
          assert.equal(s.selectedTopicName, 'Garbage Collection & JVM');
          assert.deepEqual(s.catalogStates[getTheoryQuestionsCatalogKey('java-gc')]?.filters, { status: 'uncompleted', q: 'zgc' });
        },
        assertPop: () => {
          assert.equal(useAppStore.getState().currentView, 'topics');
          assert.deepEqual(useAppStore.getState().catalogStates[THEORY_TOPICS_CATALOG_KEY]?.filters, { domain: 'Core Java & JVM', mode: 'grid', q: 'gc' });
        }
      },
      {
        initialUrl: '/?tab=system_design&scenario=rate-limiter&level=L5_L7&cat=HIGHLOAD&q=token&sel=rate-limiter',
        popUrl: '/?tab=system_design&level=L5_L7&cat=HIGHLOAD&q=token&sel=rate-limiter',
        assertInitial: () => {
          const s = useAppStore.getState();
          assert.equal(s.currentStudioTab, 'system_design');
          assert.equal(s.activeSystemDesignScenario?.canonical_id, 'rate-limiter');
          assert.deepEqual(s.catalogStates.system_design?.filters, { level: 'L5_L7', cat: 'HIGHLOAD', q: 'token' });
        },
        assertPop: () => {
          assert.equal(useAppStore.getState().activeSystemDesignScenario, null);
          assert.equal(useAppStore.getState().catalogStates.system_design?.selectedId, 'rate-limiter');
        }
      },
      {
        initialUrl: '/?tab=incidents&bugTopic=concurrency&cat=concurrency&q=pinning',
        popUrl: '/?tab=incidents&cat=concurrency&q=pinning',
        assertInitial: () => {
          assert.equal(useAppStore.getState().currentStudioTab, 'incidents');
          assert.equal(useAppStore.getState().activeTopicBugHunt?.topicId, 'concurrency');
          assert.deepEqual(useAppStore.getState().catalogStates.incidents?.filters, { cat: 'concurrency', q: 'pinning' });
        },
        assertPop: () => {
          assert.equal(useAppStore.getState().activeTopicBugHunt, null);
          assert.equal(useAppStore.getState().catalogStates.incidents?.filters.q, 'pinning');
        }
      },
      {
        initialUrl: '/?tab=triage&incident=oom-pod-01&level=L2&sev=CRITICAL&q=heap',
        popUrl: '/?tab=triage&level=L2&sev=CRITICAL&q=heap',
        assertInitial: () => {
          assert.equal(useAppStore.getState().currentStudioTab, 'triage');
          assert.equal(useAppStore.getState().activeTriageIncident?.id, 'triage-01');
          assert.deepEqual(useAppStore.getState().catalogStates.triage?.filters, { level: 'L2', sev: 'CRITICAL', q: 'heap' });
        },
        assertPop: () => {
          assert.equal(useAppStore.getState().activeTriageIncident, null);
          assert.equal(useAppStore.getState().catalogStates.triage?.filters.sev, 'CRITICAL');
        }
      },
      {
        initialUrl: '/?tab=companies&company=alfa_digital&sub=sql_arena&sql=sql-alfa-01&cfilter=code_review&mod=kafka&status=unmastered&q=outbox&sel=cr-alfa-01',
        popUrl: '/?tab=companies&company=alfa_digital&sub=challenges&cfilter=code_review&sel=cr-alfa-01',
        assertInitial: () => {
          const s = useAppStore.getState();
          assert.equal(s.currentStudioTab, 'companies');
          assert.equal(s.selectedCompanyProfileId, 'alfa_digital');
          assert.equal(s.activeCompanySubTab, 'sql_arena');
          assert.equal(s.targetSqlChallengeId, 'sql-alfa-01');
        },
        assertPop: () => {
          const s = useAppStore.getState();
          assert.equal(s.activeCompanySubTab, 'challenges');
          assert.equal(s.targetSqlChallengeId, undefined);
          assert.equal(s.catalogStates['companies:alfa_digital']?.filters.cfilter, 'code_review');
        }
      },
      {
        initialUrl: '/?tab=academy&course=senior-bigtech-sprint-25&step=7&track=career&filter=uncompleted&q=jmm',
        popUrl: '/?tab=roadmaps&course=staff-track&step=3&track=domain&filter=hld&q=raft',
        assertInitial: () => {
          const s = useAppStore.getState();
          assert.equal(s.currentStudioTab, 'academy');
          assert.equal(s.activeAcademyCourseId, 'senior-bigtech-sprint-25');
          assert.equal(s.activeAcademyStepNumber, 7);
        },
        assertPop: () => {
          const s = useAppStore.getState();
          assert.equal(s.currentStudioTab, 'roadmaps');
          assert.equal(s.activeAcademyCourseId, 'staff-track');
          assert.deepEqual(s.catalogStates.academy?.filters, { track: 'domain', filter: 'hld', q: 'raft' });
        }
      },
      {
        initialUrl: '/?tab=hr_screening&hrTab=voice&hrQ=hr-pitch-02&hrMode=full_screening_simulation',
        popUrl: '/?tab=hr_screening&hrTab=study&hrQ=hr-gap-01&hrMode=tutor_rehearsal',
        assertInitial: () => {
          assert.equal(useAppStore.getState().currentStudioTab, 'hr_screening');
          assert.deepEqual(useAppStore.getState().catalogStates.hr_screening?.filters, { hrTab: 'voice', hrQ: 'hr-pitch-02', hrMode: 'full_screening_simulation' });
        },
        assertPop: () => {
          assert.deepEqual(useAppStore.getState().catalogStates.hr_screening?.filters, { hrTab: 'study', hrQ: 'hr-gap-01', hrMode: 'tutor_rehearsal' });
        }
      }
    ];

    for (const sc of scenarios) {
      const fakeHistory = createFakeHistory(sc.initialUrl);
      const coord = new UrlNavigationCoordinator({ history: fakeHistory.port, getStore: () => useAppStore.getState(), debounceMs: 10 });
      const unreg = registerAllAdapters(coord);
      const unmount = coord.mount();
      try {
        await coord.hydrateInitialUrl();
        sc.assertInitial();
        await fakeHistory.triggerPopstate(sc.popUrl);
        sc.assertPop();
        assert.equal(fakeHistory.pushes.length, 0);
        assert.equal(fakeHistory.replaces.length, 0);
      } finally { unmount(); unreg(); }
    }
  } finally { restoreFetch(); }
}

async function testPracticeContextIsolationFromAcademyAndCompanyLaunches(): Promise<void> {
  const restoreFetch = installFetchMock();
  try {
    const store = useAppStore.getState();
    store.closePracticeChallenge();
    store.setCatalogFilters('practice', { cat: 'testing_mutation', arch: 'mockito', status: 'not_started', q: 'strict' });
    store.setCatalogCollapsedSections('practice', { Middle: true });
    store.setCatalogSelectedId('practice', 'kata-saved');

    await useAppStore.getState().launchAcademyStepTarget(
      { id: 'step-5', stepNumber: 5, milestoneId: 'm2', title: 'Mocking', domain: 'testing', targetArena: 'testing_mutation', coreRequirements: { lldChallengeSlug: 'acad-kata-01' } } as any,
      'senior-bigtech-sprint-25', 'Senior BigTech Sprint'
    );
    assert.equal(useAppStore.getState().activePracticeChallenge?.id, 'acad-kata-01');
    assert.deepEqual(useAppStore.getState().catalogStates.practice?.filters, { cat: 'testing_mutation', arch: 'mockito', status: 'not_started', q: 'strict' });
    assert.deepEqual(useAppStore.getState().catalogStates.practice?.collapsedSections, { Middle: true });
    assert.equal(useAppStore.getState().catalogStates.practice?.selectedId, 'kata-saved');

    useAppStore.getState().closePracticeChallenge();
    await ArenaWorkspaceCoordinator.launch(resolveStageTarget({
      id: 'stage-lld', title: 'Company LLD', weight: 0.3, targetArena: 'practice', targetEntityId: 'comp-kata-02'
    } as any));
    assert.equal(useAppStore.getState().activePracticeChallenge?.id, 'comp-kata-02');
    assert.deepEqual(useAppStore.getState().catalogStates.practice?.filters, { cat: 'testing_mutation', arch: 'mockito', status: 'not_started', q: 'strict' });
    assert.equal(useAppStore.getState().catalogStates.practice?.selectedId, 'kata-saved');
  } finally { restoreFetch(); }
}

async function testColdStartPrecedenceAndTenantIsolation(fakeSession: StoragePort): Promise<void> {
  saveCatalogViewSnapshot('user-a', {
    practice: { filters: { cat: 'testing_mutation', arch: 'mockito', status: 'in_progress', q: 'spy' }, collapsedSections: { Senior: true }, selectedId: 'p-2', scrollAnchor: null },
    [THEORY_TOPICS_CATALOG_KEY]: { filters: { domain: 'Core Java & JVM', mode: 'grid', q: 'gc' }, collapsedSections: {}, selectedId: null, scrollAnchor: null },
    system_design: { filters: { level: 'L5_L7', cat: 'HIGHLOAD', q: 'cache' }, collapsedSections: {}, selectedId: 'sd-2', scrollAnchor: null }
  }, fakeSession);

  useAuthStore.setState({ currentUser: { id: 'user-a', name: 'Alice', role: 'candidate' }, isAuthChecking: false });
  useAppStore.getState().hydrateCatalogFromSession('user-a', fakeSession);

  assert.deepEqual(resolveInitialPracticeFilters({ cat: 'lld_fintech', status: 'not_started' }, useAppStore.getState().catalogStates.practice?.filters), { cat: 'lld_fintech', arch: 'mockito', status: 'not_started', q: 'spy' });
  assert.deepEqual(resolveInitialTopicsFilters({ domain: 'Data & Storage' }, useAppStore.getState().catalogStates[THEORY_TOPICS_CATALOG_KEY]?.filters), { domain: 'Data & Storage', mode: 'grid', q: 'gc' });
  assert.deepEqual(resolveInitialSystemDesignFilters({ level: 'L4' }, useAppStore.getState().catalogStates.system_design?.filters), { level: 'L4', cat: 'HIGHLOAD', q: 'cache' });

  const fakeHistory = createFakeHistory('/?tab=companies&company=alfa_digital&sub=challenges');
  const coord = new UrlNavigationCoordinator({ history: fakeHistory.port, getStore: () => useAppStore.getState() });
  const unreg = registerAllAdapters(coord);
  await coord.hydrateInitialUrl();
  unreg();
  assert.equal(useAppStore.getState().catalogStates.practice?.filters.cat, 'testing_mutation');
  assert.equal(useAppStore.getState().catalogStates.system_design?.filters.level, 'L5_L7');

  await useAuthStore.getState().logout();
  assert.deepEqual(loadCatalogViewSnapshot('user-a', fakeSession), {});
  assert.deepEqual(useAppStore.getState().catalogStates, {});
  assert.equal(useAppStore.getState().catalogHydratedUserId, null);

  useAuthStore.setState({ currentUser: { id: 'user-b', name: 'Bob', role: 'candidate' }, isAuthChecking: false });
  useAppStore.getState().hydrateCatalogFromSession('user-b', fakeSession);
  assert.deepEqual(useAppStore.getState().catalogStates, {});
}

async function run(): Promise<void> {
  const fakeSession = createMemoryStorage();
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: fakeSession });
  try {
    testAppEagerRegistrationAndLegacyHistoryAudit();
    useAuthStore.setState({ currentUser: { id: 'user-a', name: 'Alice', role: 'candidate' }, isAuthChecking: false });
    useAppStore.getState().hydrateCatalogFromSession('user-a', fakeSession);
    await testColdStartAndPopstateAcrossAllStudioTabs();
    await testPracticeContextIsolationFromAcademyAndCompanyLaunches();
    await testColdStartPrecedenceAndTenantIsolation(fakeSession);
    console.log('✅ All crossArenaUrlSync integration tests passed!');
  } finally {
    useAppStore.getState().resetCatalogNavigation('user-a', fakeSession);
    useAppStore.getState().resetCatalogNavigation('user-b', fakeSession);
    if (prevDescriptor) Object.defineProperty(globalThis, 'sessionStorage', prevDescriptor);
    else delete (globalThis as any).sessionStorage;
  }
}

run().catch((err) => { console.error('❌ crossArenaUrlSync tests failed:', err); process.exit(1); });
