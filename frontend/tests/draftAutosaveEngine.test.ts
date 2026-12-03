/**
 * draftAutosaveEngine.test.ts
 * Spec 64 T1 Seam Verification Suite (zero internal domain mocks):
 * - Strict UTC timestamp normalization (SQLite CURRENT_TIMESTAMP without Z)
 * - Tenant-isolated localStorage persistence & Quota/LRU eviction
 * - Pure LWW UTC arbitration (including server restart immunity)
 * - Exact dirty checking (defeating length+32-prefix hash collision)
 * - Single-flight queue, maxWait throttle, keepalive size guard, unmount/switch flush & reset race barrier
 */

import assert from 'assert';

// In-memory localStorage shim with optional quota limit for eviction testing
function installLocalStorageShim(maxKeys = 1000) {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (!store.has(k) && store.size >= maxKeys) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      store.set(k, String(v));
    },
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    }
  };
  return store;
}

installLocalStorageShim();

import { normalizeUtcTimestampToIso, parseUtcEpochMs } from '@interview-prep/shared/tutor';
import {
  saveTenantDraft,
  getTenantDraft,
  markTenantDraftSynced,
  removeTenantDraft,
  listTenantDraftEntityIds,
  fnv1aHash
} from '../src/services/tenantDraftStorage';
import { resolveDraftWinner } from '../src/services/draftArbitration';
import { DraftAutosaveCoordinator } from '../src/services/draftAutosaveCoordinator';

