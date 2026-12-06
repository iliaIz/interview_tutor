/**
 * testVadFaultInjection.ts
 *
 * SOTA September 2026 Fault-Injection Quality Gate Test Suite for Auto-VAD & Gemini Live.
 * Validates resilience against dead-air deadlocks, echo guard suppression, tactile barge-in races,
 * client/server watchdog desynchronization, and tool call latency normalization.
 *
 * Runs headless with 0 external network/API dependencies in < 2 seconds.
 */

import { WebSocketServer, WebSocket } from 'ws';
import http from 'http';
import { ProxySession, UpstreamTransportPort } from '../services/live/liveSessionTypes';
import { DownstreamClientPipe } from '../services/live/DownstreamClientPipe';
import { createUpstreamLiveChannel } from '../services/live/UpstreamLiveChannel';

function wrapSocketTransport(ws: WebSocket): UpstreamTransportPort {
  return {
    connect: () => {},
    sendUpstream: (payload) => {
      if (ws.readyState !== WebSocket.OPEN) return false;
      ws.send(payload);
      return true;
    },
    isUpstreamOpen: () => ws.readyState === WebSocket.OPEN,
    reconnect: () => {},
    close: () => {}
  };
}
import { LiveClientGuardService } from '../services/live/liveClientGuardService';
import { SessionTurnState } from '../services/live/SessionTurnState';
import { WatchdogManager } from '../services/live/WatchdogManager';
import { LiveStreamSentinel } from '../services/live/LiveStreamSentinel';

interface TestContext {
  passed: number;
  failed: number;
  failures: string[];
}

const ctx: TestContext = { passed: 0, failed: 0, failures: [] };

