/**
 * testStreamRouterMock.ts
 *
 * SOTA September 2026 Headless Stream Router & Protocol Timing Test Suite.
 * Uses an in-memory WebSocket pair to test UpstreamLiveChannel
 * without external network, Docker, or Google API dependencies.
 */

import { WebSocketServer, WebSocket } from 'ws';
import http from 'http';
import { TurnTelemetryEvent } from '@interview-prep/shared';
import { createUpstreamLiveChannel } from '../services/live/UpstreamLiveChannel';
import { LiveDeadAirGuard } from '../services/live/LiveDeadAirGuard';
import { ProxySession } from '../services/live/liveSessionTypes';
import { SessionResumptionManager } from '../services/live/SessionResumptionManager';

interface AssertionContext {
  passed: number;
  failed: number;
  failures: string[];
}

const ctx: AssertionContext = { passed: 0, failed: 0, failures: [] };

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

// Helpers to spin up in-memory WebSocket server and client
async function createMockSocketPair(): Promise<{
  server: http.Server;
  wss: WebSocketServer;
  clientSide: WebSocket;
  serverSide: WebSocket;
}> {
  const server = http.createServer();
  const wss = new WebSocketServer({ server });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as any).port;

  const serverSidePromise = new Promise<WebSocket>((resolve) => {
    wss.on('connection', (ws) => resolve(ws));
  });

  const clientSide = new WebSocket(`ws://127.0.0.1:${port}`);
  await new Promise<void>((resolve) => clientSide.on('open', () => resolve()));

  const serverSide = await serverSidePromise;
  return { server, wss, clientSide, serverSide };
}

async function closeMockSocketPair(pair: {
  server: http.Server;
  wss: WebSocketServer;
  clientSide: WebSocket;
  serverSide: WebSocket;
}): Promise<void> {
  pair.clientSide.removeAllListeners();
  pair.clientSide.terminate();
  pair.serverSide.removeAllListeners();
  pair.serverSide.terminate();
  pair.wss.close();
  (pair.server as any).closeAllConnections?.();
  await new Promise<void>((resolve) => pair.server.close(() => resolve()));
}

async function teardownUpstreamServer(
  upstreamServer: http.Server,
  upstreamWss: WebSocketServer,
  session: ProxySession
): Promise<void> {
  session.upstreamTransport?.close();
  upstreamWss.clients.forEach((c) => {
    try {
      c.removeAllListeners();
      c.terminate();
    } catch {}
  });
  upstreamWss.close();
  (upstreamServer as any).closeAllConnections?.();
  await new Promise<void>((resolve) => upstreamServer.close(() => resolve()));
}

// =========================================================================
// TEST 1: Turn 0 AI Greeting Milestone Timings via Stream Router
// =========================================================================
async function testTurn0StreamRouter(): Promise<void> {
  console.log('\n[Test 1] Turn 0 AI Greeting Stream Router Milestones');

  // Pair 1: Client Socket (frontend client <-> backend server)
  const clientPair = await createMockSocketPair();

  // Upstream Mock Server (acts as LiteLLM/Gemini Live)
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

  const session: ProxySession = {
    clientSocket: clientPair.serverSide,
    isSetupComplete: true,
    frameQueue: [],
    sessionId: 'test_router_sess_0',
    questionId: 'Q_STREAM_1',
    sessionStartedAt: Date.now(),
    lastActivityAt: Date.now(),
    currentTurnIndex: 0
  };

  const router = createUpstreamLiveChannel({
    session,
    setupMessage: { setup: { model: 'models/gemini-live-v3' } },
    upstreamWsUrl: `ws://127.0.0.1:${upstreamPort}`,
    clientSocket: clientPair.serverSide,
    terminate: () => {},
    sessionId: 'test_router_sess_0',
    questionId: 'Q_STREAM_1',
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

  const clientReceivedMessages: any[] = [];
  clientPair.clientSide.on('message', (raw) => {
    try {
      const parsed = JSON.parse(raw.toString());
      clientReceivedMessages.push(parsed);
    } catch {}
  });

  // Connect router to mock upstream
  router.connect();
  const mockGemini = await upstreamConnectedPromise;

  // 1. Upstream emits thought part after 80ms
  await sleep(80);
  mockGemini.send(JSON.stringify({
    serverContent: {
      modelTurn: {
        parts: [{ thought: true, text: 'Preparing greeting response...' }]
      }
    }
  }));

  // 2. Upstream emits text part after +100ms (180ms total)
  await sleep(100);
  mockGemini.send(JSON.stringify({
    serverContent: {
      modelTurn: {
        parts: [{ text: 'Привет! Я твой технический интервьюер.' }]
      }
    }
  }));

  // 3. Upstream emits PCM audio part after +80ms (260ms total)
  await sleep(80);
  const dummyPcm = Buffer.alloc(1000, 1).toString('base64');
  mockGemini.send(JSON.stringify({
    serverContent: {
      modelTurn: {
        parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: dummyPcm } }]
      }
    }
  }));

  // 4. Upstream completes turn after +100ms (360ms total)
  await sleep(100);
  mockGemini.send(JSON.stringify({
    serverContent: {
      turnComplete: true,
      interactionStatus: 'IDLE'
    }
  }));

  // Wait for client to receive turn_telemetry
  await sleep(60);

  const telemetryMsg = clientReceivedMessages.find((m) => m.type === 'turn_telemetry');
  assert(telemetryMsg !== undefined, 'Client received turn_telemetry event over WebSocket');

  if (telemetryMsg) {
    const data = telemetryMsg.data as TurnTelemetryEvent;
    assert(data.turnIndex === 0, 'Turn 0 index is accurately set');
    assert(data.speaker === 'model', 'Speaker is model');
    assert(data.speechDurationMs === 0, 'Turn 0 candidate speech duration is 0ms');
    assert(data.ttfrMs !== null && data.ttfrMs >= 40 && data.ttfrMs <= 250, `Turn 0 TTFR (${data.ttfrMs}ms) matches injected delay`);
    assert(data.ttftMs !== null && data.ttftMs >= 120 && data.ttftMs <= 350, `Turn 0 TTFT (${data.ttftMs}ms) matches injected delay`);
    assert(data.ttfaMs !== null && data.ttfaMs >= 180 && data.ttfaMs <= 450, `Turn 0 TTFA (${data.ttfaMs}ms) matches injected delay`);
    assert(data.audioDurationMs > 0, `Turn 0 audio duration calculated from PCM bytes (${data.audioDurationMs}ms)`);
  }

  // Verify multi-turn isolation: session.currentTurnMetrics is cleaned up
  assert(session.currentTurnMetrics === null, 'session.currentTurnMetrics is cleanly reset to null after turnComplete');

  await closeMockSocketPair(clientPair);
  await teardownUpstreamServer(upstreamServer, upstreamWss, session);
}

