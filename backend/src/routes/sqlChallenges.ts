import { Router, Request, Response } from 'express';
import { getAuthUserId, requireAuthenticatedUser } from '../middleware/auth';
import { SqlSubmissionRepository } from '../services/companies/SqlSubmissionRepository';
import { loadSqlChallengesFromCatalog } from '../services/companies/sqlChallengeCatalog';

const router = Router();

const COMPANY_ALIASES: Record<string, string> = {
  alfa: 'alfa',
  alfa_digital: 'alfa',
  'alfa-bank': 'alfa',
  raiffeisen: 'raiffeisen',
  raiffeisen_dgtl: 'raiffeisen'
};

export function normalizeSqlCompanyFilter(rawCompany: string | undefined): string | null {
  if (!rawCompany) return null;
  const key = rawCompany.trim().toLowerCase();
  if (!key) return null;
  if (COMPANY_ALIASES[key]) return COMPANY_ALIASES[key];
  if (key.includes('alfa') || key.includes('альфа')) return 'alfa';
  if (key.includes('raiff') || key.includes('райфф')) return 'raiffeisen';
  return key;
}

export function loadSqlChallenges(forceReload = false) {
  return loadSqlChallengesFromCatalog(forceReload);
}

// GET /api/sql-challenges - List all interactive SQL challenges (optionally filtered by company)
router.get('/', (req: Request, res: Response) => {
  try {
    if (req.query.company !== undefined && typeof req.query.company !== 'string') {
      return res.status(400).json({ error: 'company query parameter must be a string' });
    }
    const challenges = loadSqlChallenges();
    const companyFilter = normalizeSqlCompanyFilter(req.query.company as string | undefined);

    if (companyFilter) {
      const filtered = challenges.filter((c) => {
        const ctxCompany = typeof c.companyContext === 'string' ? c.companyContext : c.companyContext?.company || '';
        return normalizeSqlCompanyFilter(ctxCompany) === companyFilter;
      });
      return res.json(filtered);
    }

    res.json(challenges);
  } catch (err: any) {
    console.error('[SqlChallengesRoute] Failed to load sql challenges:', err);
    res.status(500).json({ error: err?.message || 'Failed to load SQL challenges' });
  }
});

// GET /api/sql-challenges/progress - Retrieve authenticated user's persisted SQL progress
router.get('/progress', requireAuthenticatedUser, (req: Request, res: Response) => {
  try {
    const userId = getAuthUserId(req);
    const repo = new SqlSubmissionRepository();
    res.json(repo.getProgress(userId));
  } catch (err: any) {
    console.error('[SqlChallengesRoute] Failed to fetch SQL progress:', err);
    res.status(500).json({ error: 'Failed to load SQL progress' });
  }
});

// POST /api/sql-challenges/:id/submit - Persist verified client-side PGlite SQL execution result
router.post('/:id/submit', requireAuthenticatedUser, (req: Request, res: Response) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object' });
    }
    const challenges = loadSqlChallenges();
    const challenge = challenges.find((c) => c.id === req.params.id || c.slug === req.params.id);
    if (!challenge) {
      return res.status(404).json({ error: `Sql challenge '${req.params.id}' not found` });
    }

    const rawSql = req.body.sqlQuery;
    if (typeof rawSql !== 'string' || !rawSql.trim() || rawSql.length > 100_000) {
      return res.status(400).json({ error: 'sqlQuery must be a non-empty string <= 100000 characters' });
    }
    if (typeof req.body.passed !== 'boolean') {
      return res.status(400).json({ error: 'passed must be a boolean' });
    }
    let executionTimeMs = 0;
    if (req.body.executionTimeMs !== undefined && req.body.executionTimeMs !== null) {
      if (
        typeof req.body.executionTimeMs !== 'number' ||
        !Number.isFinite(req.body.executionTimeMs) ||
        req.body.executionTimeMs < 0
      ) {
        return res.status(400).json({ error: 'executionTimeMs must be a non-negative finite number' });
      }
      executionTimeMs = req.body.executionTimeMs;
    }
    const clientUpdatedAt =
      typeof req.body.clientUpdatedAt === 'string' ? req.body.clientUpdatedAt : undefined;

    const userId = getAuthUserId(req);
    const repo = new SqlSubmissionRepository();
    const result = repo.recordSubmission({
      userId,
      challengeId: challenge.id,
      sqlQuery: rawSql,
      passed: req.body.passed,
      executionTimeMs,
      clientUpdatedAt
    });
    res.json(result);
  } catch (err: any) {
    console.error('[SqlChallengesRoute] Failed to record SQL submission:', err);
    res.status(500).json({ error: 'Failed to record SQL submission' });
  }
});

// PUT /api/sql-challenges/:id/draft - Persist unfinished SQL editor draft without inflating CRI
router.put('/:id/draft', requireAuthenticatedUser, (req: Request, res: Response) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object' });
    }
    const challenges = loadSqlChallenges();
    const challenge = challenges.find((c) => c.id === req.params.id || c.slug === req.params.id);
    if (!challenge) {
      return res.status(404).json({ error: `Sql challenge '${req.params.id}' not found` });
    }

    const sqlQuery = req.body.sqlQuery;
    if (typeof sqlQuery !== 'string' || sqlQuery.length > 100_000) {
      return res.status(400).json({ error: 'sqlQuery must be a string <= 100000 characters' });
    }
    const clientUpdatedAt =
      typeof req.body.clientUpdatedAt === 'string' ? req.body.clientUpdatedAt : undefined;

    const userId = getAuthUserId(req);
    const repo = new SqlSubmissionRepository();
    const result = repo.saveDraft({
      userId,
      challengeId: challenge.id,
      sqlQuery,
      clientUpdatedAt
    });
    res.json(result);
  } catch (err: any) {
    console.error('[SqlChallengesRoute] Failed to save SQL draft:', err);
    res.status(500).json({ error: 'Failed to save SQL draft' });
  }
});

// DELETE /api/sql-challenges/:id/draft - Clear unfinished SQL draft while preserving PASSED status
router.delete('/:id/draft', requireAuthenticatedUser, (req: Request, res: Response) => {
  try {
    const challenges = loadSqlChallenges();
    const challenge = challenges.find((c) => c.id === req.params.id || c.slug === req.params.id);
    if (!challenge) {
      return res.status(404).json({ error: `Sql challenge '${req.params.id}' not found` });
    }

    const userId = getAuthUserId(req);
    const repo = new SqlSubmissionRepository();
    res.json(repo.clearDraft({ userId, challengeId: challenge.id }));
  } catch (err: any) {
    console.error('[SqlChallengesRoute] Failed to clear SQL draft:', err);
    res.status(500).json({ error: 'Failed to clear SQL draft' });
  }
});

// GET /api/sql-challenges/:id - Retrieve specific challenge with DDL and expected query
router.get('/:id', (req: Request, res: Response) => {
  try {
    const challenges = loadSqlChallenges();
    const challenge = challenges.find((c) => c.id === req.params.id || c.slug === req.params.id);
    if (!challenge) {
      return res.status(404).json({ error: `Sql challenge '${req.params.id}' not found` });
    }
    res.json(challenge);
  } catch (err: any) {
    console.error('[SqlChallengesRoute] Failed to resolve sql challenge:', err);
    res.status(500).json({ error: err?.message || 'Failed to load SQL challenge' });
  }
});

export default router;
