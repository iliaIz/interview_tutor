import assert from 'node:assert/strict';
import { useAppStore } from '../src/store/useAppStore';
import { useAuthStore } from '../src/store/useAuthStore';
import { useHrSimulatorStore } from '../src/store/useHrSimulatorStore';
import { UrlNavigationCoordinator, type HistoryPort } from '../src/services/urlNavigationSync';
import {
  academyUrlAdapter,
  companiesUrlAdapter,
  hrScreeningUrlAdapter,
  registerStudiosUrlAdapters
} from '../src/services/navigation/studiosUrlAdapter';
import { urlNavigationCoordinator } from '../src/services/urlNavigationSync';
import { resolveHrSessionMode } from '../src/components/practice/hr/useHrScreeningNavSync';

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

async function testCompaniesEncodeApplyAndSqlRoundTrip(): Promise<void> {
  const fakeHistory = createFakeHistory('/?tab=companies&company=alfa_digital&sub=challenges&cfilter=code_review&sel=cr-alfa-01');
  const coord = new UrlNavigationCoordinator({
    history: fakeHistory.port,
    getStore: () => useAppStore.getState(),
    debounceMs: 10
  });
  const unreg = registerStudiosUrlAdapters(coord);
  const unmount = coord.mount();

  try {
    // 1. Cold-start URL hydration for Companies Challenges
    await coord.hydrateInitialUrl();
    let s = useAppStore.getState();
    assert.equal(s.currentStudioTab, 'companies');
    assert.equal(s.selectedCompanyProfileId, 'alfa_digital');
    assert.equal(s.activeCompanySubTab, 'challenges');
    assert.equal(s.catalogStates['companies:alfa_digital']?.filters.cfilter, 'code_review');
    assert.equal(s.catalogStates['companies:alfa_digital']?.selectedId, 'cr-alfa-01');

    // 2. Intra-tab filter & theory deck encode/replaceState per company
    s.setCatalogFilters('companies:alfa_digital', { cfilter: 'live_coding', mod: 'kafka', status: 'unmastered', q: 'outbox' });
    s.setCatalogSelectedId('companies:alfa_digital', 'q-alfa-12');
    coord.syncToUrl('replace');
    assert.equal(fakeHistory.replaces.length, 1);
    assert.ok(fakeHistory.replaces[0].includes('cfilter=live_coding'));
    assert.ok(fakeHistory.replaces[0].includes('mod=kafka'));
    assert.ok(fakeHistory.replaces[0].includes('status=unmastered'));
    assert.ok(fakeHistory.replaces[0].includes('q=outbox'));
    assert.ok(fakeHistory.replaces[0].includes('sel=q-alfa-12'));

    // 3. Entering sql_arena emits pushState with sql param; exiting omits sql
    s.setTargetSqlChallengeId('sql-alfa-02');
    s.setActiveCompanySubTab('sql_arena');
    coord.syncToUrl('push');
    assert.equal(fakeHistory.pushes.length, 1);
    assert.ok(fakeHistory.pushes[0].includes('sub=sql_arena'));
    assert.ok(fakeHistory.pushes[0].includes('sql=sql-alfa-02'));

    const encodedOutsideSql = companiesUrlAdapter.encode({
      selectedCompanyProfileId: 'alfa_digital',
      activeCompanySubTab: 'theory',
      targetSqlChallengeId: 'sql-alfa-02',
      catalogStates: useAppStore.getState().catalogStates
    });
    assert.equal(encodedOutsideSql.companies?.sql, undefined);

    // 4. Browser Back (popstate) from SqlArena -> CompanyPrepStudio restores challenges + filters
    fakeHistory.triggerPopstate('/?tab=companies&company=alfa_digital&sub=theory&mod=jvm&status=mastered&q=gc&sel=q-99');
    s = useAppStore.getState();
    assert.equal(s.activeCompanySubTab, 'theory');
    assert.equal(s.targetSqlChallengeId, undefined);
    assert.equal(s.catalogStates['companies:alfa_digital']?.filters.mod, 'jvm');
    assert.equal(s.catalogStates['companies:alfa_digital']?.filters.status, 'mastered');
    assert.equal(s.catalogStates['companies:alfa_digital']?.filters.q, 'gc');
    assert.equal(s.catalogStates['companies:alfa_digital']?.selectedId, 'q-99');
    assert.equal(fakeHistory.pushes.length, 1); // popstate never re-pushes

    // 5. Per-company catalog isolation (switching company preserves alfa_digital filters)
    fakeHistory.triggerPopstate('/?tab=companies&company=raiffeisen_dgtl&sub=challenges&cfilter=code_review');
    s = useAppStore.getState();
    assert.equal(s.selectedCompanyProfileId, 'raiffeisen_dgtl');
    assert.equal(s.catalogStates['companies:raiffeisen_dgtl']?.filters.cfilter, 'code_review');
    assert.equal(s.catalogStates['companies:alfa_digital']?.filters.mod, 'jvm');
  } finally {
    unmount();
    unreg();
  }
}