// =========================================================================
// TEST 2: Multi-Turn State Reset & Clean Handoff
// =========================================================================
async function testMultiTurnStreamRouter(): Promise<void> {
  console.log('\n[Test 2] Multi-Turn State Reset & Sequential Handoff');

  const clientPair = await createMockSocketPair();

  const upstreamServer = http.createServer();
  const upstreamWss = new WebSocketServer({ server: upstreamServer });
  await new Promise<void>((resolve) => upstreamServer.listen(0, '127.0.0.1', () => resolve()));
  const upstreamPort = (upstreamServer.address() as any).port;

  const upstreamConnectedPromise = new Promise<WebSocket>((resolve) => {
    upstreamWss.on('connection', (ws) => resolve(ws));
  });

  const session: ProxySession = {
    clientSocket: clientPair.serverSide,
    isSetupComplete: true,
    frameQueue: [],
    sessionId: 'test_router_sess_multiturn',
    questionId: 'Q_STREAM_2',
    sessionStartedAt: Date.now(),
    lastActivityAt: Date.now(),
    currentTurnIndex: 1
  };

  const router = createUpstreamLiveChannel({
    session,
    setupMessage: { setup: { model: 'models/gemini-live-v3' } },
    upstreamWsUrl: `ws://127.0.0.1:${upstreamPort}`,
    clientSocket: clientPair.serverSide,
    terminate: () => {},
    sessionId: 'test_router_sess_multiturn',
    questionId: 'Q_STREAM_2',
    sessionType: 'interview',
    tutorMode: '',
    bugTitle: '',
    questionText: 'What is synchronization?',
    topic: 'Java',
    voiceName: 'Kore',
    isRetry: false,
    isResumed: false,
    initialUserMessage: '',
    totalQuestions: 5,
    questionIndex: 1,
    parsedHints: [],
    liveCoaching: false,
    liveModel: 'gemini-live-v3'
  });

  const clientReceivedMessages: any[] = [];
  clientPair.clientSide.on('message', (raw) => {
    try {
      clientReceivedMessages.push(JSON.parse(raw.toString()));
    } catch {}
  });

  router.connect();
  const mockGemini = await upstreamConnectedPromise;

  // Turn 1: Candidate commits at T=0
  session.lastTurnCommitTime = Date.now();
  session.currentTurnMetrics = {
    turnIndex: 1,
    candidateSpeechStartedAt: session.lastTurnCommitTime - 2500,
    candidateSpeechEndedAt: session.lastTurnCommitTime,
    vadPauseSettingMs: 1800,
    speechDurationMs: 2500,
    audioBytesReceived: 0,
    textChars: 0,
    droppedEchoChunksCount: 0,
    wasBargeIn: false,
    bargeInType: null
  };

  // Turn 1 Upstream responds
  await sleep(60);
  mockGemini.send(JSON.stringify({
    serverContent: {
      modelTurn: {
        parts: [{ text: 'Ответ на первый вопрос.' }]
      }
    }
  }));

  await sleep(60);
  mockGemini.send(JSON.stringify({
    serverContent: {
      turnComplete: true,
      interactionStatus: 'IDLE'
    }
  }));

  await sleep(50);
  assert(session.currentTurnMetrics === null, 'Turn 1 metrics cleanly cleared on completion');

  // Turn 2 begins: Candidate commits 100ms later
  await sleep(100);
  session.currentTurnIndex = 2;
  session.lastTurnCommitTime = Date.now();
  session.currentTurnMetrics = {
    turnIndex: 2,
    candidateSpeechStartedAt: session.lastTurnCommitTime - 3000,
    candidateSpeechEndedAt: session.lastTurnCommitTime,
    vadPauseSettingMs: 1800,
    speechDurationMs: 3000,
    audioBytesReceived: 0,
    textChars: 0,
    droppedEchoChunksCount: 0,
    wasBargeIn: false,
    bargeInType: null
  };

  // Turn 2: Upstream responds
  await sleep(50);
  mockGemini.send(JSON.stringify({
    serverContent: {
      modelTurn: {
        parts: [{ text: 'Ответ на второй вопрос.' }]
      }
    }
  }));

  await sleep(50);
  mockGemini.send(JSON.stringify({
    serverContent: {
      turnComplete: true,
      interactionStatus: 'IDLE'
    }
  }));

  await sleep(50);

  const turnTelemetryEvents = clientReceivedMessages.filter((m) => m.type === 'turn_telemetry');
  assert(turnTelemetryEvents.length === 2, 'Client received exactly 2 turn_telemetry events', `Got ${turnTelemetryEvents.length}`);

  const event1 = turnTelemetryEvents[0].data as TurnTelemetryEvent;
  const event2 = turnTelemetryEvents[1].data as TurnTelemetryEvent;

  assert(event1.turnIndex === 1, 'Event 1 has turnIndex 1');
  assert(event2.turnIndex === 2, 'Event 2 has turnIndex 2');
  assert(event2.speechDurationMs === 3000, 'Event 2 speechDuration is 3000ms (isolated from Event 1)');
  assert(event2.ttftMs !== null && event2.ttftMs < 200, `Event 2 TTFT (${event2.ttftMs}ms) was not poisoned by Turn 1 timestamps`);

  await closeMockSocketPair(clientPair);
  await teardownUpstreamServer(upstreamServer, upstreamWss, session);
}

