/**
 * sqlDraftPersistence.ts
 * Tenant-scoped local + cloud SQL draft persistence, LWW resolution, and API adapters (Spec 64 T2).
 * Cognitive bounding limit: <= 160 lines (Rule 8 compliant).
 */

import type { SqlChallenge, SqlSubmissionRecord } from '@interview-prep/shared';
import { normalizeUtcTimestampToIso, parseUtcEpochMs } from '@interview-prep/shared/tutor';
import {
  fnv1aHash,
  getTenantDraft,
  listTenantDraftEntityIds,
  markTenantDraftSynced,
  removeTenantDraft,
  saveTenantDraft
} from '../../services/tenantDraftStorage';
import { resolveDraftWinner } from '../../services/draftArbitration';

export const SQL_DRAFT_NAMESPACE = 'sql';

export interface ResolvedSqlInitialState {
  editorSql: string;
  starterSql: string;
  passedSql: string | null;
  hasDraft: boolean;
  needsCloudSync: boolean;
  resolvedUpdatedAt: number;
}

export function getSqlStarter(challenge: Pick<SqlChallenge, 'initialEditorSql'>): string {
  return challenge.initialEditorSql || 'SELECT ';
}

export function getSqlStarterFingerprint(challenge: Pick<SqlChallenge, 'initialEditorSql'>): string {
  return fnv1aHash(getSqlStarter(challenge));
}

export function resolveTargetSqlChallenge(opts: {
  allChallenges: SqlChallenge[];
  visibleChallenges: SqlChallenge[];
  initialChallengeId?: string | null;
  consumedInitialId?: string | null;
  activeChallengeId?: string;
}): { target?: SqlChallenge; consumedInitialId?: string } {
  const { allChallenges, visibleChallenges, initialChallengeId, consumedInitialId, activeChallengeId } = opts;
  if (allChallenges.length === 0) return {};
  if (initialChallengeId && initialChallengeId !== consumedInitialId) {
    const matched = allChallenges.find((c) => c.id === initialChallengeId);
    if (matched) return { target: matched, consumedInitialId: initialChallengeId };
  }
  const stillVisible = visibleChallenges.find((c) => c.id === activeChallengeId);
  return { target: stillVisible || visibleChallenges[0] };
}

export function resolveSqlInitialState(opts: {
  challenge: Pick<SqlChallenge, 'id' | 'initialEditorSql'>;
  serverSubmission?: SqlSubmissionRecord;
  serverKnown?: boolean;
  userId?: string | null;
}): ResolvedSqlInitialState {
  const starterSql = getSqlStarter(opts.challenge);
  const passedSql = opts.serverSubmission?.passedSql ?? null;
  const baselineSql = passedSql ?? starterSql;
  const local = getTenantDraft<string>(SQL_DRAFT_NAMESPACE, opts.challenge.id, opts.userId);

  const serverDraft =
    opts.serverSubmission?.draftSql !== undefined
      ? {
          payload: opts.serverSubmission.draftSql,
          updatedAt: opts.serverSubmission.draftUpdatedAt || opts.serverSubmission.updatedAt
        }
      : null;

  const winner = resolveDraftWinner<string>({
    local: local
      ? {
          payload: local.payload,
          updatedAt: local.updatedAt,
          syncedServerEpoch: local.syncedServerEpoch,
          dirty: local.dirty,
          starterFingerprint: local.starterFingerprint
        }
      : null,
    server: serverDraft,
    serverKnown: opts.serverKnown,
    starter: baselineSql,
    currentStarterFingerprint: getSqlStarterFingerprint(opts.challenge),
    isValidPayload: (sql) => typeof sql === 'string'
  });

  return {
    editorSql: winner.payload,
    starterSql,
    passedSql,
    hasDraft: winner.source !== 'starter',
    needsCloudSync: winner.needsCloudSync,
    resolvedUpdatedAt: winner.resolvedUpdatedAt
  };
}

export function saveSqlLocalDraft(
  challenge: Pick<SqlChallenge, 'id' | 'initialEditorSql'>,
  sqlQuery: string,
  userId?: string | null,
  meta?: { updatedAt?: number; dirty?: boolean }
): void {
  saveTenantDraft<string>({
    namespace: SQL_DRAFT_NAMESPACE,
    userId,
    entityId: challenge.id,
    payload: sqlQuery,
    dirty: meta?.dirty ?? true,
    updatedAt: meta?.updatedAt,
    starterFingerprint: getSqlStarterFingerprint(challenge)
  });
}

export async function saveSqlCloudDraft(
  challengeId: string,
  sqlQuery: string,
  userId: string | null | undefined,
  opts: { keepalive: boolean; signal?: AbortSignal; updatedAt: number }
): Promise<{ ok: boolean; savedAt?: string; staleIgnored?: boolean }> {
  const res = await fetch(`/api/sql-challenges/${encodeURIComponent(challengeId)}/draft`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    keepalive: opts.keepalive,
    signal: opts.signal,
    body: JSON.stringify({
      sqlQuery,
      clientUpdatedAt: normalizeUtcTimestampToIso(opts.updatedAt)
    })
  });
  if (!res.ok) return { ok: false };
  const data = await res.json().catch(() => null);
  const savedAt: string | undefined = data?.savedAt;
  if (!data?.staleIgnored) {
    const epoch = parseUtcEpochMs(savedAt) || Date.now();
    markTenantDraftSynced(SQL_DRAFT_NAMESPACE, challengeId, epoch, userId, opts.updatedAt);
  }
  return { ok: true, savedAt, staleIgnored: Boolean(data?.staleIgnored) };
}