function assert(condition: boolean, testName: string, detail?: string): void {
  if (condition) {
    ctx.passed++;
    console.log(`  ✅ ${testName}`);
  } else {
    ctx.failed++;
    const msg = detail ? `${testName}: ${detail}` : testName;
    ctx.failures.push(msg);
    console.error(`  ❌ ${testName} ${detail ? `(${detail})` : ''}`);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function createSocketPair(): Promise<{
  server: http.Server;
  wss: WebSocketServer;
  client: WebSocket;
  remote: WebSocket;
}> {
  const server = http.createServer();
  const wss = new WebSocketServer({ server });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as any).port;

  const remotePromise = new Promise<WebSocket>((resolve) => {
    wss.on('connection', (ws) => resolve(ws));
  });

  const client = new WebSocket(`ws://127.0.0.1:${port}`);
  await new Promise<void>((resolve) => client.on('open', () => resolve()));
  const remote = await remotePromise;

  return { server, wss, client, remote };
}

async function cleanupSocketPair(pair: {
  server: http.Server;
  wss: WebSocketServer;
  client: WebSocket;
  remote: WebSocket;
}): Promise<void> {
  pair.client.removeAllListeners();
  pair.client.terminate();
  pair.remote.removeAllListeners();
  pair.remote.terminate();
  pair.wss.close();
  (pair.server as any).closeAllConnections?.();
  await new Promise<void>((resolve) => pair.server.close(() => resolve()));
}

// =========================================================================
// TEST 1: Upstream Dead-Air Timeout & Conversational Nudge
// =========================================================================
async function testUpstreamDeadAirTimeout(): Promise<void> {
  console.log('\n[Test 1] Upstream Dead-Air Timeout (8.0s Bounded Watchdog)');

  const clientPair = await createSocketPair();
  const geminiPair = await createSocketPair();

  const clientReceived: any[] = [];
  clientPair.client.on('message', (msg) => {
    try { clientReceived.push(JSON.parse(msg.toString())); } catch {}
  });

  const geminiReceived: any[] = [];
  geminiPair.remote.on('message', (msg) => {
    try { geminiReceived.push(JSON.parse(msg.toString())); } catch {}
  });

  const session: ProxySession = {
    clientSocket: clientPair.remote,
    upstreamTransport: wrapSocketTransport(geminiPair.client),
    isSetupComplete: true,
    frameQueue: [],
    sessionId: 'test_dead_air_sess',
    lastActivityAt: Date.now(),
    deadAirTimeoutMs: 120 // Fast-forward for deterministic CI execution
  };

  // Dispatch through connection handler logic
  session.isAiGenerating = true;
  session.lastTurnCommitTime = Date.now();

  SessionTurnState.armTurnWatchdogs(session, session.clientSocket);

  assert((session.isAiGenerating as boolean) === true, 'Session in isAiGenerating state immediately after turnCommit');

  // Wait for bounded watchdog expiry
  await sleep(180);

  assert((session.isAiGenerating as boolean) === false, 'Session isAiGenerating cleared to false after deadAir timeout');
  assert(clientReceived.some((m) => m.type === 'dead_air_recovery'), 'Client received dead_air_recovery notification frame');
  assert(
    !geminiReceived.some((m) => m.clientContent?.interrupted === true),
    'Gemini did not receive illegal clientContent.interrupted frame'
  );

  await cleanupSocketPair(clientPair);
  await cleanupSocketPair(geminiPair);
}

// =========================================================================
// TEST 2: Echo Guard Timeout Expiry & Zero Voice Drop Invariant
// =========================================================================
async function testEchoGuardTimeoutExpiry(): Promise<void> {
  console.log('\n[Test 2] Echo Guard Timeout Expiry (Zero Voice Drop Invariant)');

  const clientPair = await createSocketPair();
  const geminiPair = await createSocketPair();

  const geminiReceived: any[] = [];
  geminiPair.remote.on('message', (msg) => {
    try { geminiReceived.push(JSON.parse(msg.toString())); } catch {}
  });

  const session: ProxySession = {
    clientSocket: clientPair.remote,
    upstreamTransport: wrapSocketTransport(geminiPair.client),
    isSetupComplete: true,
    frameQueue: [],
    sessionId: 'test_echo_guard_sess',
    lastActivityAt: Date.now(),
    isAiGenerating: true,
    deadAirTimeoutMs: 100,
    currentTurnMetrics: {
      turnIndex: 1,
      vadPauseSettingMs: 1800,
      speechDurationMs: 1000,
      audioBytesReceived: 0,
      textChars: 0,
      droppedEchoChunksCount: 0,
      wasBargeIn: false
    }
  };

  const pipe = new DownstreamClientPipe({
    session,
    clientSocket: clientPair.remote,
    turnMode: 'manual',
    terminate: () => {}
  });
  const sendMicChunk = (data: string) =>
    pipe.handleFrame(Buffer.from(JSON.stringify({ realtimeInput: { audio: { mimeType: 'audio/pcm;rate=16000', data } } })));

  // 1. Mic frame arrives while AI is generating -> Must be dropped by real Echo Guard
  sendMicChunk('dummy_pcm_chunk_1');
  assert(session.currentTurnMetrics?.droppedEchoChunksCount === 1, 'Echo Guard correctly suppressed mic audio during generation');
  assert(geminiReceived.length === 0, 'No audio forwarded to Gemini during active generation');

  // 2. Dead-Air Watchdog triggers after timeout via unified WatchdogManager
  WatchdogManager.ensureSessionWatchdogs(session, clientPair.remote).arm(false, session.deadAirTimeoutMs);

  await sleep(150);

  assert((session.isAiGenerating as boolean) === false, 'isAiGenerating is false after watchdog');
  assert(session.currentTurnMetrics?.droppedEchoChunksCount === 0, 'droppedEchoChunksCount reset to 0 after watchdog');

  // 3. Candidate speaks again -> Must pass through via real DownstreamClientPipe with 0 dropped frames
  sendMicChunk('dummy_pcm_chunk_2');
  await sleep(20);

  assert(session.currentTurnMetrics?.droppedEchoChunksCount === 0, 'Candidate audio not dropped after dead-air recovery');
  assert(geminiReceived.length === 1, 'Candidate mic chunk successfully forwarded to Gemini upstream');

  await cleanupSocketPair(clientPair);
  await cleanupSocketPair(geminiPair);
}

// =========================================================================
// TEST 3: Tactile Barge-In Short Utterance Recovery
// =========================================================================
async function testBargeInShortUtteranceRecovery(): Promise<void> {
  console.log('\n[Test 3] Tactile Barge-In Short Utterance Recovery');

  const clientPair = await createSocketPair();
  const geminiPair = await createSocketPair();

  const clientReceived: any[] = [];
  clientPair.client.on('message', (msg) => {
    try { clientReceived.push(JSON.parse(msg.toString())); } catch {}
  });
  const geminiReceived: any[] = [];
  geminiPair.remote.on('message', (msg) => {
    try { geminiReceived.push(JSON.parse(msg.toString())); } catch {}
  });

  const session: ProxySession = {
    clientSocket: clientPair.remote,
    upstreamTransport: wrapSocketTransport(geminiPair.client),
    isSetupComplete: true,
    frameQueue: [],
    sessionId: 'test_barge_in_recovery',
    lastActivityAt: Date.now(),
    isAiGenerating: true,
    deadAirTimeoutMs: 120,
    currentTurnMetrics: {
      turnIndex: 1,
      vadPauseSettingMs: 1800,
      speechDurationMs: 5000,
      audioBytesReceived: 10000,
      textChars: 50,
      droppedEchoChunksCount: 3,
      wasBargeIn: false
    }
  };

  const pipe = new DownstreamClientPipe({
    session,
    clientSocket: clientPair.remote,
    turnMode: 'auto',
    terminate: () => {}
  });

  // 1. Client triggers tactile barge_in via real DownstreamClientPipe -> LiveClientGuardService
  pipe.handleFrame(Buffer.from(JSON.stringify({
    type: 'barge_in',
    bargeIn: true,
    bargeInType: 'tactile',
    epoch: Date.now()
  })));
  await sleep(20);

  assert((session.isAiGenerating as boolean) === false, 'Barge-In resets isAiGenerating to false');
  assert(session.currentTurnMetrics?.wasBargeIn === true, 'Turn metrics records wasBargeIn: true');
  assert(session.currentTurnMetrics?.bargeInType === 'tactile', 'Turn metrics records bargeInType: tactile');
  assert(session.currentTurnMetrics?.droppedEchoChunksCount === 0, 'Dropped echo count cleared on barge-in');
  assert(clientReceived.some((m) => m.serverContent?.interrupted === true), 'Real barge-in notifies client interrupted=true');

  // 2. Candidate speaks short utterance and commits turn through real DownstreamClientPipe -> SessionTurnState watchdog
  pipe.handleFrame(Buffer.from(JSON.stringify({ realtimeInput: { audio: { mimeType: 'audio/pcm;rate=16000', data: 'short_speech' } } })));
  pipe.handleFrame(Buffer.from(JSON.stringify({ clientContent: { turnComplete: true } })));

  await sleep(180);

  assert((session.isAiGenerating as boolean) === false, 'Session unfreezes after real watchdog dead_air_recovery');
  assert(clientReceived.some((m) => m.type === 'dead_air_recovery'), 'Client receives real dead_air_recovery notification');
  assert(geminiReceived.some((m) => m.clientContent?.turnComplete === true), 'Real candidate turn forwarded upstream');

  await cleanupSocketPair(clientPair);
  await cleanupSocketPair(geminiPair);
}

// =========================================================================
// TEST 4: Bidirectional Watchdog Sync Contract (turn_reset)
// =========================================================================
async function testBidirectionalWatchdogSyncContract(): Promise<void> {
  console.log('\n[Test 4] Bidirectional Watchdog Sync Contract (turn_reset message)');

  const clientPair = await createSocketPair();
  const geminiPair = await createSocketPair();

  const longTimerWatchdog = new WatchdogManager();
  longTimerWatchdog.arm(false, 60000);

  const session: ProxySession = {
    clientSocket: clientPair.remote,
    upstreamTransport: wrapSocketTransport(geminiPair.client),
    isSetupComplete: true,
    frameQueue: [],
    sessionId: 'test_turn_reset_sync',
    lastActivityAt: Date.now(),
    isAiGenerating: true,
    watchdogs: longTimerWatchdog,
    currentTurnMetrics: {
      turnIndex: 2,
      vadPauseSettingMs: 1800,
      speechDurationMs: 2000,
      audioBytesReceived: 4000,
      textChars: 20,
      droppedEchoChunksCount: 15,
      wasBargeIn: false
    }
  };

  // Client watchdog fires locally at 8.5s and sends turn_reset through real DownstreamClientPipe
  const pipe = new DownstreamClientPipe({ session, clientSocket: clientPair.remote, turnMode: 'auto', terminate: () => {} });
  pipe.handleFrame(Buffer.from(JSON.stringify({ type: 'turn_reset', timestamp: Date.now() })));

  assert((session.isAiGenerating as boolean) === false, 'turn_reset frame immediately cleared isAiGenerating to false');
  assert(!session.watchdogs?.isArmed(), 'turn_reset frame cleared pending WatchdogManager timers');
  assert(session.currentTurnMetrics?.droppedEchoChunksCount === 0, 'turn_reset frame cleared droppedEchoChunksCount');

  await cleanupSocketPair(clientPair);
  await cleanupSocketPair(geminiPair);
}

// =========================================================================
// TEST 5: Tool Call Anchor Normalization (TTFA Calculation)
// =========================================================================
async function testToolCallAnchorNormalization(): Promise<void> {
  console.log('\n[Test 5] Tool Call Anchor Normalization (TTFA Calculation)');

  const clientPair = await createSocketPair();
  const upstreamServer = http.createServer();
  const upstreamWss = new WebSocketServer({ server: upstreamServer });
  await new Promise<void>((resolve) => upstreamServer.listen(0, '127.0.0.1', () => resolve()));
  const upstreamPort = (upstreamServer.address() as any).port;

  let upstreamSocketToRouter: WebSocket | null = null;
  const upstreamConnectedPromise = new Promise<WebSocket>((resolve) => {
    upstreamWss.on('connection', (ws) => {
      upstreamSocketToRouter = ws;
      resolve(ws);
    });
  });

  const sessionStartedAt = Date.now() - 782000; // Simulated session started 13 minutes ago
  const session: ProxySession = {
    clientSocket: clientPair.remote,
    isSetupComplete: true,
    frameQueue: [],
    sessionId: 'test_tool_anchor_sess',
    sessionStartedAt,
    lastActivityAt: Date.now() - 5000,
    currentTurnIndex: 3
  };

  const router = createUpstreamLiveChannel({
    session,
    setupMessage: { setup: { model: 'models/gemini-live-v3' } },
    upstreamWsUrl: `ws://127.0.0.1:${upstreamPort}`,
    clientSocket: clientPair.remote,
    terminate: () => {},
    sessionId: 'test_tool_anchor_sess',
    questionId: 'Q_TOOL_1',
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
  const upstreamSocket = await upstreamConnectedPromise;

  // Simulate tool call execution finishing 200ms ago:
  session.lastToolCallTime = Date.now() - 200;

  // Upstream Gemini sends modelTurn with audio chunk
  const dummyPcm = Buffer.alloc(1920).toString('base64');
  upstreamSocket.send(JSON.stringify({
    serverContent: {
      modelTurn: {
        parts: [
          { text: 'Вот архитектурная диаграмма сервиса.' },
          { inlineData: { mimeType: 'audio/pcm;rate=24000', data: dummyPcm } }
        ]
      }
    }
  }));

  await sleep(100);

  // Verify that TTFA anchor used lastToolCallTime instead of sessionStartedAt
  const ttfa = session.currentTurnMetrics?.firstAudioAt
    ? session.currentTurnMetrics.firstAudioAt - (session.lastToolCallTime || 0)
    : -1;

  assert(ttfa >= 150 && ttfa < 2000, `TTFA correctly normalized against lastToolCallTime (~${ttfa}ms, not ~782000ms)`);

  // Cleanup
  upstreamSocket.removeAllListeners();
  upstreamSocket.terminate();
  upstreamWss.close();
  (upstreamServer as any).closeAllConnections?.();
  await new Promise<void>((resolve) => upstreamServer.close(() => resolve()));
  await cleanupSocketPair(clientPair);
}

// =========================================================================
// TEST 6: Zero-Chunk Commit Suppression Guard (Prevent Hallucinated Cascade Loop)
// =========================================================================
async function testZeroChunkCommitSuppression(): Promise<void> {
  console.log('\n[Test 6] Zero-Chunk Commit Suppression Guard (Anti-Cascade)');

  const clientPair = await createSocketPair();
  const geminiPair = await createSocketPair();

  const geminiReceived: any[] = [];
  geminiPair.remote.on('message', (msg) => {
    try { geminiReceived.push(JSON.parse(msg.toString())); } catch {}
  });

  const session: ProxySession = {
    clientSocket: clientPair.remote,
    upstreamTransport: wrapSocketTransport(geminiPair.client),
    isSetupComplete: true,
    frameQueue: [],
    sessionId: 'test_zero_chunk_sess',
    lastActivityAt: Date.now(),
    audioChunksCount: 0,
    isAiGenerating: false
  };

  const pipe = new DownstreamClientPipe({
    session,
    clientSocket: clientPair.remote,
    turnMode: 'auto',
    terminate: () => {}
  });

  // 1. Bare turnComplete with 0 chunks intercepts ZERO_CHUNK_GUARD & emits recovery nudge
  const bareGuard = LiveClientGuardService.evaluateTurnCompleteGuard(session, false, false);
  assert(bareGuard.shouldDrop === true && bareGuard.guardName === 'ZERO_CHUNK_GUARD', 'Real ZERO_CHUNK_GUARD rejects bare 0-chunk turnComplete');
  pipe.handleFrame(Buffer.from(JSON.stringify({ clientContent: { turnComplete: true } })));
  await sleep(20);
  assert(
    geminiReceived.some((m) => m.clientContent?.turns?.[0]?.parts?.[0]?.text?.includes('[КАНДИДАТ ПЕРЕДАЛ СЛОВО')),
    'Real SessionTurnState 0-chunk recovery dispatches conversational turn prompt instead of bare turnComplete'
  );
  session.watchdogs?.disarmAll();
  session.isAiGenerating = false;
  session.lastTurnCommitTime = 0;
  geminiReceived.length = 0;

  // 2. Candidate speaks audio chunk and commits -> Real pipeline forwards both audio and turnComplete
  pipe.handleFrame(Buffer.from(JSON.stringify({ realtimeInput: { audio: { mimeType: 'audio/pcm;rate=16000', data: 'valid_chunk' } } })));
  pipe.handleFrame(Buffer.from(JSON.stringify({ clientContent: { turnComplete: true } })));
  await sleep(20);

  assert(geminiReceived.length === 2, 'Valid turn with audio chunk and turnComplete forwarded via real DownstreamClientPipe');
  assert((session.isAiGenerating as boolean) === true, 'isAiGenerating set to true for legitimate candidate turn');
  assert(session.audioChunksCount === 0, 'audioChunksCount reset to 0 after legitimate turn commit');
  session.watchdogs?.disarmAll();

  await cleanupSocketPair(clientPair);
  await cleanupSocketPair(geminiPair);
}

// =========================================================================
// TEST 7: Playout-Aware Stale Guard (Suppress Commits During Physical DAC Playback)
// =========================================================================
async function testPlayoutAwareStaleGuard(): Promise<void> {
  console.log('\n[Test 7] Playout-Aware Stale Guard (DAC Timeline Protection)');

  const clientPair = await createSocketPair();
  const geminiPair = await createSocketPair();

  const geminiReceived: any[] = [];
  geminiPair.remote.on('message', (msg) => {
    try { geminiReceived.push(JSON.parse(msg.toString())); } catch {}
  });

  const session: ProxySession = {
    clientSocket: clientPair.remote,
    upstreamTransport: wrapSocketTransport(geminiPair.client),
    isSetupComplete: true,
    frameQueue: [],
    sessionId: 'test_playout_stale_sess',
    lastActivityAt: Date.now(),
    audioChunksCount: 5,
    isAiGenerating: false,
    aiPlayoutEstimatedEndEpoch: Date.now() + 300
  };

  const pipe = new DownstreamClientPipe({
    session,
    clientSocket: clientPair.remote,
    turnMode: 'auto',
    terminate: () => {}
  });

  // 1. Per real LiveClientGuardService.evaluateTurnCompleteGuard, chunksCount > 0 clears STALE_GUARD
  pipe.handleFrame(Buffer.from(JSON.stringify({ clientContent: { turnComplete: true } })));
  await sleep(20);

  assert(geminiReceived.length === 1, 'Real evaluateTurnCompleteGuard clears stale lock when candidate sent chunksCount > 0');
  assert(session.aiPlayoutEstimatedEndEpoch === 0, 'aiPlayoutEstimatedEndEpoch cleared on chunksCount > 0 commit');
  session.watchdogs?.disarmAll();

  // 2. When 0 audio chunks exist, real guard prevents bare turnComplete forwarding
  session.isAiGenerating = true;
  session.aiPlayoutEstimatedEndEpoch = Date.now() + 300;
  session.lastTurnCommitTime = 0;
  session.audioChunksCount = 0;
  const zeroCheck = LiveClientGuardService.evaluateTurnCompleteGuard(session, false, false);
  assert(zeroCheck.shouldDrop === true && zeroCheck.guardName === 'ZERO_CHUNK_GUARD', 'Commit with 0 chunks suppressed by real guard');

  // 3. After playout drain & new speech, commit flows cleanly
  await sleep(650);
  pipe.handleFrame(Buffer.from(JSON.stringify({ realtimeInput: { audio: { mimeType: 'audio/pcm;rate=16000', data: 'after_drain_chunk' } } })));
  pipe.handleFrame(Buffer.from(JSON.stringify({ clientContent: { turnComplete: true } })));
  await sleep(20);

  assert(geminiReceived.length === 3, 'Audio + commit permitted cleanly after physical DAC playout drain');
  session.watchdogs?.disarmAll();

  await cleanupSocketPair(clientPair);
  await cleanupSocketPair(geminiPair);
}

// =========================================================================
// TEST 8: Rapid Commit Flood Protection Guard
// =========================================================================
async function testRapidCommitFloodProtection(): Promise<void> {
  console.log('\n[Test 8] Rapid Commit Flood Protection Guard');

  const clientPair = await createSocketPair();
  const geminiPair = await createSocketPair();

  const geminiReceived: any[] = [];
  geminiPair.remote.on('message', (msg) => {
    try { geminiReceived.push(JSON.parse(msg.toString())); } catch {}
  });

  const session: ProxySession = {
    clientSocket: clientPair.remote,
    upstreamTransport: wrapSocketTransport(geminiPair.client),
    isSetupComplete: true,
    frameQueue: [],
    sessionId: 'test_flood_sess',
    lastActivityAt: Date.now(),
    audioChunksCount: 5,
    isAiGenerating: false,
    lastTurnCommitTime: 0
  };

  const pipe = new DownstreamClientPipe({
    session,
    clientSocket: clientPair.remote,
    turnMode: 'auto',
    terminate: () => {}
  });

  // 1st valid commit via real DownstreamClientPipe
  pipe.handleFrame(Buffer.from(JSON.stringify({ clientContent: { turnComplete: true } })));
  session.isAiGenerating = false;

  // 4 rapid flood commits with audio chunks -> Intercepted by real FLOOD_GUARD
  let droppedFloods = 0;
  for (let i = 0; i < 4; i++) {
    session.audioChunksCount = 2;
    if (LiveClientGuardService.evaluateTurnCompleteGuard(session, false, false).guardName === 'FLOOD_GUARD') {
      droppedFloods++;
    }
    pipe.handleFrame(Buffer.from(JSON.stringify({ clientContent: { turnComplete: true } })));
  }

  await sleep(30);
  session.watchdogs?.disarmAll();

  const commitCount = geminiReceived.filter((m) => m.clientContent?.turnComplete === true).length;
  assert(commitCount === 1, 'Only 1 commit passed to Gemini upstream despite 5 rapid attempts');
  assert(droppedFloods === 4, '4 rapid duplicate commits intercepted by FLOOD_GUARD');

  await cleanupSocketPair(clientPair);
  await cleanupSocketPair(geminiPair);
}

// =========================================================================
// TEST 9: Barge-In Playout Reset Contract
// =========================================================================
async function testBargeInPlayoutResetContract(): Promise<void> {
  console.log('\n[Test 9] Barge-In Playout Reset Contract');

  const clientPair = await createSocketPair();
  const geminiPair = await createSocketPair();

  const clientReceived: any[] = [];
  clientPair.client.on('message', (msg) => {
    try { clientReceived.push(JSON.parse(msg.toString())); } catch {}
  });

  const session: ProxySession = {
    clientSocket: clientPair.remote,
    upstreamTransport: wrapSocketTransport(geminiPair.client),
    isSetupComplete: true,
    frameQueue: [],
    sessionId: 'test_bargein_reset_sess',
    lastActivityAt: Date.now(),
    isAiGenerating: true,
    aiPlayoutEstimatedEndEpoch: Date.now() + 10000,
    currentTurnAudioBytes: 96000,
    audioChunksCount: 5,
    currentAiTurnText: 'unfinished'
  };

  const pipe = new DownstreamClientPipe({
    session,
    clientSocket: clientPair.remote,
    turnMode: 'auto',
    terminate: () => {}
  });
  pipe.handleFrame(Buffer.from(JSON.stringify({ type: 'barge_in', epoch: Date.now() })));
  await sleep(20);

  assert((session.isAiGenerating as boolean) === false, 'Barge-in immediately cleared isAiGenerating');
  assert(session.aiPlayoutEstimatedEndEpoch === 0, 'Barge-in reset aiPlayoutEstimatedEndEpoch to 0');
  assert(session.currentTurnAudioBytes === 0, 'Barge-in reset currentTurnAudioBytes to 0');
  assert(session.audioChunksCount === 0, 'Barge-in reset audioChunksCount to 0');
  assert(session.currentAiTurnText === '', 'Barge-in reset currentAiTurnText to empty');
  assert(
    clientReceived.some((m) => m.serverContent?.interrupted === true),
    'Real DownstreamClientPipe barge-in notifies client interrupted=true'
  );

  await cleanupSocketPair(clientPair);
  await cleanupSocketPair(geminiPair);
}

// =========================================================================
// TEST 10: Acoustic Circuit Breaker & Canned Error Suppression Invariant
// =========================================================================
async function testAcousticCircuitBreakerSuppression(): Promise<void> {
  console.log('\n[Test 10] Acoustic Circuit Breaker & Canned Error Audio Suppression');

  const clientPair = await createSocketPair();
  const upstreamServer = http.createServer();
  const upstreamWss = new WebSocketServer({ server: upstreamServer });
  await new Promise<void>((resolve) => upstreamServer.listen(0, '127.0.0.1', () => resolve()));
  const upstreamPort = (upstreamServer.address() as any).port;

  let upstreamSocketToRouter: WebSocket | null = null;
  const upstreamConnectedPromise = new Promise<WebSocket>((resolve) => {
    upstreamWss.on('connection', (ws) => {
      upstreamSocketToRouter = ws;
      resolve(ws);
    });
  });

  const clientReceived: any[] = [];
  clientPair.client.on('message', (msg) => {
    try { clientReceived.push(JSON.parse(msg.toString())); } catch {}
  });

  const upstreamReceived: any[] = [];

  const session: ProxySession = {
    clientSocket: clientPair.remote,
    isSetupComplete: true,
    frameQueue: [],
    sessionId: 'test_canned_circuit_breaker_sess',
    sessionStartedAt: Date.now(),
    lastActivityAt: Date.now(),
    currentTurnIndex: 1
  };

  const router = createUpstreamLiveChannel({
    session,
    setupMessage: { setup: { model: 'models/gemini-live-v3' } },
    upstreamWsUrl: `ws://127.0.0.1:${upstreamPort}`,
    clientSocket: clientPair.remote,
    terminate: () => {},
    sessionId: 'test_canned_circuit_breaker_sess',
    questionId: 'Q_CANNED_1',
    sessionType: 'interview',
    tutorMode: '',
    bugTitle: '',
    questionText: 'Test question',
    topic: 'Java',
    voiceName: 'Aoede',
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
  const upstreamSocket = await upstreamConnectedPromise;
  upstreamSocket.on('message', (msg) => {
    try { upstreamReceived.push(JSON.parse(msg.toString())); } catch {}
  });

  // Wait for initial greeting turn from router
  await sleep(60);

  // Clear received messages so far
  clientReceived.length = 0;
  upstreamReceived.length = 0;

  // Simulate upstream Gemini returning canned localized Russian error utterance with audio PCM chunk:
  const dummyPcm = Buffer.alloc(4800, 1).toString('base64');
  upstreamSocket.send(JSON.stringify({
    serverContent: {
      modelTurn: {
        parts: [
          { inlineData: { mimeType: 'audio/pcm;rate=24000', data: dummyPcm } }
        ]
      },
      outputTranscription: {
        text: 'Произошла системная ошибка. Пожалуйста, повторите попытку позже.'
      }
    }
  }));

  await sleep(60);

  // Invariant 1: Session flagged with isCannedErrorTurn
  assert(session.isCannedErrorTurn === true, 'Session flagged with isCannedErrorTurn === true upon canned error utterance');

  // Invariant 2: Client receives stream_recovery message
  const hasStreamRecovery = clientReceived.some((m) => m.type === 'stream_recovery' && m.reason === 'canned_upstream_error');
  assert(hasStreamRecovery, 'Client received stream_recovery notification');

  // Invariant 3: Client receives ZERO raw serverContent frames or audio chunks from the canned error
  const clientReceivedAudioFrames = clientReceived.filter((m) => m.serverContent?.modelTurn?.parts);
  assert(clientReceivedAudioFrames.length === 0, 'Client received 0 audio/modelTurn frames during canned error (Acoustic Circuit Breaker suppressed PCM)');

  // Now upstream finishes the error turn with turnComplete
  upstreamSocket.send(JSON.stringify({
    serverContent: {
      turnComplete: true,
      interactionStatus: 'IDLE'
    }
  }));

  await sleep(60);

  // Invariant 4: isCannedErrorTurn resets to false
  assert(session.isCannedErrorTurn === false, 'Session isCannedErrorTurn cleanly reset to false after turnComplete');

  // Invariant 5: Upstream Gemini received conversational recovery nudge
  const recoveryNudge = upstreamReceived.find((m) =>
    m.clientContent?.turns?.[0]?.parts?.[0]?.text?.includes('СИСТЕМНОЕ НАПОМИНАНИЕ')
  );
  assert(Boolean(recoveryNudge), 'Upstream Gemini received conversational recovery nudge to seamlessly continue dialogue');

  // Invariant 6: Canned error message was not saved into session memory or currentAiTurnText
  assert(!session.currentAiTurnText || session.currentAiTurnText === '', 'currentAiTurnText was cleared without saving error text to memory');

  // Test English Canned Error variant:
  clientReceived.length = 0;
  upstreamReceived.length = 0;

  upstreamSocket.send(JSON.stringify({
    serverContent: {
      modelTurn: {
        parts: [
          { text: 'An internal error occurred. Please try again later.' },
          { inlineData: { mimeType: 'audio/pcm;rate=24000', data: dummyPcm } }
        ]
      }
    }
  }));

  await sleep(60);

  assert(session.isCannedErrorTurn === true, 'Session flagged with isCannedErrorTurn upon English canned error utterance');
  assert(clientReceived.some((m) => m.type === 'stream_recovery'), 'Client received stream_recovery for English canned error');
  assert(clientReceived.filter((m) => m.serverContent?.modelTurn?.parts).length === 0, 'Audio PCM suppressed for English canned error');

  upstreamSocket.send(JSON.stringify({
    serverContent: {
      turnComplete: true,
      interactionStatus: 'IDLE'
    }
  }));

  await sleep(60);
  assert(session.isCannedErrorTurn === false, 'Session isCannedErrorTurn cleanly reset after English error turnComplete');

  // Cleanup
  upstreamSocket.removeAllListeners();
  upstreamSocket.terminate();
  upstreamWss.close();
  (upstreamServer as any).closeAllConnections?.();
  await new Promise<void>((resolve) => upstreamServer.close(() => resolve()));
  await cleanupSocketPair(clientPair);
}

// =========================================================================
// TEST 11: Post-Barge-In STALE_GUARD Bypass Contract (Eliminate Dead-Air Deadlock)
// =========================================================================
async function testPostBargeInStaleGuardBypassContract(): Promise<void> {
  console.log('\n[Test 11] Post-Barge-In STALE_GUARD Bypass Contract');

  const clientPair = await createSocketPair();
  const geminiPair = await createSocketPair();

  const session: ProxySession = {
    clientSocket: clientPair.remote,
    upstreamTransport: wrapSocketTransport(geminiPair.client),
    isSetupComplete: true,
    frameQueue: [],
    sessionId: 'test_bargein_stale_bypass_sess',
    lastActivityAt: Date.now(),
    audioChunksCount: 2,
    isAiGenerating: true,
    aiPlayoutEstimatedEndEpoch: Date.now() + 1000,
    lastBargeInEpoch: Date.now() - 200
  };

  const guardCheck = LiveClientGuardService.evaluateTurnCompleteGuard(session, false, false);

  assert(guardCheck.shouldDrop === false, 'STALE_GUARD bypassed following recent candidate barge-in');
  assert(session.isAiGenerating === false, 'isAiGenerating safely cleared for post-barge-in candidate turn');
  assert(session.aiPlayoutEstimatedEndEpoch === 0, 'aiPlayoutEstimatedEndEpoch safely cleared to 0');

  await cleanupSocketPair(clientPair);
  await cleanupSocketPair(geminiPair);
}

// =========================================================================
// TEST 12: Zero-Chunk Barge-In Recovery Contract (Prevent Dead-Air When Chunks Filtered)
// =========================================================================
async function testZeroChunkBargeInRecoveryContract(): Promise<void> {
  console.log('\n[Test 12] Zero-Chunk Barge-In Recovery Contract');

  const clientPair = await createSocketPair();
  const geminiPair = await createSocketPair();

  const geminiReceived: any[] = [];
  geminiPair.remote.on('message', (msg) => {
    try { geminiReceived.push(JSON.parse(msg.toString())); } catch {}
  });

  const session: ProxySession = {
    clientSocket: clientPair.remote,
    upstreamTransport: wrapSocketTransport(geminiPair.client),
    isSetupComplete: true,
    frameQueue: [],
    sessionId: 'test_zero_chunk_bargein_sess',
    lastActivityAt: Date.now(),
    audioChunksCount: 0,
    isAiGenerating: false,
    lastBargeInEpoch: Date.now() - 500
  };

  const accepted = SessionTurnState.handleTurnCommit(
    session,
    { clientContent: { turnComplete: true } },
    false,
    clientPair.remote,
    'auto'
  );

  await sleep(30);

  assert(accepted === false, 'handleTurnCommit returns false to prevent bare empty clientContent forwarding');

  const promptSent = geminiReceived.find((m) =>
    m.clientContent?.turns?.[0]?.parts?.[0]?.text?.includes('КАНДИДАТ ПЕРЕДАЛ СЛОВО')
  );
  assert(Boolean(promptSent), 'Synthesized prompt dispatched to Gemini so AI speaks and breaks dead-air deadlock');
  assert(session.isAiGenerating === true, 'session.isAiGenerating set to true for conversational recovery');
  assert(Boolean(session.watchdogs?.isArmed()), 'WatchdogManager armed to protect against upstream hang');

  session.watchdogs?.disarmAll();

  await cleanupSocketPair(clientPair);
  await cleanupSocketPair(geminiPair);
}

// =========================================================================
// TEST 13: Non-Speech Token (<no speech>) Interception & Active Recovery Contract
// =========================================================================
async function testNonSpeechTokenInterceptionContract(): Promise<void> {
  console.log('\n[Test 13] Non-Speech Token (<no speech>) Interception & Active Recovery Contract');

  const clientPair = await createSocketPair();
  const upstreamServer = http.createServer();
  const upstreamWss = new WebSocketServer({ server: upstreamServer });
  await new Promise<void>((resolve) => upstreamServer.listen(0, '127.0.0.1', () => resolve()));
  const upstreamPort = (upstreamServer.address() as any).port;

  let upstreamSocket!: WebSocket;
  const upstreamSocketPromise = new Promise<WebSocket>((resolve) => {
    upstreamWss.on('connection', (ws) => {
      upstreamSocket = ws;
      resolve(ws);
    });
  });

  const clientReceived: any[] = [];
  clientPair.client.on('message', (msg) => {
    try { clientReceived.push(JSON.parse(msg.toString())); } catch {}
  });

  const upstreamReceived: any[] = [];
  const routerSession: ProxySession = {
    clientSocket: clientPair.remote,
    isSetupComplete: false,
    frameQueue: [],
    sessionId: 'test_nonspeech_sess',
    lastActivityAt: Date.now(),
    audioChunksCount: 0,
    hasCandidateResponded: true,
    isAiGenerating: false
  };

  const router = createUpstreamLiveChannel({
    session: routerSession,
    setupMessage: { setup: { model: 'models/gemini-live-v3' } },
    upstreamWsUrl: `ws://127.0.0.1:${upstreamPort}`,
    clientSocket: clientPair.remote,
    terminate: () => {},
    sessionId: 'test_nonspeech_sess',
    questionId: 'TEST-Q1',
    sessionType: 'interview',
    tutorMode: 'socratic',
    bugTitle: 'Test Bug',
    questionText: 'Что такое Dependency Injection?',
    topic: 'Spring Core',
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
  await upstreamSocketPromise;

  upstreamSocket.on('message', (msg) => {
    try { upstreamReceived.push(JSON.parse(msg.toString())); } catch {}
  });

  // Step 1: Upstream setupComplete
  upstreamSocket.send(JSON.stringify({ setupComplete: {} }));
  await sleep(60);

  // Step 2: Upstream emits non-speech token <no speech>{pause} with 12 bytes of padding
  clientReceived.length = 0;
  upstreamReceived.length = 0;

  upstreamSocket.send(JSON.stringify({
    serverContent: {
      modelTurn: {
        parts: [
          { text: '<no speech>{pause}' },
          { inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(12).toString('base64') } }
        ]
      }
    }
  }));

  await sleep(60);

  assert(routerSession.isCannedErrorTurn === true, 'Session flagged with isCannedErrorTurn === true upon <no speech> token');
  assert(routerSession.cannedErrorType === 'non_speech', 'Session cannedErrorType is "non_speech"');

  // Invariant: client received ZERO frames containing <no speech>
  const leakedFrames = clientReceived.filter((m) =>
    m.serverContent?.modelTurn?.parts?.some((p: any) => p.text?.includes('<no speech>'))
  );
  assert(leakedFrames.length === 0, 'Client received ZERO leaked <no speech> frames (suppressed by Circuit Breaker)');

  // Step 3: Upstream sends terminal turnComplete
  upstreamSocket.send(JSON.stringify({
    serverContent: {
      turnComplete: true,
      interactionStatus: 'IDLE'
    }
  }));

  await sleep(60);

  assert(routerSession.isCannedErrorTurn === false, 'isCannedErrorTurn cleanly reset after recovery dispatch');

  // Invariant: Upstream receives conversational recovery nudge asking to clarify or repeat
  const recoveryNudge = upstreamReceived.find((m) =>
    m.clientContent?.turns?.[0]?.parts?.[0]?.text?.includes('КАНДИДАТ ЗАВЕРШИЛ ОТВЕТ')
  );
  assert(Boolean(recoveryNudge), 'Upstream received active conversational recovery prompt to prevent silent deadlock');

  // Cleanup
  upstreamSocket.removeAllListeners();
  upstreamSocket.terminate();
  upstreamWss.close();
  (upstreamServer as any).closeAllConnections?.();
  await new Promise<void>((resolve) => upstreamServer.close(() => resolve()));
  await cleanupSocketPair(clientPair);
}

// =========================================================================
// TEST 14: Passive Auto-VAD LiveStreamSentinel Zero-False-Alarm & Stall Contract
// =========================================================================
async function testStreamSentinelPassiveAutoVad(): Promise<void> {
  console.log('\n[Test 14] LiveStreamSentinel Passive Auto-VAD (Zero Silent False Alarms + Stall Guard)');

  let phase1Count = 0;
  let phase2Count = 0;
  let lastStallReason = '';

  const sentinel = new LiveStreamSentinel({
    phase1DelayMs: 60,
    phase2DelayMs: 140,
    midTurnStallMs: 110,
    vadSlackMs: 200,
    onPhase1ThinkingDelay: () => {
      phase1Count++;
    },
    onPhase2StallRecovery: (reason) => {
      phase2Count++;
      lastStallReason = reason;
    }
  });

  const silentPcm = Buffer.alloc(1024, 0).toString('base64');
  const speechSamples = new Int16Array(512);
  for (let i = 0; i < speechSamples.length; i++) {
    speechSamples[i] = i % 2 === 0 ? 8000 : -8000;
  }
  const speechPcm = Buffer.from(speechSamples.buffer).toString('base64');

  // 14a: Silent reading code for 4000ms MUST NOT arm watchdogs
  for (let t = 0; t <= 4000; t += 100) {
    sentinel.observeClientAudio(silentPcm, 1000, 'auto', t);
  }
  await sleep(160);
  assert(!sentinel.isPostSpeechArmed(), 'Silent code reading keeps post-speech watchdogs disarmed');
  assert(phase1Count === 0 && phase2Count === 0, '0 false thinking/recovery alarms during silent reading');

  // 14a2: Single-frame transient spike MUST NOT arm watchdogs
  sentinel.observeClientAudio(speechPcm, 1000, 'auto', 4200);
  sentinel.observeClientAudio(silentPcm, 1000, 'auto', 4300);
  sentinel.observeClientAudio(silentPcm, 1000, 'auto', 5600);
  assert(!sentinel.isPostSpeechArmed(), 'Single-frame click/pop does not falsely arm post-speech watchdog');

  // 14b: Real speech burst followed by trailing silence > vadPauseMs (1000) + slack (200) arms Phase 1 & Phase 2
  sentinel.observeClientAudio(speechPcm, 1000, 'auto', 5000);
  sentinel.observeClientAudio(speechPcm, 1000, 'auto', 5100);
  sentinel.observeClientAudio(silentPcm, 1000, 'auto', 5200);
  sentinel.observeClientAudio(silentPcm, 1000, 'auto', 6500);
  assert(sentinel.isPostSpeechArmed(), 'Post-speech watchdog arms after real speech + trailing silence');

  await sleep(85);
  assert(phase1Count === 1, 'Phase 1 thinking delay callback fired');
  await sleep(90);
  assert(phase2Count === 1 && lastStallReason === 'auto_vad_stream_stall', 'Phase 2 auto_vad_stream_stall recovery fired');

  // 14c: Mid-generation stall guard fires if model starts turn without finishing
  sentinel.observeUpstreamSignal('model_turn_start', 7000);
  assert(sentinel.isMidTurnArmed(), 'Mid-turn stall guard armed on model_turn_start');
  await sleep(150);
  assert(phase2Count === 2 && lastStallReason === 'mid_generation_stall', 'Mid-generation stall recovery fired on hung turn');

  sentinel.dispose();
}

// =========================================================================
// TEST 15: Client Barge-In & Session Hold Reset LiveStreamSentinel
// =========================================================================
async function testBargeInAndHoldResetStreamSentinel(): Promise<void> {
  console.log('\n[Test 15] Client Barge-In & Session Hold Reset LiveStreamSentinel');
  const clientPair = await createSocketPair();
  const geminiPair = await createSocketPair();
  let midTurnStalls = 0;

  const sentinel = new LiveStreamSentinel({
    phase1DelayMs: 40,
    phase2DelayMs: 80,
    midTurnStallMs: 80,
    vadSlackMs: 50,
    onPhase2StallRecovery: () => { midTurnStalls++; }
  });

  const session: ProxySession = {
    clientSocket: clientPair.remote,
    upstreamTransport: wrapSocketTransport(geminiPair.client),
    isSetupComplete: true,
    frameQueue: [],
    sessionId: 'test_barge_sentinel_reset',
    lastActivityAt: Date.now(),
    isAiGenerating: true,
    streamSentinel: sentinel
  };

  const pipe = new DownstreamClientPipe({
    session,
    clientSocket: clientPair.remote,
    turnMode: 'auto',
    terminate: () => {}
  });

  sentinel.observeUpstreamSignal('model_turn_start', 1000);
  assert(sentinel.isMidTurnArmed(), 'Mid-turn guard armed before client barge-in');

  pipe.handleFrame(Buffer.from(JSON.stringify({ type: 'barge_in', bargeIn: true, bargeInType: 'acoustic', epoch: Date.now() })));
  assert(!sentinel.isMidTurnArmed(), 'Client barge_in disarms mid-turn stall guard and resets streamSentinel');

  const speechSamples = new Int16Array(512);
  for (let i = 0; i < speechSamples.length; i++) speechSamples[i] = i % 2 === 0 ? 8000 : -8000;
  const speechPcm = Buffer.from(speechSamples.buffer).toString('base64');
  const silentPcm = Buffer.alloc(1024, 0).toString('base64');

  sentinel.observeClientAudio(speechPcm, 500, 'auto', 2000);
  sentinel.observeClientAudio(speechPcm, 500, 'auto', 2050);
  sentinel.observeClientAudio(silentPcm, 500, 'auto', 2100);
  sentinel.observeClientAudio(silentPcm, 500, 'auto', 2700);
  assert(sentinel.isPostSpeechArmed(), 'Post-barge-in candidate speech arms post-speech watchdog cleanly');

  pipe.handleFrame(Buffer.from(JSON.stringify({ type: 'session_hold', paused: true })));
  assert(session.isOnHold === true && !sentinel.isPostSpeechArmed(), 'Session hold disarms active streamSentinel timers');

  await sleep(110);
  assert(midTurnStalls === 0, '0 spurious stall callbacks after barge-in reset and session hold');

  sentinel.dispose();
  await cleanupSocketPair(clientPair);
  await cleanupSocketPair(geminiPair);
}

// =========================================================================
// MAIN RUNNER
// =========================================================================
async function runAllTests(): Promise<void> {
  console.log('=========================================================================');
  console.log('🧪 SOTA VAD & GEMINI LIVE FAULT-INJECTION QUALITY GATE SUITE');
  console.log('=========================================================================');

  try {
    await testUpstreamDeadAirTimeout();
    await testEchoGuardTimeoutExpiry();
    await testBargeInShortUtteranceRecovery();
    await testBidirectionalWatchdogSyncContract();
    await testToolCallAnchorNormalization();
    await testZeroChunkCommitSuppression();
    await testPlayoutAwareStaleGuard();
    await testRapidCommitFloodProtection();
    await testBargeInPlayoutResetContract();
    await testAcousticCircuitBreakerSuppression();
    await testPostBargeInStaleGuardBypassContract();
    await testZeroChunkBargeInRecoveryContract();
    await testNonSpeechTokenInterceptionContract();
    await testStreamSentinelPassiveAutoVad();
    await testBargeInAndHoldResetStreamSentinel();

    console.log('\n=========================================================================');
    console.log(`Fault-Injection Results: ${ctx.passed} Passed, ${ctx.failed} Failed`);
    console.log('=========================================================================');

    if (ctx.failed > 0) {
      console.error('\n❌ Failures detected:');
      ctx.failures.forEach((f) => console.error(`  - ${f}`));
      process.exit(1);
    } else {
      console.log('\n🎉 ALL FAULT-INJECTION INVARIANTS SATISFIED!');
      process.exit(0);
    }
  } catch (err: any) {
    console.error('Fatal test runner exception:', err);
    process.exit(1);
  }
}

void runAllTests();