// =========================================================================
// TEST 3: Acoustic Interruption (Barge-In) Flagging
// =========================================================================
async function testBargeInFlagging(): Promise<void> {
  console.log('\n[Test 3] Acoustic Interruption (Barge-In) Protocol Handling');

  const clientPair = await createMockSocketPair();

  const upstreamServer = http.createServer();
  const upstreamWss = new WebSocketServer({ server: upstreamServer });
  await new Promise<void>((resolve) => upstreamServer.listen(0, '127.0.0.1', () => resolve()));
  const upstreamPort = (upstreamServer.address() as any).port;

  const upstreamConnectedPromise = new Promise<WebSocket>((resolve) => {
    upstreamWss.on('connection', (ws) => resolve(ws));
  });

  const session: ProxySession = {
    clientSocket: clientPair.serverSide,
    isSetupComplete: true,
    frameQueue: [],
    sessionId: 'test_router_bargein',
    questionId: 'Q_STREAM_3',
    sessionStartedAt: Date.now(),
    lastActivityAt: Date.now(),
    currentTurnIndex: 3
  };

  const router = createUpstreamLiveChannel({
    session,
    setupMessage: { setup: { model: 'models/gemini-live-v3' } },
    upstreamWsUrl: `ws://127.0.0.1:${upstreamPort}`,
    clientSocket: clientPair.serverSide,
    terminate: () => {},
    sessionId: 'test_router_bargein',
    questionId: 'Q_STREAM_3',
    sessionType: 'interview',
    tutorMode: '',
    bugTitle: '',
    questionText: 'Explain deadlocks.',
    topic: 'Java',
    voiceName: 'Kore',
    isRetry: false,
    isResumed: false,
    initialUserMessage: '',
    totalQuestions: 5,
    questionIndex: 3,
    parsedHints: [],
    liveCoaching: false,
    liveModel: 'gemini-live-v3'
  });

  router.connect();
  const mockGemini = await upstreamConnectedPromise;

  session.currentTurnMetrics = {
    turnIndex: 3,
    speechDurationMs: 1500,
    vadPauseSettingMs: 1800,
    audioBytesReceived: 24000,
    textChars: 50,
    droppedEchoChunksCount: 0,
    wasBargeIn: false,
    bargeInType: null
  };
  session.isAiGenerating = true;

  // Upstream Gemini sends interrupted: true
  mockGemini.send(JSON.stringify({
    serverContent: {
      interrupted: true
    }
  }));

  await sleep(60);

  assert(!session.isAiGenerating, 'isAiGenerating set to false upon interrupted signal');
  assert(session.currentTurnMetrics?.wasBargeIn === true, 'wasBargeIn flagged as true in currentTurnMetrics');
  assert(session.currentTurnMetrics?.bargeInType === 'acoustic', 'bargeInType flagged as acoustic');

  await closeMockSocketPair(clientPair);
  await teardownUpstreamServer(upstreamServer, upstreamWss, session);
}

