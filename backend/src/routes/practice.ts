/**
 * practice.ts
 * Lean HTTP Adapter for Coding Practice & Challenge Catalog.
 * Delegates all domain persistence and business logic to PracticeChallengeCatalog.
 * Cognitive Bounding SLA: <= 120 lines (Rule 8 compliant, down from 331 lines).
 */

import { Router } from 'express';
import { getAuthUserId, requireAuth, requireAuthenticatedUser } from '../middleware/auth';
import { AstAuditService } from '../services/astAuditService';
import { DynamicTaskGenerator } from '../services/dynamicTaskGenerator';
import { handleEvaluationStream } from './practiceSseAdapter';
import { PracticeChallengeCatalog } from '../services/practice/PracticeChallengeCatalog';
import { redactPublicChallengeSecrets } from '../services/practice/publicChallengeView';
import { UnknownChallengeError, WorkspaceValidationError } from '../services/sandbox/ChallengeSubmissionRepository';

const router = Router();

function sendDomainError(res: any, err: unknown) {
  if (err instanceof WorkspaceValidationError || err instanceof UnknownChallengeError) {
    return res.status(err.statusCode).json({ error: err.message });
  }
  const msg = err instanceof Error ? err.message : 'Internal server error';
  return res.status(500).json({ error: msg });
}

// GET /api/practice/challenges - List challenges with optional category/track filter
router.get('/challenges', requireAuthenticatedUser, (req, res) => {
  try {
    const { category, track } = req.query;
    if ((category !== undefined && typeof category !== 'string') || (track !== undefined && typeof track !== 'string')) {
      return res.status(400).json({ error: 'category and track query parameters must be strings' });
    }
    const userId = getAuthUserId(req);
    const result = PracticeChallengeCatalog.listChallenges(
      { category: category as string | undefined, track: track as string | undefined },
      userId
    );
    res.json(redactPublicChallengeSecrets(result));
  } catch (err: any) {
    console.error('Error fetching practice challenges:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/practice/challenges/:id - Get challenge manifest and active user draft
router.get('/challenges/:id', requireAuthenticatedUser, (req, res) => {
  try {
    const userId = getAuthUserId(req);
    const details = PracticeChallengeCatalog.getChallengeManifest(String(req.params.id), userId);
    if (!details) {
      return res.status(404).json({ error: 'Coding challenge not found' });
    }
    res.json(redactPublicChallengeSecrets(details));
  } catch (err: any) {
    console.error('Error fetching challenge by ID:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/practice/challenges/:id/evaluate & /api/practice/evaluate - SSE evaluation stream
router.post('/challenges/:id/evaluate', requireAuth, handleEvaluationStream);
router.post('/evaluate', requireAuth, handleEvaluationStream);

// POST /api/practice/draft & /api/practice/save-draft - Save workspace draft
const handleDraftSave = (req: any, res: any) => {
  try {
    const userId = getAuthUserId(req);
    const result = PracticeChallengeCatalog.saveDraft(userId, req.body);
    res.json(result);
  } catch (err: unknown) {
    sendDomainError(res, err);
  }
};
router.post('/draft', requireAuthenticatedUser, handleDraftSave);
router.post('/save-draft', requireAuthenticatedUser, handleDraftSave);

// DELETE /api/practice/draft/:challengeId - Clear unfinished workspace draft while preserving PASSED grade
router.delete('/draft/:challengeId', requireAuthenticatedUser, (req, res) => {
  try {
    const userId = getAuthUserId(req);
    res.json(PracticeChallengeCatalog.clearPracticeDraft(userId, String(req.params.challengeId)));
  } catch (err: unknown) {
    sendDomainError(res, err);
  }
});

// POST /api/practice/transaction-lab/draft - Save Transaction Lab draft
router.post('/transaction-lab/draft', requireAuthenticatedUser, (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object' });
    }
    const userId = getAuthUserId(req);
    const { scenarioId, userConfigs, threads = 1, clientUpdatedAt } = req.body;
    const result = PracticeChallengeCatalog.saveTransactionLabDraft(
      userId,
      scenarioId,
      userConfigs,
      threads,
      typeof clientUpdatedAt === 'string' ? clientUpdatedAt : undefined
    );
    res.json(result);
  } catch (err: unknown) {
    sendDomainError(res, err);
  }
});

// GET /api/practice/transaction-lab/draft/:scenarioId - Get Transaction Lab draft
router.get('/transaction-lab/draft/:scenarioId', requireAuthenticatedUser, (req, res) => {
  try {
    const userId = getAuthUserId(req);
    const draft = PracticeChallengeCatalog.getTransactionLabDraft(userId, String(req.params.scenarioId));
    res.json({ draft });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/practice/transaction-lab/draft/:scenarioId - Clear Transaction Lab draft
router.delete('/transaction-lab/draft/:scenarioId', requireAuthenticatedUser, (req, res) => {
  try {
    const userId = getAuthUserId(req);
    res.json(PracticeChallengeCatalog.clearTransactionLabDraft(userId, String(req.params.scenarioId)));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/practice/reset/:challengeId - Reset workspace draft to initial state
router.post('/reset/:challengeId', requireAuthenticatedUser, (req, res) => {
  try {
    const userId = getAuthUserId(req);
    PracticeChallengeCatalog.resetWorkspace(userId, String(req.params.challengeId));
    res.json({ success: true, message: 'Challenge workspace reset to default.' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/practice/audit - Run deterministic AST static audit
router.post('/audit', requireAuthenticatedUser, (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object' });
    }
    const { code } = req.body;
    if (typeof code !== 'string' || code.length > 200_000) {
      return res.status(400).json({ error: 'code must be a string <= 200000 characters' });
    }
    const result = AstAuditService.audit(code);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/practice/generate-task - Generate dynamic Java kata
router.post('/generate-task', requireAuthenticatedUser, async (req, res) => {
  try {
    if (req.body !== undefined && (!req.body || typeof req.body !== 'object' || Array.isArray(req.body))) {
      return res.status(400).json({ error: 'Request body must be a JSON object' });
    }
    const body = (req.body || {}) as Record<string, unknown>;
    for (const key of ['domain', 'difficulty', 'archetype', 'scenarioTheme']) {
      if (body[key] !== undefined && (typeof body[key] !== 'string' || (body[key] as string).length > 500)) {
        return res.status(400).json({ error: `${key} must be a string <= 500 characters` });
      }
    }
    const task = await DynamicTaskGenerator.generateTask(body as any);
    res.json(task);
  } catch (err: any) {
    if (err.name === 'LlmGatewayUnavailableError') {
      return res.status(503).json({
        error: 'LLM_GATEWAY_TEMPORARILY_UNAVAILABLE',
        category: err.category || 'transient',
        reason: err.reason || 'proxy_unreachable',
        userMessage: err.userMessage || 'ИИ-модель перегружена или шлюз временно недоступен.',
        retryAfterSeconds: err.retryAfterSeconds || 5,
        healthEndpoint: err.healthEndpoint || '/api/health',
        availableBankCount: err.availableBankCount || 70,
        technicalDetails: err.message
      });
    }
    res.status(500).json({ error: err.message });
  }
});

// GET /api/practice/:challengeId/export-zip - Download Maven project ZIP
router.get('/:challengeId/export-zip', requireAuthenticatedUser, (req, res) => {
  try {
    const userId = getAuthUserId(req);
    const { filename, buffer } = PracticeChallengeCatalog.exportMavenPackage(String(req.params.challengeId), userId);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err: any) {
    const status = err.message === 'Challenge not found' ? 404 : 500;
    res.status(status).json({ error: err.message });
  }
});

export default router;
