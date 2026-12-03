/**
 * PracticeChallengeCatalog.ts
 * Deep domain repository for Coding Challenges, Submissions, Drafts, and Maven Scaffolding.
 * Encapsulates SQLite db.prepare queries and status resolution.
 * Cognitive Bounding SLA: <= 320 lines (Rule 8 compliant).
 */

import { db } from '../db';
import { normalizeUtcTimestampToIso, type CodingChallenge } from '@interview-prep/shared';
import { ChallengeSubmissionRepository, validateWorkspaceFiles } from '../sandbox/ChallengeSubmissionRepository';
import { buildChallengeZipPackage } from '../mavenScaffoldGenerator';
import { fetchSpringTransactionChallenges, fetchSpringTransactionManifest } from '../practiceTxCatalogService';

export interface ChallengeFilter {
  category?: string;
  track?: string;
}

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
  status: 'COMPLETED' | 'IN_PROGRESS' | 'FAILED' | 'NOT_STARTED';
  lastScore?: number;
  lastStatus?: string;
  timeSpentSeconds: number;
  completedAt?: string;
  updated_at?: string;
}

export interface ChallengeWorkspaceDetails {
  challenge: CodingChallenge;
  savedDraft: any[] | null;
  draftUpdatedAt?: string;
  activePhase: number;
  lastEvaluation: any | null;
  timeSpentSeconds: number;
  updatedAt: string;
}

export interface SaveDraftPayload {
  challengeId: string;
  files: Array<{ path: string; content: string }>;
  activePhase?: number;
  timeSpentSeconds?: number;
}

export class PracticeChallengeCatalog {
  /**
   * Lists coding challenges matching category and track filters with user submission statuses.
   */
  public static listChallenges(filter: ChallengeFilter, userId: string): PracticeChallengeItem[] {
    const { category, track } = filter;
    let query = 'SELECT id, slug, title, category, track, badge, difficulty, target_stack, time_limit_minutes, short_description, task_code, updated_at FROM coding_challenges';
    const params: any[] = [];
    const whereClauses: string[] = [];

    if (category && category !== 'all') {
      whereClauses.push('category = ?');
      params.push(category);
    }
    if (track && track !== 'all') {
      whereClauses.push('track = ?');
      params.push(track);
    }

    if (whereClauses.length > 0) {
      query += ' WHERE ' + whereClauses.join(' AND ');
    }
    query += ' ORDER BY task_code ASC, created_at ASC';

    const rows = db.prepare(query).all(...params) as any[];

    // Fetch submission status for the authenticated user
    const subStmt = db.prepare('SELECT challenge_id, status, score, files_json, time_spent_seconds, updated_at FROM coding_submissions WHERE user_id = ?');
    const submissions = subStmt.all(userId) as any[];
    const subMap = new Map(submissions.map((s) => [s.challenge_id, s]));

    const standardChallenges: PracticeChallengeItem[] = rows.map((r) => {
      const sub = subMap.get(r.id);
      const isCompleted = sub?.status === 'PASSED' || (sub?.score !== undefined && sub.score >= 70);
      let status: 'COMPLETED' | 'IN_PROGRESS' | 'FAILED' | 'NOT_STARTED' = 'NOT_STARTED';

      if (isCompleted) {
        status = 'COMPLETED';
      } else if (sub?.status === 'FAILED' || (sub?.score !== undefined && sub.score < 70)) {
        status = 'FAILED';
      } else if (sub && (sub.files_json || (sub.time_spent_seconds && sub.time_spent_seconds > 0))) {
        status = 'IN_PROGRESS';
      }

      const rawDiff = r.difficulty || 'Middle';
      const difficulty = rawDiff.charAt(0).toUpperCase() + rawDiff.slice(1).toLowerCase();

      return {
        ...r,
        difficulty,
        taskCode: r.task_code || r.id,
        track: r.track || 'lld_bigtech',
        timeLimitMinutes: r.time_limit_minutes,
        targetStack: r.target_stack,
        shortDescription: r.short_description,
        isCompleted,
        status,
        lastScore: sub?.score,
        lastStatus: status,
        timeSpentSeconds: sub?.time_spent_seconds || 0,
        completedAt: isCompleted ? sub?.updated_at : undefined
      };
    });

    const txChallenges = (!category || category === 'all' || category === 'spring_transactions')
      ? fetchSpringTransactionChallenges(userId)
      : [];

    if (category === 'spring_transactions') {
      return txChallenges as PracticeChallengeItem[];
    }

    return [...standardChallenges, ...(txChallenges as PracticeChallengeItem[])];
  }