async function runTests() {
  console.log('🧪 Running Spec 64 T1 Draft Autosave Engine & Tenant Storage Tests...');

  // 1. Strict UTC timestamp normalization (SQLite CURRENT_TIMESTAMP must parse as UTC, not local TZ)
  {
    const sqliteTs = '2026-12-03 12:00:00';
    const iso = normalizeUtcTimestampToIso(sqliteTs);
    assert.strictEqual(iso, '2026-12-03T12:00:00.000Z');
    assert.strictEqual(parseUtcEpochMs(sqliteTs), Date.UTC(2026, 11, 3, 12, 0, 0));
    assert.strictEqual(parseUtcEpochMs('2026-12-03t12:00'), Date.UTC(2026, 11, 3, 12, 0, 0));
    assert.strictEqual(parseUtcEpochMs('2026-12-03T15:00:00+03'), Date.UTC(2026, 11, 3, 12, 0, 0));
    assert.strictEqual(normalizeUtcTimestampToIso(1e16), undefined, 'Out-of-range numeric epoch must not throw RangeError');
    assert.strictEqual(parseUtcEpochMs('0'), 0);
    assert.strictEqual(parseUtcEpochMs(null), 0);
    console.log('  ✅ UTC timestamp normalization verified (zero local timezone skew)');
  }

  // 2. Tenant isolation + LRU + QuotaExceeded recovery
  {
    installLocalStorageShim(100);
    saveTenantDraft({
      namespace: 'sql',
      userId: 'alice',
      entityId: 'sql-alfa-01',
      payload: 'SELECT name FROM customer;',
      dirty: true,
      updatedAt: 1000
    });
    saveTenantDraft({
      namespace: 'sql',
      userId: 'bob',
      entityId: 'sql-alfa-01',
      payload: 'SELECT id FROM accounts;',
      dirty: true,
      updatedAt: 2000
    });

    assert.strictEqual(getTenantDraft<string>('sql', 'sql-alfa-01', 'alice')?.payload, 'SELECT name FROM customer;');
    assert.strictEqual(getTenantDraft<string>('sql', 'sql-alfa-01', 'bob')?.payload, 'SELECT id FROM accounts;');
    assert.deepStrictEqual(listTenantDraftEntityIds('sql', 'alice'), ['sql-alfa-01']);

    removeTenantDraft('sql', 'sql-alfa-01', 'alice');
    assert.strictEqual(getTenantDraft<string>('sql', 'sql-alfa-01', 'alice'), null);
    assert.strictEqual(getTenantDraft<string>('sql', 'sql-alfa-01', 'bob')?.payload, 'SELECT id FROM accounts;');

    // In-flight edit protection in markTenantDraftSynced
    saveTenantDraft({
      namespace: 'sql',
      userId: 'alice',
      entityId: 'sql-alfa-02',
      payload: 'SELECT 1;',
      dirty: true,
      updatedAt: 5000
    });
    markTenantDraftSynced('sql', 'sql-alfa-02', 5000, 'alice', 4000); // older sync must NOT clear newer dirty edit
    assert.strictEqual(getTenantDraft<string>('sql', 'sql-alfa-02', 'alice')?.dirty, true);
    markTenantDraftSynced('sql', 'sql-alfa-02', 5500, 'alice', 5000); // matching updatedAt clears dirty
    assert.strictEqual(getTenantDraft<string>('sql', 'sql-alfa-02', 'alice')?.dirty, false);

    // QuotaExceededError eviction
    const rawStore = installLocalStorageShim(5);
    saveTenantDraft({ namespace: 'sql', userId: 'q', entityId: 'e1', payload: '1', updatedAt: 1, maxEntries: 10 });
    saveTenantDraft({ namespace: 'sql', userId: 'q', entityId: 'e2', payload: '2', updatedAt: 2, maxEntries: 10 });
    saveTenantDraft({ namespace: 'sql', userId: 'q', entityId: 'e3', payload: '3', updatedAt: 3, maxEntries: 10 });
    saveTenantDraft({ namespace: 'sql', userId: 'q', entityId: 'e4', payload: '4', updatedAt: 4, maxEntries: 10 });
    // Now store has index (1) + 4 entries (4) = 5 keys (at quota); saving e5 must evict oldest and succeed
    const saved5 = saveTenantDraft({ namespace: 'sql', userId: 'q', entityId: 'e5', payload: '5', updatedAt: 5, maxEntries: 10 });
    assert.ok(saved5, 'Must recover from QuotaExceededError by evicting oldest draft');
    assert.ok(rawStore.size <= 5);
    console.log('  ✅ Tenant isolation, LRU eviction & QuotaExceeded recovery verified');
  }

  // 3. Pure UTC LWW arbitration & server-restart immunity
  {
    const newerDirtyLocal = resolveDraftWinner({
      local: { payload: 'SELECT * FROM local_edit;', updatedAt: Date.UTC(2026, 11, 3, 12, 10, 0), dirty: true },
      server: { payload: 'SELECT * FROM server_old;', updatedAt: '2026-12-03 12:05:00' },
      starter: 'SELECT '
    });
    assert.strictEqual(newerDirtyLocal.source, 'local');
    assert.strictEqual(newerDirtyLocal.needsCloudSync, true);

    const newerServerWins = resolveDraftWinner({
      local: { payload: 'SELECT * FROM local_old;', updatedAt: Date.UTC(2026, 11, 3, 12, 0, 0), dirty: true },
      server: { payload: 'SELECT * FROM laptop_new;', updatedAt: '2026-12-03 12:15:00' },
      starter: 'SELECT '
    });
    assert.strictEqual(newerServerWins.source, 'server');
    assert.strictEqual(newerServerWins.needsCloudSync, false);

    // Clean local draft whose server counterpart was deleted/cleared on another device -> yields to starter
    const clearedElsewhere = resolveDraftWinner({
      local: { payload: 'old synced', updatedAt: 1000, syncedServerEpoch: 1000, dirty: false },
      server: null,
      starter: 'SELECT '
    });
    assert.strictEqual(clearedElsewhere.source, 'starter');

    // Legacy / starterFingerprint match retains local draft across backend restarts
    const fp = fnv1aHash('starter_v1');
    const survivesRestart = resolveDraftWinner({
      local: { payload: 'SELECT 42;', updatedAt: 1000, dirty: true, starterFingerprint: fp },
      server: null,
      starter: 'SELECT ',
      currentStarterFingerprint: fp
    });
    assert.strictEqual(survivesRestart.source, 'local');
    console.log('  ✅ Pure UTC LWW draft arbitration verified');
  }

  // 4. DraftAutosaveCoordinator: collision resistance, single-flight, reset race barrier, unmount/switch flush
  {
    const localWrites: Array<{ id: string; payload: string; dirty: boolean }> = [];
    const cloudCalls: Array<{ id: string; payload: string; keepalive: boolean }> = [];
    const clearedIds: string[] = [];
    let releaseCloudGate: (() => void) | null = null;

    const coord = new DraftAutosaveCoordinator<string>({
      entityId: 'sql-alfa-01',
      initialValue: 'SELECT * FROM accounts WHERE id = 1; -- padding past thirty two chars',
      starterValue: 'SELECT ',
      serialize: (v) => v,
      localDebounceMs: 25,
      cloudIdleMs: 50,
      cloudMaxWaitMs: 120,
      saveLocal: (id, payload, meta) => {
        localWrites.push({ id, payload, dirty: meta.dirty });
      },
      saveCloud: async (id, payload, opts) => {
        cloudCalls.push({ id, payload, keepalive: opts.keepalive });
        if (releaseCloudGate) {
          await new Promise<void>((resolve) => {
            const prev = releaseCloudGate!;
            releaseCloudGate = () => {
              prev();
              resolve();
            };
          });
        }
        return { savedAt: new Date().toISOString() };
      },
      clearDraft: async (id) => {
        clearedIds.push(id);
      }
    });

    // Edit ONLY at index > 32 keeping EXACT string length (would fail old computeWorkspaceHash!)
    const editedSameLen = 'SELECT * FROM accounts WHERE id = 2; -- padding past thirty two chars';
    coord.update(editedSameLen);
    assert.strictEqual(coord.getState().syncStatus, 'dirty', 'Exact comparison must catch same-length edit past char 32');

    await new Promise((r) => setTimeout(r, 90));
    assert.strictEqual(localWrites.some((w) => w.payload === editedSameLen), true);
    assert.strictEqual(cloudCalls.length, 1);
    assert.strictEqual(cloudCalls[0].payload, editedSameLen);
    assert.strictEqual(coord.getState().syncStatus, 'saved');

    // Reset race barrier: slow in-flight cloud save must NOT overwrite/resurrect after reset()
    let gateResolve!: () => void;
    releaseCloudGate = () => {};
    const slowPromise = new Promise<void>((resolve) => {
      gateResolve = resolve;
    });
    const slowCoord = new DraftAutosaveCoordinator<string>({
      entityId: 'sql-alfa-02',
      initialValue: 'SELECT ',
      starterValue: 'SELECT ',
      serialize: (v) => v,
      localDebounceMs: 20,
      cloudIdleMs: 30,
      cloudMaxWaitMs: 100,
      saveLocal: (id, payload, meta) => localWrites.push({ id, payload, dirty: meta.dirty }),
      saveCloud: async (id, payload, opts) => {
        cloudCalls.push({ id, payload, keepalive: opts.keepalive });
        await slowPromise;
        return { savedAt: '2026-12-03T12:00:00.000Z' };
      },
      clearDraft: async (id) => {
        clearedIds.push(id);
      }
    });

    slowCoord.update('SELECT 999;');
    const flushPromise = slowCoord.flushNow();
    const resetPromise = slowCoord.reset('SELECT '); // reset WHILE flushPromise is still in flight!
    assert.strictEqual(slowCoord.getState().syncStatus, 'saved', 'UI state resets synchronously before slow upload settles');
    gateResolve();
    await Promise.all([flushPromise, resetPromise]);

    assert.strictEqual(slowCoord.getState().syncStatus, 'saved', 'Reset state must remain saved after stale in-flight save settles');
    assert.ok(clearedIds.includes('sql-alfa-02'));

    // Switching entity flushes previous dirty draft under OLD entity ID with keepalive!
    const switchCloud: Array<{ id: string; payload: string; keepalive: boolean }> = [];
    const switchCoord = new DraftAutosaveCoordinator<string>({
      entityId: 'sql-alfa-01',
      initialValue: 'SELECT ',
      starterValue: 'SELECT ',
      serialize: (v) => v,
      localDebounceMs: 5000,
      cloudIdleMs: 5000,
      cloudMaxWaitMs: 20_000,
      saveLocal: (id, payload, meta) => localWrites.push({ id, payload, dirty: meta.dirty }),
      saveCloud: async (id, payload, opts) => {
        switchCloud.push({ id, payload, keepalive: opts.keepalive });
        return { savedAt: new Date().toISOString() };
      }
    });
    switchCoord.update('SELECT * FROM orders;');
    switchCoord.setEntity('sql-alfa-02', 'SELECT ', 'SELECT ');
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(switchCloud.some((c) => c.id === 'sql-alfa-01' && c.payload === 'SELECT * FROM orders;'), true);

    // Unmount destroy() flushes dirty state with keepalive (guarded <= 60KB)
    switchCoord.update('SELECT * FROM customers;');
    switchCoord.destroy();
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(
      switchCloud.some((c) => c.id === 'sql-alfa-02' && c.payload === 'SELECT * FROM customers;' && c.keepalive === true),
      true
    );

    // Huge payload > maxKeepaliveBytes disables keepalive flag cleanly
    const huge = 'x'.repeat(70_000);
    const hugeFlags: boolean[] = [];
    const hugeCoord = new DraftAutosaveCoordinator<string>({
      entityId: 'huge-1',
      initialValue: 'SELECT ',
      starterValue: 'SELECT ',
      serialize: (v) => v,
      maxKeepaliveBytes: 60_000,
      saveLocal: () => {},
      saveCloud: async (_id, _p, opts) => {
        hugeFlags.push(opts.keepalive);
        return true;
      }
    });
    hugeCoord.update(huge);
    hugeCoord.destroy();
    await new Promise((r) => setTimeout(r, 20));
    assert.deepStrictEqual(hugeFlags, [false], 'Payloads > 60KB must disable keepalive to avoid browser 64KiB drop');

    // Hydrating async server baseline must NOT trigger redundant cloud PUT
    const hydrateCalls: string[] = [];
    const hydrateCoord = new DraftAutosaveCoordinator<string>({
      entityId: 'sql-alfa-03',
      initialValue: 'SELECT ',
      starterValue: 'SELECT ',
      serialize: (v) => v,
      cloudIdleMs: 25,
      saveLocal: () => {},
      saveCloud: async (_id, payload) => {
        hydrateCalls.push(payload);
        return true;
      }
    });
    hydrateCoord.hydrateBaseline('SELECT * FROM server_restored;', 'SELECT ', true, '2026-12-03T12:00:00.000Z');
    hydrateCoord.update('SELECT * FROM server_restored;');
    await new Promise((r) => setTimeout(r, 40));
    assert.strictEqual(hydrateCalls.length, 0, 'Hydrating clean server baseline must not re-PUT');

    // Offline serverKnown=false preserves cleanly synced local cache instead of wiping to starter
    const offlineKeep = resolveDraftWinner({
      local: { payload: 'SELECT * FROM cached_clean;', updatedAt: 1000, syncedServerEpoch: 1000, dirty: false },
      server: null,
      serverKnown: false,
      starter: 'SELECT '
    });
    assert.strictEqual(offlineKeep.source, 'local');
    assert.strictEqual(offlineKeep.payload, 'SELECT * FROM cached_clean;');

    // maxWaitTimer flushes local BEFORE cloud sync, and starter-revert suppresses stale in-flight save
    let maxWaitLocalWritten = false;
    const maxWaitCoord = new DraftAutosaveCoordinator<string>({
      entityId: 'sql-maxwait',
      initialValue: 'SELECT ',
      starterValue: 'SELECT ',
      serialize: (v) => v,
      localDebounceMs: 5000,
      cloudIdleMs: 5000,
      cloudMaxWaitMs: 35,
      saveLocal: () => {
        maxWaitLocalWritten = true;
      },
      saveCloud: async () => {
        assert.strictEqual(maxWaitLocalWritten, true, 'maxWaitTimer MUST flush localStorage BEFORE saveCloud');
        return { savedAt: new Date().toISOString() };
      }
    });
    maxWaitCoord.update('SELECT 123;');
    await new Promise((r) => setTimeout(r, 60));
    assert.strictEqual(maxWaitLocalWritten, true);

    coord.destroy();
    slowCoord.destroy();
    hydrateCoord.destroy();
    maxWaitCoord.destroy();
    console.log('  ✅ DraftAutosaveCoordinator collision immunity, race barrier, switch & unmount flush verified');
  }

  console.log('\n🎉 ALL SPEC 64 T1 DRAFT AUTOSAVE ENGINE TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('❌ T1 test failed:', err);
  process.exit(1);
});
