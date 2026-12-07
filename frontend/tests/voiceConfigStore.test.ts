/**
 * voiceConfigStore.test.ts
 * Spec 59 Contract Test Suite:
 * - 10-key legacy localStorage migration into 'interview_voice_config_v2'
 * - Zustand store updateConfig / setConfig / applyProfile / explicitLiveModel
 * - fetchRuntimeConfig discovery & explicitLiveModel preservation
 * - Node non-DOM safety (window / localStorage undefined)
 * - Cross-tab StorageEvent synchronization via handleStorageSync
 */

import assert from 'assert';
import { createJSONStorage } from 'zustand/middleware';
import { useAppStore } from '../src/store/useAppStore';
import {
  VOICE_CONFIG_STORAGE_KEY,
  StoragePort,
  migrateLegacyVoiceConfig
} from '../src/services/voiceConfigStorage';
import {
  createVoiceConfigStore,
  handleStorageSync,
  useVoiceConfigStore
} from '../src/store/useVoiceConfigStore';
import { resolveLiveSessionConfig } from '../src/audio/voiceConfigResolver';
import { buildLiveVoiceWebSocketUrl } from '../src/audio/LiveTransportSupervisor';
import type { RuntimeVoiceConfig } from '../src/config/voiceDefaults';

class InMemoryStorage implements StoragePort {
  public map = new Map<string, string>();
  public setCalls = 0;

  constructor(initial: Record<string, string> = {}) {
    for (const [k, v] of Object.entries(initial)) {
      this.map.set(k, v);
    }
  }

  public getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  public setItem(key: string, value: string): void {
    this.setCalls++;
    this.map.set(key, value);
  }
}

