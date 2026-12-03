import { db } from './db';
import { normalizeUtcTimestampToIso, parseUtcEpochMs } from '@interview-prep/shared';
import { UnknownChallengeError, WorkspaceValidationError } from './sandbox/ChallengeSubmissionRepository';

export interface PracticeChallengeItem {
  id: string;
  slug: string;
  title: string;
  category: string;
  track: string;
  badge: string;
  difficulty: string;
  targetStack: string;
  timeLimitMinutes: number;
  shortDescription: string;
  taskCode: string;
  updated_at?: string;
  isCompleted: boolean;
  status: 'COMPLETED' | 'IN_PROGRESS' | 'FAILED' | 'NOT_STARTED';
  lastScore?: number;
  lastStatus: 'COMPLETED' | 'IN_PROGRESS' | 'FAILED' | 'NOT_STARTED';
  timeSpentSeconds: number;
  completedAt?: string;
}

/**
 * Fetches canonical Spring Transaction challenges with user submission state.
 */
export function fetchSpringTransactionChallenges(userId: string): PracticeChallengeItem[] {
  try {
    const txRows = db.prepare(`
      SELECT id, scenario_number, slug, title, domain, difficulty, badge, manifest_json, updated_at 
      FROM spring_transaction_challenges 
      ORDER BY scenario_number ASC
    `).all() as any[];

    const txSubStmt = db.prepare(`
      SELECT scenario_id, passed, score, user_configs_json, draft_configs_json, updated_at 
      FROM spring_transaction_submissions 
      WHERE user_id = ?
      ORDER BY datetime(COALESCE(updated_at, draft_updated_at, '')) ASC, rowid ASC
    `);
    const txSubs = txSubStmt.all(userId) as any[];
    const txSubMap = new Map(txSubs.map((s) => [s.scenario_id, s]));

    return txRows.map((r, idx) => {
      let manifest: any = null;
      try {
        manifest = JSON.parse(r.manifest_json);
      } catch {}

      const sub = txSubMap.get(r.id);
      const isCompleted = sub?.passed === 1 || (typeof sub?.score === 'number' && sub.score >= 70);
      const hasActiveDraft = Boolean(sub?.draft_configs_json && sub.draft_configs_json.trim().length > 2);
      const hasSubmittedAttempt = Boolean(
        sub?.user_configs_json && sub.user_configs_json.trim().length > 2 && sub.user_configs_json.trim() !== '{}'
      );
      let status: 'COMPLETED' | 'IN_PROGRESS' | 'FAILED' | 'NOT_STARTED' = 'NOT_STARTED';

      if (isCompleted) {
        status = 'COMPLETED';
      } else if (hasActiveDraft || hasSubmittedAttempt) {
        status = 'IN_PROGRESS';
      }

      const rawDiff = r.difficulty || 'Middle';
      const difficulty = rawDiff.charAt(0).toUpperCase() + rawDiff.slice(1).toLowerCase();

      return {
        id: r.id,
        slug: r.slug || r.id,
        title: r.title,
        category: 'spring_transactions',
        track: 'transactions',
        badge: r.badge || 'Rollback Rules',
        difficulty,
        targetStack: 'Spring Boot 3.3 • Java 21 • HikariCP',
        timeLimitMinutes: 20,
        shortDescription: manifest?.problemStatement || r.domain || '',
        taskCode: `TX-${String(r.scenario_number || idx + 1).padStart(2, '0')}`,
        updated_at: r.updated_at,
        isCompleted,
        status,
        lastScore: sub?.score,
        lastStatus: status,
        timeSpentSeconds: 0,
        completedAt: isCompleted ? normalizeUtcTimestampToIso(sub?.updated_at) : undefined
      };
    });
  } catch (err) {
    console.warn('[fetchSpringTransactionChallenges] Could not query spring transactions:', err);
    return [];
  }
}

/**
 * Fetches full manifest and user draft for a Spring Transaction scenario.
 */
export function fetchSpringTransactionManifest(challengeId: string, userId: string): any | null {
  try {
    const row = db.prepare(`
      SELECT manifest_json, updated_at 
      FROM spring_transaction_challenges 
      WHERE id = ? OR slug = ?
    `).get(challengeId, challengeId) as any;

    if (!row?.manifest_json) return null;

    const manifest = JSON.parse(row.manifest_json);
    const draftRow = db.prepare(`
      SELECT draft_configs_json, draft_threads, draft_updated_at, user_configs_json, passed, score, updated_at 
      FROM spring_transaction_submissions 
      WHERE scenario_id = ? AND user_id = ?
      ORDER BY datetime(COALESCE(updated_at, draft_updated_at, '')) DESC, rowid DESC
      LIMIT 1
    `).get(manifest.id, userId) as any;

    let savedDraft: any = null;
    if (draftRow?.draft_configs_json) {
      try {
        savedDraft = JSON.parse(draftRow.draft_configs_json);
      } catch {}
    }
    let acceptedConfigs: any = null;
    if (draftRow?.passed === 1 && draftRow?.user_configs_json && draftRow.user_configs_json !== '{}') {
      try {
        acceptedConfigs = JSON.parse(draftRow.user_configs_json);
      } catch {}
    }

    const draftEpoch = savedDraft ? parseUtcEpochMs(draftRow?.draft_updated_at || draftRow?.updated_at) : 0;
    const draftUpdatedAt = draftEpoch > 0 ? normalizeUtcTimestampToIso(draftEpoch) : undefined;

    return {
      challenge: {
        ...manifest,
        category: 'spring_transactions',
        track: 'transactions',
        targetStack: 'Spring Boot 3.3 • Java 21 • HikariCP'
      },
      savedDraft,
      acceptedConfigs,
      draftThreads: savedDraft ? (draftRow?.draft_threads || 1) : undefined,
      draftUpdatedAt,
      activePhase: 1,
      lastEvaluation: draftRow && (draftRow.passed || (typeof draftRow.score === 'number' && draftRow.score > 0))
        ? { isPassed: Boolean(draftRow.passed), overallScore: draftRow.score }
        : null,
      timeSpentSeconds: 0,
      updatedAt: normalizeUtcTimestampToIso(row.updated_at) || new Date().toISOString()
    };
  } catch (err) {
    console.warn(`[fetchSpringTransactionManifest] Error fetching tx manifest ${challengeId}:`, err);
    return null;
  }
}

