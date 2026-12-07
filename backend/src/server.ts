import express from 'express';
import http from 'http';
import cors from 'cors';
import dotenv from 'dotenv';
import topicsRouter from './routes/topics';
import evalRouter from './routes/eval';
import podcastRouter from './routes/podcast';
import profilesRouter from './routes/profiles';
import sttRouter from './routes/stt';
import tutorRouter from './routes/tutor';
import practiceTutorRouter from './routes/practiceTutor';
import memoryRouter from './routes/memory';
import interviewTurnRouter from './routes/interviewTurn';
import practiceRouter from './routes/practice';
import { systemDesignRouter } from './routes/systemDesign';
import { triageRouter } from './routes/triage';
import { roadmapsRouter } from './routes/roadmaps';
import { authRouter } from './routes/auth';
import { sandboxRouter } from './routes/sandbox';
import { voiceRouter } from './routes/voice';
import { hrRouter } from './routes/hr';
import companiesRouter from './routes/companies';
import sqlChallengesRouter from './routes/sqlChallenges';
import whiteboardRouter from './routes/whiteboard';
import { requireAuth } from './middleware/auth';
import { 
  seedQuestionsFromJSON, 
  recoverOrphanedJobs, 
  seedDefaultProfiles, 
  seedCodingChallenges, 
  seedNextGenCatalogs,
  seedMasterInviteCode,
  cleanupInactiveInvites
} from './services/db';
import { setupLiveWebSocketProxy } from './services/geminiLiveProxy';
import { envConfig } from './config/env';
import {
  VALID_VOICES,
  DEFAULT_VOICE_NAME,
  DEFAULT_TURN_MODE,
  MIN_VAD_SILENCE_MS,
  MAX_VAD_SILENCE_MS,
  DEFAULT_VAD_PAUSE_MS,
  VAD_PAUSE_PRESETS_MS
} from './config/liveDefaults';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors({
  origin: true,
  credentials: true
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '50mb' }));

import { checkSystemHealth } from './services/health';

// Public Auth & Config Routes
app.use('/api/auth', authRouter);

// Protected Studio APIs (Zero Trust Token Protection)
app.use('/api/topics', requireAuth, topicsRouter);
app.use('/api/eval', requireAuth, evalRouter);
app.use('/api/podcast', requireAuth, podcastRouter);
app.use('/api/profiles', requireAuth, profilesRouter);
app.use('/api/stt', requireAuth, sttRouter);
app.use('/api/tutor', requireAuth, tutorRouter);
app.use('/api/memory', requireAuth, memoryRouter);
app.use('/api/interview', requireAuth, interviewTurnRouter);
app.use('/api/practice', requireAuth, practiceRouter);
app.use('/api/practice-tutor', requireAuth, practiceTutorRouter);
app.use('/api/sandbox', requireAuth, sandboxRouter);
app.use('/api/system-design', requireAuth, systemDesignRouter);
app.use('/api/triage', requireAuth, triageRouter);
app.use('/api/roadmaps', requireAuth, roadmapsRouter);
app.use('/api/voice', requireAuth, voiceRouter);
app.use('/api/hr', requireAuth, hrRouter);
app.use('/api/companies', requireAuth, companiesRouter);
app.use('/api/sql-challenges', requireAuth, sqlChallengesRouter);
app.use('/api/whiteboard', requireAuth, whiteboardRouter);



// Safety alias route for direct question queries
app.get('/api/questions/:topicId', (req, res) => {
  const { topicId } = req.params;
  res.redirect(307, `/api/topics/${topicId}/questions`);
});

app.get('/api/health', async (req, res) => {
  const health = await checkSystemHealth();
  const statusCode = health.status === 'unreachable' ? 503 : 200;
  res.status(statusCode).json(health);
});

// Dynamic Model Discovery & Voice Defaults Configuration Endpoint for Frontend
app.get('/api/config', (req, res) => {
  res.json({
    models: {
      defaultLiveModel: envConfig.models.live,
      defaultLivePreviewModel: envConfig.models.livePreview,
      defaultLiveThinkingModel: envConfig.models.liveThinking,
      defaultTtsModel: envConfig.models.tts,
      defaultTextModel: envConfig.models.text,
      defaultFastModel: envConfig.models.fast,
      defaultEmbeddingModel: envConfig.models.embedding,
      supportedLiveModels: envConfig.models.supportedLiveModels
    },
    defaults: {
      voice: DEFAULT_VOICE_NAME,
      turnMode: DEFAULT_TURN_MODE,
      vadPauseMs: DEFAULT_VAD_PAUSE_MS,
      enableSilenceClarification: false,
      announceStallRecovery: false
    },
    vad: {
      minMs: MIN_VAD_SILENCE_MS,
      maxMs: MAX_VAD_SILENCE_MS,
      presetsMs: [...VAD_PAUSE_PRESETS_MS]
    },
    voices: [...VALID_VOICES],
    livekit: {
      url: envConfig.livekit.publicUrl
    }
  });
});

// Create HTTP server
const server = http.createServer(app);

// Setup Gemini Live WebSocket Proxy
setupLiveWebSocketProxy(server);

// Seed DB, recover orphaned jobs, seed profiles, coding challenges, and Next-Gen catalogs
seedQuestionsFromJSON();
recoverOrphanedJobs();
seedDefaultProfiles();
seedCodingChallenges();
seedNextGenCatalogs();
seedMasterInviteCode();
cleanupInactiveInvites();



server.listen(PORT, () => {
  console.log(`🚀 Backend Server running on http://localhost:${PORT}`);
  console.log(`📡 WebSocket endpoint at ws://localhost:${PORT}/ws/live`);
});
