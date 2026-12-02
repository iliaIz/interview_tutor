import fs from 'fs';
import { SqlChallenge, SqlChallengeSchema, Value } from '@interview-prep/shared';
import { resolveJsonCatalogPath } from '../../utils/pathResolver';

let cachedChallenges: SqlChallenge[] | null = null;

export function loadSqlChallengesFromCatalog(forceReload = false): SqlChallenge[] {
  if (!forceReload && cachedChallenges && cachedChallenges.length > 0) return cachedChallenges;
  const challengesPath = resolveJsonCatalogPath('sql_challenges.json');
  if (!fs.existsSync(challengesPath)) {
    console.error(`[SqlChallengeCatalog] sql_challenges.json not found at: ${challengesPath}`);
    return [];
  }
  const raw = fs.readFileSync(challengesPath, 'utf-8');
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error('[SQL_CATALOG_ERROR] sql_challenges.json root must be an array');
  }
  for (const entry of parsed) {
    if (!Value.Check(SqlChallengeSchema, entry)) {
      const firstErr = [...Value.Errors(SqlChallengeSchema, entry)][0];
      throw new Error(
        `[SQL_CATALOG_ERROR] Invalid SQL challenge '${entry?.id || 'unknown'}' at ${firstErr?.path}: ${firstErr?.message}`
      );
    }
  }
  cachedChallenges = parsed as SqlChallenge[];
  return cachedChallenges;
}

export function findSqlChallengeById(challengeId: string): SqlChallenge | null {
  if (!challengeId) return null;
  const normalized = challengeId.trim().toLowerCase();
  if (!normalized) return null;
  try {
    return loadSqlChallengesFromCatalog().find((item) => item.id.toLowerCase() === normalized) || null;
  } catch {
    return null;
  }
}