export async function clearSqlDraftEverywhere(
  challengeId: string,
  userId?: string | null
): Promise<boolean> {
  removeTenantDraft(SQL_DRAFT_NAMESPACE, challengeId, userId);
  try {
    const res = await fetch(`/api/sql-challenges/${encodeURIComponent(challengeId)}/draft`, {
      method: 'DELETE',
      credentials: 'include',
      keepalive: true
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchSqlCatalogAndProgress(): Promise<{
  challenges: SqlChallenge[];
  solvedIds: string[];
  progressMap: Map<string, SqlSubmissionRecord>;
  progressKnown: boolean;
}> {
  const [challengesRes, progressRes] = await Promise.all([
    fetch('/api/sql-challenges', { credentials: 'include' }),
    fetch('/api/sql-challenges/progress', { credentials: 'include' }).catch(() => null)
  ]);
  if (!challengesRes.ok) throw new Error(`HTTP ${challengesRes.status}`);
  const challenges: SqlChallenge[] = await challengesRes.json();

  let solvedIds: string[] = [];
  let progressKnown = false;
  const progressMap = new Map<string, SqlSubmissionRecord>();
  if (progressRes && progressRes.ok) {
    const prog = await progressRes.json().catch(() => null);
    if (prog && typeof prog === 'object') {
      progressKnown = true;
      if (Array.isArray(prog.solvedIds)) solvedIds = prog.solvedIds;
      if (Array.isArray(prog.submissions)) {
        for (const s of prog.submissions as SqlSubmissionRecord[]) {
          progressMap.set(s.challengeId, s);
        }
      }
    }
  }
  return { challenges, solvedIds, progressMap, progressKnown };
}

export function upsertDraftInProgressMap(
  prev: Map<string, SqlSubmissionRecord>,
  challengeId: string,
  draftSql: string,
  savedAt?: string
): Map<string, SqlSubmissionRecord> {
  const next = new Map(prev);
  const cur = next.get(challengeId);
  next.set(challengeId, {
    challengeId,
    status: cur?.status ?? 'DRAFT',
    score: cur?.score ?? 0,
    passedSql: cur?.passedSql,
    draftSql,
    draftUpdatedAt: savedAt,
    updatedAt: savedAt || new Date().toISOString()
  });
  return next;
}

export function removeDraftFromProgressMap(
  prev: Map<string, SqlSubmissionRecord>,
  challengeId: string
): Map<string, SqlSubmissionRecord> {
  const cur = prev.get(challengeId);
  if (!cur) return prev;
  const next = new Map(prev);
  const copy: SqlSubmissionRecord = { ...cur };
  delete copy.draftSql;
  delete copy.draftUpdatedAt;
  next.set(challengeId, copy);
  return next;
}

export function computeSqlDraftIds(
  submissions: Map<string, SqlSubmissionRecord>,
  userId?: string | null
): Set<string> {
  const ids = new Set<string>(listTenantDraftEntityIds(SQL_DRAFT_NAMESPACE, userId));
  for (const [cid, sub] of submissions.entries()) {
    if (sub.draftSql !== undefined && sub.draftSql !== sub.passedSql) {
      ids.add(cid);
    }
  }
  return ids;
}

export interface SubmitSqlOutcomeResult {
  ok: boolean;
  networkError?: boolean;
  httpStatus?: number;
  solvedIds?: string[];
  record?: SqlSubmissionRecord;
  savedAt?: string;
}

export async function submitSqlChallengeOutcome(opts: {
  challenge: Pick<SqlChallenge, 'id' | 'initialEditorSql'>;
  sqlQuery: string;
  passed: boolean;
  executionTimeMs: number;
  userId?: string | null;
  clientUpdatedAt?: number;
}): Promise<SubmitSqlOutcomeResult> {
  try {
    const res = await fetch(`/api/sql-challenges/${encodeURIComponent(opts.challenge.id)}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        sqlQuery: opts.sqlQuery,
        passed: opts.passed,
        executionTimeMs: opts.executionTimeMs,
        ...(opts.clientUpdatedAt ? { clientUpdatedAt: normalizeUtcTimestampToIso(opts.clientUpdatedAt) } : {})
      })
    });

    if (!res.ok) {
      saveSqlLocalDraft(opts.challenge, opts.sqlQuery, opts.userId, { dirty: true });
      return { ok: false, httpStatus: res.status };
    }

    const subData = await res.json();
    const savedAt: string = subData.savedAt || new Date().toISOString();
    if (opts.passed) {
      removeTenantDraft(SQL_DRAFT_NAMESPACE, opts.challenge.id, opts.userId);
    } else {
      saveSqlLocalDraft(opts.challenge, opts.sqlQuery, opts.userId, { dirty: false });
      markTenantDraftSynced(
        SQL_DRAFT_NAMESPACE,
        opts.challenge.id,
        parseUtcEpochMs(savedAt) || Date.now(),
        opts.userId
      );
    }

    return {
      ok: true,
      solvedIds: Array.isArray(subData?.solvedIds) ? subData.solvedIds : undefined,
      savedAt,
      record: {
        challengeId: opts.challenge.id,
        status: subData.status,
        score: subData.score,
        executionTimeMs: opts.executionTimeMs,
        passedSql: subData.passedSql,
        draftSql: subData.draftSql ?? undefined,
        draftUpdatedAt: subData.draftSql !== null ? savedAt : undefined,
        updatedAt: savedAt
      }
    };
  } catch {
    saveSqlLocalDraft(opts.challenge, opts.sqlQuery, opts.userId, { dirty: true });
    return { ok: false, networkError: true };
  }
}