async function testGenerationCompleteNormalization(): Promise<void> {
  console.log('\n[Test 4] SOTA Late 2026 generationComplete Terminal Equivalence');
  const clientPair = await createMockSocketPair();
  const upstreamServer = http.createServer();
  const upstreamWss = new WebSocketServer({ server: upstreamServer });
  await new Promise<void>((resolve) => upstreamServer.listen(0, '127.0.0.1', () => resolve()));
  const upstreamPort = (upstreamServer.address() as any).port;

  let mockGemini!: WebSocket;
  const geminiConnected = new Promise<void>((resolve) => {
    upstreamWss.on('connection', (ws) => {
      mockGemini = ws;
      resolve();
    });
  });

  const session: ProxySession = {
    clientSocket: clientPair.serverSide,
    isSetupComplete: true,
    sessionId: 'test_router_gen_complete',
    questionId: 'Q_GEN_COMPLETE',
    isAiGenerating: false,
    isToolCallPending: false,
    frameQueue: [],
    turnTelemetryHistory: [],
    sessionStartedAt: Date.now(),
    lastActivityAt: Date.now(),
    currentTurnIndex: 0
  };

  const clientFramesReceived: any[] = [];
  clientPair.clientSide.on('message', (data) => {
    try {
      clientFramesReceived.push(JSON.parse(data.toString()));
    } catch {}
  });

  const router = createUpstreamLiveChannel({
    session,
    setupMessage: { setup: { model: 'models/gemini-live-v3' } },
    upstreamWsUrl: `ws://127.0.0.1:${upstreamPort}`,
    clientSocket: clientPair.serverSide,
    terminate: () => {},
    sessionId: 'test_router_gen_complete',
    questionId: 'Q_GEN_COMPLETE',
    sessionType: 'interview',
    tutorMode: '',
    bugTitle: '',
    questionText: 'Explain JMM.',
    topic: 'Java',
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
  await geminiConnected;

  // Upstream Gemini sends modelTurn text
  mockGemini.send(JSON.stringify({
    serverContent: {
      modelTurn: {
        parts: [{ text: 'Привет! Расскажите про Java Memory Model.' }]
      }
    }
  }));

  await sleep(40);
  assert(session.isAiGenerating === true, 'isAiGenerating is true during speech output');

  // Upstream Gemini sends ONLY generationComplete: true (NO turnComplete: true)
  mockGemini.send(JSON.stringify({
    serverContent: {
      generationComplete: true
    }
  }));

  await sleep(60);

  assert(session.isAiGenerating === false, 'isAiGenerating is normalized to false upon generationComplete');
  const terminalFrame = clientFramesReceived.find((f) => f.serverContent?.generationComplete === true);
  assert(Boolean(terminalFrame), 'Client received serverContent with generationComplete');
  assert(terminalFrame?.serverContent?.turnComplete === true, 'Downstream frame normalized with turnComplete === true');
  const telemetryEvent = clientFramesReceived.find((f) => f.type === 'turn_telemetry');
  assert(Boolean(telemetryEvent), 'Client received turn_telemetry on generationComplete terminal turn');

  await closeMockSocketPair(clientPair);
  await teardownUpstreamServer(upstreamServer, upstreamWss, session);
}

function createQueuedUpstreamHarness() {
  const upstreamServer = http.createServer();
  const upstreamWss = new WebSocketServer({ server: upstreamServer });
  const pendingWaiters: Array<(entry: { ws: WebSocket; setupPromise: Promise<any> }) => void> = [];
  const arrived: Array<{ ws: WebSocket; setupPromise: Promise<any> }> = [];

  upstreamWss.on('connection', (ws) => {
    const setupPromise = new Promise<any>((resolve) => {
      ws.once('message', (raw) => {
        try {
          resolve(JSON.parse(raw.toString('utf8')));
        } catch {
          resolve(null);
        }
      });
    });
    const entry = { ws, setupPromise };
    const waiter = pendingWaiters.shift();
    if (waiter) waiter(entry);
    else arrived.push(entry);
  });

  const nextConnection = (timeoutMs = 4500) =>
    new Promise<{ ws: WebSocket; setupPromise: Promise<any> }>((resolve, reject) => {
      const queued = arrived.shift();
      if (queued) {
        resolve(queued);
        return;
      }
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for upstream WS after ${timeoutMs}ms`)), timeoutMs);
      pendingWaiters.push((entry) => {
        clearTimeout(timer);
        resolve(entry);
      });
    });

  return { upstreamServer, upstreamWss, nextConnection };
}

async function testProactiveGoAwayHotHandoff(): Promise<void> {
  console.log('\n[Test 5] Spec 42 Proactive GoAway Make-Before-Break Hot Handoff');
  const clientPair = await createMockSocketPair();
  const { upstreamServer, upstreamWss, nextConnection } = createQueuedUpstreamHarness();
  await new Promise<void>((resolve) => upstreamServer.listen(0, '127.0.0.1', () => resolve()));
  const upstreamPort = (upstreamServer.address() as any).port;

  const session: ProxySession = {
    clientSocket: clientPair.serverSide,
    isSetupComplete: false,
    sessionId: 'test_router_goaway',
    questionId: 'Q_GOAWAY',
    isAiGenerating: false,
    isToolCallPending: false,
    frameQueue: [],
    turnTelemetryHistory: [],
    sessionStartedAt: Date.now(),
    lastActivityAt: Date.now(),
    currentTurnIndex: 0,
    resumptionManager: new SessionResumptionManager()
  };

  const clientFrames: any[] = [];
  clientPair.clientSide.on('message', (data) => {
    try { clientFrames.push(JSON.parse(data.toString())); } catch {}
  });

  const router = createUpstreamLiveChannel({
    session,
    setupMessage: { setup: { model: 'models/gemini-live-v3', sessionResumption: {} } },
    upstreamWsUrl: `ws://127.0.0.1:${upstreamPort}`,
    clientSocket: clientPair.serverSide,
    terminate: () => {},
    sessionId: 'test_router_goaway',
    questionId: 'Q_GOAWAY',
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
  const connA = await nextConnection();
  await connA.setupPromise;
  connA.ws.send(JSON.stringify({ setupComplete: {} }));
  await sleep(30);
  connA.ws.send(JSON.stringify({ sessionResumptionUpdate: { newHandle: 'handle_xyz_789', resumable: true } }));
  await sleep(30);
  assert(session.resumptionHandle === 'handle_xyz_789', 'Router tracks active sessionResumptionUpdate handle');

  let socketAClosed = false;
  const socketAClosePromise = new Promise<void>((resolve) => {
    connA.ws.once('close', () => {
      socketAClosed = true;
      resolve();
    });
  });

  connA.ws.send(JSON.stringify({ goAway: { timeLeft: '45s' } }));
  const connB = await nextConnection();
  const setupB = await connB.setupPromise;

  assert(
    clientFrames.some((f) => f.type === 'hot_handoff_started' && f.timeLeftSeconds === 45),
    'Client notified with hot_handoff_started'
  );
  assert(
    setupB?.setup?.sessionResumption?.handle === 'handle_xyz_789',
    'Standby Socket B injects latest resumption handle into dynamic setup'
  );

  connB.ws.send(JSON.stringify({ setupComplete: {} }));
  await Promise.all([socketAClosePromise, sleep(80)]);

  assert(socketAClosed, 'Socket A cleanly closed after atomic handoff adoption');
  assert(
    clientFrames.some((f) => f.type === 'hot_handoff_complete' && f.mode === 'resumption'),
    'Client notified with hot_handoff_complete (mode=resumption)'
  );

  connB.ws.send(JSON.stringify({
    serverContent: { modelTurn: { parts: [{ text: 'Пост-handoff ответ.' }] }, turnComplete: true }
  }));
  await sleep(50);
  assert(
    clientFrames.some((f) => f.serverContent?.modelTurn?.parts?.some((p: any) => p.text === 'Пост-handoff ответ.')),
    'Traffic flows seamlessly through Socket B after handoff'
  );

  router.close();
  await closeMockSocketPair(clientPair);
  await teardownUpstreamServer(upstreamServer, upstreamWss, session);
}

async function testUnexpectedCode1000ReconnectAndKeyRotation(): Promise<void> {
  console.log('\n[Test 6] Spec 42 Unexpected Code 1000 Reconnect + Cross-Key Resumption Strip');
  const clientPair = await createMockSocketPair();
  const { upstreamServer, upstreamWss, nextConnection } = createQueuedUpstreamHarness();
  await new Promise<void>((resolve) => upstreamServer.listen(0, '127.0.0.1', () => resolve()));
  const upstreamPort = (upstreamServer.address() as any).port;

  const session: ProxySession = {
    clientSocket: clientPair.serverSide,
    isSetupComplete: false,
    sessionId: 'test_router_reconnect_rot',
    questionId: 'Q_ROT',
    isAiGenerating: false,
    isToolCallPending: false,
    frameQueue: [],
    turnTelemetryHistory: [],
    sessionStartedAt: Date.now(),
    lastActivityAt: Date.now(),
    currentTurnIndex: 0,
    resumptionManager: new SessionResumptionManager()
  };

  const clientFrames: any[] = [];
  clientPair.clientSide.on('message', (data) => {
    try { clientFrames.push(JSON.parse(data.toString())); } catch {}
  });

  const router = createUpstreamLiveChannel({
    session,
    setupMessage: { setup: { model: 'models/gemini-live-v3', sessionResumption: {} } },
    upstreamWsUrl: `ws://127.0.0.1:${upstreamPort}`,
    clientSocket: clientPair.serverSide,
    terminate: () => {},
    sessionId: 'test_router_reconnect_rot',
    questionId: 'Q_ROT',
    sessionType: 'interview',
    tutorMode: 'practice_pair',
    bugTitle: '',
    questionText: 'Explain GC.',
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
  const connA = await nextConnection();
  await connA.setupPromise;
  connA.ws.send(JSON.stringify({ setupComplete: {} }));
  await sleep(30);
  connA.ws.send(JSON.stringify({ sessionResumptionUpdate: { newHandle: 'stale_handle_1', resumable: true } }));
  await sleep(30);

  // Unexpected upstream closure with RFC code 1000 MUST reconnect when !isClosed
  connA.ws.close(1000, 'Upstream session limit');
  const connB = await nextConnection(4500);
  const setupB = await connB.setupPromise;

  assert(
    clientFrames.some((f) => f.type === 'upstream_reconnecting'),
    'Unexpected upstream code 1000 triggers upstream_reconnecting when pipe not closed'
  );
  assert(
    setupB?.setup?.sessionResumption?.handle === 'stale_handle_1',
    'Reconnect attempt 1 reuses stored resumption handle'
  );

  // Proxy rotates key & emits key_rotated + closes pre-setup
  connB.ws.send(JSON.stringify({ type: 'key_rotated', previousKeyMask: '...1111', activeKeyMask: '...2222' }));
  await sleep(30);
  assert(!session.resumptionHandle, 'key_rotated clears local stale resumption handle');

  connB.ws.close(1008, 'Resumption handle rejected on backup key');
  const connC = await nextConnection(4500);
  const setupC = await connC.setupPromise;
  assert(
    !setupC?.setup?.sessionResumption?.handle,
    'Clean fallback reconnect omits foreign resumption handle after key_rotated'
  );

  connC.ws.send(JSON.stringify({ setupComplete: {} }));
  await sleep(40);
  assert(session.isUpstreamReconnecting === false, 'Fallback Socket C completes setup cleanly');

  router.close();
  await closeMockSocketPair(clientPair);
  await teardownUpstreamServer(upstreamServer, upstreamWss, session);
}

async function testCombinedToolCallAndServerContentStripping(): Promise<void> {
  console.log('\n[Test 7] Spec 42 Combined serverContent + toolCall Frame Stripping');
  const clientPair = await createMockSocketPair();
  const { upstreamServer, upstreamWss, nextConnection } = createQueuedUpstreamHarness();
  await new Promise<void>((resolve) => upstreamServer.listen(0, '127.0.0.1', () => resolve()));
  const upstreamPort = (upstreamServer.address() as any).port;

  const session: ProxySession = {
    clientSocket: clientPair.serverSide,
    isSetupComplete: true,
    sessionId: 'test_router_strip_tc',
    questionId: 'Q_STRIP',
    isAiGenerating: false,
    isToolCallPending: false,
    frameQueue: [],
    turnTelemetryHistory: [],
    sessionStartedAt: Date.now(),
    lastActivityAt: Date.now(),
    currentTurnIndex: 1,
    hasCandidateResponded: true
  };

  const clientFrames: any[] = [];
  clientPair.clientSide.on('message', (data) => {
    try { clientFrames.push(JSON.parse(data.toString())); } catch {}
  });

  const router = createUpstreamLiveChannel({
    session,
    setupMessage: { setup: { model: 'models/gemini-live-v3' } },
    upstreamWsUrl: `ws://127.0.0.1:${upstreamPort}`,
    clientSocket: clientPair.serverSide,
    terminate: () => {},
    sessionId: 'test_router_strip_tc',
    questionId: 'Q_STRIP',
    sessionType: 'interview',
    tutorMode: 'practice_pair',
    bugTitle: '',
    questionText: 'Explain MVCC.',
    topic: 'PostgreSQL',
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
  const conn = await nextConnection();
  await conn.setupPromise;
  conn.ws.send(JSON.stringify({ setupComplete: {} }));
  await sleep(40);

  conn.ws.send(JSON.stringify({
    serverContent: {
      modelTurn: { parts: [{ text: 'Смотри схему.' }] },
      turnComplete: true
    },
    toolCall: {
      functionCalls: [
        { id: 'wb_strip_1', name: 'update_whiteboard', args: { action: 'write', code: 'SELECT xmin FROM t;' } }
      ]
    }
  }));
  await sleep(80);

  const forwardedServerContent = clientFrames.find((f) => f.serverContent?.modelTurn);
  assert(Boolean(forwardedServerContent), 'serverContent part forwarded to client');
  assert(!forwardedServerContent?.toolCall, 'Raw toolCall stripped from forwarded serverContent frame');
  assert(clientFrames.some((f) => f.type === 'whiteboard_update'), 'Domain whiteboard_update event delivered');

  router.close();
  await closeMockSocketPair(clientPair);
  await teardownUpstreamServer(upstreamServer, upstreamWss, session);
}

// =========================================================================
// TEST 8: Spec 65 Primary proxy_route_selected Custody & Telemetry Attribution
// =========================================================================
async function testPrimaryProxyRouteSelectedAndTelemetryAttribution(): Promise<void> {
  console.log('\n[Test 8] Spec 65 Primary proxy_route_selected Custody & Telemetry Attribution');
  const clientPair = await createMockSocketPair();
  const { upstreamServer, upstreamWss, nextConnection } = createQueuedUpstreamHarness();
  await new Promise<void>((resolve) => upstreamServer.listen(0, '127.0.0.1', () => resolve()));
  const upstreamPort = (upstreamServer.address() as any).port;

  const session: ProxySession = {
    clientSocket: clientPair.serverSide,
    isSetupComplete: false,
    sessionId: 'test_router_route_primary',
    questionId: 'Q_ROUTE_1',
    liveModel: 'gemini-live-v3',
    isAiGenerating: false,
    isToolCallPending: false,
    frameQueue: [],
    turnTelemetryHistory: [],
    sessionStartedAt: Date.now(),
    lastActivityAt: Date.now(),
    currentTurnIndex: 1,
    hasCandidateResponded: true,
    resumptionHandle: 'old_primary_handle',
    resumptionManager: new SessionResumptionManager('old_primary_handle')
  };

  const clientFrames: any[] = [];
  clientPair.clientSide.on('message', (data) => {
    try { clientFrames.push(JSON.parse(data.toString())); } catch {}
  });

  const router = createUpstreamLiveChannel({
    session,
    setupMessage: { setup: { model: 'models/gemini-live-v3', sessionResumption: {} } },
    upstreamWsUrl: `ws://127.0.0.1:${upstreamPort}`,
    clientSocket: clientPair.serverSide,
    terminate: () => {},
    sessionId: 'test_router_route_primary',
    questionId: 'Q_ROUTE_1',
    sessionType: 'interview',
    tutorMode: 'practice_pair',
    bugTitle: '',
    questionText: 'Explain Raft consensus.',
    topic: 'Distributed Systems',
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
  const conn = await nextConnection();
  await conn.setupPromise;

  conn.ws.send(JSON.stringify({
    type: 'proxy_route_selected',
    requestedModel: 'gemini-live-v3',
    targetModel: 'gemini-3.8-live',
    previousModel: 'gemini-4-live',
    keyMask: 'AQ...1111',
    apiVersion: 'v1alpha',
    attemptIndex: 1,
    isFallback: true,
    keyRotated: false,
    modelRotated: true,
    resumptionStripped: true
  }));
  await sleep(30);

  assert(session.resolvedLiveModel === 'gemini-3.8-live', 'session.resolvedLiveModel updated to targetModel');
  assert(session.liveModel === 'gemini-live-v3', 'session.liveModel remains requested cascade alias');
  assert(!session.resumptionHandle && !session.resumptionManager?.getLatestHandle(), 'Stale resumptionHandle cleared on cross-model route selection');
  assert(!clientFrames.some((f) => f.type === 'proxy_route_selected'), 'proxy_route_selected is never forwarded to clientSocket');

  conn.ws.send(JSON.stringify({ setupComplete: {} }));
  await sleep(40);
  conn.ws.send(JSON.stringify({
    serverContent: { modelTurn: { parts: [{ text: 'Привет! Объясни Raft.' }] }, turnComplete: true }
  }));
  await sleep(60);

  const turn1Telemetry = clientFrames.find((f) => f.type === 'turn_telemetry')?.data as TurnTelemetryEvent | undefined;
  assert(turn1Telemetry?.modelName === 'gemini-3.8-live', 'Turn 1 turn_telemetry attributes concrete targetModel gemini-3.8-live');
  assert(session.turnTelemetryHistory?.[0]?.modelName === 'gemini-3.8-live', 'Turn 1 history stores concrete targetModel');

  conn.ws.send(JSON.stringify({
    type: 'proxy_route_selected',
    requestedModel: 'gemini-live-v3',
    targetModel: 'gemini-3.1-flash-live-preview',
    keyMask: 'AQ...2222',
    modelRotated: true
  }));
  await sleep(20);
  conn.ws.send(JSON.stringify({
    serverContent: { modelTurn: { parts: [{ text: 'Следующий вопрос.' }] }, turnComplete: true }
  }));
  await sleep(60);

  const turn2Telemetry = clientFrames.filter((f) => f.type === 'turn_telemetry')[1]?.data as TurnTelemetryEvent | undefined;
  assert(turn2Telemetry?.modelName === 'gemini-3.1-flash-live-preview', 'Subsequent proxy_route_selected dynamically updates Turn 2 modelName');
  assert(!clientFrames.some((f) => f.type === 'proxy_route_selected'), 'No proxy_route_selected leaked across multiple route events');

  // Verify dead-air clamp telemetry path (UpstreamMessagePipeline.ts:180) uses resolvedLiveModel
  session.deadAirGuard = new LiveDeadAirGuard({ suppressThresholdMs: 10, clampThresholdMs: 25 });
  const activePcmBase64 = Buffer.from(new Int16Array([8000, -8000, 8000, -8000]).buffer).toString('base64');
  const silencePcmBase64 = Buffer.alloc(16).toString('base64');
  conn.ws.send(JSON.stringify({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: activePcmBase64 } }] } } }));
  await sleep(15);
  conn.ws.send(JSON.stringify({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: silencePcmBase64 } }] } } }));
  await sleep(35);
  conn.ws.send(JSON.stringify({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: silencePcmBase64 } }] } } }));
  await sleep(60);

  const clampedTelemetry = clientFrames.filter((f) => f.type === 'turn_telemetry')[2]?.data as TurnTelemetryEvent | undefined;
  assert(clientFrames.some((f) => f.serverContent?.deadAirClamped === true), 'DeadAirGuard synthesizes turnComplete on trailing digital silence');
  assert(clampedTelemetry?.modelName === 'gemini-3.1-flash-live-preview', 'Dead-air clamp turn_telemetry attributes resolvedLiveModel');

  router.close();
  await closeMockSocketPair(clientPair);
  await teardownUpstreamServer(upstreamServer, upstreamWss, session);
}

