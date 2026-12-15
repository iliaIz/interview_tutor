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
    engine.disconnect();
  }

  // Case D: Disconnected voice -> fallback to usePracticeTutorStore.sendMessage in activeContext
  {
    const fakeTransport = new FakeTutorTransport();
    const tutorStore = createPracticeTutorStore(fakeTransport);
    const activeCtx: TutorActiveContext = normalizePracticeContext({
      arena: 'practice',
      entityId: 'rev_06',
      entityTitle: 'REV-06: ArchUnit Package Slices',
      domain: 'testing',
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

async function runTests(): Promise<void> {
  console.log('🧪 Running Spec 70 Whiteboard Spoiler Shield & Storage Contract Tests...');
  testPerRevisionSpoilerIsolation();
  await testVoiceSpoilerRegeneration();
  testVoiceAutoTabAndSingleOwner();
  console.log('\n🎉 ALL SPEC 70 WHITEBOARD SPOILER SHIELD CONTRACT TESTS PASSED!\n');
}

runTests().catch((err) => {
  console.error('\n❌ Spec 70 contract test failed:', err);
  process.exit(1);
});