async function testAcademyAndRoadmapsNavigationAndAccordions(): Promise<void> {
  const fakeHistory = createFakeHistory('/?tab=roadmaps&course=staff-track&step=4&track=domain&filter=hld&q=raft');
  const coord = new UrlNavigationCoordinator({
    history: fakeHistory.port,
    getStore: () => useAppStore.getState(),
    debounceMs: 10
  });
  const unreg = registerStudiosUrlAdapters(coord);
  const unmount = coord.mount();

  try {
    // 1. Hydrate roadmaps alias -> shares academy catalog state
    await coord.hydrateInitialUrl();
    let s = useAppStore.getState();
    assert.equal(s.currentStudioTab, 'roadmaps');
    assert.equal(s.activeAcademyCourseId, 'staff-track');
    assert.equal(s.activeAcademyStepNumber, 4);
    assert.equal(s.catalogStates.academy?.filters.track, 'domain');
    assert.equal(s.catalogStates.academy?.filters.filter, 'hld');
    assert.equal(s.catalogStates.academy?.filters.q, 'raft');

    // Encode preserves 'roadmaps' tab when active
    const roadmapsEncoded = academyUrlAdapter.encode(s);
    assert.equal(roadmapsEncoded.tab, 'roadmaps');
    assert.equal(roadmapsEncoded.academy?.course, 'staff-track');
    assert.equal(roadmapsEncoded.academy?.step, 4);

    // 2. Persist milestone accordions & scrollAnchor across launchAcademyStepTarget -> returnToAcademyStep / popstate
    s.setCatalogCollapsedSections('academy', { m1: false, m2: false, m3: true });
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (async () => ({
      ok: true,
      json: async () => ({
        challenge: { id: 'kata-7', slug: 'kata-7', title: 'Kata 7', files: [{ name: 'Main.java', content: '' }] }
      })
    })) as any;

    try {
      await useAppStore.getState().launchAcademyStepTarget(
        {
          id: 'step-7',
          stepNumber: 7,
          milestoneId: 'm2',
          title: 'Virtual Threads',
          domain: 'concurrency',
          seniorBarConcept: 'Pinning',
          targetArena: 'machine_coding',
          coreRequirements: { lldChallengeSlug: 'kata-7' }
        } as any,
        'senior-bigtech-sprint-25',
        'Senior BigTech Sprint'
      );
    } finally {
      globalThis.fetch = prevFetch;
    }

    s = useAppStore.getState();
    assert.equal(s.catalogStates.academy?.scrollAnchor?.entityId, '7');
    assert.deepEqual(s.catalogStates.academy?.collapsedSections, { m1: false, m2: false, m3: true });

    // Return via returnToAcademyStep restores academy tab, course, step & keeps accordions + scrollAnchor
    s.returnToAcademyStep();
    s = useAppStore.getState();
    assert.equal(s.currentStudioTab, 'academy');
    assert.equal(s.activeAcademyCourseId, 'senior-bigtech-sprint-25');
    assert.equal(s.activeAcademyStepNumber, 7);
    assert.deepEqual(s.catalogStates.academy?.collapsedSections, { m1: false, m2: false, m3: true });
    assert.equal(s.catalogStates.academy?.scrollAnchor?.entityId, '7');

    // Popstate round-trip updates step & filters without clobbering collapsedSections
    fakeHistory.triggerPopstate('/?tab=academy&course=senior-bigtech-sprint-25&step=2&track=career&filter=uncompleted');
    s = useAppStore.getState();
    assert.equal(s.currentStudioTab, 'academy');
    assert.equal(s.activeAcademyStepNumber, 2);
    assert.equal(s.catalogStates.academy?.filters.track, 'career');
    assert.equal(s.catalogStates.academy?.filters.filter, 'uncompleted');
    assert.deepEqual(s.catalogStates.academy?.collapsedSections, { m1: false, m2: false, m3: true });
  } finally {
    unmount();
    unreg();
  }
}