function safeJsonParseObject(raw: string | null | undefined): Record<string, any> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveSpringTransactionDraft(
  userId: string,
  scenarioId: unknown,
  userConfigs: unknown,
  threads: unknown = 1,
  clientUpdatedAt?: string
): { success: boolean; savedAt: string; staleIgnored?: boolean } {
  if (typeof scenarioId !== 'string' || !scenarioId.trim()) {
    throw new WorkspaceValidationError('INVALID_FILES', 'scenarioId must be a non-empty string');
  }
  if (!userConfigs || typeof userConfigs !== 'object' || Array.isArray(userConfigs)) {
    throw new WorkspaceValidationError('INVALID_FILES', 'userConfigs must be a JSON object');
  }
  const cleanThreads = typeof threads === 'number' && Number.isFinite(threads)
    ? Math.max(1, Math.min(64, Math.round(threads)))
    : 1;
  const jsonCfg = JSON.stringify(userConfigs);
  if (jsonCfg.length > 50_000) {
    throw new WorkspaceValidationError('MAX_FILE_BYTES_EXCEEDED', 'userConfigs exceeds 50000 characters');
  }

  const scenExists = db
    .prepare('SELECT id FROM spring_transaction_challenges WHERE id = ? OR slug = ? LIMIT 1')
    .get(scenarioId.trim(), scenarioId.trim()) as { id: string } | undefined;
  if (!scenExists) {
    throw new UnknownChallengeError(`Transaction scenario '${scenarioId}' not found`);
  }

  const canonicalScenarioId = scenExists.id;
  const existing = db
    .prepare('SELECT draft_updated_at, updated_at FROM spring_transaction_submissions WHERE user_id = ? AND scenario_id = ? LIMIT 1')
    .get(userId, canonicalScenarioId) as { draft_updated_at: string | null; updated_at: string | null } | undefined;
  const clientEpoch = parseUtcEpochMs(clientUpdatedAt);
  const serverEpoch = Math.max(parseUtcEpochMs(existing?.draft_updated_at), parseUtcEpochMs(existing?.updated_at));
  const nowIso = new Date().toISOString();
  if (clientEpoch > 0 && serverEpoch > clientEpoch) {
    return { success: true, savedAt: normalizeUtcTimestampToIso(serverEpoch) || nowIso, staleIgnored: true };
  }

  db.prepare(`
    INSERT INTO spring_transaction_submissions (
      id, user_id, scenario_id, passed, score, user_configs_json, draft_configs_json, draft_threads, draft_updated_at, updated_at
    ) VALUES (
      ?, ?, ?, 0, 0, '{}', ?, ?, ?, ?
    )
    ON CONFLICT(user_id, scenario_id) DO UPDATE SET
      draft_configs_json = excluded.draft_configs_json,
      draft_threads = excluded.draft_threads,
      draft_updated_at = excluded.draft_updated_at,
      updated_at = excluded.updated_at
  `).run(`tx_${userId}_${canonicalScenarioId}`, userId, canonicalScenarioId, jsonCfg, cleanThreads, nowIso, nowIso);
  return { success: true, savedAt: nowIso };
}

export function getSpringTransactionDraft(userId: string, scenarioId: string) {
  const row = db.prepare(
    'SELECT draft_configs_json, draft_threads, draft_updated_at, updated_at FROM spring_transaction_submissions WHERE user_id = ? AND scenario_id = ? LIMIT 1'
  ).get(userId, scenarioId) as any;
  if (!row?.draft_configs_json) return null;
  const data = safeJsonParseObject(row.draft_configs_json);
  if (!data) return null;
  const rawThreads = typeof row.draft_threads === 'number' && Number.isFinite(row.draft_threads)
    ? Math.max(1, Math.min(64, Math.round(row.draft_threads)))
    : 1;
  return {
    scenarioId,
    userConfigs: data,
    threads: rawThreads,
    updatedAt: normalizeUtcTimestampToIso(row.draft_updated_at || row.updated_at)
  };
}

export function clearSpringTransactionDraft(userId: string, scenarioId: string): { success: boolean } {
  const nowIso = new Date().toISOString();
  db.prepare(
    'UPDATE spring_transaction_submissions SET draft_configs_json = NULL, draft_threads = NULL, draft_updated_at = NULL, updated_at = ? WHERE user_id = ? AND scenario_id = ?'
  ).run(nowIso, userId, scenarioId);
  return { success: true };
}
