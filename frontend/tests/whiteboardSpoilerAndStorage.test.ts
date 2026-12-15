/**
 * whiteboardSpoilerAndStorage.test.ts
 * Spec 70 Contract Test Suite (T3 Spoiler Shield UI/Voice Regen/Auto-Tab + T4 7d Task Storage):
 * 1. Per-revision Spoiler Shield isolation (`revealWhiteboardRevision` scoped strictly to target revision)
 * 2. Voice-Native Spoiler Regeneration (`handleInteraction` / `barge_in` strictly BEFORE `sendTextMessage`, plus text fallback)
 * 3. Voice Auto-Tab Focus (`modality === 'voice'` + empty `draftInput` -> `'whiteboard'`, typing suppresses switch & sets unread dot)
 * 4. Single `setWhiteboardState` owner verification (`PracticeVoiceContext` coordinator does not duplicate writes)
 * 5. (Reserved for T4) Per-task tenant-scoped whiteboard storage & 7-day TTL eviction
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { normalizePracticeContext, type TutorActiveContext } from '@interview-prep/shared/tutor';
import { useAppStore, selectActiveWhiteboardArtifact } from '../src/store/useAppStore';
import {
  getStorageKey,
  hydrateTaskWhiteboardEntry,
  loadTaskWhiteboardMap,
  MAX_TASK_WHITEBOARDS,
  saveTaskWhiteboardEntry,
  TASK_WHITEBOARD_TTL_MS
} from '../src/services/taskWhiteboardStorage';
import { createPracticeTutorStore, usePracticeTutorStore } from '../src/store/usePracticeTutorStore';
import type { TutorTransportPort, TutorStreamChatRequest } from '../src/store/tutorTransport';
import {
  handleVoiceWhiteboardArrival,
  regenerateWhiteboardWithVoice
} from '../src/components/practice/tutor/voiceWhiteboardCoordinator';
import { NativeLiveVoiceEngine } from '../src/audio/NativeLiveVoiceEngine';
import type { MicrophoneMetrics } from '../src/audio/MicrophoneCapture';
import type {
  LiveAudioIOPort,
  LiveTransportConnection,
  LiveTransportPort,
  VoiceEngineCallbacks
} from '../src/audio/types';

class FakeTutorTransport implements TutorTransportPort {
  public sentChats: TutorStreamChatRequest[] = [];

  public async streamChat(opts: TutorStreamChatRequest) {
    this.sentChats.push(opts);
    opts.onChunk('Аналогия: com.example.shop.orders');
    return { fullText: 'Аналогия: com.example.shop.orders', leakDetected: false, similarity: 0 };
  }

  public async fetchHint() {
    return { hintTier: 1, content: 'hint' };
  }

  public async groundRule() {
    return { ruleId: 'r1', ruleName: 'rule', content: 'grounded' };
  }
}

class FakeLiveTransport implements LiveTransportPort {
  public sentPayloads: string[] = [];
  private open = false;
  private handlers: {
    onOpen: () => void;
    onMessage: (data: unknown) => void;
    onClose: (code?: number) => void;
    onError: (err: unknown) => void;
  } | null = null;

  public connect(
    _url: string,
    handlers: {
      onOpen: () => void;
      onMessage: (data: unknown) => void;
      onClose: (code?: number) => void;
      onError: (err: unknown) => void;
    }
  ): LiveTransportConnection {
    this.handlers = handlers;
    this.open = true;
    queueMicrotask(() => {
      if (this.open) handlers.onOpen();
    });
    return {
      send: (payload: string) => {
        if (this.open) this.sentPayloads.push(payload);
      },
      close: () => {
        this.open = false;
      },
      isOpen: () => this.open
    };
  }

  public emitServerMessage(payload: Record<string, unknown>): void {
    this.handlers?.onMessage(JSON.stringify(payload));
  }
}

class FakeLiveAudioIO implements LiveAudioIOPort {
  public playing = false;
  public interruptCount = 0;

  public async startCapture(
    _onFrame: (pcm: string, metrics?: MicrophoneMetrics) => void,
    _onLevel: (db: number) => void
  ): Promise<void> {}

  public stopCapture(): void {}
  public setMuted(_muted: boolean): void {}
  public enqueuePcm(_pcm: string): void {
    this.playing = true;
  }
  public interruptPlayout(): void {
    this.interruptCount++;
    this.playing = false;
  }
  public notifyTurnComplete(): void {}
  public handlePlayoutFinished(_cb: () => void): void {}
  public isPlaying(): boolean {
    return this.playing;
  }
  public clearPlayout(): void {
    this.playing = false;
  }
}

// ============================================================================
// T3 Section 1: Per-Revision Spoiler Shield Isolation
// ============================================================================
function testPerRevisionSpoilerIsolation(): void {
  console.log('\n[T3.1] Per-Revision Spoiler Shield Isolation');
  const store = useAppStore.getState();
  store.clearCodeRevisions();

  store.setWhiteboardState({
    action: 'write',
    title: 'ArchUnit Solution Draft',
    language: 'java',
    code: 'classes().that().resideInAPackage("..billing..")',
    spoilerShield: {
      flagged: true,
      similarityPercent: 78,
      reason: 'Совпадение с эталонным правилом ArchUnit'
    }
  });

  const s1 = useAppStore.getState();
  assert.strictEqual(s1.codeRevisions.length, 1);
  const v1 = s1.codeRevisions[0];
  assert.strictEqual(v1.spoilerShield?.flagged, true);
  assert.strictEqual(v1.spoilerShield?.similarityPercent, 78);
  assert.notStrictEqual(v1.spoilerShield?.revealedByUser, true, 'v1 must start blurred by default');
  assert.notStrictEqual(
    selectActiveWhiteboardArtifact(s1)?.spoilerShield?.revealedByUser,
    true,
    'Active artifact for v1 must start blurred'
  );

  // Reveal ONLY v1
  s1.revealWhiteboardRevision(v1.id);
  const s1Revealed = useAppStore.getState();
  assert.strictEqual(s1Revealed.codeRevisions[0].spoilerShield?.revealedByUser, true, 'v1 must be unblurred');
  assert.strictEqual(s1Revealed.activeWhiteboardState?.spoilerShield?.revealedByUser, true);

  // Emit v2 flagged: must NOT inherit revealedByUser from v1
  s1Revealed.setWhiteboardState({
    action: 'write',
    title: 'ArchUnit Refined Draft',
    language: 'java',
    code: 'noClasses().that().resideInAPackage("..billing..").should().dependOnClassesThat()',
    spoilerShield: {
      flagged: true,
      similarityPercent: 85
    }
  });

  const s2 = useAppStore.getState();
  assert.strictEqual(s2.codeRevisions.length, 2);
  const v1After = s2.codeRevisions[0];
  const v2 = s2.codeRevisions[1];
  assert.strictEqual(v1After.spoilerShield?.revealedByUser, true, 'v1 must remain unblurred');
  assert.strictEqual(v2.spoilerShield?.flagged, true, 'v2 must be flagged');
  assert.notStrictEqual(v2.spoilerShield?.revealedByUser, true, 'v2 MUST render blurred by default');
  assert.notStrictEqual(
    s2.activeWhiteboardState?.spoilerShield?.revealedByUser,
    true,
    'Active whiteboard for v2 MUST render blurred'
  );

  // Switching back to v1 keeps v1 revealed; switching to v2 stays blurred
  s2.setActiveRevision(v1After.id);
  assert.strictEqual(useAppStore.getState().activeWhiteboardState?.spoilerShield?.revealedByUser, true);
  s2.setActiveRevision(v2.id);
  assert.notStrictEqual(useAppStore.getState().activeWhiteboardState?.spoilerShield?.revealedByUser, true);

  // Same code with flipped flagged bit must NOT be deduplicated away
  useAppStore.getState().setWhiteboardState({
    action: 'write',
    title: 'Same Code Flagged Flip',
    language: 'java',
    code: v2.code,
    spoilerShield: { flagged: false, similarityPercent: 12 }
  });
  assert.strictEqual(useAppStore.getState().codeRevisions.length, 3, 'Flag state change must create revision');

  // Direct activeWhiteboardState fallback ('__active__') reveal when codeRevisions is empty
  useAppStore.getState().clearCodeRevisions();
  useAppStore.setState({
    activeWhiteboardState: {
      action: 'write',
      title: 'Fallback Board',
      language: 'java',
      code: 'class Fallback {}',
      spoilerShield: { flagged: true, similarityPercent: 64 }
    }
  });
  useAppStore.getState().revealWhiteboardRevision('__active__');
  assert.strictEqual(useAppStore.getState().activeWhiteboardState?.spoilerShield?.revealedByUser, true);

  useAppStore.getState().clearCodeRevisions();
  console.log('  ✅ Passed: per-revision spoiler isolation, non-inheritance & fallback reveal verified');
}

// ============================================================================
// T3 Section 2: Voice-Native Spoiler Regeneration & Text Fallback
// ============================================================================
async function testVoiceSpoilerRegeneration(): Promise<void> {
  console.log('\n[T3.2] Voice-Native Spoiler Regeneration & Disconnected Fallback');

  // Case A: Connected & AI speaking -> handleInteraction strictly BEFORE sendTextMessage
  {
    const callOrder: string[] = [];
    let capturedPrompt = '';
    let capturedDisplay = '';
    const res = regenerateWhiteboardWithVoice({
      isConnected: true,
      isAiSpeaking: true,
      isPauseHolding: false,
      handleInteraction: () => callOrder.push('barge_in'),
      sendTextMessage: (text, displayText) => {
        callOrder.push('send_text');
        capturedPrompt = text;
        capturedDisplay = displayText || '';
      },
      artifactTitle: 'Package Slices',
      language: 'java',
      similarityPercent: 80
    });

    assert.strictEqual(res.mode, 'voice');
    assert.strictEqual(res.bargedIn, true);
    assert.deepStrictEqual(callOrder, ['barge_in', 'send_text']);
    assert.ok(capturedPrompt.includes('com.example.shop.orders'), 'Prompt must request unrelated domain analogy');
    assert.ok(capturedPrompt.includes('TODO'), 'Prompt must mention TODO skeleton option');
    assert.ok(capturedDisplay.length > 0);
  }

  // Case B: Connected & pause-holding -> handleInteraction strictly BEFORE sendTextMessage
  {
    const callOrder: string[] = [];
    const res = regenerateWhiteboardWithVoice({
      isConnected: true,
      isAiSpeaking: false,
      isPauseHolding: true,
      handleInteraction: () => callOrder.push('barge_in'),
      sendTextMessage: () => callOrder.push('send_text')
    });
    assert.strictEqual(res.mode, 'voice');
    assert.strictEqual(res.bargedIn, true);
    assert.deepStrictEqual(callOrder, ['barge_in', 'send_text']);
  }

  // Case C: Real NativeLiveVoiceEngine wire order (barge_in frame before clientContent turn)
  {
    const transport = new FakeLiveTransport();
    const audio = new FakeLiveAudioIO();
    const engine = new NativeLiveVoiceEngine({} as VoiceEngineCallbacks, { transport, audio });
    await engine.connect({
      sessionId: 'spec70_regen_sess',
      questionId: 'REV-06',
      sessionType: 'tutor',
      topic: 'ArchUnit',
      turnMode: 'auto',
      isResumed: true
    });
    await new Promise((r) => setTimeout(r, 10));
    transport.emitServerMessage({ setupComplete: true });
    transport.emitServerMessage({
      serverContent: { modelTurn: { parts: [{ inlineData: { data: 'AAAA' } }] } }
    });
    assert.strictEqual(engine.getState(), 'AI_SPEAKING');

    const sentBefore = transport.sentPayloads.length;
    regenerateWhiteboardWithVoice({
      isConnected: true,
      isAiSpeaking: true,
      isPauseHolding: false,
      handleInteraction: () => engine.dispatch({ type: 'CENTRAL_ACTION' }),
      sendTextMessage: (text, displayText) => engine.dispatch({ type: 'SEND_TEXT', text, displayText }),
      artifactTitle: 'ArchUnit',
      language: 'java'
    });

    const newFrames = transport.sentPayloads.slice(sentBefore).map((raw) => JSON.parse(raw));
    assert.strictEqual(audio.interruptCount, 1, 'Audio playout must be interrupted');
    assert.strictEqual(newFrames.length, 2, 'Must transmit barge_in followed by clientContent on same WS');
    assert.strictEqual(newFrames[0].type, 'barge_in');
    assert.ok(newFrames[1].clientContent?.turns?.[0]?.parts?.[0]?.text.includes('com.example.shop.orders'));
    assert.strictEqual(engine.getSnapshot().internalState, 'COMMITTING');

    // Delayed backend barge_in echo ({ serverContent: { interrupted: true } }) MUST NOT prematurely unlock COMMITTING
    transport.emitServerMessage({ serverContent: { interrupted: true } });
    assert.strictEqual(
      engine.getSnapshot().internalState,
      'COMMITTING',
      'Stale interrupted echo must not cancel newly committed regen turn'
    );

    // Pause-holding / COMMITTING recovery via CENTRAL_ACTION must also send barge_in
    const pauseBefore = transport.sentPayloads.length;
    regenerateWhiteboardWithVoice({
      isConnected: true,
      isAiSpeaking: false,
      isPauseHolding: true,
      handleInteraction: () => engine.dispatch({ type: 'CENTRAL_ACTION' }),
      sendTextMessage: (text, displayText) => engine.dispatch({ type: 'SEND_TEXT', text, displayText }),
      artifactTitle: 'ArchUnit',
      language: 'java'
    });
    const pauseFrames = transport.sentPayloads.slice(pauseBefore).map((raw) => JSON.parse(raw));
    assert.strictEqual(pauseFrames.length, 2);
    assert.strictEqual(pauseFrames[0].type, 'barge_in');
    assert.ok(pauseFrames[1].clientContent?.turns?.[0]?.parts?.[0]?.text);
    engine.disconnect();
  }

  // Case D: Disconnected voice -> fallback to usePracticeTutorStore.sendMessage in activeContext
  {
    const fakeTransport = new FakeTutorTransport();
    const tutorStore = createPracticeTutorStore(fakeTransport);
    const activeCtx: TutorActiveContext = normalizePracticeContext({
      kataId: 'rev_06',
      kataTitle: 'REV-06: ArchUnit Package Slices',
      kataCategory: 'testing',
      persona: 'middle_scaffold',
      assistanceLevel: 2
    });
    tutorStore.getState().setActiveContext(activeCtx);

    const res = regenerateWhiteboardWithVoice({
      isConnected: false,
      isAiSpeaking: false,
      isPauseHolding: false,
      handleInteraction: () => {
        throw new Error('Should not call handleInteraction when disconnected');
      },
      sendTextMessage: () => {
        throw new Error('Should not call sendTextMessage when disconnected');
      },
      getTutorStoreState: () => tutorStore.getState()
    });

    await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual(res.mode, 'text');
    assert.strictEqual(fakeTransport.sentChats.length, 1);
    assert.strictEqual(fakeTransport.sentChats[0].context?.entityId, 'rev_06');
  }

  console.log('  ✅ Passed: voice barge_in + sendTextMessage wire order and text fallback verified');
}

// ============================================================================
// T3 Section 3: Voice Auto-Tab Focus, Unread Indicator & Single Store Owner
// ============================================================================
function testVoiceAutoTabAndSingleOwner(): void {
  console.log('\n[T3.3] Voice Auto-Tab Focus, Unread Indicator & Single setWhiteboardState Owner');

  // Reset stores
  useAppStore.getState().clearCodeRevisions();
  usePracticeTutorStore.setState({
    modality: 'voice',
    draftInput: '',
    rightDockTab: 'tutor',
    isOpen: false,
    isCopilotStealth: false
  });

  // Case A: Voice mode + empty draftInput -> auto-switch to 'whiteboard' & open dock
  const r1 = handleVoiceWhiteboardArrival({
    action: 'write',
    title: 'Order Analogy',
    language: 'java',
    code: 'package com.example.shop.orders;'
  });
  assert.strictEqual(r1.autoSwitched, true);
  assert.strictEqual(r1.markedUnread, false);
  assert.strictEqual(usePracticeTutorStore.getState().rightDockTab, 'whiteboard');
  assert.strictEqual(usePracticeTutorStore.getState().isOpen, true);
  assert.strictEqual(useAppStore.getState().hasUnreadWhiteboard, false);

  // Case B: User is typing in draftInput on 'tutor' tab -> suppress switch & set unread dot
  usePracticeTutorStore.setState({
    modality: 'voice',
    draftInput: 'Почему тест падает на...',
    rightDockTab: 'tutor',
    isOpen: true,
    isCopilotStealth: false
  });
  const r2 = handleVoiceWhiteboardArrival({
    action: 'write',
    title: 'Second Artifact',
    language: 'java',
    code: 'class Analogy {}'
  });
  assert.strictEqual(r2.autoSwitched, false);
  assert.strictEqual(r2.markedUnread, true);
  assert.strictEqual(usePracticeTutorStore.getState().rightDockTab, 'tutor', 'Must not steal focus while typing');
  assert.strictEqual(useAppStore.getState().hasUnreadWhiteboard, true, 'Must set unread dot');

  useAppStore.getState().markWhiteboardRead();
  assert.strictEqual(useAppStore.getState().hasUnreadWhiteboard, false);

  // Case C: Single setWhiteboardState owner check
  const origSetWhiteboardState = useAppStore.getState().setWhiteboardState;
  let writeCount = 0;
  useAppStore.setState({
    setWhiteboardState: ((wb: any) => {
      writeCount++;
      origSetWhiteboardState(wb);
    }) as any
  });
  try {
    handleVoiceWhiteboardArrival({
      action: 'write',
      title: 'Check Single Owner',
      language: 'java',
      code: 'class SingleOwner {}'
    });
    assert.strictEqual(writeCount, 0, 'Coordinator MUST NOT call setWhiteboardState directly (useLiveVoiceSession owns it)');
  } finally {
    useAppStore.setState({ setWhiteboardState: origSetWhiteboardState });
  }

  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const practiceVoiceCtxSrc = fs.readFileSync(
    path.resolve(testDir, '../src/components/practice/tutor/PracticeVoiceContext.tsx'),
    'utf-8'
  );
  assert.strictEqual(
    practiceVoiceCtxSrc.includes('.setWhiteboardState('),
    false,
    'PracticeVoiceContext must not contain duplicate setWhiteboardState writes'
  );

  // Also verify WhiteboardSpoilerOverlay carries required testids and Russian copy
  const overlaySrc = fs.readFileSync(
    path.resolve(testDir, '../src/components/WhiteboardSpoilerOverlay.tsx'),
    'utf-8'
  );
  assert.ok(overlaySrc.includes('data-testid="spoiler-reveal-btn"'));
  assert.ok(overlaySrc.includes('data-testid="spoiler-regen-btn"'));
  assert.ok(overlaySrc.includes('Открыть'));
  assert.ok(overlaySrc.includes('Переделать без спойлера'));

  const dockSrc = fs.readFileSync(
    path.resolve(testDir, '../src/components/practice/tutor/PracticeCopilotDock.tsx'),
    'utf-8'
  );
  assert.ok(dockSrc.includes('data-testid="whiteboard-unread-dot"'));

  useAppStore.getState().clearCodeRevisions();
  console.log('  ✅ Passed: voice auto-tab focus, unread dot, and single setWhiteboardState owner verified');
}

function installLocalStorageShim(): {
  store: Map<string, string>;
  restore: () => void;
} {
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const store = new Map<string, string>();
  const shim: Storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    }
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: shim,
    configurable: true,
    writable: true
  });
  return {
    store,
    restore: () => {
      if (prevDescriptor) {
        Object.defineProperty(globalThis, 'localStorage', prevDescriptor);
      } else {
        delete (globalThis as any).localStorage;
      }
    }
  };
}

// ============================================================================
// T4 Section 4: Per-Task Persistent Boards, Tenant Isolation, 7d TTL & 50-LRU
// ============================================================================
function testTaskWhiteboardStorageAndHydration(): void {
  console.log('\n[T4.1] Per-Task Persistent Boards, Tenant Isolation, 7d TTL & 50-Entry LRU Cap');
  const { store, restore } = installLocalStorageShim();

  try {
    const appStore = useAppStore.getState();
    const baseNow = Date.now();
    const DAY_MS = 24 * 60 * 60 * 1000;

    // 1. Task A -> Task B -> Task A switching restores each board + spoilerShield.revealedByUser
    appStore.hydrateTaskWhiteboard('user_1', 'practice:rev_06', baseNow);
    appStore.setWhiteboardState({
      action: 'write',
      title: 'Task A ArchUnit',
      language: 'java',
      code: 'classes().that().resideInAPackage("..orders..")',
      spoilerShield: { flagged: true, similarityPercent: 78, reason: 'Spoiler A' }
    });
    const revA1 = useAppStore.getState().codeRevisions[0];
    assert.ok(revA1, 'Task A revision must exist');
    appStore.revealWhiteboardRevision(revA1.id);
    assert.strictEqual(useAppStore.getState().activeWhiteboardState?.spoilerShield?.revealedByUser, true);

    appStore.hydrateTaskWhiteboard('user_1', 'incidents:bug_42', baseNow + 1000);
    assert.strictEqual(useAppStore.getState().codeRevisions.length, 0);
    assert.strictEqual(useAppStore.getState().activeWhiteboardState, null);
    assert.strictEqual(useAppStore.getState().isWhiteboardOpen, false);

    appStore.setWhiteboardState({
      action: 'write',
      title: 'Task B NPE Fix',
      language: 'java',
      code: 'Objects.requireNonNull(order);',
      spoilerShield: { flagged: true, similarityPercent: 84, reason: 'Spoiler B' }
    });
    const revB1 = useAppStore.getState().codeRevisions[0];
    assert.notStrictEqual(revB1.spoilerShield?.revealedByUser, true);

    // Switch back to Task A within 7d
    appStore.hydrateTaskWhiteboard('user_1', 'practice:rev_06', baseNow + 2 * DAY_MS);
    const restoredA = useAppStore.getState();
    assert.strictEqual(restoredA.codeRevisions.length, 1);
    assert.strictEqual(restoredA.codeRevisions[0].id, revA1.id);
    assert.strictEqual(restoredA.activeRevisionId, revA1.id);
    assert.strictEqual(restoredA.activeWhiteboardState?.title, 'Task A ArchUnit');
    assert.strictEqual(restoredA.codeRevisions[0].spoilerShield?.revealedByUser, true);
    assert.strictEqual(restoredA.activeWhiteboardState?.spoilerShield?.revealedByUser, true);
    assert.strictEqual(restoredA.isWhiteboardOpen, true);

    // Switch back to Task B within 7d -> remains blurred
    appStore.hydrateTaskWhiteboard('user_1', 'incidents:bug_42', baseNow + 2 * DAY_MS + 500);
    const restoredB = useAppStore.getState();
    assert.strictEqual(restoredB.codeRevisions.length, 1);
    assert.strictEqual(restoredB.codeRevisions[0].id, revB1.id);
    assert.notStrictEqual(restoredB.codeRevisions[0].spoilerShield?.revealedByUser, true);
    assert.notStrictEqual(restoredB.activeWhiteboardState?.spoilerShield?.revealedByUser, true);

    // 2. Leaving a task (entityKey = null) clears in-memory state WITHOUT wiping localStorage
    appStore.hydrateTaskWhiteboard('user_1', null);
    const clearedMem = useAppStore.getState();
    assert.strictEqual(clearedMem.codeRevisions.length, 0);
    assert.strictEqual(clearedMem.activeRevisionId, null);
    assert.strictEqual(clearedMem.activeWhiteboardState, null);
    assert.strictEqual(clearedMem.isWhiteboardOpen, false);
    assert.strictEqual(clearedMem.activeWhiteboardEntityKey, null);

    const persistedUser1 = JSON.parse(store.get(getStorageKey('user_1')) || '{}');
    assert.ok(persistedUser1['practice:rev_06'], 'Task A must remain persisted after leaving task');
    assert.ok(persistedUser1['incidents:bug_42'], 'Task B must remain persisted after leaving task');

    // 3. Cross-tenant userId isolation (user_1 vs user_2 vs anonymous vs default_user)
    assert.strictEqual(getStorageKey(null), 'interview_tutor.task_whiteboard.v1:anonymous');
    assert.strictEqual(getStorageKey(undefined), 'interview_tutor.task_whiteboard.v1:anonymous');
    assert.strictEqual(getStorageKey('   '), 'interview_tutor.task_whiteboard.v1:anonymous');
    assert.strictEqual(getStorageKey('default_user'), 'interview_tutor.task_whiteboard.v1:default_user');
    assert.strictEqual(getStorageKey('user_1'), 'interview_tutor.task_whiteboard.v1:user_1');
    assert.strictEqual(getStorageKey('user_2'), 'interview_tutor.task_whiteboard.v1:user_2');

    for (const tenant of ['user_1', 'user_2', 'anonymous', 'default_user']) {
      appStore.hydrateTaskWhiteboard(tenant, 'sql_arena:sql_01', baseNow);
      appStore.setWhiteboardState({
        action: 'write',
        title: `SQL_${tenant}`,
        language: 'sql',
        code: `SELECT '${tenant}';`
      });
    }
    for (const tenant of ['user_1', 'user_2', 'anonymous', 'default_user']) {
      appStore.hydrateTaskWhiteboard(tenant, 'sql_arena:sql_01', baseNow + 100);
      assert.strictEqual(useAppStore.getState().activeWhiteboardState?.code, `SELECT '${tenant}';`);
    }

    // 4. 7-Day TTL eviction & refresh-on-access + malformed entry cleanup
    const t0 = 1_750_000_000_000;
    saveTaskWhiteboardEntry(
      'user_ttl',
      'practice_tx:tx_09',
      {
        codeRevisions: [
          { id: 'tx_r1', index: 1, title: 'Tx C', language: 'java', code: '// tx', timestamp: t0, author: 'ai' }
        ],
        activeRevisionId: 'tx_r1',
        activeWhiteboardState: { action: 'write', title: 'Tx C', language: 'java', code: '// tx' }
      },
      t0
    );
    saveTaskWhiteboardEntry(
      'user_ttl',
      'practice:rev_06',
      {
        codeRevisions: [
          { id: 'a_r1', index: 1, title: 'Task A', language: 'java', code: '// alive', timestamp: t0, author: 'ai' }
        ],
        activeRevisionId: 'a_r1',
        activeWhiteboardState: { action: 'write', title: 'Task A', language: 'java', code: '// alive' }
      },
      t0
    );
    // Inject malformed entry & corrupted revision element into storage to ensure read-time pruning removes them
    const ttlRaw = JSON.parse(store.get(getStorageKey('user_ttl')) || '{}');
    ttlRaw['corrupt:bad'] = { entityKey: 'corrupt:bad', lastOpenedAt: 'NaN' };
    ttlRaw['corrupt:rev_arr'] = {
      entityKey: 'corrupt:rev_arr',
      lastOpenedAt: t0,
      codeRevisions: [null, { id: 123 }],
      activeRevisionId: null,
      activeWhiteboardState: null
    };
    store.set(getStorageKey('user_ttl'), JSON.stringify(ttlRaw));

    // Access Task A at day 5 -> refreshes lastOpenedAt to t0 + 5d
    const refreshedA = hydrateTaskWhiteboardEntry('user_ttl', 'practice:rev_06', t0 + 5 * DAY_MS);
    assert.ok(refreshedA);
    assert.strictEqual(refreshedA?.lastOpenedAt, t0 + 5 * DAY_MS);

    const tExpired = t0 + TASK_WHITEBOARD_TTL_MS + 1;
    appStore.hydrateTaskWhiteboard('user_ttl', 'practice_tx:tx_09', tExpired);
    assert.strictEqual(useAppStore.getState().codeRevisions.length, 0, 'Expired Task C must start empty');
    assert.strictEqual(useAppStore.getState().activeWhiteboardState, null);

    const prunedRaw = JSON.parse(store.get(getStorageKey('user_ttl')) || '{}');
    assert.strictEqual(prunedRaw['practice_tx:tx_09'], undefined, 'Expired Task C must be evicted on read');
    assert.strictEqual(prunedRaw['corrupt:bad'], undefined, 'Malformed entry must be pruned on read');
    assert.strictEqual(prunedRaw['corrupt:rev_arr'], undefined, 'Corrupted codeRevisions element entry must be pruned on read');
    assert.ok(prunedRaw['practice:rev_06'], 'Refreshed Task A must survive');

    appStore.hydrateTaskWhiteboard('user_ttl', 'practice:rev_06', tExpired);
    assert.strictEqual(useAppStore.getState().codeRevisions.length, 1, 'Refreshed Task A must restore');
    assert.strictEqual(useAppStore.getState().activeWhiteboardState?.code, '// alive');

    // 5. 50-entry LRU cap per tenant
    for (let i = 1; i <= 55; i++) {
      const key = `practice:lru_${String(i).padStart(2, '0')}`;
      saveTaskWhiteboardEntry(
        'user_lru',
        key,
        {
          codeRevisions: [
            { id: `r_${i}`, index: 1, title: `v${i}`, language: 'java', code: `// ${i}`, timestamp: t0, author: 'ai' }
          ],
          activeRevisionId: `r_${i}`,
          activeWhiteboardState: { action: 'write', title: `v${i}`, language: 'java', code: `// ${i}` }
        },
        t0 + i * 1000
      );
    }
    const lruMap = loadTaskWhiteboardMap('user_lru', t0 + 60_000);
    assert.strictEqual(Object.keys(lruMap).length, MAX_TASK_WHITEBOARDS);
    for (let i = 1; i <= 5; i++) {
      assert.strictEqual(lruMap[`practice:lru_${String(i).padStart(2, '0')}`], undefined, `lru_0${i} evicted`);
    }
    for (let i = 6; i <= 55; i++) {
      assert.ok(lruMap[`practice:lru_${String(i).padStart(2, '0')}`], `lru_${i} retained`);
    }

    // Touch lru_06 -> becomes MRU -> adding lru_56 evicts lru_07 instead of lru_06
    hydrateTaskWhiteboardEntry('user_lru', 'practice:lru_06', t0 + 70_000);
    saveTaskWhiteboardEntry(
      'user_lru',
      'practice:lru_56',
      {
        codeRevisions: [],
        activeRevisionId: null,
        activeWhiteboardState: { action: 'write', title: 'v56', language: 'java', code: '// 56' }
      },
      t0 + 71_000
    );
    const lruAfterTouch = loadTaskWhiteboardMap('user_lru', t0 + 72_000);
    assert.strictEqual(Object.keys(lruAfterTouch).length, MAX_TASK_WHITEBOARDS);
    assert.ok(lruAfterTouch['practice:lru_06'], 'Touched lru_06 must survive LRU eviction');
    assert.strictEqual(lruAfterTouch['practice:lru_07'], undefined, 'Oldest untouched lru_07 must be evicted');

    appStore.hydrateTaskWhiteboard(null, null);
    console.log('  ✅ Passed: per-task persistence, tenant isolation, 7d TTL & 50-entry LRU cap verified');
  } finally {
    useAppStore.getState().hydrateTaskWhiteboard(null, null);
    restore();
  }
}

async function runTests(): Promise<void> {
  console.log('🧪 Running Spec 70 Whiteboard Spoiler Shield & Storage Contract Tests...');
  testPerRevisionSpoilerIsolation();
  await testVoiceSpoilerRegeneration();
  testVoiceAutoTabAndSingleOwner();
  testTaskWhiteboardStorageAndHydration();
  console.log('\n🎉 ALL SPEC 70 WHITEBOARD SPOILER SHIELD & STORAGE CONTRACT TESTS PASSED!\n');
}

runTests().catch((err) => {
  console.error('\n❌ Spec 70 contract test failed:', err);
  process.exit(1);
});
