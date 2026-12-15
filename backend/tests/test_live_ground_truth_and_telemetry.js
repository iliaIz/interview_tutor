/**
 * test_live_ground_truth_and_telemetry.js
 * Deterministic :memory: SQLite & mock UpstreamTransportPort contract suite for Spec 69 T3 (#265):
 * 1. Tool declaration scoping for inspect_challenge_ground_truth across all arenas/modes.
 * 2. LiveToolExecutor execution of inspect_challenge_ground_truth with userId scoping and allowFullDisclosure latch.
 * 3. handleUpdateWhiteboard TreeEditDistanceGuard enforcement in practice_pair vs ALLOW_FULL_DISCLOSURE / PASSED bypass.
 * 4. Blueprint + session_init telemetry hydration into buildLivePairPrompt without leaking referenceSolutionFiles.
 * 5. Runtime sandbox_result_update, mutation_result_update, and practice_report_update idle-only clientContent sync.
 */

process.env.DB_PATH = ':memory:';

const assert = require('assert');
const { EventEmitter } = require('events');
const { DatabaseBootstrap } = require('../dist/services/db/DatabaseBootstrap');
const { getLiveToolDeclarations } = require('../dist/services/live/liveToolDeclarations');
const { LiveToolExecutor, createDefaultToolPersistencePort } = require('../dist/services/live/LiveToolExecutor');
const { handleUpdateWhiteboard, handleInspectChallengeGroundTruth } = require('../dist/services/live/liveWorkspaceHandlers');
const { LiveWorkspaceStore, createSqliteWorkspaceCatalogPort } = require('../dist/services/live/LiveWorkspaceStore');
const { LiveSessionBlueprintBuilder } = require('../dist/services/live/LiveSessionBlueprintBuilder');
const { composeLiveSystemPrompt } = require('../dist/services/live/LivePromptComposer');
const { DownstreamClientPipe } = require('../dist/services/live/DownstreamClientPipe');
const { SessionFsm } = require('../dist/services/live/sessionFsm');
const { ToolAudioMutex } = require('../dist/services/live/ToolAudioMutex');
const { flushPendingTelemetrySync } = require('../dist/services/live/liveTelemetrySync');

const SECRET_REF_MARKER = 'assertEquals(4200, discountEngine.applyVipTier(5000, true))';
const REF_SOLUTION_CODE = `
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class DiscountEngineTest {
  @Test
  void shouldApplyVipTierBoundaryAndRejectNegative() {
    DiscountEngine discountEngine = new DiscountEngine();
    ${SECRET_REF_MARKER};
    assertEquals(0, discountEngine.applyVipTier(0, false));
    assertThrows(IllegalArgumentException.class, () -> discountEngine.applyVipTier(-1, true));
  }
}
`.trim();

function createMockSocket() {
  const sock = new EventEmitter();
  sock.readyState = 1;
  sock.sent = [];
  sock.send = (raw) => {
    try { sock.sent.push(JSON.parse(raw.toString())); } catch { sock.sent.push(raw); }
  };
  sock.close = () => { sock.readyState = 3; };
  return sock;
}

function createMockUpstream(open = true) {
  const sent = [];
  return {
    sent,
    port: {
      connect: () => {},
      sendUpstream: (raw) => {
        if (!open) return false;
        try { sent.push(JSON.parse(raw.toString())); } catch { sent.push(raw); }
        return true;
      },
      isUpstreamOpen: () => open,
      reconnect: () => {},
      close: () => {}
    }
  };
}

