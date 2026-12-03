import crypto from 'crypto';
import type Database from 'better-sqlite3';
import {
  normalizeUtcTimestampToIso,
  parseUtcEpochMs,
  type SqlProgressResponse,
  type SqlSubmissionRecord,
  type SqlSubmissionStatus
} from '@interview-prep/shared';
import { db } from '../db';

/**
 * SqlSubmissionRepository.ts
 * Persistent multi-tenant SQL challenge verification & draft ledger (Spec 63 T2 / Spec 64 T2).
 * Decouples mutable `draft_sql` from verified `passed_sql` and monotonic `PASSED` CRI status.
 */
export class SqlSubmissionRepository {
  private readonly database: Database.Database;

  constructor(database: Database.Database = db) {
    this.database = database;
  }

  public getProgress(userId: string): SqlProgressResponse {
    const rows = this.database
      .prepare(
        `SELECT challenge_id, status, score, execution_time_ms, sql_query, passed_sql, draft_sql, draft_updated_at, updated_at
         FROM sql_submissions
         WHERE user_id = ?
         ORDER BY datetime(COALESCE(updated_at, draft_updated_at, '')) DESC, rowid DESC`
      )
      .all(userId) as Array<{
      challenge_id: string;
      status: string;
      score: number;
      execution_time_ms: number | null;
      sql_query: string;
      passed_sql: string | null;
      draft_sql: string | null;
      draft_updated_at: string | null;
      updated_at: string;
    }>;

    const latestByChallenge = new Map<string, SqlSubmissionRecord>();
    const solvedSet = new Set<string>();

    for (const r of rows) {
      let normalizedStatus: SqlSubmissionStatus = 'FAILED';
      if (r.status === 'PASSED' || r.score >= 80) {
        normalizedStatus = 'PASSED';
        solvedSet.add(r.challenge_id);
      } else if (r.status === 'DRAFT') {
        normalizedStatus = 'DRAFT';
      }

      if (r.status === 'DRAFT' && (r.draft_sql === null || r.draft_sql === undefined)) {
        continue;
      }

      if (!latestByChallenge.has(r.challenge_id)) {
        const passedSql =
          r.passed_sql && r.passed_sql.trim().length > 0
            ? r.passed_sql
            : normalizedStatus === 'PASSED' && r.sql_query?.trim()
              ? r.sql_query
              : undefined;

        const record: SqlSubmissionRecord = {
          challengeId: r.challenge_id,
          status: normalizedStatus,
          score: r.score,
          executionTimeMs: r.execution_time_ms ?? undefined,
          updatedAt: normalizeUtcTimestampToIso(r.updated_at) || new Date().toISOString()
        };
        if (passedSql !== undefined) record.passedSql = passedSql;
        if (r.draft_sql !== null && r.draft_sql !== undefined) record.draftSql = r.draft_sql;
        const draftIso = normalizeUtcTimestampToIso(r.draft_updated_at);
        if (draftIso) record.draftUpdatedAt = draftIso;

        latestByChallenge.set(r.challenge_id, record);
      }
    }

    return {
      solvedIds: Array.from(solvedSet),
      submissions: Array.from(latestByChallenge.values())
    };
  }

  public saveDraft(input: {
    userId: string;
    challengeId: string;
    sqlQuery: string;
    clientUpdatedAt?: string;
  }): { challengeId: string; draftSql: string; savedAt: string; staleIgnored?: boolean } {
    const nowIso = new Date().toISOString();
    const clientEpoch = parseUtcEpochMs(input.clientUpdatedAt);
    const existing = this.database
      .prepare('SELECT draft_sql, draft_updated_at, updated_at FROM sql_submissions WHERE user_id = ? AND challenge_id = ? LIMIT 1')
      .get(input.userId, input.challengeId) as { draft_sql: string | null; draft_updated_at: string | null; updated_at: string | null } | undefined;

    if (clientEpoch > 0 && existing) {
      const serverEpoch = Math.max(parseUtcEpochMs(existing.draft_updated_at), parseUtcEpochMs(existing.updated_at));
      if (serverEpoch > clientEpoch) {
        return {
          challengeId: input.challengeId,
          draftSql: existing.draft_sql ?? '',
          savedAt: normalizeUtcTimestampToIso(existing.draft_updated_at || existing.updated_at) || nowIso,
          staleIgnored: true
        };
      }
    }

    const id = `sqlsub_${crypto.randomBytes(8).toString('hex')}`;

    this.database
      .prepare(
        `INSERT INTO sql_submissions (
           id, challenge_id, user_id, sql_query, draft_sql, draft_updated_at, status, score, updated_at
         ) VALUES (?, ?, ?, '', ?, ?, 'DRAFT', 0, ?)
         ON CONFLICT(user_id, challenge_id) DO UPDATE SET
           draft_sql = excluded.draft_sql,
           draft_updated_at = excluded.draft_updated_at,
           updated_at = excluded.updated_at`
      )
      .run(id, input.challengeId, input.userId, input.sqlQuery, nowIso, nowIso);

    return {
      challengeId: input.challengeId,
      draftSql: input.sqlQuery,
      savedAt: nowIso
    };
  }