  /**
   * Retrieves full challenge manifest and active user draft.
   */
  public static getChallengeManifest(challengeIdOrSlug: string, userId: string): ChallengeWorkspaceDetails | null {
    const row = db.prepare('SELECT manifest_json, updated_at FROM coding_challenges WHERE id = ? OR slug = ?').get(challengeIdOrSlug, challengeIdOrSlug) as any;

    if (!row) {
      const txData = fetchSpringTransactionManifest(challengeIdOrSlug, userId);
      return txData ? (txData as any) : null;
    }

    const manifest: CodingChallenge = JSON.parse(row.manifest_json);
    (manifest as any).updated_at = row.updated_at;

    const draftRow = db.prepare('SELECT files_json, active_phase, status, score, evaluation_json, time_spent_seconds, updated_at FROM coding_submissions WHERE challenge_id = ? AND user_id = ?')
      .get(manifest.id, userId) as any;

    let draftFiles = null;
    let activePhase = 1;
    let lastEvaluation = null;
    let timeSpentSeconds = 0;
    let draftUpdatedAt: string | undefined;

    if (draftRow) {
      draftUpdatedAt = normalizeUtcTimestampToIso(draftRow.updated_at);
      try {
        draftFiles = JSON.parse(draftRow.files_json);
        activePhase = draftRow.active_phase || 1;
        timeSpentSeconds = draftRow.time_spent_seconds || 0;
        if (draftRow.evaluation_json) {
          lastEvaluation = JSON.parse(draftRow.evaluation_json);
        }
      } catch {}
    }

    return {
      challenge: manifest,
      savedDraft: draftFiles,
      draftUpdatedAt,
      activePhase,
      lastEvaluation,
      timeSpentSeconds,
      updatedAt: normalizeUtcTimestampToIso(row.updated_at) || row.updated_at
    };
  }