function seedMemoryDb(memDb) {
  const testingManifest = {
    id: 'kata_tst_live_1',
    slug: 'kata-tst-live-1',
    title: 'TST-13: VIP Discount Boundary',
    category: 'testing_mutation',
    track: 'testing_mutation',
    curriculumOrder: 13,
    requiredMutationScore: 100,
    instructionsMarkdown: 'Write boundary and exception tests for DiscountEngine.',
    workspaceFiles: [
      { path: 'src/main/java/DiscountEngine.java', content: 'public class DiscountEngine { int applyVipTier(int a, boolean vip) { return a; } }', readOnly: true },
      { path: 'src/test/java/DiscountEngineTest.java', content: 'class DiscountEngineTest { /* starter */ }', readOnly: false }
    ],
    referenceSolutionFiles: [
      { path: 'src/test/java/DiscountEngineTest.java', content: REF_SOLUTION_CODE }
    ],
    mutants: [
      {
        id: 'm_boundary_1',
        name: 'ConditionalsBoundaryMutator',
        description: 'Changed >= 5000 to > 5000',
        file: 'src/main/java/DiscountEngine.java',
        line: 4,
        mutatedContent: 'if (amount > 5000 && vip) return ...'
      }
    ]
  };

  memDb.prepare(`
    INSERT INTO coding_challenges (
      id, slug, title, category, track, badge, difficulty, target_stack,
      short_description, instructions_markdown, manifest_json, task_code
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'kata_tst_live_1', 'kata-tst-live-1', 'TST-13: VIP Discount Boundary', 'testing_mutation', 'testing_mutation',
    'Testing', 'Senior', 'Java 21', 'Boundary oracle testing', 'Write boundary and exception tests for DiscountEngine.',
    JSON.stringify(testingManifest), 'TST-13'
  );

  memDb.prepare(`
    INSERT INTO coding_challenges (
      id, slug, title, category, track, badge, difficulty, target_stack,
      short_description, instructions_markdown, manifest_json, task_code
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'ch_lld_1', 'rate-limiter', 'Rate Limiter', 'lld', 'lld_bigtech',
    'LLD', 'Senior', 'Java 21', 'Rate limiter', '# Instructions',
    JSON.stringify({ workspaceFiles: [{ path: 'Solution.java', content: 'class Solution {}' }], referenceSolutionFiles: [{ path: 'Sol.java', content: 'class Sol {}' }] }),
    'LLD-01'
  );

  memDb.prepare(`
    INSERT INTO coding_submissions (
      id, challenge_id, user_id, files_json, active_phase, status, score, evaluation_json, time_spent_seconds, updated_at
    ) VALUES (?, ?, ?, '[]', 1, ?, ?, NULL, 30, ?)
  `).run('sub_passed', 'kata_tst_live_1', 'user_passed', 'PASSED', 100, '2026-12-13T10:00:00.000Z');

  memDb.prepare(`
    INSERT INTO coding_submissions (
      id, challenge_id, user_id, files_json, active_phase, status, score, evaluation_json, time_spent_seconds, updated_at
    ) VALUES (?, ?, ?, '[]', 1, ?, ?, NULL, 30, ?)
  `).run('sub_failed', 'kata_tst_live_1', 'user_unpassed', 'FAILED', 45, '2026-12-13T10:00:00.000Z');
}

function testToolDeclarationScoping() {
  console.log('[Test 1] Tool declaration scoping for inspect_challenge_ground_truth');
  const pairTools = getLiveToolDeclarations('tutor', 'practice_pair');
  const gtTool = pairTools.find((t) => t.name === 'inspect_challenge_ground_truth');
  assert(gtTool, 'tutor + practice_pair MUST declare inspect_challenge_ground_truth');
  assert.strictEqual(gtTool.behavior, 'NON_BLOCKING');
  assert.deepStrictEqual(gtTool.parameters.required, ['disclosureIntent']);
  assert.deepStrictEqual(gtTool.parameters.properties.disclosureIntent.enum, [
    'internal_verification',
    'hint_pattern',
    'user_explicitly_requested_solution',
    'post_solve_review'
  ]);
  assert.strictEqual(gtTool.parameters.properties.includeMutants.type, 'BOOLEAN');

  const directPairTools = getLiveToolDeclarations('practice_pair');
  assert(directPairTools.some((t) => t.name === 'inspect_challenge_ground_truth'), 'sessionType=practice_pair declares tool');

  const defaultedPairTools = getLiveToolDeclarations('interview', 'practice_pair');
  assert(defaultedPairTools.some((t) => t.name === 'inspect_challenge_ground_truth'), 'interview + tutorMode=practice_pair declares tool');
  const omittedTypePairTools = getLiveToolDeclarations(undefined, 'practice_pair');
  assert(omittedTypePairTools.some((t) => t.name === 'inspect_challenge_ground_truth'), 'omitted sessionType + tutorMode=practice_pair declares tool');

  const excludedCombos = [
    ['interview'],
    ['hr_simulation', undefined, 'full_screening_simulation'],
    ['hr_micro_drill', undefined, 'rapid_fire_micro_drill'],
    ['hr_tutor', undefined, 'guided_zero_start'],
    ['system_design'],
    ['tutor', 'sql_pair'],
    ['tutor', 'bug_hunt'],
    ['tutor', 'deep_dive'],
    ['tutor', 'free_chat']
  ];
  for (const [sType, tMode, hMode] of excludedCombos) {
    const decls = getLiveToolDeclarations(sType, tMode, hMode);
    assert(
      !decls.some((t) => t.name === 'inspect_challenge_ground_truth'),
      `inspect_challenge_ground_truth MUST be absent from (${sType}, ${tMode}, ${hMode})`
    );
  }
  console.log('  ✅ Test 1 passed\n');
}

async function testToolExecutionAndWhiteboardGuard(memDb) {
  console.log('[Test 2] inspect_challenge_ground_truth execution & practice_pair whiteboard guard');
  const port = createDefaultToolPersistencePort({ database: memDb });
  const clientSocket = createMockSocket();
  const upstream = createMockUpstream();

  // 2a. Unpassed user calling internal_verification -> INTERNAL_ONLY, allowFullDisclosure stays false
  const unpassedSession = {
    clientSocket,
    isSetupComplete: true,
    frameQueue: [],
    lastActivityAt: Date.now(),
    sessionId: 'sess_gt_1',
    questionId: 'kata_tst_live_1',
    userId: 'user_unpassed',
    tutorMode: 'practice_pair',
    hasCandidateResponded: true
  };
  await LiveToolExecutor.executeFunctionCalls({
    functionCalls: [{ id: 'gt_1', name: 'inspect_challenge_ground_truth', args: { disclosureIntent: 'internal_verification' } }],
    clientSocket,
    upstream: upstream.port,
    session: unpassedSession,
    parsedHints: [],
    liveCoaching: false
  }, { persistencePort: port });

  const gt1Resp = upstream.sent.find((m) => m.toolResponse?.functionResponses?.[0]?.id === 'gt_1')
    .toolResponse.functionResponses[0].response.result;
  assert.strictEqual(gt1Resp.available, true);
  assert.strictEqual(gt1Resp.challengeStatus, 'FAILED');
  assert.strictEqual(gt1Resp.disclosurePolicy, 'INTERNAL_ONLY');
  assert.strictEqual(gt1Resp.referenceSolutionFiles.length, 1);
  assert.strictEqual(gt1Resp.mutants.length, 1);
  assert(!unpassedSession.allowFullDisclosure, 'internal_verification must NOT enable allowFullDisclosure');

  // 2b. Whiteboard delivers >=40% AST-similar solution behind Spoiler Shield with WHEN_IDLE when !allowFullDisclosure
  await LiveToolExecutor.executeFunctionCalls({
    functionCalls: [{
      id: 'wb_blocked',
      name: 'update_whiteboard',
      args: { action: 'write', title: 'Spoiler', language: 'java', code: REF_SOLUTION_CODE }
    }],
    clientSocket,
    upstream: upstream.port,
    session: unpassedSession,
    parsedHints: [],
    liveCoaching: false
  }, { persistencePort: port });
  const wbBlockedCall = upstream.sent.find((m) => m.toolResponse?.functionResponses?.[0]?.id === 'wb_blocked')
    .toolResponse.functionResponses[0];
  const wbBlockedResp = wbBlockedCall.response.result;
  assert.strictEqual(wbBlockedResp.status, 'DELIVERED_BEHIND_SPOILER_SHIELD');
  assert.strictEqual(wbBlockedCall.scheduling, 'WHEN_IDLE');
  assert.ok(wbBlockedResp.similarityPercent >= 40);
  assert.ok(wbBlockedResp.directive && wbBlockedResp.directive.includes('Spoiler Shield'));
  const wbShieldEvent = clientSocket.sent.find((e) => e.type === 'whiteboard_update');
  assert.ok(wbShieldEvent, 'Shielded spoiler MUST still emit whiteboard_update');
  assert.strictEqual(wbShieldEvent.payload.code, REF_SOLUTION_CODE, 'Original code must remain intact behind Spoiler Shield');
  assert.strictEqual(wbShieldEvent.payload.spoilerShield?.flagged, true);
  assert.ok(wbShieldEvent.payload.spoilerShield?.similarityPercent >= 40);

  // 2c. Mermaid and conceptual scaffold remain allowed
  const mermaidRes = handleUpdateWhiteboard(
    { action: 'write', title: 'RIPR Flow', language: 'mermaid', code: 'flowchart LR\nR-->I-->P' },
    { callId: 'wb_m', toolName: 'update_whiteboard', parsedHints: [], liveCoaching: false, session: unpassedSession, persistencePort: port }
  );
  assert.strictEqual(mermaidRes.result.status, 'SUCCESS');
  assert.strictEqual(mermaidRes.clientEvent.type, 'whiteboard_update');

  // 2d. Explicit user request sets allowFullDisclosure = true and unblocks update_whiteboard
  await LiveToolExecutor.executeFunctionCalls({
    functionCalls: [{ id: 'gt_2', name: 'inspect_challenge_ground_truth', args: { disclosureIntent: 'user_explicitly_requested_solution' } }],
    clientSocket,
    upstream: upstream.port,
    session: unpassedSession,
    parsedHints: [],
    liveCoaching: false
  }, { persistencePort: port });
  const gt2Resp = upstream.sent.find((m) => m.toolResponse?.functionResponses?.[0]?.id === 'gt_2')
    .toolResponse.functionResponses[0].response.result;
  assert.strictEqual(gt2Resp.disclosurePolicy, 'ALLOW_FULL_DISCLOSURE');
  assert.strictEqual(unpassedSession.allowFullDisclosure, true);

  const allowedAfterExplicit = handleUpdateWhiteboard(
    { action: 'write', title: 'Reference', language: 'java', code: REF_SOLUTION_CODE },
    { callId: 'wb_ok', toolName: 'update_whiteboard', parsedHints: [], liveCoaching: false, session: unpassedSession, persistencePort: port }
  );
  assert.strictEqual(allowedAfterExplicit.result.status, 'SUCCESS');
  assert.strictEqual(allowedAfterExplicit.clientEvent.type, 'whiteboard_update');

  // 2e. PASSED user can display reference solution immediately without prior tool call
  const passedSession = { ...unpassedSession, userId: 'user_passed', allowFullDisclosure: undefined };
  const allowedPassed = handleUpdateWhiteboard(
    { action: 'write', title: 'Golden Compare', language: 'java', code: REF_SOLUTION_CODE },
    { callId: 'wb_passed', toolName: 'update_whiteboard', parsedHints: [], liveCoaching: false, session: passedSession, persistencePort: port }
  );
  assert.strictEqual(allowedPassed.result.status, 'SUCCESS');
  assert.strictEqual(passedSession.allowFullDisclosure, true);

  // 2f. Non-testing_mutation kata returns structured available: false
  const lldSession = { ...unpassedSession, questionId: 'ch_lld_1', allowFullDisclosure: undefined };
  await LiveToolExecutor.executeFunctionCalls({
    functionCalls: [{ id: 'gt_lld', name: 'inspect_challenge_ground_truth', args: { disclosureIntent: 'internal_verification', includeMutants: false } }],
    clientSocket,
    upstream: upstream.port,
    session: lldSession,
    parsedHints: [],
    liveCoaching: false
  }, { persistencePort: port });
  const lldResp = upstream.sent.find((m) => m.toolResponse?.functionResponses?.[0]?.id === 'gt_lld')
    .toolResponse.functionResponses[0].response.result;
  assert.strictEqual(lldResp.available, false);
  assert.strictEqual(lldResp.reason, 'NOT_TESTING_MUTATION');
  assert.ok(lldResp.message);

  // 2g. UNSUPPORTED_ARENA guard outside practice_pair
  const wrongArenaRes = handleInspectChallengeGroundTruth(
    { disclosureIntent: 'internal_verification' },
    { callId: 'gt_wrong', toolName: 'inspect_challenge_ground_truth', parsedHints: [], liveCoaching: false, session: { ...unpassedSession, tutorMode: 'bug_hunt', sessionType: 'tutor' }, persistencePort: port }
  );
  assert.strictEqual(wrongArenaRes.result.available, false);
  assert.strictEqual(wrongArenaRes.result.reason, 'UNSUPPORTED_ARENA');

  // 2h. Same-batch [update_whiteboard, inspect_challenge_ground_truth] runs ground truth FIRST and unblocks whiteboard
  const batchSession = { ...unpassedSession, allowFullDisclosure: false, toolDedupCache: {}, lastToolCallHash: undefined, lastToolCallTime: undefined };
  upstream.sent.length = 0;
  clientSocket.sent.length = 0;
  await LiveToolExecutor.executeFunctionCalls({
    functionCalls: [
      { id: 'batch_wb', name: 'update_whiteboard', args: { action: 'write', title: 'Ref Batch', language: 'java', code: REF_SOLUTION_CODE } },
      { id: 'batch_gt', name: 'inspect_challenge_ground_truth', args: { disclosureIntent: 'user_explicitly_requested_solution' } }
    ],
    clientSocket,
    upstream: upstream.port,
    session: batchSession,
    parsedHints: [],
    liveCoaching: false
  }, { persistencePort: port });
  const toolRespIds = upstream.sent
    .filter((m) => m.toolResponse?.functionResponses?.[0])
    .map((m) => m.toolResponse.functionResponses[0].id);
  assert.deepStrictEqual(toolRespIds, ['batch_gt', 'batch_wb'], 'inspect_challenge_ground_truth MUST execute before update_whiteboard in same batch');
  const batchWbResp = upstream.sent.find((m) => m.toolResponse?.functionResponses?.[0]?.id === 'batch_wb')
    .toolResponse.functionResponses[0].response.result;
  assert.strictEqual(batchWbResp.status, 'SUCCESS', 'update_whiteboard succeeds after same-batch allowFullDisclosure');
  assert(clientSocket.sent.some((e) => e.type === 'whiteboard_update'));

  // 2i. DELIVERED_BEHIND_SPOILER_SHIELD MUST NOT poison toolDedupCache for immediate retry within 3s
  const retrySession = { ...unpassedSession, allowFullDisclosure: false, toolDedupCache: {}, lastToolCallHash: undefined, lastToolCallTime: undefined };
  const spoilerArgs = { action: 'write', title: 'Retry Spoiler', language: 'java', code: REF_SOLUTION_CODE };
  upstream.sent.length = 0;
  clientSocket.sent.length = 0;
  await LiveToolExecutor.executeFunctionCalls({
    functionCalls: [{ id: 'wb_block_first', name: 'update_whiteboard', args: spoilerArgs }],
    clientSocket,
    upstream: upstream.port,
    session: retrySession,
    parsedHints: [],
    liveCoaching: false
  }, { persistencePort: port });
  assert.strictEqual(
    upstream.sent.find((m) => m.toolResponse?.functionResponses?.[0]?.id === 'wb_block_first').toolResponse.functionResponses[0].response.result.status,
    'DELIVERED_BEHIND_SPOILER_SHIELD'
  );
  assert.strictEqual(retrySession.lastToolCallHash, undefined, 'Shielded result must NOT set lastToolCallHash');
  retrySession.allowFullDisclosure = true;
  await LiveToolExecutor.executeFunctionCalls({
    functionCalls: [{ id: 'wb_retry_ok', name: 'update_whiteboard', args: spoilerArgs }],
    clientSocket,
    upstream: upstream.port,
    session: retrySession,
    parsedHints: [],
    liveCoaching: false
  }, { persistencePort: port });
  const retryResp = upstream.sent.find((m) => m.toolResponse?.functionResponses?.[0]?.id === 'wb_retry_ok')
    .toolResponse.functionResponses[0].response.result;
  assert.strictEqual(retryResp.status, 'SUCCESS', 'Retry after DELIVERED_BEHIND_SPOILER_SHIELD within 3s MUST NOT hit stale dedup cache');
  assert.strictEqual(clientSocket.sent.filter((e) => e.type === 'whiteboard_update').length, 2);
  assert.strictEqual(clientSocket.sent.filter((e) => e.type === 'whiteboard_update')[1].payload.spoilerShield, undefined);

  // 2j. handleCancellation mid-async-handler suppresses toolResponse, clientEvent, and awaitingToolSpeech
  let releasePendingRead;
  const pendingReadPromise = new Promise((resolve) => { releasePendingRead = resolve; });
  const cancelPort = {
    ...port,
    async readChallengeFileFromStore() {
      await pendingReadPromise;
      return { path: 'pom.xml', content: '<project/>' };
    }
  };
  const cancelSession = {
    ...unpassedSession,
    questionId: 'ch_cancel_test',
    workspaceManifest: undefined,
    codeSnippet: undefined,
    awaitingToolSpeech: false,
    toolAudioMutex: new ToolAudioMutex()
  };
  upstream.sent.length = 0;
  clientSocket.sent.length = 0;
  const cancelRun = LiveToolExecutor.executeFunctionCalls({
    functionCalls: [{ id: 'rf_cancel_mid', name: 'read_file', args: { filePath: 'pom.xml' } }],
    clientSocket,
    upstream: upstream.port,
    session: cancelSession,
    parsedHints: [],
    liveCoaching: false
  }, { persistencePort: cancelPort });
  await new Promise((r) => setTimeout(r, 10));
  LiveToolExecutor.handleCancellation(cancelSession, ['rf_cancel_mid']);
  releasePendingRead();
  await cancelRun;
  assert(!upstream.sent.some((m) => m.toolResponse?.functionResponses?.[0]?.id === 'rf_cancel_mid'), 'Cancelled tool MUST NOT emit toolResponse');
  assert.strictEqual(cancelSession.awaitingToolSpeech, false, 'Cancelled tool MUST NOT arm awaitingToolSpeech');
  assert(!clientSocket.sent.some((e) => e.type === 'tool_awaiting_speech'), 'Cancelled tool MUST NOT emit tool_awaiting_speech');
  assert(!cancelSession.cancelledToolCallIds?.has('rf_cancel_mid'), 'cancelledToolCallIds cleaned on completion');

  // 2k. session_init challenge.id sets questionId, resets allowFullDisclosure, and guards tutorMode after isSetupComplete
  const custodySession = {
    clientSocket,
    isSetupComplete: true,
    sessionType: 'tutor',
    tutorMode: 'practice_pair',
    questionId: 'kata_tst_live_1',
    allowFullDisclosure: true,
    frameQueue: [],
    lastActivityAt: Date.now()
  };
  LiveWorkspaceStore.applyClientFrame(custodySession, {
    type: 'session_init',
    sessionType: 'interview',
    tutorMode: 'deep_dive',
    challenge: { id: 'kata_tst_live_2', title: 'Next Kata' }
  });
  assert.strictEqual(custodySession.sessionType, 'tutor', 'sessionType MUST NOT be overwritten after isSetupComplete');
  assert.strictEqual(custodySession.tutorMode, 'practice_pair', 'tutorMode MUST NOT be downgraded after isSetupComplete');
  assert.strictEqual(custodySession.questionId, 'kata_tst_live_2', 'challenge.id updates session.questionId');
  assert.strictEqual(custodySession.allowFullDisclosure, false, 'Switching challenge resets allowFullDisclosure to false');

  // 2l. Spec 70 T2 cross-arena parity: currentTurnAudioBytes >= 24000, starter/analogy bypass, sql_pair & bug_hunt
  const highAudioSession = {
    ...unpassedSession,
    allowFullDisclosure: false,
    currentTurnAudioBytes: 30000,
    toolDedupCache: {},
    lastToolCallHash: undefined,
    lastToolCallTime: undefined
  };
  upstream.sent.length = 0;
  clientSocket.sent.length = 0;
  await LiveToolExecutor.executeFunctionCalls({
    functionCalls: [{ id: 'wb_hi_audio', name: 'update_whiteboard', args: { action: 'write', title: 'Ref', language: 'java', code: REF_SOLUTION_CODE } }],
    clientSocket,
    upstream: upstream.port,
    session: highAudioSession,
    parsedHints: [],
    liveCoaching: false
  }, { persistencePort: port });
  const hiAudioCall = upstream.sent.find((m) => m.toolResponse?.functionResponses?.[0]?.id === 'wb_hi_audio').toolResponse.functionResponses[0];
  assert.strictEqual(hiAudioCall.scheduling, 'WHEN_IDLE', 'Shielded call MUST stay WHEN_IDLE even when currentTurnAudioBytes >= 24000');
  assert.strictEqual(hiAudioCall.response.result.status, 'DELIVERED_BEHIND_SPOILER_SHIELD');
  assert.ok(hiAudioCall.response.result.directive, 'directive MUST remain intact when shielded even with >= 24000 audio bytes');
  assert.strictEqual(clientSocket.sent.some((e) => e.type === 'tool_awaiting_speech'), false);
  assert.strictEqual(highAudioSession.toolDedupCache.update_whiteboard, undefined, 'Shielded call MUST NOT enter toolDedupCache');

  const analogyJava = [
    'package com.example.shop.orders;',
    'import org.junit.jupiter.api.Test;',
    'import static org.junit.jupiter.api.Assertions.*;',
    'class OrderPricerTest {',
    '  @Test void shouldApplyLoyaltyRule() {',
    '    OrderPricer pricer = new OrderPricer();',
    '    assertEquals(90, pricer.computeTotal(100, true));',
    '    assertThrows(IllegalStateException.class, () -> pricer.computeTotal(-5, false));',
    '  }',
    '}'
  ].join('\n');
  const analogyRes = handleUpdateWhiteboard(
    { action: 'write', title: 'Shop Analogy', language: 'java', code: analogyJava },
    { callId: 'wb_ana_java', toolName: 'update_whiteboard', parsedHints: [], liveCoaching: false, session: { ...unpassedSession, allowFullDisclosure: false }, persistencePort: port }
  );
  assert.strictEqual(analogyRes.result.status, 'SUCCESS', 'Unrelated domain analogy must pass unshielded');
  assert.strictEqual(analogyRes.clientEvent.payload.spoilerShield, undefined);

  // sql_pair parity
  const { findSqlChallengeById } = require('../dist/services/companies/sqlChallengeCatalog');
  const sqlAlfa = findSqlChallengeById('sql-alfa-01');
  const sqlSession = { ...unpassedSession, tutorMode: 'sql_pair', questionId: 'sql-alfa-01', allowFullDisclosure: false };
  const sqlFlagged = handleUpdateWhiteboard(
    { action: 'write', title: 'SQL Spoiler', language: 'sql', code: sqlAlfa.expectedQuery },
    { callId: 'wb_sql_sp', toolName: 'update_whiteboard', parsedHints: [], liveCoaching: false, session: sqlSession, persistencePort: port }
  );
  assert.strictEqual(sqlFlagged.result.status, 'DELIVERED_BEHIND_SPOILER_SHIELD');
  assert.strictEqual(sqlFlagged.scheduling, 'WHEN_IDLE');
  assert.strictEqual(sqlFlagged.clientEvent.payload.spoilerShield?.flagged, true);
  const sqlStarterOk = handleUpdateWhiteboard(
    { action: 'write', title: 'SQL Starter', language: 'sql', code: sqlAlfa.initialEditorSql },
    { callId: 'wb_sql_st', toolName: 'update_whiteboard', parsedHints: [], liveCoaching: false, session: sqlSession, persistencePort: port }
  );
  assert.strictEqual(sqlStarterOk.result.status, 'SUCCESS');
  assert.strictEqual(sqlStarterOk.clientEvent.payload.spoilerShield, undefined);

  // bug_hunt parity
  const bugStarter = 'if (!map.containsKey(key)) {\n  map.put(key, expensiveInit(key));\n}';
  const bugFixed = 'public Value getOrCreate(String key) {\n  return map.computeIfAbsent(key, k -> expensiveInit(k));\n}';
  memDb.prepare(`
    INSERT INTO bug_challenges (id, topic_id, topic_name, title, subtopic, code_snippet, bug_explanation, fixed_code, is_solved)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
  `).run('bug_live_70', 'concurrency', 'Concurrency', 'Check-Then-Act', 'Map', bugStarter, 'Non-atomic', bugFixed);

  const bugSession = { ...unpassedSession, tutorMode: 'bug_hunt', questionId: 'bug_live_70', allowFullDisclosure: false };
  const bugFlagged = handleUpdateWhiteboard(
    { action: 'write', title: 'Bug Fix', language: 'java', code: bugFixed },
    { callId: 'wb_bug_sp', toolName: 'update_whiteboard', parsedHints: [], liveCoaching: false, session: bugSession, persistencePort: port }
  );
  assert.strictEqual(bugFlagged.result.status, 'DELIVERED_BEHIND_SPOILER_SHIELD');
  assert.strictEqual(bugFlagged.scheduling, 'WHEN_IDLE');
  assert.strictEqual(bugFlagged.clientEvent.payload.spoilerShield?.flagged, true);

  const bugStarterOk = handleUpdateWhiteboard(
    { action: 'write', title: 'Buggy Starter', language: 'java', code: bugStarter },
    { callId: 'wb_bug_st', toolName: 'update_whiteboard', parsedHints: [], liveCoaching: false, session: bugSession, persistencePort: port }
  );
  assert.strictEqual(bugStarterOk.result.status, 'SUCCESS');
  assert.strictEqual(bugStarterOk.clientEvent.payload.spoilerShield, undefined);

  memDb.prepare('UPDATE bug_challenges SET is_solved = 1 WHERE id = ?').run('bug_live_70');
  const bugSolvedOk = handleUpdateWhiteboard(
    { action: 'write', title: 'Bug Fix After Solve', language: 'java', code: bugFixed },
    { callId: 'wb_bug_ok', toolName: 'update_whiteboard', parsedHints: [], liveCoaching: false, session: { ...bugSession, allowFullDisclosure: false }, persistencePort: port }
  );
  assert.strictEqual(bugSolvedOk.result.status, 'SUCCESS', 'Solved bug_hunt challenge must bypass Spoiler Shield');
  assert.strictEqual(bugSolvedOk.clientEvent.payload.spoilerShield, undefined);

  console.log('  ✅ Test 2 passed\n');
}

async function testPromptAndInitTelemetryHydration(memDb) {
  console.log('[Test 3] session_init hydrates mutationTelemetry, survivingMutants & evaluationReport without Turn 0 ref leak');
  const catalogPort = createSqliteWorkspaceCatalogPort(memDb);
  const blueprint = await LiveSessionBlueprintBuilder.resolveFromParams({
    authenticatedUser: { id: 'user_unpassed', role: 'user' },
    sessionType: 'tutor',
    tutorMode: 'practice_pair',
    challengeId: 'kata_tst_live_1',
    questionId: 'kata_tst_live_1',
    rawInitFrame: {
      type: 'session_init',
      challenge: {
        category: 'testing_mutation',
        track: 'testing_mutation',
        referenceSolutionFiles: [{ path: 'Secret.java', content: REF_SOLUTION_CODE }]
      },
      mutationTelemetry: { hasRun: false, requiredScore: 100 },
      survivingMutants: [
        { id: 'm_boundary_1', name: 'ConditionalsBoundaryMutator', file: 'DiscountEngine.java', line: 4, description: 'Boundary >= vs >' }
      ],
      evaluationReport: {
        status: 'FAILED',
        overallScore: 62,
        summaryReview: 'Missing negative boundary assertions',
        astViolations: [{ rule: 'no-empty-test', line: 12, message: 'Test method has no assertions' }],
        concurrencyFindings: ['Shared mutable discount cache']
      }
    }
  }, {
    getUserProfile: () => ({ primaryStack: 'Java 21', gender: 'female' }),
    findGaps: async () => [],
    resolveChallenge: (input) => LiveWorkspaceStore.resolve(input, catalogPort).getResolved()
  });

  const prompt = blueprint.systemPromptText;
  assert(prompt.includes('inspect_challenge_ground_truth'), 'practice_pair prompt lists inspect_challenge_ground_truth');
  assert(prompt.includes('ЦЕЛЕВЫЕ МУТАНТЫ (ЕЩЁ НЕ ЗАПУСКАЛИСЬ)'), 'Pre-run telemetry uses honest non-misleading header');
  assert(!prompt.includes('ВЫЖИВШИЕ МУТАНТЫ (НЕУБИТЫЕ ТЕСТАМИ)'), 'Pre-run telemetry MUST NOT claim mutants survived');
  assert(prompt.includes('no-empty-test') && prompt.includes('62/100'), 'Gate 2 astViolations & Gate 4 overallScore hydrated');
  assert(prompt.includes('Missing negative boundary assertions'), 'Gate 4 summaryReview hydrated');
  assert(prompt.includes('Shared mutable discount cache'), 'concurrencyFindings hydrated');
  assert(!prompt.includes(SECRET_REF_MARKER), 'Turn 0 prompt MUST NOT leak referenceSolutionFiles');
  assert(!String(blueprint.config.referenceAnswer || '').includes(SECRET_REF_MARKER), 'referenceAnswer MUST NOT contain referenceSolutionFiles');

  // Post-run 100% killed mutants + Gate rejection prompt parity
  const postRunPrompt = composeLiveSystemPrompt({
    sessionType: 'tutor',
    tutorMode: 'practice_pair',
    challengeCategory: 'testing_mutation',
    challengeTrack: 'testing_mutation',
    bugTitle: 'TST-13: VIP Discount Boundary',
    mutationTelemetry: {
      hasRun: true,
      baselinePassed: true,
      mutationScore: 100,
      requiredScore: 100,
      killedCount: 3,
      survivedCount: 0,
      stillbornCount: 0,
      totalMutants: 3
    },
    survivingMutants: [],
    evaluationReport: {
      status: 'FAILED',
      overallScore: 64,
      astViolations: [{ rule: 'assert-count-check', line: 9, message: 'Use AssertJ fluent assertion' }]
    }
  });
  assert(postRunPrompt.includes('100% мутантов уничтожено'), '100% killed summary rendered when survived=0 and stillborn=0');
  assert(postRunPrompt.includes('assert-count-check') && postRunPrompt.includes('64/100'), 'Gate 2/4 failure rendered alongside 100% mutants');

  // Post-run with survivedCount > 0 + mutant cap (10) + null filtering + truncation
  const manyMutants = [
    null,
    ...Array.from({ length: 12 }, (_, idx) => ({
      id: `m_${idx + 1}`,
      name: 'Mutator',
      file: 'Target.java',
      line: idx + 1,
      description: 'D'.repeat(250),
      mutatedContent: 'M'.repeat(280)
    }))
  ];
  const survivedPrompt = composeLiveSystemPrompt({
    sessionType: 'tutor',
    tutorMode: 'practice_pair',
    challengeCategory: 'testing_mutation',
    challengeTrack: 'testing_mutation',
    bugTitle: 'TST-13: VIP Discount Boundary',
    mutationTelemetry: {
      hasRun: true,
      baselinePassed: true,
      mutationScore: 60,
      requiredScore: 100,
      killedCount: 6,
      survivedCount: 4,
      stillbornCount: 0,
      totalMutants: 10
    },
    survivingMutants: manyMutants
  });
  assert(survivedPrompt.includes('ВЫЖИВШИЕ / НЕУБИТЫЕ МУТАНТЫ'), 'hasRun=true & survivedCount>0 renders surviving mutants section');
  assert(survivedPrompt.includes('[Мутант #10]') && !survivedPrompt.includes('[Мутант #11]'), 'survivingMutants capped to 10 in Turn 0 prompt');
  assert(!survivedPrompt.includes('D'.repeat(201)), 'Mutant description truncated to <= 200');
  assert(!survivedPrompt.includes('M'.repeat(241)), 'Mutant mutatedContent truncated to <= 240');

  console.log('  ✅ Test 3 passed\n');
}

function testRuntimeTelemetrySyncIdleGating() {
  console.log('[Test 4] Runtime sandbox/mutation/report frames emit clientContent strictly when idle');
  const clientSocket = createMockSocket();
  const upstream = createMockUpstream(true);
  const fsm = new SessionFsm('CANDIDATE_LISTENING');
  const session = {
    clientSocket,
    upstreamTransport: upstream.port,
    isSetupComplete: true,
    hasCandidateResponded: false, // Turn 0!
    isAiGenerating: false,
    isToolCallPending: false,
    awaitingToolSpeech: false,
    isUpstreamReconnecting: false,
    fsm,
    frameQueue: [],
    lastActivityAt: Date.now()
  };

  const pipe = new DownstreamClientPipe({
    session,
    clientSocket,
    turnMode: 'auto',
    terminate: () => {}
  });

  // 4a. Blocked during Turn 0 (!hasCandidateResponded), but summaries are stored
  pipe.handleFrame(Buffer.from(JSON.stringify({
    type: 'sandbox_result_update',
    summary: '✅ [ВСЕ UNIT-ТЕСТЫ ПРОШЛИ УСПЕШНО] (4/4)'
  })));
  assert.strictEqual(session.latestSandboxSummary, '✅ [ВСЕ UNIT-ТЕСТЫ ПРОШЛИ УСПЕШНО] (4/4)');
  assert.strictEqual(upstream.sent.length, 0, 'MUST NOT emit upstream telemetry during Turn 0');

  // 4b. Blocked during active AI generation (isAiGenerating: true)
  session.hasCandidateResponded = true;
  session.isAiGenerating = true;
  pipe.handleFrame(Buffer.from(JSON.stringify({
    type: 'mutation_result_update',
    summary: '🏆 [PITest: ВСЕ МУТАНТЫ УНИЧТОЖЕНЫ!]: Скор 100%',
    mutationTelemetry: { hasRun: true, baselinePassed: true, mutationScore: 100, survivedCount: 0, stillbornCount: 0 },
    survivingMutants: []
  })));
  assert.strictEqual(session.latestMutationSummary, '🏆 [PITest: ВСЕ МУТАНТЫ УНИЧТОЖЕНЫ!]: Скор 100%');
  assert.strictEqual(session.mutationTelemetry.mutationScore, 100);
  assert.strictEqual(upstream.sent.length, 0, 'MUST NOT emit upstream telemetry during active AI generation');

  // 4c. Blocked while AI_SPEAKING / AI_THINKING / awaitingToolSpeech / isToolCallPending
  session.isAiGenerating = false;
  session.awaitingToolSpeech = true;
  pipe.handleFrame(Buffer.from(JSON.stringify({
    type: 'practice_report_update',
    evaluationReport: { status: 'FAILED', overallScore: 65, astViolations: [{ rule: 'no-sleep', line: 7, message: 'No Thread.sleep' }] }
  })));
  assert.strictEqual(session.evaluationReport.overallScore, 65);
  assert.strictEqual(upstream.sent.length, 0, 'MUST NOT emit upstream telemetry while awaitingToolSpeech');

  // 4d. Idle state emits non-turn-completing clientContent for all 3 frame types
  session.awaitingToolSpeech = false;
  fsm.transition('CANDIDATE_LISTENING');

  pipe.handleFrame(Buffer.from(JSON.stringify({
    type: 'sandbox_result_update',
    summary: '❌ [ТЕСТЫ ПРОВАЛЕНЫ (1/4)]'
  })));
  pipe.handleFrame(Buffer.from(JSON.stringify({
    type: 'mutation_result_update',
    summary: '⚠️ [РЕЗУЛЬТАТЫ PITest]: Скор 75%'
  })));
  pipe.handleFrame(Buffer.from(JSON.stringify({
    type: 'practice_report_update',
    summary: 'Gate 2: 1 AST violation; Gate 4: 65/100',
    evaluationReport: { status: 'FAILED', overallScore: 65, astViolations: [{ rule: 'no-sleep', line: 7, message: 'No Thread.sleep' }] }
  })));

  assert.strictEqual(upstream.sent.length, 3, 'All 3 runtime telemetry frames emitted when idle');
  for (const frame of upstream.sent) {
    assert.strictEqual(frame.clientContent.turnComplete, false, 'Telemetry sync MUST set turnComplete: false');
    assert.strictEqual(frame.clientContent.turns[0].role, 'user');
    assert(frame.clientContent.turns[0].parts[0].text.length > 0);
  }
  assert.strictEqual(session.latestReportSummary, 'Gate 2: 1 AST violation; Gate 4: 65/100');

  // 4e. All idle-gate blockers queue into pendingTelemetrySyncs and flush on CANDIDATE_LISTENING + idle
  let handoffActive = false;
  const gatedUpstreamSent = [];
  const gatedSession = {
    clientSocket,
    upstreamTransport: {
      connect: () => {},
      sendUpstream: (raw) => { gatedUpstreamSent.push(JSON.parse(raw.toString())); return true; },
      isUpstreamOpen: () => true,
      isHandoffActive: () => handoffActive,
      reconnect: () => {},
      close: () => {}
    },
    isSetupComplete: true,
    hasCandidateResponded: true,
    isTerminated: false,
    isAiGenerating: false,
    isToolCallPending: false,
    awaitingToolSpeech: false,
    isUpstreamReconnecting: false,
    fsm: new SessionFsm('CANDIDATE_LISTENING'),
    frameQueue: [],
    lastActivityAt: Date.now()
  };
  const gatedPipe = new DownstreamClientPipe({
    session: gatedSession,
    clientSocket,
    turnMode: 'auto',
    terminate: () => {}
  });

  // Blocker 1: isToolCallPending
  gatedSession.isToolCallPending = true;
  gatedPipe.handleFrame(Buffer.from(JSON.stringify({ type: 'sandbox_result_update', summary: 'Sandbox run 1' })));
  assert.strictEqual(gatedUpstreamSent.length, 0, 'Blocked by isToolCallPending');
  gatedSession.isToolCallPending = false;

  // Blocker 2: isUpstreamReconnecting
  gatedSession.isUpstreamReconnecting = true;
  gatedPipe.handleFrame(Buffer.from(JSON.stringify({ type: 'sandbox_result_update', summary: 'Sandbox run 2 (upserted)' })));
  assert.strictEqual(gatedUpstreamSent.length, 0, 'Blocked by isUpstreamReconnecting');
  gatedSession.isUpstreamReconnecting = false;

  // Blocker 3: isHandoffActive
  handoffActive = true;
  gatedPipe.handleFrame(Buffer.from(JSON.stringify({ type: 'mutation_result_update', summary: 'PITest score 80%' })));
  assert.strictEqual(gatedUpstreamSent.length, 0, 'Blocked by isHandoffActive');
  handoffActive = false;

  // Blockers 4-6: FSM states AI_THINKING, AI_SPEAKING, CANDIDATE_SPEAKING + formatReportSummaryText fallback (omitted summary)
  gatedSession.fsm.transition('AI_THINKING');
  gatedPipe.handleFrame(Buffer.from(JSON.stringify({
    type: 'practice_report_update',
    evaluationReport: {
      status: 'FAILED',
      overallScore: 55,
      summaryReview: 'R'.repeat(600),
      astViolations: [{ rule: 'no-sleep', line: 10, message: 'V'.repeat(250) }]
    }
  })));
  assert.strictEqual(gatedUpstreamSent.length, 0, 'Blocked by fsm=AI_THINKING');

  gatedSession.fsm.transition('AI_SPEAKING');
  gatedPipe.handleFrame(Buffer.from(JSON.stringify({ type: 'sandbox_result_update', summary: 'S'.repeat(1400) })));
  assert.strictEqual(gatedUpstreamSent.length, 0, 'Blocked by fsm=AI_SPEAKING');

  gatedSession.fsm.transition('CANDIDATE_SPEAKING');
  gatedPipe.handleFrame(Buffer.from(JSON.stringify({ type: 'mutation_result_update', summary: 'PITest score 90%' })));
  assert.strictEqual(gatedUpstreamSent.length, 0, 'Blocked by fsm=CANDIDATE_SPEAKING');
  assert.strictEqual(gatedSession.pendingTelemetrySyncs.length, 3, 'Pending telemetry upserted per type while busy');
  assert.strictEqual(flushPendingTelemetrySync(gatedSession), 0, 'flushPendingTelemetrySync does NOT flush while CANDIDATE_SPEAKING');

  // Unblock to CANDIDATE_LISTENING + idle -> flushes 1 combined non-turn-completing clientContent frame
  gatedSession.fsm.transition('CANDIDATE_LISTENING');
  const flushedCount = flushPendingTelemetrySync(gatedSession);
  assert.strictEqual(flushedCount, 3, 'flushPendingTelemetrySync drains all 3 upserted entries');
  assert.strictEqual(gatedSession.pendingTelemetrySyncs.length, 0, 'Queue empty after flush');
  assert.strictEqual(gatedUpstreamSent.length, 1, 'Flushes as a single combined clientContent frame');
  const combinedFrame = gatedUpstreamSent[0];
  assert.strictEqual(combinedFrame.clientContent.turnComplete, false);
  const combinedText = combinedFrame.clientContent.turns[0].parts[0].text;
  assert(combinedText.includes('[ТЕЛЕМЕТРИЯ SANDBOX]:\n' + 'S'.repeat(1200)), 'Exact [ТЕЛЕМЕТРИЯ SANDBOX] prefix & 1200-char cap');
  assert(!combinedText.includes('S'.repeat(1201)), 'Sandbox summary truncated to 1200 chars');
  assert(combinedText.includes('[ТЕЛЕМЕТРИЯ PITest]:\nPITest score 90%'), 'Exact [ТЕЛЕМЕТРИЯ PITest] prefix with latest upserted text');
  assert(combinedText.includes('[ОТЧЁТ ПРОВЕРКИ ГЕЙТОВ (GATE 2 / GATE 4)]:\nСтатус сдачи: FAILED, Gate 4: 55/100'), 'formatReportSummaryText fallback used when summary omitted');
  assert(!combinedText.includes('R'.repeat(501)), 'summaryReview truncated to 500 chars');
  assert(!combinedText.includes('V'.repeat(201)), 'astViolation message truncated to 200 chars');

  console.log('  ✅ Test 4 passed\n');
}

async function run() {
  console.log('========================================================================');
  console.log('🧪 SPEC 69 T3 LIVE GROUND-TRUTH, ANTI-SPOILER & TELEMETRY TEST SUITE');
  console.log('========================================================================\n');

  const memDb = DatabaseBootstrap.createDatabase(':memory:');
  seedMemoryDb(memDb);

  try {
    testToolDeclarationScoping();
    await testToolExecutionAndWhiteboardGuard(memDb);
    await testPromptAndInitTelemetryHydration(memDb);
    testRuntimeTelemetrySyncIdleGating();
    console.log('🎉 ALL SPEC 69 T3 LIVE GROUND-TRUTH & TELEMETRY TESTS PASSED!\n');
  } finally {
    memDb.close();
  }
}

run().catch((err) => {
  console.error('❌ Spec 69 T3 test suite failed:', err);
  process.exit(1);
});
