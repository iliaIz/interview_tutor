/**
 * PracticeChallengeCatalog.ts
 * Deep domain repository for Coding Challenges, Submissions, Drafts, and Maven Scaffolding.
 * Encapsulates SQLite db.prepare queries and status resolution.
 * Cognitive Bounding SLA: <= 320 lines (Rule 8 compliant).
 */

import { db } from '../db';
import { normalizeUtcTimestampToIso, parseUtcEpochMs, type CodingChallenge } from '@interview-prep/shared';
import {
  ChallengeSubmissionRepository,
  UnknownChallengeError,
  validateWorkspaceFiles,
  WorkspaceValidationError
} from '../sandbox/ChallengeSubmissionRepository';
import { buildChallengeZipPackage } from '../mavenScaffoldGenerator';
import {
  clearSpringTransactionDraft,
  fetchSpringTransactionChallenges,
  fetchSpringTransactionManifest,
  getSpringTransactionDraft,
  saveSpringTransactionDraft
} from '../practiceTxCatalogService';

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
  catalogTier?: string;
  archetype?: string;
  capabilityTier?: string;
  mutantsCount?: number;
  requiredMutationScore?: number;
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
  clientUpdatedAt?: string;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class PracticeChallengeCatalog {
  /**
   * Lists coding challenges matching category and track filters with user submission statuses.
   */
  public static listChallenges(filter: ChallengeFilter, userId: string): PracticeChallengeItem[] {
    const { category, track } = filter;
    let query = `
      SELECT id, slug, title, category, track, badge, difficulty, target_stack, time_limit_minutes, short_description, task_code, updated_at,
        CASE WHEN json_valid(manifest_json) THEN COALESCE(json_array_length(manifest_json, '$.mutants'), 0) ELSE 0 END AS mutants_count,
        CASE WHEN json_valid(manifest_json) THEN json_extract(manifest_json, '$.requiredMutationScore') ELSE NULL END AS required_mutation_score,
        CASE WHEN json_valid(manifest_json) THEN json_extract(manifest_json, '$.catalogTier') ELSE NULL END AS catalog_tier,
        CASE WHEN json_valid(manifest_json) THEN json_extract(manifest_json, '$.archetype') ELSE NULL END AS archetype,
        CASE WHEN json_valid(manifest_json) THEN json_extract(manifest_json, '$.capabilityTier') ELSE NULL END AS capability_tier
      FROM coding_challenges`;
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

    // Fetch lightweight submission status (omit files_json blob, keep deterministic ordering)
    const subStmt = db.prepare(`
      SELECT challenge_id, status, score, length(COALESCE(files_json, '')) > 2 AS has_files, time_spent_seconds, updated_at
      FROM coding_submissions
      WHERE user_id = ?
      ORDER BY datetime(COALESCE(updated_at, '')) ASC, rowid ASC
    `);
    const submissions = subStmt.all(userId) as any[];
    const subMap = new Map(submissions.map((s) => [s.challenge_id, s]));

    const standardChallenges: PracticeChallengeItem[] = rows.map((r) => {
      const sub = subMap.get(r.id);
      const hasScore = typeof sub?.score === 'number' && Number.isFinite(sub.score);
      const isCompleted = sub?.status === 'PASSED' || (hasScore && sub.score >= 70);
      let status: 'COMPLETED' | 'IN_PROGRESS' | 'FAILED' | 'NOT_STARTED' = 'NOT_STARTED';

      if (isCompleted) {
        status = 'COMPLETED';
      } else if (sub?.status === 'FAILED' || (sub?.status !== 'DRAFT' && hasScore && sub.score < 70)) {
        status = 'FAILED';
      } else if (sub && (sub.has_files || (sub.time_spent_seconds && sub.time_spent_seconds > 0))) {
        status = 'IN_PROGRESS';
      }

      const rawDiff = r.difficulty || 'Middle';
      const difficulty = rawDiff.charAt(0).toUpperCase() + rawDiff.slice(1).toLowerCase();

      const {
        mutants_count, required_mutation_score, catalog_tier, archetype, capability_tier, ...restRow
      } = r;

      return {
        ...restRow,
        difficulty,
        taskCode: r.task_code || r.id,
        track: r.track || 'lld_bigtech',
        timeLimitMinutes: r.time_limit_minutes,
        targetStack: r.target_stack,
        shortDescription: r.short_description,
        ...(typeof catalog_tier === 'string' && catalog_tier.length > 0 ? { catalogTier: catalog_tier } : {}),
        ...(typeof archetype === 'string' && archetype.length > 0 ? { archetype } : {}),
        ...(typeof capability_tier === 'string' && capability_tier.length > 0 ? { capabilityTier: capability_tier } : {}),
        ...(typeof mutants_count === 'number' && mutants_count > 0 ? { mutantsCount: mutants_count } : {}),
        ...(typeof required_mutation_score === 'number' ? { requiredMutationScore: required_mutation_score } : {}),
        isCompleted,
        status,
        lastScore: hasScore ? sub.score : undefined,
        lastStatus: status,
        timeSpentSeconds: sub?.time_spent_seconds || 0,
        completedAt: isCompleted ? normalizeUtcTimestampToIso(sub?.updated_at) : undefined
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
      if (!txData) return null;
      if (txData.challenge && typeof txData.challenge === 'object') {
        const { referenceSolutionFiles: _redactedTxRef, ...publicTxChallenge } = txData.challenge;
        return { ...txData, challenge: publicTxChallenge } as any;
      }
      return txData as any;
    }

    const manifest = safeJsonParse<CodingChallenge | null>(row.manifest_json, null);
    if (!manifest) return null;
    const { referenceSolutionFiles: _redactedRef, ...publicManifest } = manifest;
    (publicManifest as any).updated_at = row.updated_at;

    const draftRow = db.prepare(`
      SELECT files_json, active_phase, status, score, evaluation_json, time_spent_seconds, updated_at
      FROM coding_submissions
      WHERE challenge_id = ? AND user_id = ?
      ORDER BY datetime(COALESCE(updated_at, '')) DESC, rowid DESC
      LIMIT 1
    `).get(manifest.id, userId) as any;

    let draftFiles: any[] | null = null;
    let activePhase = 1;
    let lastEvaluation = null;
    let timeSpentSeconds = 0;
    let draftUpdatedAt: string | undefined;

    if (draftRow) {
      const parsedFiles = safeJsonParse<any[] | null>(draftRow.files_json, null);
      draftFiles = Array.isArray(parsedFiles) && parsedFiles.length > 0 ? parsedFiles : null;
      draftUpdatedAt = draftFiles ? normalizeUtcTimestampToIso(draftRow.updated_at) : undefined;
      activePhase = draftRow.active_phase || 1;
      timeSpentSeconds = draftRow.time_spent_seconds || 0;
      lastEvaluation = safeJsonParse<any>(draftRow.evaluation_json, null);
    }

    return {
      challenge: publicManifest,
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
  public static saveDraft(userId: string, payload: SaveDraftPayload): { success: boolean; savedAt: string; staleIgnored?: boolean } {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new WorkspaceValidationError('INVALID_FILES', 'Request body must be a JSON object');
    }
    const { challengeId, files, activePhase = 1, timeSpentSeconds = 0, clientUpdatedAt } = payload;

    if (typeof challengeId !== 'string' || !challengeId.trim()) {
      throw new WorkspaceValidationError('INVALID_FILES', 'challengeId and files array are required');
    }
    const normalizedFiles = validateWorkspaceFiles(files, { allowEmpty: true });
    const phaseInt = activePhase === 2 ? 2 : 1;
    const spentSec = typeof timeSpentSeconds === 'number' && Number.isFinite(timeSpentSeconds) && timeSpentSeconds >= 0
      ? Math.round(timeSpentSeconds)
      : 0;

    const canonicalRow = db
      .prepare('SELECT id FROM coding_challenges WHERE id = ? OR slug = ? LIMIT 1')
      .get(challengeId.trim(), challengeId.trim()) as { id: string } | undefined;
    if (!canonicalRow) {
      throw new UnknownChallengeError(`Coding challenge '${challengeId}' not found`);
    }

    const canonicalChallengeId = canonicalRow.id;
    const submissionId = `sub_${canonicalChallengeId}_${userId}`;
    const existing = db
      .prepare("SELECT updated_at FROM coding_submissions WHERE challenge_id = ? AND user_id = ? ORDER BY datetime(COALESCE(updated_at, '')) DESC LIMIT 1")
      .get(canonicalChallengeId, userId) as { updated_at: string | null } | undefined;

    const clientEpoch = parseUtcEpochMs(clientUpdatedAt);
    const serverEpoch = parseUtcEpochMs(existing?.updated_at);
    const nowIso = new Date().toISOString();
    if (clientEpoch > 0 && serverEpoch > clientEpoch) {
      return { success: true, savedAt: normalizeUtcTimestampToIso(serverEpoch) || nowIso, staleIgnored: true };
    }

    db.prepare(`
      INSERT INTO coding_submissions (
        id, challenge_id, user_id, files_json, active_phase, status, time_spent_seconds, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, 'DRAFT', ?, ?
      )
      ON CONFLICT(id) DO UPDATE SET
        files_json = excluded.files_json,
        active_phase = excluded.active_phase,
        time_spent_seconds = MAX(COALESCE(coding_submissions.time_spent_seconds, 0), excluded.time_spent_seconds),
        updated_at = excluded.updated_at
    `).run(submissionId, canonicalChallengeId, userId, JSON.stringify(normalizedFiles), phaseInt, spentSec, nowIso);
    return { success: true, savedAt: nowIso };
  }

  public static saveTransactionLabDraft(
    userId: string,
    scenarioId: unknown,
    userConfigs: unknown,
    threads: unknown = 1,
    clientUpdatedAt?: string
  ) {
    return saveSpringTransactionDraft(userId, scenarioId, userConfigs, threads, clientUpdatedAt);
  }

  public static getTransactionLabDraft(userId: string, scenarioId: string) {
    return getSpringTransactionDraft(userId, scenarioId);
  }

  public static clearTransactionLabDraft(userId: string, scenarioId: string): { success: boolean } {
    return clearSpringTransactionDraft(userId, scenarioId);
  }

  /**
   * Clears ONLY unfinished workspace draft edits while preserving PASSED/FAILED submission status, score, and CRI.
   */
  public static clearPracticeDraft(userId: string, challengeId: string): { success: boolean } {
    const canonicalChallengeId = ChallengeSubmissionRepository.resolveCanonicalChallengeId(challengeId);
    const nowIso = new Date().toISOString();
    db.prepare(
      "UPDATE coding_submissions SET files_json = '[]', active_phase = 1, updated_at = ? WHERE challenge_id = ? AND user_id = ?"
    ).run(nowIso, canonicalChallengeId, userId);
    return { success: true };
  }

  /**
   * Resets a user's workspace files (preserves PASSED grade if already solved, removes unpassed draft).
   */
  public static resetWorkspace(userId: string, challengeId: string): void {
    const canonicalChallengeId = ChallengeSubmissionRepository.resolveCanonicalChallengeId(challengeId);
    const nowIso = new Date().toISOString();
    db.prepare(
      "DELETE FROM coding_submissions WHERE (id = ? OR (challenge_id = ? AND user_id = ?)) AND status != 'PASSED' AND (score IS NULL OR score < 70)"
    ).run(`sub_${canonicalChallengeId}_${userId}`, canonicalChallengeId, userId);
    db.prepare(
      "UPDATE coding_submissions SET files_json = '[]', active_phase = 1, updated_at = ? WHERE challenge_id = ? AND user_id = ?"
    ).run(nowIso, canonicalChallengeId, userId);
  }

  /**
   * Scaffolds and packages a challenge as a downloadable Maven zip archive.
   */
  public static exportMavenPackage(challengeIdOrSlug: string, userId: string): { filename: string; buffer: Buffer } {
    const row = db.prepare('SELECT manifest_json FROM coding_challenges WHERE id = ? OR slug = ?').get(challengeIdOrSlug, challengeIdOrSlug) as any;
    if (!row) {
      throw new Error('Challenge not found');
    }

    const challenge = safeJsonParse<CodingChallenge | null>(row.manifest_json, null);
    if (!challenge) {
      throw new Error('Invalid challenge manifest');
    }
    const defaultFiles = challenge.workspaceFiles || [];

    const sub = db.prepare('SELECT files_json FROM coding_submissions WHERE user_id = ? AND challenge_id = ?').get(userId, challenge.id) as any;
    let files = defaultFiles;
    const parsedSub = safeJsonParse<any[] | null>(sub?.files_json, null);
    if (Array.isArray(parsedSub) && parsedSub.length > 0) {
      try {
        files = validateWorkspaceFiles(parsedSub, { allowEmpty: true });
      } catch {}
    }

    const zipBuffer = buildChallengeZipPackage(challenge, files);
    const safeSlug = String(challenge.slug || challenge.id).replace(/[^a-zA-Z0-9._-]/g, '_');
    const filename = `challenge-${safeSlug}.zip`;
    return { filename, buffer: zipBuffer };
  }
}
