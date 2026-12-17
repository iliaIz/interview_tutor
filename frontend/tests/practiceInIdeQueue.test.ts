import assert from 'node:assert/strict';
import { useAppStore } from '../src/store/useAppStore';
import { useAuthStore } from '../src/store/useAuthStore';
import {
  buildUpdatedPracticeScrollAnchor,
  resolveQueueChallengeMeta,
  resolveQueueNeighbors,
  shouldShowNextQueueTaskCta,
  switchPracticeQueueTask
} from '../src/components/practice/arena/practiceQueueNavigation';
import type { CodingChallenge } from '../src/types/practice';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    }
  };
}

function makeChallenge(id: string, overrides: Partial<CodingChallenge> = {}): CodingChallenge {
  return {
    id,
    slug: id,
    title: `Task ${id}`,
    category: 'lld_fintech',
    badge: 'Fintech',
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

function testResolveQueueNeighbors(): void {
  assert.equal(resolveQueueNeighbors([], 'c1'), null);
  assert.equal(resolveQueueNeighbors(['c1'], 'c1'), null);
  assert.equal(resolveQueueNeighbors(['c1', 'c2'], null), null);
  assert.equal(resolveQueueNeighbors(['c1', 'c2'], undefined), null);
  assert.equal(resolveQueueNeighbors(['c1', 'c2'], ''), null);
  assert.equal(resolveQueueNeighbors(['c1', 'c2'], 'standalone-academy-task'), null);

  assert.deepEqual(resolveQueueNeighbors(['c1', 'c2'], 'c1'), {
    index: 0,
    total: 2,
    prevId: null,
    nextId: 'c2'
  });
  assert.deepEqual(resolveQueueNeighbors(['c1', 'c2'], 'c2'), {
    index: 1,
    total: 2,
    prevId: 'c1',
    nextId: null
  });

  assert.deepEqual(resolveQueueNeighbors(['c1', 'c2', 'c3'], 'c1'), {
    index: 0,
    total: 3,
    prevId: null,
    nextId: 'c2'
  });
  assert.deepEqual(resolveQueueNeighbors(['c1', 'c2', 'c3'], 'c2'), {
    index: 1,
    total: 3,
    prevId: 'c1',
    nextId: 'c3'
  });
  assert.deepEqual(resolveQueueNeighbors(['c1', 'c2', 'c3'], 'c3'), {
    index: 2,
    total: 3,
    prevId: 'c2',
    nextId: null
  });
}

async function testSwitchPracticeQueueTaskOrderingAndAnchor(): Promise<void> {
  const store = useAppStore.getState();
  store.setPracticeQueue(['c1', 'c2', 'c3'], 'LLD Fintech • All');
  store.setCatalogSelectedId('practice', 'c1');
  store.setCatalogScrollAnchor('practice', {
    entityId: 'c1',
    fallbackNextId: 'c2',
    fallbackPrevId: null,
    listScrollTop: 320,
    windowScrollY: 88,
    capturedAt: 1000
  });

  const events: string[] = [];
  let releaseFlush!: () => void;
  const flushGate = new Promise<void>((resolve) => {
    releaseFlush = resolve;
  });

  const switchPromise = switchPracticeQueueTask({
    targetId: 'c2',
    currentId: 'c1',
    flushDraft: async () => {
      events.push('flush:start');
      await flushGate;
      events.push('flush:end');
      return true;
    },
    openChallengeById: async (id) => {
      events.push(`open:${id}`);
      return true;
    },
    updateScrollAnchorEntityId: (resolvedId) => {
      events.push(`anchor:${resolvedId}`);
      const prevAnchor = useAppStore.getState().catalogStates.practice?.scrollAnchor;
      const queueIds = useAppStore.getState().practiceQueue.activeQueueIds;
      useAppStore
        .getState()
        .setCatalogScrollAnchor('practice', buildUpdatedPracticeScrollAnchor(prevAnchor, resolvedId, queueIds));
      useAppStore.getState().setCatalogSelectedId('practice', resolvedId);
    }
  });

  // Flush is still pending; openChallengeById MUST NOT have been invoked yet.
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(events, ['flush:start']);

  releaseFlush();
  const switched = await switchPromise;
  assert.equal(switched, true);
  assert.deepEqual(events, ['flush:start', 'flush:end', 'open:c2', 'anchor:c2']);

  const updatedPracticeState = useAppStore.getState().catalogStates.practice;
  assert.equal(updatedPracticeState?.selectedId, 'c2');
  assert.equal(updatedPracticeState?.scrollAnchor?.entityId, 'c2');
  assert.equal(updatedPracticeState?.scrollAnchor?.fallbackPrevId, 'c1');
  assert.equal(updatedPracticeState?.scrollAnchor?.fallbackNextId, 'c3');
  assert.equal(updatedPracticeState?.scrollAnchor?.listScrollTop, 320);
  assert.equal(updatedPracticeState?.scrollAnchor?.windowScrollY, 88);

  // Re-entry & same-task guards
  let guardCalled = false;
  const blockedBySwitching = await switchPracticeQueueTask({
    targetId: 'c3',
    currentId: 'c2',
    isSwitching: true,
    flushDraft: async () => {
      guardCalled = true;
    },
    openChallengeById: async () => {
      guardCalled = true;
      return true;
    }
  });
  assert.equal(blockedBySwitching, false);
  assert.equal(guardCalled, false);

  const blockedSame = await switchPracticeQueueTask({
    targetId: 'c2',
    currentId: 'c2',
    openChallengeById: async () => {
      guardCalled = true;
      return true;
    }
  });
  assert.equal(blockedSame, false);
  assert.equal(guardCalled, false);

  // Failed open must not mutate scrollAnchor/selectedId
  const failedOpen = await switchPracticeQueueTask({
    targetId: 'c3',
    currentId: 'c2',
    openChallengeById: async () => false,
    updateScrollAnchorEntityId: () => {
      guardCalled = true;
    }
  });
  assert.equal(failedOpen, false);
  assert.equal(guardCalled, false);
  assert.equal(useAppStore.getState().catalogStates.practice?.selectedId, 'c2');
}

function testModalCtaVisibilityAndMeta(): void {
  assert.equal(shouldShowNextQueueTaskCta(true, 'c2'), true);
  assert.equal(shouldShowNextQueueTaskCta(false, 'c2'), false);
  assert.equal(shouldShowNextQueueTaskCta(true, null), false);
  assert.equal(shouldShowNextQueueTaskCta(true, undefined), false);
  assert.equal(shouldShowNextQueueTaskCta(true, ''), false);
  assert.equal(shouldShowNextQueueTaskCta(false, null), false);

  const items = [
    makeChallenge('c1', { taskCode: 'FIN-01', title: 'Ledger', status: 'COMPLETED', isCompleted: true }),
    makeChallenge('c2', { taskCode: 'FIN-02', title: 'Rate Limiter', status: 'IN_PROGRESS' }),
    makeChallenge('c3', { title: 'Idempotency Key', status: 'NOT_STARTED' })
  ];
  assert.deepEqual(resolveQueueChallengeMeta(items, 'c1'), {
    id: 'c1',
    title: 'Ledger',
    taskCode: 'FIN-01',
    status: 'COMPLETED',
    hasMeta: true
  });
  assert.deepEqual(resolveQueueChallengeMeta(items, 'c2'), {
    id: 'c2',
    title: 'Rate Limiter',
    taskCode: 'FIN-02',
    status: 'IN_PROGRESS',
    hasMeta: true
  });
  assert.deepEqual(resolveQueueChallengeMeta(items, 'missing'), {
    id: 'missing',
    title: 'missing',
    taskCode: undefined,
    status: 'NOT_STARTED',
    hasMeta: false
  });
}

async function run(): Promise<void> {
  const fakeSession = createMemoryStorage();
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: fakeSession });
  try {
    useAuthStore.setState({ currentUser: { id: 'user-q1', name: 'Queue Tester', role: 'candidate' }, isAuthChecking: false });
    useAppStore.getState().hydrateCatalogFromSession('user-q1', fakeSession);

    testResolveQueueNeighbors();
    await testSwitchPracticeQueueTaskOrderingAndAnchor();
    testModalCtaVisibilityAndMeta();
    console.log('✅ All practiceInIdeQueue unit tests passed!');
  } finally {
    useAppStore.getState().resetCatalogNavigation('user-q1', fakeSession);
    if (prevDescriptor) Object.defineProperty(globalThis, 'sessionStorage', prevDescriptor);
    else delete (globalThis as any).sessionStorage;
  }
}

run().catch((err) => {
  console.error('❌ practiceInIdeQueue tests failed:', err);
  process.exit(1);
});
