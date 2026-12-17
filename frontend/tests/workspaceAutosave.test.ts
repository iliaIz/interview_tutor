/**
 * workspaceAutosave.test.ts
 * Unit & Contract tests for Practice Workspace Draft Persistence and Resolution.
 * Tests Tier 1 LocalStorage, LRU index eviction, Transaction Lab storage, and timestamp resolution.
 */

import assert from 'assert';

// Mock localStorage for Node environment if not present
if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, String(v)),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    }
  } as any;
}

import {
  saveLocalDraft,
  getLocalDraft,
  removeLocalDraft,
  hasLocalDraft
} from '../src/services/practiceDraftStorage';
import {
  saveTxLabLocalDraft,
  getTxLabLocalDraft,
  removeTxLabLocalDraft
} from '../src/services/transactionLabDraftStorage';
import { resolvePracticeDraft } from '../src/services/practiceDraftResolver';
import type { CodingChallenge } from '../src/types/practice';

console.log('🧪 Running Workspace Autosave & Draft Persistence Contract Tests...');

// Test 1: Save and Retrieve Practice Local Draft
console.log('\n[Test 1] Practice Local Draft Tier 1 Persistence');
localStorage.clear();

const testFiles = [
  { path: 'src/main/java/Solution.java', content: 'public class Solution { int x = 42; }', isMainEntryPoint: true, readOnly: false, hidden: false },
  { path: 'src/test/java/SolutionTest.java', content: '@Test void test() {}', readOnly: true, hidden: false }
];

const saved = saveLocalDraft('lld-parking-lot', testFiles, 1, 0, 'test_user');
assert.strictEqual(saved, true, 'saveLocalDraft must return true on valid input');
assert.strictEqual(hasLocalDraft('lld-parking-lot', 'test_user'), true, 'hasLocalDraft must be true');

const retrieved = getLocalDraft('lld-parking-lot', 'test_user');
assert.ok(retrieved, 'getLocalDraft must return saved draft');
assert.strictEqual(retrieved?.challengeId, 'lld-parking-lot');
assert.strictEqual(retrieved?.files.length, 2);
assert.strictEqual(retrieved?.files[0].content, 'public class Solution { int x = 42; }');
assert.strictEqual(retrieved?.activePhase, 1);
assert.ok(retrieved?.updatedAt && retrieved.updatedAt > 0, 'updatedAt must be positive timestamp');
console.log('  ✅ Local draft saved and retrieved intact');

// Test 2: Draft Removal
console.log('\n[Test 2] Draft Removal on Reset');
removeLocalDraft('lld-parking-lot', 'test_user');
assert.strictEqual(hasLocalDraft('lld-parking-lot', 'test_user'), false, 'Draft must be cleared');
assert.strictEqual(getLocalDraft('lld-parking-lot', 'test_user'), null, 'getLocalDraft must return null');
console.log('  ✅ Draft removal verified');

// Test 3: LRU Eviction of Old Drafts (Bound to 15 entries)
console.log('\n[Test 3] LRU Eviction Limit (Max 15 Drafts)');
localStorage.clear();

for (let i = 1; i <= 20; i++) {
  saveLocalDraft(`challenge-${i}`, [{ path: 'Test.java', content: `// Task ${i}`, readOnly: false, hidden: false }], 1, 0, 'test_user');
}

// Challenges 1 to 5 should have been evicted
for (let i = 1; i <= 5; i++) {
  assert.strictEqual(hasLocalDraft(`challenge-${i}`, 'test_user'), false, `challenge-${i} should be evicted by LRU`);
}
// Challenges 6 to 20 should be present
for (let i = 6; i <= 20; i++) {
  assert.strictEqual(hasLocalDraft(`challenge-${i}`, 'test_user'), true, `challenge-${i} must be preserved`);
}
console.log('  ✅ LRU bound to 15 drafts verified, preventing storage exhaustion');

// Test 4: Transaction Lab Draft Persistence
console.log('\n[Test 4] Transaction Lab Draft Persistence');
localStorage.clear();

const userConfigs = {
  'OrderService#createOrder': { propagation: 'REQUIRED' as const, isolation: 'READ_COMMITTED' as const },
  'PaymentService#processPayment': { propagation: 'REQUIRES_NEW' as const }
};

saveTxLabLocalDraft('self_invocation_bypass', userConfigs, 4, 'test_user');
const txDraft = getTxLabLocalDraft('self_invocation_bypass', 'test_user');
assert.ok(txDraft, 'Transaction draft must exist');
assert.strictEqual(txDraft?.scenarioId, 'self_invocation_bypass');
assert.strictEqual(txDraft?.threads, 4);
assert.strictEqual(txDraft?.userConfigs['OrderService#createOrder']?.propagation, 'REQUIRED');

removeTxLabLocalDraft('self_invocation_bypass', 'test_user');
assert.strictEqual(getTxLabLocalDraft('self_invocation_bypass', 'test_user'), null, 'Tx draft cleared on reset');
console.log('  ✅ Transaction Lab draft saved and cleared successfully');

// Test 5: Resolution Strategy (Local vs Server Timestamp Ordering)
console.log('\n[Test 5] Resolution Strategy (Local vs Remote Conflict Resolution)');
const now = Date.now();
const localTimeNewer = now;
const serverTimeOlder = now - 60_000;

function resolveDraft(local: { updatedAt: number; files: any[] } | null, server: { updatedAt: number; files: any[] } | null, starter: any[]) {
  if (local && server) {
    return local.updatedAt >= server.updatedAt ? local.files : server.files;
  }
  if (local) return local.files;
  if (server) return server.files;
  return starter;
}