async function runVoiceConfigStoreTests() {
  console.log('\n=========================================================================');
  console.log('🧪 SPEC 59 VOICE CONFIG STORE & LEGACY MIGRATION CONTRACT TESTS');
  console.log('=========================================================================\n');

  // [Test 1] 10-Key Legacy localStorage Migration into 'interview_voice_config_v2'
  console.log('[Test 1] 10-Key Legacy localStorage Migration');
  {
    const legacyStorage = new InMemoryStorage({
      interview_prep_active_config_v1: JSON.stringify({
        strategy: 'socratic_tutoring',
        voice: 'Fenrir',
        maxProbes: 5,
        deepDive: false,
        liveCoaching: true
      }),
      interview_user_gender: 'male',
      interview_turn_mode: 'auto',
      interview_live_model: 'gemini-live-thinking-v3',
      interview_live_model_explicit: 'true',
      interview_vad_pause_ms: '1200',
      interview_silence_clarification: 'true',
      interview_always_show_preflight: 'true',
      interview_study_modality: 'text',
      interview_strictness_level: 'hardcore'
    });

    const migrated = migrateLegacyVoiceConfig(legacyStorage);
    assert.strictEqual(migrated.strategy, 'socratic_tutoring', 'Folds v1 strategy');
    assert.strictEqual(migrated.voice, 'Fenrir', 'Folds v1 voice');
    assert.strictEqual(migrated.maxProbes, 5, 'Folds v1 maxProbes');
    assert.strictEqual(migrated.deepDive, false, 'Folds v1 deepDive');
    assert.strictEqual(migrated.liveCoaching, true, 'Folds v1 liveCoaching');
    assert.strictEqual(migrated.userGender, 'male', 'Folds interview_user_gender');
    assert.strictEqual(migrated.turnMode, 'auto', 'Folds interview_turn_mode');
    assert.strictEqual(migrated.liveModel, 'gemini-live-thinking-v3', 'Folds explicit interview_live_model');
    assert.strictEqual(migrated.vadPauseMs, 1200, 'Folds interview_vad_pause_ms');
    assert.strictEqual(migrated.enableSilenceClarification, true, 'Folds interview_silence_clarification');
    assert.strictEqual(migrated.alwaysShowPreflight, true, 'Folds interview_always_show_preflight');
    assert.strictEqual(migrated.studyModality, 'text', 'Folds interview_study_modality');
    assert.strictEqual(migrated.strictness, 'hardcore', 'Folds interview_strictness_level');

    const persistedRaw = legacyStorage.getItem(VOICE_CONFIG_STORAGE_KEY);
    assert.ok(persistedRaw, 'Persists migrated payload into interview_voice_config_v2');
    const persistedParsed = JSON.parse(persistedRaw!);
    assert.strictEqual(persistedParsed.explicitLiveModel, true, 'Preserves explicitLiveModel flag');
    assert.strictEqual(persistedParsed.config.turnMode, 'auto', 'Persisted v2 config retains turnMode');

    // When explicit flag is false, fallback runtime default model wins over stale model
    const nonExplicitStorage = new InMemoryStorage({
      interview_live_model: 'gemini-live-v2',
      interview_live_model_explicit: 'false',
      interview_turn_mode: 'auto'
    });
    const fallbackMigrated = migrateLegacyVoiceConfig(nonExplicitStorage, {
      liveModel: 'gemini-runtime-default'
    });
    assert.strictEqual(
      fallbackMigrated.liveModel,
      'gemini-runtime-default',
      'Non-explicit model yields to fallbackDefaults.liveModel'
    );

    // When v2 key already exists, legacy keys do NOT overwrite v2
    const v2Storage = new InMemoryStorage({
      [VOICE_CONFIG_STORAGE_KEY]: JSON.stringify({
        version: 2,
        explicitLiveModel: true,
        config: { strategy: 'adaptive_probing', voice: 'Aoede', maxProbes: 2, turnMode: 'manual' }
      }),
      interview_turn_mode: 'auto',
      interview_user_gender: 'male'
    });
    const existingV2 = migrateLegacyVoiceConfig(v2Storage);
    assert.strictEqual(existingV2.voice, 'Aoede', 'Existing v2 config takes precedence over legacy keys');
    assert.strictEqual(existingV2.turnMode, 'manual', 'Existing v2 turnMode not overwritten by legacy');
    console.log('  ✅ Passed: 10-key migration & v2 precedence');
  }

  // [Test 2] Store State Updates & Profile Application (Zero Side-Effect Updaters)
  console.log('\n[Test 2] updateConfig, setConfig, applyProfile');
  {
    const mem = new InMemoryStorage();
    const store = createVoiceConfigStore(mem);

    store.getState().updateConfig({ turnMode: 'auto', vadPauseMs: 2400, strictness: 'hardcore' });
    assert.strictEqual(store.getState().config.turnMode, 'auto', 'updateConfig updates turnMode');
    assert.strictEqual(store.getState().config.vadPauseMs, 2400, 'updateConfig updates vadPauseMs');
    assert.strictEqual(store.getState().config.strictness, 'hardcore', 'updateConfig updates strictness');
    assert.strictEqual(store.getState().explicitLiveModel, false, 'Non-model patch preserves explicitLiveModel=false');

    const storedAfterUpdate = JSON.parse(mem.getItem(VOICE_CONFIG_STORAGE_KEY)!);
    assert.strictEqual(storedAfterUpdate.config.vadPauseMs, 2400, 'Persisted v2 reflects updateConfig');

    store.getState().updateConfig({ liveModel: 'gemini-live-v2' });
    assert.strictEqual(store.getState().explicitLiveModel, true, 'Model patch flips explicitLiveModel=true');

    store.getState().applyProfile('preset_soft_mentor');
    assert.strictEqual(store.getState().config.strategy, 'socratic_tutoring', 'applyProfile updates strategy');
    assert.strictEqual(store.getState().config.voice, 'Kore', 'applyProfile updates voice');
    assert.strictEqual(store.getState().config.turnMode, 'auto', 'applyProfile preserves turnMode');
    console.log('  ✅ Passed: updateConfig & applyProfile');
  }

  // [Test 3] fetchRuntimeConfig Discovery & Explicit Model Preservation
  console.log('\n[Test 3] fetchRuntimeConfig & Explicit Model Preservation');
  {
    const runtimePayload: RuntimeVoiceConfig = {
      models: {
        defaultLiveModel: 'gemini-live-next',
        supportedLiveModels: ['gemini-live-next', 'gemini-live-v3', 'gemini-live-v2']
      },
      vad: { minMs: 500, maxMs: 2500, presetsMs: [800, 1200, 1800, 2400] },
      defaults: { voice: 'Aoede', turnMode: 'auto', vadPauseMs: 1800 }
    };

    const autoStore = createVoiceConfigStore(new InMemoryStorage());
    const fetched = await autoStore.getState().fetchRuntimeConfig(async () => runtimePayload);
    assert.strictEqual(fetched?.models.defaultLiveModel, 'gemini-live-next', 'fetchRuntimeConfig returns payload');
    assert.strictEqual(
      autoStore.getState().runtimeConfig?.models.defaultLiveModel,
      'gemini-live-next',
      'Store populates runtimeConfig'
    );
    assert.strictEqual(
      autoStore.getState().config.liveModel,
      'gemini-live-next',
      'Non-explicit liveModel adopts runtime defaultLiveModel'
    );

    const pinnedStore = createVoiceConfigStore(new InMemoryStorage());
    pinnedStore.getState().setExplicitLiveModel(true);
    pinnedStore.getState().updateConfig({ liveModel: 'gemini-live-v2' });
    await pinnedStore.getState().fetchRuntimeConfig(async () => runtimePayload);
    assert.strictEqual(
      pinnedStore.getState().config.liveModel,
      'gemini-live-v2',
      'Explicitly pinned liveModel is NOT overwritten by runtime default'
    );

    const failed = await autoStore.getState().fetchRuntimeConfig(async () => {
      throw new Error('network down');
    });
    assert.strictEqual(failed, null, 'fetchRuntimeConfig handles fetcher errors gracefully');
    console.log('  ✅ Passed: fetchRuntimeConfig & explicit preference guard');
  }

  // [Test 4] Node Non-DOM Safety (window / localStorage undefined)
  console.log('\n[Test 4] Node Non-DOM Safety');
  {
    assert.strictEqual(typeof window, 'undefined', 'Running in Node without window');
    assert.strictEqual(typeof localStorage, 'undefined', 'Running in Node without localStorage');

    const state = useVoiceConfigStore.getState();
    assert.ok(state.config.voice, 'Module singleton useVoiceConfigStore hydrates safely in Node');

    assert.strictEqual(state.config.announceStallRecovery, false, 'announceStallRecovery defaults to false (silent seamless reconnect)');

    const resolved = resolveLiveSessionConfig({
      sessionId: 'node_safe_sess_1',
      questionId: 'q_node_1',
      sessionType: 'interview'
    });
    assert.ok(resolved.liveModel, 'resolveLiveSessionConfig reads singleton safely in Node');
    assert.strictEqual(resolved.announceStallRecovery, false, 'resolveLiveSessionConfig defaults announceStallRecovery to false');

    const spokenResolved = resolveLiveSessionConfig({
      sessionId: 'node_safe_sess_2',
      questionId: 'q_node_2',
      sessionType: 'interview',
      announceStallRecovery: true
    });
    const spokenWsUrl = buildLiveVoiceWebSocketUrl(spokenResolved);
    assert.ok(spokenWsUrl.includes('announceStallRecovery=true'), 'WS URL propagates announceStallRecovery=true');

    const wsUrl = buildLiveVoiceWebSocketUrl(resolved);
    assert.ok(wsUrl.startsWith('ws://localhost:5000/ws/live?'), 'buildLiveVoiceWebSocketUrl succeeds in Node');
    assert.ok(wsUrl.includes('announceStallRecovery=false'), 'WS URL carries explicit silent mode flag');
    console.log('  ✅ Passed: Node non-DOM execution safe');
  }

  // [Test 5] Cross-Tab StorageEvent Synchronization (handleStorageSync)
  console.log('\n[Test 5] Cross-Tab handleStorageSync');
  {
    const mem = new InMemoryStorage();
    const store = createVoiceConfigStore(mem);
    const writesBeforeSync = mem.setCalls;

    handleStorageSync({ key: 'unrelated_storage_key', newValue: '{"voice":"Puck"}' }, store);
    assert.strictEqual(store.getState().config.voice, 'Kore', 'Ignores unrelated storage keys');

    const syncedPayload = JSON.stringify({
      version: 2,
      explicitLiveModel: true,
      config: {
        ...store.getState().config,
        voice: 'Aoede',
        turnMode: 'auto',
        vadPauseMs: 800,
        announceStallRecovery: true,
        liveModel: 'gemini-live-thinking-v3'
      }
    });
    handleStorageSync({ key: VOICE_CONFIG_STORAGE_KEY, newValue: syncedPayload }, store);
    assert.strictEqual(store.getState().config.voice, 'Aoede', 'Cross-tab sync updates voice');
    assert.strictEqual(store.getState().config.turnMode, 'auto', 'Cross-tab sync updates turnMode');
    assert.strictEqual(store.getState().config.vadPauseMs, 800, 'Cross-tab sync updates vadPauseMs');
    assert.strictEqual(store.getState().config.announceStallRecovery, true, 'Cross-tab sync updates announceStallRecovery');
    assert.strictEqual(store.getState().explicitLiveModel, true, 'Cross-tab sync updates explicitLiveModel');
    assert.strictEqual(mem.setCalls, writesBeforeSync, 'Cross-tab sync does not trigger redundant storage write');

    handleStorageSync({ key: VOICE_CONFIG_STORAGE_KEY, newValue: null }, store);
    assert.strictEqual(store.getState().config.voice, 'Kore', 'Clearing v2 key resets to default voice');
    assert.strictEqual(store.getState().explicitLiveModel, false, 'Clearing v2 key resets explicitLiveModel');
    console.log('  ✅ Passed: Cross-tab handleStorageSync');
  }

  // [Test 6] Pruned questionsSlice / uiSlice / useAppStore Initial & Rehydrated State in Node
  console.log('\n[Test 6] Pruned questionsSlice & useAppStore Rehydration');
  {
    const initialAppState = useAppStore.getState();
    const initialRaw = initialAppState as unknown as Record<string, unknown>;
    assert.strictEqual('shuffleMap' in initialRaw, false, 'shuffleMap is removed from useAppStore');
    assert.strictEqual('batchSizeMap' in initialRaw, false, 'batchSizeMap is removed from useAppStore');
    assert.strictEqual('toggleShuffle' in initialRaw, false, 'toggleShuffle action is removed from useAppStore');
    assert.strictEqual('setBatchSize' in initialRaw, false, 'setBatchSize action is removed from useAppStore');
    assert.strictEqual('runtimeConfig' in initialRaw, false, 'runtimeConfig is removed from uiSlice/useAppStore');
    assert.strictEqual('fetchRuntimeConfig' in initialRaw, false, 'fetchRuntimeConfig is removed from uiSlice/useAppStore');

    initialAppState.updateTopicProgress('concurrency', 'q_mem_1', true, 10);
    const topicProg = useAppStore.getState().topicsProgress.concurrency as unknown as Record<string, unknown>;
    assert.ok(topicProg, 'updateTopicProgress populates topicsProgress');
    assert.strictEqual('shuffle' in topicProg, false, 'TopicProgress omits dead shuffle field');
    assert.strictEqual('batchSize' in topicProg, false, 'TopicProgress omits dead batchSize field');

    const persistOpts = useAppStore.persist.getOptions();
    type PersistedAppSlice = ReturnType<NonNullable<typeof persistOpts.partialize>>;
    const prevStorage = persistOpts.storage;
    const rawStorageMap = new Map<string, string>();
    const sampleQ = { id: 'q_mem_1', global_id: 1, num: 1, topic: 'concurrency', question: 'What is JMM?', answer: 'Memory model' };
    rawStorageMap.set(
      'interview-prep-storage-v2',
      JSON.stringify({
        state: {
          currentView: 'study', selectedTopicId: 'concurrency', selectedTopicName: 'Concurrency',
          shuffleMap: { java: true, concurrency: true }, batchSizeMap: { java: 15, concurrency: 20 },
          topicsProgress: { java: { topicId: 'java', completedCount: 4 } },
          cheatSheetBookmarks: [{ id: 'bm_1', title: 'Volatile & JMM', createdAt: '2026-01-01T00:00:00.000Z' }],
          evaluationsMap: {
            q_mem_1: {
              id: 'ev_1', questionId: 'q_mem_1', topic: 'concurrency', mode: 'voice',
              score: 94, isPassed: true, positivePoints: ['Happens-Before'], missingPoints: [], feedback: 'Strong answer'
            }
          },
          topicAccessMap: { concurrency: { lastAccessedAt: 1700000000000, count: 3 } },
          currentBatch: [sampleQ], currentQuestionIndex: 7,
          activeBatchSession: {
            sessionId: 'batch_sess_1', topicId: 'concurrency', topicName: 'Concurrency',
            questions: [sampleQ], currentIndex: 0, results: { q_mem_1: { score: 94 } },
            startedAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', isComplete: false
          }
        },
        version: 0
      })
    );

    const mockPersistStorage = createJSONStorage<PersistedAppSlice>(() => ({
      getItem: (name: string) => rawStorageMap.get(name) ?? null,
      setItem: (name: string, value: string) => { rawStorageMap.set(name, value); },
      removeItem: (name: string) => { rawStorageMap.delete(name); }
    }));

    try {
      useAppStore.persist.setOptions({ storage: mockPersistStorage });
      await useAppStore.persist.rehydrate();

      const rehydratedState = useAppStore.getState();
      const rehydratedRaw = rehydratedState as unknown as Record<string, unknown>;
      assert.strictEqual('shuffleMap' in rehydratedRaw, false, 'Rehydration strips legacy shuffleMap');
      assert.strictEqual('batchSizeMap' in rehydratedRaw, false, 'Rehydration strips legacy batchSizeMap');
      assert.deepStrictEqual(rehydratedState.topicsProgress, {}, 'Rehydration resets transient topicsProgress');
      assert.strictEqual(rehydratedState.cheatSheetBookmarks.length, 1, 'Rehydration preserves cheatSheetBookmarks');
      assert.strictEqual(rehydratedState.cheatSheetBookmarks[0].id, 'bm_1', 'Preserved bookmark id matches');
      assert.strictEqual(rehydratedState.evaluationsMap.q_mem_1?.score, 94, 'Rehydration preserves evaluationsMap');
      assert.strictEqual(rehydratedState.activeBatchSession?.sessionId, 'batch_sess_1', 'Rehydration preserves activeBatchSession');
      assert.strictEqual(rehydratedState.topicAccessMap.concurrency?.count, 3, 'Rehydration preserves topicAccessMap');
      assert.strictEqual(rehydratedState.currentQuestionIndex, 0, 'Rehydration clamps out-of-bounds question index');

      const partialized = persistOpts.partialize!(rehydratedState) as unknown as Record<string, unknown>;
      assert.strictEqual('shuffleMap' in partialized, false, 'partialize excludes shuffleMap');
      assert.strictEqual('batchSizeMap' in partialized, false, 'partialize excludes batchSizeMap');
      assert.ok(Array.isArray(partialized.cheatSheetBookmarks), 'partialize retains cheatSheetBookmarks');
      assert.ok(partialized.activeBatchSession, 'partialize retains activeBatchSession');
    } finally {
      useAppStore.persist.setOptions({ storage: prevStorage });
    }
    console.log('  ✅ Passed: pruned questionsSlice & useAppStore rehydration');
  }

  console.log('\n🎉 ALL SPEC 59 VOICE CONFIG STORE CONTRACT TESTS PASSED!');
}

runVoiceConfigStoreTests().catch((err) => {
  console.error('❌ voiceConfigStore.test.ts failed:', err);
  process.exit(1);
});
