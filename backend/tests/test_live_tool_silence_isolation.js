/**
 * test_live_tool_silence_isolation.js
 * SOTA Late 2026 Regression Test Suite:
 * 1. Tool-Call Exemption: Verifies that tool calls (e.g. update_whiteboard) never trigger zero-audio recovery nudges.
 * 2. Silence Clarification Toggle: Verifies that enableSilenceClarification: false completely suppresses canned re-asking.
 * 3. Verified isolation against false "Я тебя не расслышала" voice prompts.
 */

process.env.DB_PATH = ':memory:';

const http = require('http');
const assert = require('assert');
const { WebSocketServer, WebSocket } = require('ws');
const { createUpstreamLiveChannel } = require('../dist/services/live/UpstreamLiveChannel');
const { SessionFsm } = require('../dist/services/live/sessionFsm');

console.log('========================================================================');
console.log('🧪 SOTA REGRESSION SUITE: TOOL-CALL & SILENCE CLARIFICATION ISOLATION');
console.log('========================================================================\n');

async function createSocketPair() {
  const server = http.createServer();
  const wss = new WebSocketServer({ server });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const serverSidePromise = new Promise((resolve) => wss.on('connection', resolve));
  const clientSide = new WebSocket(`ws://127.0.0.1:${port}`);
  await new Promise((resolve) => clientSide.on('open', resolve));
  const serverSide = await serverSidePromise;

  return { server, wss, clientSide, serverSide };
}

async function closeSocketPair(pair) {
  try {
    pair.clientSide.removeAllListeners();
    pair.clientSide.terminate();
    pair.serverSide.removeAllListeners();
    pair.serverSide.terminate();
    pair.wss.close();
    pair.server.close();
  } catch {}
}

async function createMockUpstream() {
  const server = http.createServer();
  const wss = new WebSocketServer({ server });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  let socket = null;
  const connectedPromise = new Promise((resolve) => {
    wss.on('connection', (ws) => {
      socket = ws;
      resolve(ws);
    });
  });
  return {
    port,
    getSocket: () => socket,
    waitForConnection: () => connectedPromise,
    close: async () => {
      socket?.terminate();
      wss.close();
      server.close();
    }
  };
}

