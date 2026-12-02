import crypto from 'crypto';
import type Database from 'better-sqlite3';
import type { SqlProgressResponse, SqlSubmissionRecord } from '@interview-prep/shared';
import { db } from '../db';

/**
 * SqlSubmissionRepository.ts
 * Persistent multi-tenant SQL challenge verification ledger (Spec 63 T2).
 * Uses standalone `sql_submissions` table to avoid `coding_challenges` FK constraints.
 */
export class SqlSubmissionRepository {
  private readonly database: Database.Database;

  constructor(database: Database.Database = db) {
    this.database = database;
  }

  public getProgress(userId: string): SqlProgressResponse {
    const rows = this.database
      .prepare(
        `SELECT challenge_id, status, score, execution_time_ms, updated_at
         FROM sql_submissions
         WHERE user_id = ?
         ORDER BY updated_at DESC`
      )
      .all(userId) as Array<{
      challenge_id: string;
      status: string;
      score: number;
      execution_time_ms: number | null;
      updated_at: string;
    }>;

    const latestByChallenge = new Map<string, SqlSubmissionRecord>();
    const solvedSet = new Set<string>();

    for (const r of rows) {
      const normalizedStatus: 'PASSED' | 'FAILED' = r.status === 'PASSED' || r.score >= 80 ? 'PASSED' : 'FAILED';
      if (normalizedStatus === 'PASSED') solvedSet.add(r.challenge_id);
      if (!latestByChallenge.has(r.challenge_id)) {
        latestByChallenge.set(r.challenge_id, {
          challengeId: r.challenge_id,
          status: normalizedStatus,
          score: r.score,
          executionTimeMs: r.execution_time_ms ?? undefined,
          updatedAt: r.updated_at
        });
      }
    }

    return {
      solvedIds: Array.from(solvedSet),
      submissions: Array.from(latestByChallenge.values())
    };
  }

  public recordSubmission(input: {
    userId: string;
    challengeId: string;
    sqlQuery: string;
    passed: boolean;
    executionTimeMs?: number;
  }): { challengeId: string; status: 'PASSED' | 'FAILED'; score: number; solvedIds: string[] } {
    const existing = this.database
      .prepare('SELECT id, status, score FROM sql_submissions WHERE user_id = ? AND challenge_id = ? LIMIT 1')
      .get(input.userId, input.challengeId) as { id: string; status: string; score: number } | undefined;

    const nextStatus: 'PASSED' | 'FAILED' = input.passed || existing?.status === 'PASSED' ? 'PASSED' : 'FAILED';
    const nextScore = nextStatus === 'PASSED' ? 100 : Math.max(0, existing?.score ?? 0);
    const execMs = Math.max(0, Math.round(input.executionTimeMs ?? 0));

    if (existing) {
      this.database
        .prepare(
          `UPDATE sql_submissions
           SET sql_query = ?, status = ?, score = ?, execution_time_ms = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        )
        .run(input.sqlQuery, nextStatus, nextScore, execMs, existing.id);
    } else {
      const id = `sqlsub_${crypto.randomBytes(8).toString('hex')}`;
      this.database
        .prepare(
          `INSERT INTO sql_submissions (id, challenge_id, user_id, sql_query, status, score, execution_time_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(id, input.challengeId, input.userId, input.sqlQuery, nextStatus, nextScore, execMs);
    }

    return {
      challengeId: input.challengeId,
      status: nextStatus,
      score: nextScore,
      solvedIds: this.getProgress(input.userId).solvedIds
    };
  }
}