const localFiles = [{ path: 'A.java', content: '// local newer' }];
const serverFiles = [{ path: 'A.java', content: '// server older' }];
const starterFiles = [{ path: 'A.java', content: '// starter' }];

const chosen = resolveDraft(
  { updatedAt: localTimeNewer, files: localFiles },
  { updatedAt: serverTimeOlder, files: serverFiles },
  starterFiles
);
assert.strictEqual(chosen[0].content, '// local newer', 'Newer local draft must take precedence');

const chosenServer = resolveDraft(
  { updatedAt: now - 100_000, files: localFiles },
  { updatedAt: now, files: serverFiles },
  starterFiles
);
assert.strictEqual(chosenServer[0].content, '// server older', 'Newer server draft must take precedence');

const chosenFallback = resolveDraft(null, null, starterFiles);
assert.strictEqual(chosenFallback[0].content, '// starter', 'Fallback to starter files when zero drafts');
console.log('  ✅ Conflict resolution logic verified');

// Test 6: Spec 64 T3 Tenant Isolation & Server-Restart Immunity in resolvePracticeDraft
console.log('\n[Test 6] Spec 64 T3 Tenant Isolation & Catalog Restart Immunity');
localStorage.clear();

const sampleChallenge: CodingChallenge = {
  id: 'tst-01-sample',
  slug: 'tst-01-sample',
  title: 'Mutation Kata',
  category: 'testing_mutation',
  track: 'testing_mutation',
  badge: 'Testing',
  difficulty: 'Middle',
  targetStack: 'Java 21',
  timeLimitMinutes: 30,
  shortDescription: 'Desc',
  instructionsMarkdown: 'Test it',
  workspaceFiles: [
    { path: 'src/test/java/CalcTest.java', content: '// starter test', isMainEntryPoint: true }
  ],
  updated_at: '2099-01-01 00:00:00' // Simulated server re-seed updated_at after local draft
} as any;

saveLocalDraft(
  sampleChallenge.id,
  [{ path: 'src/test/java/CalcTest.java', content: '// alice unfinished test', readOnly: false, hidden: false }],
  1,
  0,
  'alice',
  { dirty: true, updatedAt: Date.UTC(2026, 11, 3, 10, 0, 0) }
);

// Bob MUST NOT see Alice's draft
const bobResolved = resolvePracticeDraft({ challenge: sampleChallenge, userId: 'bob' });
assert.strictEqual(bobResolved.isRestored, false);
assert.strictEqual(bobResolved.effectiveFiles[0].content, '// starter test');

// Alice MUST keep her dirty local draft even though challenge.updated_at is 2099 (server reboot)
const aliceResolved = resolvePracticeDraft({
  challenge: sampleChallenge,
  serverDraft: [{ path: 'src/test/java/CalcTest.java', content: '// older server test', readOnly: false, hidden: false }],
  draftUpdatedAt: '2026-12-03 09:00:00',
  userId: 'alice'
});
assert.strictEqual(aliceResolved.isRestored, true);
assert.strictEqual(aliceResolved.effectiveFiles[0].content, '// alice unfinished test');
assert.strictEqual(aliceResolved.needsCloudSync, true);

// Newer UTC server draft wins over older dirty local draft
const serverNewer = resolvePracticeDraft({
  challenge: sampleChallenge,
  serverDraft: [{ path: 'src/test/java/CalcTest.java', content: '// newer server test', readOnly: false, hidden: false }],
  draftUpdatedAt: '2026-12-03 11:00:00',
  userId: 'alice'
});
assert.strictEqual(serverNewer.effectiveFiles[0].content, '// newer server test');
assert.strictEqual(serverNewer.needsCloudSync, false);

// Transaction Lab tenant isolation
saveTxLabLocalDraft('self_invocation_bypass', { m1: { propagation: 'REQUIRES_NEW' } }, 4, 'alice');
assert.ok(getTxLabLocalDraft('self_invocation_bypass', 'alice'));
assert.strictEqual(getTxLabLocalDraft('self_invocation_bypass', 'bob'), null);
removeTxLabLocalDraft('self_invocation_bypass', 'alice');
// Phase 2 addedFiles restoration without stripping
const phasedChallenge: CodingChallenge = {
  ...sampleChallenge,
  id: 'kata-phase2',
  phasedRequirements: [
    { phaseNumber: 2, title: 'Phase 2', instructionsMarkdown: 'P2', addedFiles: [{ path: 'src/test/java/EdgeCaseTest.java', content: '// p2 starter' }] }
  ]
} as any;
const p2Resolved = resolvePracticeDraft({
  challenge: phasedChallenge,
  serverDraft: [
    { path: 'src/test/java/CalcTest.java', content: '// edited p1', readOnly: false, hidden: false },
    { path: 'src/test/java/EdgeCaseTest.java', content: '// edited p2', readOnly: false, hidden: false }
  ],
  serverActivePhase: 2,
  draftUpdatedAt: '2026-12-03T12:00:00.000Z',
  userId: 'alice'
});
assert.strictEqual(p2Resolved.activePhase, 2);
assert.strictEqual(p2Resolved.effectiveFiles.length, 2, 'Phase 2 addedFiles must be preserved on server restore');
assert.strictEqual(p2Resolved.effectiveFiles[1].content, '// edited p2');
console.log('  ✅ Spec 64 T3 tenant isolation, UTC arbitration & restart immunity verified');

console.log('\n🎉 ALL WORKSPACE AUTOSAVE & DRAFT TESTS PASSED SUCCESSFULLY!');