async function runTests() {
  let passed = 0;

  // TEST 1: Tool call (update_whiteboard) MUST NOT trigger recovery nudge
  {
    console.log('[Test 1] Tool-Call Exemption: update_whiteboard does not trigger recovery nudge');
    const clientPair = await createSocketPair();
    const upstream = await createMockUpstream();

    const session = {
      clientSocket: clientPair.serverSide,
      isSetupComplete: true,
      frameQueue: [],
      sessionId: 'test_tool_isolation_sess',
      questionId: 'Q_TOOL_1',
      sessionStartedAt: Date.now(),
      lastActivityAt: Date.now(),
      hasCandidateResponded: true,
      currentTurnIndex: 1,
      enableSilenceClarification: true // Even if enabled, tool call must exempt!
    };

    const router = createUpstreamLiveChannel({
      session,
      setupMessage: { setup: { model: 'models/gemini-live-v3' } },
      upstreamWsUrl: `ws://127.0.0.1:${upstream.port}`,
      clientSocket: clientPair.serverSide,
      terminate: () => {},
      sessionId: 'test_tool_isolation_sess',
      questionId: 'Q_TOOL_1',
      sessionType: 'interview',
      tutorMode: '',
      bugTitle: '',
      questionText: 'Demonstrate code.',
      topic: 'Java',
      voiceName: 'Kore',
      isRetry: false,
      isResumed: false,
      initialUserMessage: '',
      totalQuestions: 5,
      questionIndex: 0,
      parsedHints: [],
      liveCoaching: false,
      liveModel: 'gemini-live-v3'
    });

    router.connect();
    const upstreamSocket = await upstream.waitForConnection();

    const upstreamReceivedMessages = [];
    upstreamSocket.on('message', (raw) => {
      try {
        upstreamReceivedMessages.push(JSON.parse(raw.toString('utf8')));
      } catch {}
    });

    // Simulate upstream Gemini sending setupComplete
    upstreamSocket.send(JSON.stringify({ setupComplete: true }));
    await new Promise((r) => setTimeout(r, 60));

    // Simulate upstream Gemini sending update_whiteboard tool call
    upstreamSocket.send(JSON.stringify({
      toolCall: {
        functionCalls: [
          {
            id: 'call_wb_123',
            name: 'update_whiteboard',
            args: { action: 'write', title: 'Example', code: 'public class Main {}' }
          }
        ]
      }
    }));
    await new Promise((r) => setTimeout(r, 60));

    // Simulate upstream Gemini sending turnComplete waiting for tool response
    upstreamSocket.send(JSON.stringify({
      serverContent: {
        turnComplete: true,
        interactionStatus: 'IDLE'
      }
    }));
    await new Promise((r) => setTimeout(r, 100));

    // Verify upstream received toolResponse
    const hasToolResponse = upstreamReceivedMessages.some(m => m.toolResponse);
    assert(hasToolResponse, 'Upstream should receive toolResponse for update_whiteboard');

    // Verify upstream did NOT receive the annoying recovery nudge
    const hasRecoveryNudge = upstreamReceivedMessages.some(m => {
      const turns = m.clientContent?.turns || [];
      return turns.some(t => t.parts?.some(p => p.text?.includes('Я тебя не расслышала')));
    });

    assert.strictEqual(hasRecoveryNudge, false, 'Tool-call MUST NOT trigger "Я тебя не расслышала" prompt injection!');
    console.log('  ✅ Test 1 Passed: Tool call correctly exempted from zero-audio recovery nudge.\n');
    passed++;

    await closeSocketPair(clientPair);
    await upstream.close();
  }

  // TEST 2: Silence clarification FALSE (default) suppresses recovery nudge
  {
    console.log('[Test 2] Setting enableSilenceClarification: false suppresses recovery nudge on silence');
    const clientPair = await createSocketPair();
    const upstream = await createMockUpstream();

    const session = {
      clientSocket: clientPair.serverSide,
      isSetupComplete: true,
      frameQueue: [],
      sessionId: 'test_silence_suppressed',
      questionId: 'Q_SILENCE_1',
      sessionStartedAt: Date.now(),
      lastActivityAt: Date.now(),
      hasCandidateResponded: true,
      currentTurnIndex: 1,
      enableSilenceClarification: false // Default production invariant!
    };

    const router = createUpstreamLiveChannel({
      session,
      setupMessage: { setup: { model: 'models/gemini-live-v3' } },
      upstreamWsUrl: `ws://127.0.0.1:${upstream.port}`,
      clientSocket: clientPair.serverSide,
      terminate: () => {},
      sessionId: 'test_silence_suppressed',
      questionId: 'Q_SILENCE_1',
      sessionType: 'interview',
      tutorMode: '',
      bugTitle: '',
      questionText: 'Explain volatile.',
      topic: 'Java',
      voiceName: 'Kore',
      isRetry: false,
      isResumed: false,
      initialUserMessage: '',
      totalQuestions: 5,
      questionIndex: 0,
      parsedHints: [],
      liveCoaching: false,
      liveModel: 'gemini-live-v3'
    });

    router.connect();
    const upstreamSocket = await upstream.waitForConnection();

    const upstreamReceivedMessages = [];
    upstreamSocket.on('message', (raw) => {
      try {
        upstreamReceivedMessages.push(JSON.parse(raw.toString('utf8')));
      } catch {}
    });

    upstreamSocket.send(JSON.stringify({ setupComplete: true }));
    await new Promise((r) => setTimeout(r, 60));

    // Simulate upstream Gemini sending 0-audio turnComplete without any text or tool
    upstreamSocket.send(JSON.stringify({
      serverContent: {
        turnComplete: true,
        interactionStatus: 'IDLE'
      }
    }));
    await new Promise((r) => setTimeout(r, 100));

    const hasRecoveryNudge = upstreamReceivedMessages.some(m => {
      const turns = m.clientContent?.turns || [];
      return turns.some(t => t.parts?.some(p => p.text?.includes('Я тебя не расслышала')));
    });

    assert.strictEqual(hasRecoveryNudge, false, 'With enableSilenceClarification: false, recovery nudge MUST NOT be dispatched!');
    console.log('  ✅ Test 2 Passed: Silent turn smoothly sealed without intrusive clarification phrase.\n');
    passed++;

    await closeSocketPair(clientPair);
    await upstream.close();
  }

  // TEST 3: Silence clarification TRUE triggers recovery nudge on real acoustic silence
  {
    console.log('[Test 3] Setting enableSilenceClarification: true dispatches recovery nudge on real silence');
    const clientPair = await createSocketPair();
    const upstream = await createMockUpstream();

    const session = {
      clientSocket: clientPair.serverSide,
      isSetupComplete: true,
      frameQueue: [],
      sessionId: 'test_silence_enabled',
      questionId: 'Q_SILENCE_2',
      sessionStartedAt: Date.now(),
      lastActivityAt: Date.now(),
      hasCandidateResponded: true,
      currentTurnIndex: 1,
      enableSilenceClarification: true // Explicitly enabled by user!
    };

    const router = createUpstreamLiveChannel({
      session,
      setupMessage: { setup: { model: 'models/gemini-live-v3' } },
      upstreamWsUrl: `ws://127.0.0.1:${upstream.port}`,
      clientSocket: clientPair.serverSide,
      terminate: () => {},
      sessionId: 'test_silence_enabled',
      questionId: 'Q_SILENCE_2',
      sessionType: 'interview',
      tutorMode: '',
      bugTitle: '',
      questionText: 'Explain volatile.',
      topic: 'Java',
      voiceName: 'Kore',
      isRetry: false,
      isResumed: false,
      initialUserMessage: '',
      totalQuestions: 5,
      questionIndex: 0,
      parsedHints: [],
      liveCoaching: false,
      liveModel: 'gemini-live-v3'
    });

    router.connect();
    const upstreamSocket = await upstream.waitForConnection();

    const upstreamReceivedMessages = [];
    upstreamSocket.on('message', (raw) => {
      try {
        upstreamReceivedMessages.push(JSON.parse(raw.toString('utf8')));
      } catch {}
    });

    upstreamSocket.send(JSON.stringify({ setupComplete: true }));
    await new Promise((r) => setTimeout(r, 60));

    // Simulate upstream Gemini sending 0-audio turnComplete on acoustic silence
    upstreamSocket.send(JSON.stringify({
      serverContent: {
        turnComplete: true,
        interactionStatus: 'IDLE'
      }
    }));
    await new Promise((r) => setTimeout(r, 100));

    const hasRecoveryNudge = upstreamReceivedMessages.some(m => {
      const turns = m.clientContent?.turns || [];
      return turns.some(t => t.parts?.some(p => p.text?.includes('Я тебя не расслышала')));
    });

    assert(hasRecoveryNudge, 'With enableSilenceClarification: true, recovery nudge SHOULD be dispatched on real non-tool silence');
    console.log('  ✅ Test 3 Passed: Recovery nudge dispatched only when explicitly requested.\n');
    passed++;

    await closeSocketPair(clientPair);
    await upstream.close();
  }

  // TEST 4: Adaptive update_whiteboard(write) with 0ms audio uses WHEN_IDLE, emits tool_awaiting_speech, holds AI_THINKING until speech
  {
    console.log('[Test 4] Adaptive update_whiteboard(write) with 0 audio uses WHEN_IDLE & holds AI_THINKING until follow-up speech');
    const clientPair = await createSocketPair();
    const upstream = await createMockUpstream();

    const fsm = new SessionFsm('AI_SPEAKING');
    const session = {
      clientSocket: clientPair.serverSide,
      isSetupComplete: true,
      frameQueue: [],
      sessionId: 'test_wb_when_idle',
      questionId: 'Q_WB_4',
      sessionStartedAt: Date.now(),
      lastActivityAt: Date.now(),
      hasCandidateResponded: true,
      currentTurnIndex: 1,
      currentTurnAudioBytes: 0,
      enableSilenceClarification: true,
      fsm
    };

    const clientReceived = [];
    clientPair.clientSide.on('message', (raw) => {
      try { clientReceived.push(JSON.parse(raw.toString('utf8'))); } catch {}
    });

    const router = createUpstreamLiveChannel({
      session,
      setupMessage: { setup: { model: 'models/gemini-live-v3' } },
      upstreamWsUrl: `ws://127.0.0.1:${upstream.port}`,
      clientSocket: clientPair.serverSide,
      terminate: () => {},
      sessionId: 'test_wb_when_idle',
      questionId: 'Q_WB_4',
      sessionType: 'interview',
      tutorMode: 'practice_pair',
      bugTitle: '',
      questionText: 'Explain ConcurrentHashMap.',
      topic: 'Java',
      voiceName: 'Kore',
      isRetry: false,
      isResumed: false,
      initialUserMessage: '',
      totalQuestions: 5,
      questionIndex: 0,
      parsedHints: [],
      liveCoaching: false,
      liveModel: 'gemini-live-v3'
    });

    router.connect();
    const upstreamSocket = await upstream.waitForConnection();

    const upstreamReceived = [];
    upstreamSocket.on('message', (raw) => {
      try { upstreamReceived.push(JSON.parse(raw.toString('utf8'))); } catch {}
    });

    upstreamSocket.send(JSON.stringify({ setupComplete: true }));
    await new Promise((r) => setTimeout(r, 60));

    upstreamSocket.send(JSON.stringify({
      toolCall: {
        functionCalls: [
          {
            id: 'wb_call_4',
            name: 'update_whiteboard',
            args: { action: 'write', title: 'CHM Buckets', language: 'java', code: 'Node<K,V>[] table;' }
          }
        ]
      }
    }));
    await new Promise((r) => setTimeout(r, 80));

    const toolResp = upstreamReceived.find((m) => m.toolResponse);
    assert(toolResp, 'Upstream should receive toolResponse');
    assert.strictEqual(toolResp.toolResponse.functionResponses[0].scheduling, 'WHEN_IDLE', 'With 0ms spoken audio, update_whiteboard(write) MUST schedule WHEN_IDLE');
    assert(clientReceived.some((m) => m.type === 'tool_awaiting_speech'), 'Client MUST receive tool_awaiting_speech');
    assert.strictEqual(session.awaitingToolSpeech, true, 'session.awaitingToolSpeech MUST be true');

    // Empty turnComplete closing the toolCall turn must keep backend FSM in AI_THINKING
    upstreamSocket.send(JSON.stringify({
      serverContent: { turnComplete: true, interactionStatus: 'IDLE' }
    }));
    await new Promise((r) => setTimeout(r, 80));
    assert.strictEqual(fsm.state, 'AI_THINKING', 'Backend FSM must hold AI_THINKING while awaiting whiteboard speech');

    const hasNudge = upstreamReceived.some((m) =>
      m.clientContent?.turns?.some((t) => t.parts?.some((p) => p.text?.includes('Я тебя не расслышала')))
    );
    assert.strictEqual(hasNudge, false, 'Must NOT trigger silence clarification while awaiting tool speech');

    // Now follow-up explanation speech arrives and completes
    upstreamSocket.send(JSON.stringify({
      serverContent: {
        modelTurn: {
          parts: [
            { inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(4800).toString('base64') } },
            { text: 'Смотри на массив бакетов.' }
          ]
        },
        turnComplete: true,
        interactionStatus: 'IDLE'
      }
    }));
    await new Promise((r) => setTimeout(r, 80));

    assert.strictEqual(session.awaitingToolSpeech, false, 'session.awaitingToolSpeech cleared when follow-up speech arrives');
    assert.strictEqual(fsm.state, 'CANDIDATE_LISTENING', 'FSM unlocks CANDIDATE_LISTENING after follow-up speech');
    console.log('  ✅ Test 4 Passed: Multimodal whiteboard + speech handoff verified.\n');
    passed++;

    router.close();
    await closeSocketPair(clientPair);
    await upstream.close();
  }

  // TEST 5: update_whiteboard(clear) OR spokenAudioBytes >= 24000 uses SILENT and omits tool_awaiting_speech
  {
    console.log('[Test 5] update_whiteboard(clear) or >= 24000 audio bytes uses SILENT scheduling');
    const clientPair = await createSocketPair();
    const upstream = await createMockUpstream();

    const session = {
      clientSocket: clientPair.serverSide,
      isSetupComplete: true,
      frameQueue: [],
      sessionId: 'test_wb_silent',
      questionId: 'Q_WB_5',
      sessionStartedAt: Date.now(),
      lastActivityAt: Date.now(),
      hasCandidateResponded: true,
      currentTurnIndex: 1,
      currentTurnAudioBytes: 25000 // Already >= 500ms spoken in this turn!
    };

    const clientReceived = [];
    clientPair.clientSide.on('message', (raw) => {
      try { clientReceived.push(JSON.parse(raw.toString('utf8'))); } catch {}
    });

    const router = createUpstreamLiveChannel({
      session,
      setupMessage: { setup: { model: 'models/gemini-live-v3' } },
      upstreamWsUrl: `ws://127.0.0.1:${upstream.port}`,
      clientSocket: clientPair.serverSide,
      terminate: () => {},
      sessionId: 'test_wb_silent',
      questionId: 'Q_WB_5',
      sessionType: 'interview',
      tutorMode: 'practice_pair',
      bugTitle: '',
      questionText: 'Explain ConcurrentHashMap.',
      topic: 'Java',
      voiceName: 'Kore',
      isRetry: false,
      isResumed: false,
      initialUserMessage: '',
      totalQuestions: 5,
      questionIndex: 0,
      parsedHints: [],
      liveCoaching: false,
      liveModel: 'gemini-live-v3'
    });

    router.connect();
    const upstreamSocket = await upstream.waitForConnection();

    const upstreamReceived = [];
    upstreamSocket.on('message', (raw) => {
      try { upstreamReceived.push(JSON.parse(raw.toString('utf8'))); } catch {}
    });

    upstreamSocket.send(JSON.stringify({ setupComplete: true }));
    await new Promise((r) => setTimeout(r, 60));

    // 5a: write after >= 24000 bytes audio already spoken
    upstreamSocket.send(JSON.stringify({
      toolCall: {
        functionCalls: [
          {
            id: 'wb_call_5a',
            name: 'update_whiteboard',
            args: { action: 'write', title: 'After Speech', code: 'int x = 1;' }
          }
        ]
      }
    }));
    await new Promise((r) => setTimeout(r, 70));

    // 5b: clear with 0 bytes
    session.currentTurnAudioBytes = 0;
    upstreamSocket.send(JSON.stringify({
      toolCall: {
        functionCalls: [
          {
            id: 'wb_call_5b',
            name: 'update_whiteboard',
            args: { action: 'clear' }
          }
        ]
      }
    }));
    await new Promise((r) => setTimeout(r, 70));

    const resp5a = upstreamReceived.find((m) => m.toolResponse?.functionResponses?.[0]?.id === 'wb_call_5a');
    const resp5b = upstreamReceived.find((m) => m.toolResponse?.functionResponses?.[0]?.id === 'wb_call_5b');
    assert.strictEqual(resp5a?.toolResponse?.functionResponses?.[0]?.scheduling, 'SILENT', 'write after >= 24000 bytes must schedule SILENT');
    assert.strictEqual(resp5b?.toolResponse?.functionResponses?.[0]?.scheduling, 'SILENT', 'clear action must schedule SILENT');
    assert.strictEqual(clientReceived.some((m) => m.type === 'tool_awaiting_speech'), false, 'SILENT whiteboard calls must NOT emit tool_awaiting_speech');
    console.log('  ✅ Test 5 Passed: SILENT whiteboard scheduling verified for clear and post-speech writes.\n');
    passed++;

    router.close();
    await closeSocketPair(clientPair);
    await upstream.close();
  }

  // TEST 6: Spec 70 T2 - Shielded update_whiteboard with >= 24000 audio bytes forces WHEN_IDLE, preserves directive & skips dedup cache
  {
    console.log('[Test 6] Spec 70 T2: Shielded update_whiteboard with >= 24000 audio bytes keeps WHEN_IDLE & directive');
    const clientPair = await createSocketPair();
    const upstream = await createMockUpstream();
    const { findSqlChallengeById } = require('../dist/services/companies/sqlChallengeCatalog');
    const sqlAlfa = findSqlChallengeById('sql-alfa-01');

    const session = {
      clientSocket: clientPair.serverSide,
      isSetupComplete: true,
      frameQueue: [],
      sessionId: 'test_wb_shield_when_idle',
      questionId: 'sql-alfa-01',
      tutorMode: 'sql_pair',
      sessionStartedAt: Date.now(),
      lastActivityAt: Date.now(),
      hasCandidateResponded: true,
      currentTurnIndex: 1,
      currentTurnAudioBytes: 30000 // >= 24000 bytes already spoken in turn!
    };

    const clientReceived = [];
    clientPair.clientSide.on('message', (raw) => {
      try { clientReceived.push(JSON.parse(raw.toString('utf8'))); } catch {}
    });

    const router = createUpstreamLiveChannel({
      session,
      setupMessage: { setup: { model: 'models/gemini-live-v3' } },
      upstreamWsUrl: `ws://127.0.0.1:${upstream.port}`,
      clientSocket: clientPair.serverSide,
      terminate: () => {},
      sessionId: 'test_wb_shield_when_idle',
      questionId: 'sql-alfa-01',
      sessionType: 'tutor',
      tutorMode: 'sql_pair',
      bugTitle: '',
      questionText: 'SQL Alfa 01',
      topic: 'PostgreSQL',
      voiceName: 'Kore',
      isRetry: false,
      isResumed: false,
      initialUserMessage: '',
      totalQuestions: 1,
      questionIndex: 0,
      parsedHints: [],
      liveCoaching: false,
      liveModel: 'gemini-live-v3'
    });

    router.connect();
    const upstreamSocket = await upstream.waitForConnection();

    const upstreamReceived = [];
    upstreamSocket.on('message', (raw) => {
      try { upstreamReceived.push(JSON.parse(raw.toString('utf8'))); } catch {}
    });

    upstreamSocket.send(JSON.stringify({ setupComplete: true }));
    await new Promise((r) => setTimeout(r, 60));

    upstreamSocket.send(JSON.stringify({
      toolCall: {
        functionCalls: [
          {
            id: 'wb_shield_audio_high',
            name: 'update_whiteboard',
            args: { action: 'write', title: 'SQL Spoiler', language: 'sql', code: sqlAlfa.expectedQuery }
          }
        ]
      }
    }));
    await new Promise((r) => setTimeout(r, 80));

    const resp = upstreamReceived.find((m) => m.toolResponse?.functionResponses?.[0]?.id === 'wb_shield_audio_high');
    const fnResp = resp?.toolResponse?.functionResponses?.[0];
    assert(fnResp, 'Upstream should receive toolResponse for shielded update_whiteboard');
    assert.strictEqual(fnResp.scheduling, 'WHEN_IDLE', 'Shielded update_whiteboard MUST keep WHEN_IDLE even when audio >= 24000');
    assert.strictEqual(fnResp.response?.result?.status, 'DELIVERED_BEHIND_SPOILER_SHIELD');
    assert.ok(fnResp.response?.result?.directive, 'Shielded update_whiteboard MUST preserve directive even when audio >= 24000');
    assert.strictEqual(clientReceived.some((m) => m.type === 'tool_awaiting_speech'), false, 'audio >= 24000 does not emit tool_awaiting_speech');

    const wbEv = clientReceived.find((m) => m.type === 'whiteboard_update');
    assert(wbEv, 'Client MUST receive whiteboard_update even when shielded');
    assert.strictEqual(wbEv.payload.code, sqlAlfa.expectedQuery);
    assert.strictEqual(wbEv.payload.spoilerShield?.flagged, true);
    assert.ok((wbEv.payload.spoilerShield?.similarityPercent ?? 0) >= 72);
    assert.strictEqual(session.toolDedupCache?.update_whiteboard, undefined, 'Shielded result MUST NOT populate toolDedupCache');

    console.log('  ✅ Test 6 Passed: Shielded update_whiteboard preserves WHEN_IDLE, directive, Spoiler Shield & skips dedup cache.\n');
    passed++;

    router.close();
    await closeSocketPair(clientPair);
    await upstream.close();
  }

  console.log(`========================================================================`);
  console.log(`🎉 ALL ${passed}/6 TOOL-CALL & SILENCE CLARIFICATION TESTS PASSED!`);
  console.log(`========================================================================\n`);
  process.exit(0);
}

runTests().catch((err) => {
  console.error('❌ Test suite failed:', err);
  process.exit(1);
});