async function testHrScreeningAdapterAndPushVsReplace(): Promise<void> {
  const fakeHistory = createFakeHistory('/?tab=hr_screening&hrTab=voice&hrQ=hr-pitch-02&hrMode=full_screening_simulation');
  const coord = new UrlNavigationCoordinator({
    history: fakeHistory.port,
    getStore: () => useAppStore.getState(),
    debounceMs: 10
  });
  const unreg = registerStudiosUrlAdapters(coord);
  const unmount = coord.mount();

  try {
    await coord.hydrateInitialUrl();
    const s = useAppStore.getState();
    assert.equal(s.currentStudioTab, 'hr_screening');
    assert.deepEqual(s.catalogStates.hr_screening?.filters, {
      hrTab: 'voice',
      hrQ: 'hr-pitch-02',
      hrMode: 'full_screening_simulation'
    });
    assert.equal(resolveHrSessionMode(s.catalogStates.hr_screening?.filters.hrMode), 'full_screening_simulation');
    assert.equal(resolveHrSessionMode('invalid_mode'), null);

    const encoded = hrScreeningUrlAdapter.encode(s);
    assert.deepEqual(encoded, {
      tab: 'hr_screening',
      hr_screening: { hrTab: 'voice', hrQ: 'hr-pitch-02', hrMode: 'full_screening_simulation' }
    });

    // Popstate switches back to study mode with another question
    fakeHistory.triggerPopstate('/?tab=hr_screening&hrTab=study&hrQ=hr-gap-01&hrMode=tutor_rehearsal');
    assert.deepEqual(useAppStore.getState().catalogStates.hr_screening?.filters, {
      hrTab: 'study',
      hrQ: 'hr-gap-01',
      hrMode: 'tutor_rehearsal'
    });

    // Verify slice pushState dispatch semantics on urlNavigationCoordinator singleton
    const syncCalls: Array<'push' | 'replace'> = [];
    const origSync = urlNavigationCoordinator.syncToUrl.bind(urlNavigationCoordinator);
    (urlNavigationCoordinator as any).syncToUrl = (mode: 'push' | 'replace', snap?: unknown) => {
      syncCalls.push(mode);
      return origSync(mode, snap);
    };
    try {
      useAppStore.getState().setStudioTab('companies');
      useAppStore.getState().setSelectedCompanyProfileId('ozon_tech');
      useAppStore.getState().setActiveCompanySubTab('sql_arena');
      useAppStore.getState().setTargetSqlChallengeId('sql-ozon-01');
      useAppStore.getState().setStudioTab('academy');
      useAppStore.getState().setActiveAcademyCourseId('java-concurrency-deep');
      useAppStore.getState().setActiveAcademyStepNumber(5);

      // Spec 71: changing currentStudioTab also commits a pushState entry.
      assert.deepEqual(syncCalls, ['push', 'push', 'push', 'replace', 'push', 'push', 'push']);
    } finally {
      (urlNavigationCoordinator as any).syncToUrl = origSync;
    }

    // Verify hr simulator store cleanly resets/selects question when hydrated
    useHrSimulatorStore.setState({
      questionsList: [
        { id: 'hr-gap-01', title: 'Gap', phase: 'phase4_gap_deep_dive', canonicalQuestion: 'Why gap?', requiredAnchors: [] } as any
      ]
    });
    useHrSimulatorStore.getState().selectQuestion('hr-gap-01');
    assert.equal(useHrSimulatorStore.getState().selectedQuestionId, 'hr-gap-01');
  } finally {
    unmount();
    unreg();
  }
}

async function run(): Promise<void> {
  const fakeSession = createMemoryStorage();
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: fakeSession });
  try {
    useAuthStore.setState({ currentUser: { id: 'user-t5', name: 'T5', role: 'candidate' }, isAuthChecking: false });
    useAppStore.getState().hydrateCatalogFromSession('user-t5', fakeSession);

    await testCompaniesEncodeApplyAndSqlRoundTrip();
    await testAcademyAndRoadmapsNavigationAndAccordions();
    await testHrScreeningAdapterAndPushVsReplace();
    console.log('✅ All studiosNavigation unit tests passed!');
  } finally {
    useAppStore.getState().resetCatalogNavigation('user-t5', fakeSession);
    if (prevDescriptor) Object.defineProperty(globalThis, 'sessionStorage', prevDescriptor);
    else delete (globalThis as any).sessionStorage;
  }
}

run().catch((err) => {
  console.error('❌ studiosNavigation tests failed:', err);
  process.exit(1);
});
