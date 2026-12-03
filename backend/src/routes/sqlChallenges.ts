import { Router, Request, Response } from 'express';
import { getAuthUserId } from '../middleware/auth';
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
router.get('/progress', (req: Request, res: Response) => {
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
router.post('/:id/submit', (req: Request, res: Response) => {
  try {
    const challenges = loadSqlChallenges();
    const challenge = challenges.find((c) => c.id === req.params.id || c.slug === req.params.id);
    if (!challenge) {
      return res.status(404).json({ error: `Sql challenge '${req.params.id}' not found` });
    }

    const sqlQuery = typeof req.body?.sqlQuery === 'string' ? req.body.sqlQuery : '';
    if (!sqlQuery.trim()) {
      return res.status(400).json({ error: 'sqlQuery must be a non-empty string' });
    }

    const userId = getAuthUserId(req);
    const repo = new SqlSubmissionRepository();
    const result = repo.recordSubmission({
      userId,
      challengeId: challenge.id,
      sqlQuery,
      passed: Boolean(req.body?.passed),
      executionTimeMs: Number(req.body?.executionTimeMs) || 0
    });
    res.json(result);
  } catch (err: any) {
    console.error('[SqlChallengesRoute] Failed to record SQL submission:', err);
    res.status(500).json({ error: 'Failed to record SQL submission' });
  }
});

// PUT /api/sql-challenges/:id/draft - Persist unfinished SQL editor draft without inflating CRI
router.put('/:id/draft', (req: Request, res: Response) => {
  try {
    const challenges = loadSqlChallenges();
    const challenge = challenges.find((c) => c.id === req.params.id || c.slug === req.params.id);
    if (!challenge) {
      return res.status(404).json({ error: `Sql challenge '${req.params.id}' not found` });
    }

    const sqlQuery = req.body?.sqlQuery;
    if (typeof sqlQuery !== 'string' || sqlQuery.length > 100_000) {
      return res.status(400).json({ error: 'sqlQuery must be a string <= 100000 characters' });
    }

    const userId = getAuthUserId(req);
    const repo = new SqlSubmissionRepository();
    const result = repo.saveDraft({
      userId,
      challengeId: challenge.id,
      sqlQuery
    });
    res.json(result);
  } catch (err: any) {
    console.error('[SqlChallengesRoute] Failed to save SQL draft:', err);
    res.status(500).json({ error: 'Failed to save SQL draft' });
  }
});

// DELETE /api/sql-challenges/:id/draft - Clear unfinished SQL draft while preserving PASSED status
router.delete('/:id/draft', (req: Request, res: Response) => {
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