// =========================================================================
// TEST 9: Spec 65 GoAway Standby proxy_route_selected Sync & Replay Order
// =========================================================================
async function testGoAwayStandbyProxyRouteRotationAndReplaySync(): Promise<void> {
  console.log('\n[Test 9] Spec 65 GoAway Standby proxy_route_selected Sync & Context Replay Order');
  const clientPair = await createMockSocketPair();
  const { upstreamServer, upstreamWss, nextConnection } = createQueuedUpstreamHarness();
  await new Promise<void>((resolve) => upstreamServer.listen(0, '127.0.0.1', () => resolve()));
  const upstreamPort = (upstreamServer.address() as any).port;

  const session: ProxySession = {
    clientSocket: clientPair.serverSide,
    isSetupComplete: false,
    sessionId: 'test_router_goaway_route',
    questionId: 'Q_GOAWAY_ROUTE',
    liveModel: 'gemini-live-v3',
    isAiGenerating: false,
    isToolCallPending: false,
    frameQueue: [],
    turnTelemetryHistory: [],
    sessionStartedAt: Date.now(),
    lastActivityAt: Date.now(),
    currentTurnIndex: 1,
    hasCandidateResponded: true,
    resumptionManager: new SessionResumptionManager()
  };

  const clientFrames: any[] = [];
  clientPair.clientSide.on('message', (data) => {
    try { clientFrames.push(JSON.parse(data.toString())); } catch {}
  });

  const router = createUpstreamLiveChannel({
    session,
    setupMessage: { setup: { model: 'models/gemini-live-v3', sessionResumption: {} } },
    upstreamWsUrl: `ws://127.0.0.1:${upstreamPort}`,
    clientSocket: clientPair.serverSide,
    terminate: () => {},
    sessionId: 'test_router_goaway_route',
    questionId: 'Q_GOAWAY_ROUTE',
    sessionType: 'interview',
    tutorMode: 'practice_pair',
    bugTitle: '',
    questionText: 'Explain Saga pattern.',
    topic: 'Microservices',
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
  const connA = await nextConnection();
  await connA.setupPromise;
  connA.ws.send(JSON.stringify({
    type: 'proxy_route_selected',
    requestedModel: 'gemini-live-v3',
    targetModel: 'gemini-3.8-live',
    keyMask: 'AQ...1111'
  }));
  connA.ws.send(JSON.stringify({ setupComplete: {} }));
  await sleep(30);
  connA.ws.send(JSON.stringify({ sessionResumptionUpdate: { newHandle: 'handle_before_goaway', resumable: true } }));
  await sleep(30);

  const socketAClosePromise = new Promise<void>((resolve) => {
    connA.ws.once('close', () => resolve());
  });

  connA.ws.send(JSON.stringify({ goAway: { timeLeft: '45s' } }));
  const connB = await nextConnection();
  await connB.setupPromise;

  const standbyReceived: any[] = [];
  connB.ws.on('message', (raw) => {
    try { standbyReceived.push(JSON.parse(raw.toString('utf8'))); } catch {}
  });

  connB.ws.send(JSON.stringify({
    type: 'proxy_route_selected',
    requestedModel: 'gemini-live-v3',
    targetModel: 'gemini-3.1-flash-live-preview',
    previousModel: 'gemini-3.8-live',
    keyMask: 'AQ...2222',
    modelRotated: true,
    resumptionStripped: true
  }));
  await sleep(30);

  assert(!session.resumptionHandle, 'Standby proxy_route_selected clears stale resumptionHandle');

  // Simulate primary socket remaining busy briefly during standby adoption & emitting stale resumption update
  session.isAiGenerating = true;
  session.frameQueue.push(Buffer.from(JSON.stringify({
    realtimeInput: { audio: { data: 'AAAA', mimeType: 'audio/pcm;rate=16000' } }
  })));

  connB.ws.send(JSON.stringify({ setupComplete: {} }));
  await sleep(30);
  connA.ws.send(JSON.stringify({ sessionResumptionUpdate: { newHandle: 'leaked_old_handle', resumable: true } }));
  await sleep(30);
  session.isAiGenerating = false;
  await Promise.all([socketAClosePromise, sleep(200)]);

  assert(
    standbyReceived.length >= 2 &&
    standbyReceived[0]?.clientContent?.turnComplete === false &&
    standbyReceived[1]?.realtimeInput?.audio?.data === 'AAAA',
    'Standby sends dispatchReconnectContextReplay strictly before flushPendingFrames()'
  );
  assert(
    clientFrames.some((f) => f.type === 'hot_handoff_complete' && f.mode === 'replay'),
    'Standby handoff switches to replay mode when modelRotated/resumptionStripped'
  );
  assert(!clientFrames.some((f) => f.type === 'proxy_route_selected'), 'Standby proxy_route_selected never leaked to client');
  assert(!session.resumptionHandle && !session.resumptionManager?.getLatestHandle(), 'completeAdoption re-clears any stale handle emitted by oldSocket during drain');
  assert(session.resolvedLiveModel === 'gemini-3.1-flash-live-preview', 'completeAdoption promotes standby targetModel atomically');

  connB.ws.send(JSON.stringify({
    serverContent: { modelTurn: { parts: [{ text: 'Продолжаем про Saga.' }] }, turnComplete: true }
  }));
  await sleep(60);

  const standbyTelemetry = clientFrames.find((f) => f.type === 'turn_telemetry')?.data as TurnTelemetryEvent | undefined;
  assert(standbyTelemetry?.modelName === 'gemini-3.1-flash-live-preview', 'Post-handoff turn attributes new standby targetModel');

  router.close();
  await closeMockSocketPair(clientPair);
  await teardownUpstreamServer(upstreamServer, upstreamWss, session);
}

// =========================================================================
// TEST 10: Spec 65 Legacy Proxy Fallback & Pre-Setup Multi-Candidate Guard
// =========================================================================
async function testLegacyProxyAndPreSetupMultiCandidateGuard(): Promise<void> {
  console.log('\n[Test 10] Spec 65 Legacy Proxy Telemetry Fallback & Pre-Setup Multi-Candidate Guard');
  const clientPair1 = await createMockSocketPair();
  const harness1 = createQueuedUpstreamHarness();
  await new Promise<void>((resolve) => harness1.upstreamServer.listen(0, '127.0.0.1', () => resolve()));
  const port1 = (harness1.upstreamServer.address() as any).port;

  const legacySession: ProxySession = {
    clientSocket: clientPair1.serverSide,
    isSetupComplete: false,
    sessionId: 'test_router_legacy',
    questionId: 'Q_LEGACY',
    liveModel: 'gemini-live-v3',
    isAiGenerating: false,
    isToolCallPending: false,
    frameQueue: [],
    turnTelemetryHistory: [],
    sessionStartedAt: Date.now(),
    lastActivityAt: Date.now(),
    currentTurnIndex: 1,
    hasCandidateResponded: true
  };

  const clientFrames1: any[] = [];
  clientPair1.clientSide.on('message', (data) => {
    try { clientFrames1.push(JSON.parse(data.toString())); } catch {}
  });

  const legacyRouter = createUpstreamLiveChannel({
    session: legacySession,
    setupMessage: { setup: { model: 'models/gemini-live-v3' } },
    upstreamWsUrl: `ws://127.0.0.1:${port1}`,
    clientSocket: clientPair1.serverSide,
    terminate: () => {},
    sessionId: 'test_router_legacy',
    questionId: 'Q_LEGACY',
    sessionType: 'interview',
    tutorMode: 'practice_pair',
    bugTitle: '',
    questionText: 'Explain ACID.',
    topic: 'Databases',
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

  legacyRouter.connect();
  const legacyConn = await harness1.nextConnection();
  await legacyConn.setupPromise;
  legacyConn.ws.send(JSON.stringify({ setupComplete: {} }));
  await sleep(40);
  legacyConn.ws.send(JSON.stringify({
    serverContent: { modelTurn: { parts: [{ text: 'Legacy ответ.' }] }, turnComplete: true }
  }));
  await sleep(60);

  const legacyTelemetry = clientFrames1.find((f) => f.type === 'turn_telemetry')?.data as TurnTelemetryEvent | undefined;
  assert(legacySession.resolvedLiveModel === undefined, 'Legacy proxy leaves session.resolvedLiveModel undefined');
  assert(legacyTelemetry?.modelName === 'gemini-live-v3', 'Legacy proxy falls back to requested virtual alias liveModel');

  legacyRouter.close();
  await closeMockSocketPair(clientPair1);
  await teardownUpstreamServer(harness1.upstreamServer, harness1.upstreamWss, legacySession);

  // Part B: Multiple proxy_route_selected pre-setup followed by pre-setup close
  const clientPair2 = await createMockSocketPair();
  const harness2 = createQueuedUpstreamHarness();
  await new Promise<void>((resolve) => harness2.upstreamServer.listen(0, '127.0.0.1', () => resolve()));
  const port2 = (harness2.upstreamServer.address() as any).port;

  const multiSession: ProxySession = {
    clientSocket: clientPair2.serverSide,
    isSetupComplete: false,
    sessionId: 'test_router_multi_cand',
    questionId: 'Q_MULTI',
    liveModel: 'gemini-live-v3',
    isAiGenerating: false,
    isToolCallPending: false,
    frameQueue: [],
    turnTelemetryHistory: [],
    sessionStartedAt: Date.now(),
    lastActivityAt: Date.now(),
    currentTurnIndex: 0,
    resumptionHandle: 'handle_pre_setup_1',
    resumptionManager: new SessionResumptionManager('handle_pre_setup_1')
  };

  const multiRouter = createUpstreamLiveChannel({
    session: multiSession,
    setupMessage: { setup: { model: 'models/gemini-live-v3', sessionResumption: {} } },
    upstreamWsUrl: `ws://127.0.0.1:${port2}`,
    clientSocket: clientPair2.serverSide,
    terminate: () => {},
    sessionId: 'test_router_multi_cand',
    questionId: 'Q_MULTI',
    sessionType: 'interview',
    tutorMode: 'practice_pair',
    bugTitle: '',
    questionText: 'Explain CAP.',
    topic: 'Distributed Systems',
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

  multiRouter.connect();
  const conn1 = await harness2.nextConnection();
  const setup1 = await conn1.setupPromise;
  assert(setup1?.setup?.sessionResumption?.handle === 'handle_pre_setup_1', 'Initial attempt carries resumption handle');

  conn1.ws.send(JSON.stringify({
    type: 'proxy_route_selected',
    requestedModel: 'gemini-live-v3',
    targetModel: 'gemini-3.8-live',
    keyMask: 'AQ...1111'
  }));
  conn1.ws.send(JSON.stringify({
    type: 'proxy_route_selected',
    requestedModel: 'gemini-live-v3',
    targetModel: 'gemini-3.1-flash-live-preview',
    keyMask: 'AQ...2222'
  }));
  await sleep(30);
  assert(multiSession.resolvedLiveModel === 'gemini-3.1-flash-live-preview', 'Last-write-wins updates resolvedLiveModel across pre-setup candidates');

  conn1.ws.close(1008, 'All candidates rejected handle pre-setup');
  const conn2 = await harness2.nextConnection(4500);
  const setup2 = await conn2.setupPromise;
  assert(!setup2?.setup?.sessionResumption?.handle, 'Pre-setup close with lastSetupHadResumption still triggers clean replay reconnect');

  multiRouter.close();
  await closeMockSocketPair(clientPair2);
  await teardownUpstreamServer(harness2.upstreamServer, harness2.upstreamWss, multiSession);
}

// =========================================================================
// MAIN RUNNER
// =========================================================================
export async function runStreamRouterMockTests(): Promise<boolean> {
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('  📡 SOTA 2026 HEADLESS STREAM ROUTER & PROTOCOL SUITE');
  console.log('═══════════════════════════════════════════════════════════════');

  await testTurn0StreamRouter();
  await testMultiTurnStreamRouter();
  await testBargeInFlagging();
  await testGenerationCompleteNormalization();
  await testProactiveGoAwayHotHandoff();
  await testUnexpectedCode1000ReconnectAndKeyRotation();
  await testCombinedToolCallAndServerContentStripping();
  await testPrimaryProxyRouteSelectedAndTelemetryAttribution();
  await testGoAwayStandbyProxyRouteRotationAndReplaySync();
  await testLegacyProxyAndPreSetupMultiCandidateGuard();

  console.log('\n═══════════════════════════════════════════════════════════════');
  console.log(`  SUMMARY: ${ctx.passed} Passed | ${ctx.failed} Failed`);
  console.log('═══════════════════════════════════════════════════════════════');

  if (ctx.failed > 0) {
    console.error('❌ Test Failures:');
    ctx.failures.forEach((f) => console.error(`  - ${f}`));
    return false;
  }
  return true;
}

if (require.main === module) {
  runStreamRouterMockTests().then((success) => {
    process.exit(success ? 0 : 1);
  });
}