  public clearDraft(input: { userId: string; challengeId: string }): { challengeId: string; cleared: true } {
    const nowIso = new Date().toISOString();
    this.database
      .prepare(
        `UPDATE sql_submissions
         SET draft_sql = NULL, draft_updated_at = NULL, updated_at = ?
         WHERE user_id = ? AND challenge_id = ?`
      )
      .run(nowIso, input.userId, input.challengeId);

    return { challengeId: input.challengeId, cleared: true };
  }

  private getSolvedChallengeIds(userId: string): string[] {
    const rows = this.database
      .prepare("SELECT DISTINCT challenge_id FROM sql_submissions WHERE user_id = ? AND (status = 'PASSED' OR score >= 80)")
      .all(userId) as Array<{ challenge_id: string }>;
    return rows.map((r) => r.challenge_id);
  }

  public recordSubmission(input: {
    userId: string;
    challengeId: string;
    sqlQuery: string;
    passed: boolean;
    executionTimeMs?: number;
    clientUpdatedAt?: string;
  }): {
    challengeId: string;
    status: 'PASSED' | 'FAILED';
    score: number;
    solvedIds: string[];
    passedSql?: string;
    draftSql: string | null;
    savedAt: string;
  } {
    const existing = this.database
      .prepare('SELECT id, status, score, passed_sql, draft_sql, submitted_at, sql_query FROM sql_submissions WHERE user_id = ? AND challenge_id = ? LIMIT 1')
      .get(input.userId, input.challengeId) as
      | { id: string; status: string; score: number; passed_sql: string | null; draft_sql: string | null; submitted_at: string | null; sql_query: string }
      | undefined;

    const alreadyPassed = existing?.status === 'PASSED' || (existing?.score ?? 0) >= 80;
    const clientEpoch = parseUtcEpochMs(input.clientUpdatedAt);
    const serverSubmitEpoch = parseUtcEpochMs(existing?.submitted_at);
    if (clientEpoch > 0 && serverSubmitEpoch > clientEpoch && existing) {
      return {
        challengeId: input.challengeId,
        status: alreadyPassed ? 'PASSED' : 'FAILED',
        score: existing.score,
        solvedIds: this.getSolvedChallengeIds(input.userId),
        ...(existing.passed_sql ? { passedSql: existing.passed_sql } : {}),
        draftSql: existing.draft_sql,
        savedAt: normalizeUtcTimestampToIso(existing.submitted_at) || new Date().toISOString()
      };
    }

    const nextStatus: 'PASSED' | 'FAILED' = input.passed || alreadyPassed ? 'PASSED' : 'FAILED';
    const nextScore = nextStatus === 'PASSED' ? Math.max(100, existing?.score ?? 0) : Math.max(0, existing?.score ?? 0);
    const execMs = Math.max(0, Math.round(input.executionTimeMs ?? 0));
    const nowIso = new Date().toISOString();

    const nextPassedSql = input.passed
      ? input.sqlQuery
      : existing?.passed_sql || (alreadyPassed && existing?.sql_query?.trim() ? existing.sql_query : null);
    const nextDraftSql = input.passed ? null : input.sqlQuery;
    const nextDraftUpdatedAt = input.passed ? null : nowIso;

    const id = existing?.id || `sqlsub_${crypto.randomBytes(8).toString('hex')}`;

    this.database
      .prepare(
        `INSERT INTO sql_submissions (
           id, challenge_id, user_id, sql_query, draft_sql, draft_updated_at, passed_sql, submitted_at, status, score, execution_time_ms, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, challenge_id) DO UPDATE SET
           sql_query = excluded.sql_query,
           draft_sql = excluded.draft_sql,
           draft_updated_at = excluded.draft_updated_at,
           passed_sql = COALESCE(excluded.passed_sql, sql_submissions.passed_sql),
           submitted_at = excluded.submitted_at,
           status = CASE
             WHEN sql_submissions.status = 'PASSED' OR sql_submissions.score >= 80 OR excluded.status = 'PASSED'
             THEN 'PASSED'
             ELSE 'FAILED'
           END,
           score = CASE
             WHEN sql_submissions.status = 'PASSED' OR sql_submissions.score >= 80 OR excluded.status = 'PASSED'
             THEN MAX(100, sql_submissions.score, excluded.score)
             ELSE MAX(sql_submissions.score, excluded.score)
           END,
           execution_time_ms = excluded.execution_time_ms,
           updated_at = excluded.updated_at`
      )
      .run(
        id,
        input.challengeId,
        input.userId,
        input.sqlQuery,
        nextDraftSql,
        nextDraftUpdatedAt,
        nextPassedSql,
        nowIso,
        nextStatus,
        nextScore,
        execMs,
        nowIso
      );

    return {
      challengeId: input.challengeId,
      status: nextStatus,
      score: nextScore,
      solvedIds: this.getSolvedChallengeIds(input.userId),
      ...(nextPassedSql ? { passedSql: nextPassedSql } : {}),
      draftSql: nextDraftSql,
      savedAt: nowIso
    };
  }
}