  /**
   * Saves workspace draft files for a challenge, enforcing length and size invariants.
   */
  public static saveDraft(userId: string, payload: SaveDraftPayload): { success: boolean; savedAt: string } {
    const { challengeId, files, activePhase = 1, timeSpentSeconds = 0 } = payload;

    if (!challengeId) {
      throw new Error('challengeId and files array are required');
    }
    validateWorkspaceFiles(files, { allowEmpty: true });

    const canonicalChallengeId = ChallengeSubmissionRepository.resolveCanonicalChallengeId(challengeId);
    const submissionId = `sub_${canonicalChallengeId}_${userId}`;
    const nowIso = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO coding_submissions (
        id, challenge_id, user_id, files_json, active_phase, time_spent_seconds, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?
      )
      ON CONFLICT(id) DO UPDATE SET
        files_json = excluded.files_json,
        active_phase = excluded.active_phase,
        time_spent_seconds = excluded.time_spent_seconds,
        updated_at = excluded.updated_at
    `);

    stmt.run(submissionId, canonicalChallengeId, userId, JSON.stringify(files), activePhase, timeSpentSeconds, nowIso);
    return { success: true, savedAt: nowIso };
  }

  /**
   * Saves transaction lab scenario draft inside spring_transaction_submissions (FK-safe).
   */
  public static saveTransactionLabDraft(userId: string, scenarioId: string, userConfigs: any, threads: number = 1): { success: boolean; savedAt: string } {
    if (!scenarioId || !userConfigs) {
      throw new Error('scenarioId and userConfigs are required');
    }
    const submissionId = `tx_${userId}_${scenarioId}`;
    const nowIso = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO spring_transaction_submissions (
        id, user_id, scenario_id, passed, score, user_configs_json, draft_configs_json, draft_threads, draft_updated_at, updated_at
      ) VALUES (
        ?, ?, ?, 0, 0, ?, ?, ?, ?, ?
      )
      ON CONFLICT(user_id, scenario_id) DO UPDATE SET
        draft_configs_json = excluded.draft_configs_json,
        draft_threads = excluded.draft_threads,
        draft_updated_at = excluded.draft_updated_at,
        updated_at = excluded.updated_at
    `);
    const jsonCfg = JSON.stringify(userConfigs);
    stmt.run(submissionId, userId, scenarioId, jsonCfg, jsonCfg, Math.max(1, Number(threads) || 1), nowIso, nowIso);
    return { success: true, savedAt: nowIso };
  }

  /**
   * Retrieves transaction lab draft without conflating passed submissions.
   */
  public static getTransactionLabDraft(userId: string, scenarioId: string) {
    const row = db.prepare(
      'SELECT draft_configs_json, draft_threads, draft_updated_at, updated_at FROM spring_transaction_submissions WHERE user_id = ? AND scenario_id = ? LIMIT 1'
    ).get(userId, scenarioId) as any;
    if (!row?.draft_configs_json) {
      return null;
    }
    const data = JSON.parse(row.draft_configs_json);
    return {
      scenarioId,
      userConfigs: data || {},
      threads: row.draft_threads || 1,
      updatedAt: normalizeUtcTimestampToIso(row.draft_updated_at || row.updated_at)
    };
  }

  /**
   * Clears transaction lab draft while preserving passed/score progression.
   */
  public static clearTransactionLabDraft(userId: string, scenarioId: string): { success: boolean } {
    const nowIso = new Date().toISOString();
    db.prepare(
      'UPDATE spring_transaction_submissions SET draft_configs_json = NULL, draft_threads = NULL, draft_updated_at = NULL, updated_at = ? WHERE user_id = ? AND scenario_id = ?'
    ).run(nowIso, userId, scenarioId);
    return { success: true };
  }

  /**
   * Resets a user's workspace draft.
   */
  public static resetWorkspace(userId: string, challengeId: string): void {
    const canonicalChallengeId = ChallengeSubmissionRepository.resolveCanonicalChallengeId(challengeId);
    const submissionId = `sub_${canonicalChallengeId}_${userId}`;
    db.prepare('DELETE FROM coding_submissions WHERE id = ? OR (challenge_id = ? AND user_id = ?)').run(submissionId, canonicalChallengeId, userId);
  }

  /**
   * Scaffolds and packages a challenge as a downloadable Maven zip archive.
   */
  public static exportMavenPackage(challengeIdOrSlug: string, userId: string): { filename: string; buffer: Buffer } {
    const row = db.prepare('SELECT manifest_json FROM coding_challenges WHERE id = ? OR slug = ?').get(challengeIdOrSlug, challengeIdOrSlug) as any;
    if (!row) {
      throw new Error('Challenge not found');
    }

    const challenge: CodingChallenge = JSON.parse(row.manifest_json);
    const defaultFiles = challenge.workspaceFiles || [];

    const sub = db.prepare('SELECT files_json FROM coding_submissions WHERE user_id = ? AND challenge_id = ?').get(userId, challenge.id) as any;
    let files = defaultFiles;
    if (sub && sub.files_json) {
      try {
        files = JSON.parse(sub.files_json);
      } catch {}
    }

    const zipBuffer = buildChallengeZipPackage(challenge, files);
    const filename = `challenge-${challenge.slug || challenge.id}.zip`;
    return { filename, buffer: zipBuffer };
  }
}
