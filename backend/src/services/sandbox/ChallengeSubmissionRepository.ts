/**
 * ChallengeSubmissionRepository.ts
 * Domain repository for challenge manifests, canonical IDs, file validation,
 * and canonical v2 SQLite submission persistence (Spec 43 / <= 140 lines).
 */

import Database, { Statement } from 'better-sqlite3';
import { db } from '../db';
import type { CodingChallenge } from '@interview-prep/shared';
import type { SandboxExecutionResponse } from './JvmExecutionService';
import type { EvaluationResult } from '../codeEvaluatorTypes';
import type {
  CanonicalPersistedEvaluation,
  EvaluationAiFeedbackPayload,
  EvaluationAstViolation,
  EvaluationCodeFile,
  EvaluationMutationScorePayload,
  PersistSubmissionParams,
  ValidateWorkspaceFilesOptions,
  WorkspaceValidationErrorCode
} from './evaluationPipelineTypes';

export type { CanonicalPersistedEvaluation, PersistSubmissionParams, ValidateWorkspaceFilesOptions, WorkspaceValidationErrorCode };

export class WorkspaceValidationError extends Error {
  public readonly statusCode = 400;
  constructor(public readonly code: WorkspaceValidationErrorCode, message: string) {
    super(message);
    this.name = 'WorkspaceValidationError';
  }
}

export class UnknownChallengeError extends Error {
  public readonly statusCode = 404;
  constructor(message: string) {
    super(message);
    this.name = 'UnknownChallengeError';
  }
}

function isSafeRelativeWorkspacePath(rawPath: unknown): rawPath is string {
  if (typeof rawPath !== 'string') return false;
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.length > 260 || /[\x00-\x1f\\]/.test(trimmed)) return false;
  if (trimmed.startsWith('/') || /^[A-Za-z]:/.test(trimmed)) return false;
  return !trimmed.split('/').some((seg) => seg === '' || seg === '.' || seg === '..');
}

/** Validates workspace file boundaries before sandbox execution or draft persistence. */
export function validateWorkspaceFiles(
  files: unknown,
  options: ValidateWorkspaceFilesOptions = {}
): EvaluationCodeFile[] {
  const maxFiles = options.maxFiles ?? 15;
  const maxFileBytes = options.maxFileBytes ?? 200_000;
  const maxTotalBytes = 512_000;
  if (!Array.isArray(files)) throw new WorkspaceValidationError('INVALID_FILES', 'files array is required');
  if (!options.allowEmpty && files.length === 0) throw new WorkspaceValidationError('EMPTY_FILES', 'non-empty files array is required');
  if (files.length > maxFiles) {
    throw new WorkspaceValidationError('MAX_FILES_EXCEEDED', `Files exceed maximum allowable limit (${maxFiles} files max)`);
  }
  const normalized: EvaluationCodeFile[] = [];
  let totalChars = 0;
  for (const f of files) {
    if (!f || typeof f !== 'object' || Array.isArray(f)) {
      throw new WorkspaceValidationError('INVALID_FILES', 'Each workspace file entry must be an object');
    }
    const rec = f as Record<string, unknown>;
    if (!isSafeRelativeWorkspacePath(rec.path)) {
      throw new WorkspaceValidationError('INVALID_FILES', 'Each workspace file must have a safe relative path');
    }
    if (typeof rec.content !== 'string') {
      throw new WorkspaceValidationError('INVALID_FILES', `File ${rec.path} content must be a string`);
    }
    if (rec.content.length > maxFileBytes) {
      throw new WorkspaceValidationError('MAX_FILE_BYTES_EXCEEDED', `File ${rec.path} exceeds maximum allowable size (${maxFileBytes} chars max)`);
    }
    totalChars += rec.path.length + rec.content.length;
    if (totalChars > maxTotalBytes) {
      throw new WorkspaceValidationError('MAX_FILE_BYTES_EXCEEDED', `Workspace exceeds total allowable size (${maxTotalBytes} chars max)`);
    }
    normalized.push({
      path: rec.path.trim(),
      content: rec.content,
      ...(typeof rec.readOnly === 'boolean' ? { readOnly: rec.readOnly } : {}),
      ...(typeof rec.isMainEntryPoint === 'boolean' ? { isMainEntryPoint: rec.isMainEntryPoint } : {})
    });
  }
  return normalized;
}

interface RepoStatements { load?: Statement; resolveId?: Statement; upsert?: Statement; }
const stmtCache = new WeakMap<Database.Database, RepoStatements>();
const SQL_LOAD = 'SELECT manifest_json FROM coding_challenges WHERE id = ? OR slug = ? LIMIT 1';
const SQL_RESOLVE = 'SELECT id FROM coding_challenges WHERE id = ? OR slug = ? LIMIT 1';
const SQL_UPSERT = `INSERT INTO coding_submissions (id, challenge_id, user_id, files_json, active_phase, status, score, evaluation_json, time_spent_seconds, updated_at)
  VALUES (@id, @challenge_id, @user_id, @files_json, @active_phase, @status, @score, @evaluation_json, @time_spent_seconds, @updated_at)
  ON CONFLICT(id) DO UPDATE SET files_json = excluded.files_json, active_phase = excluded.active_phase,
  status = excluded.status, score = excluded.score, evaluation_json = excluded.evaluation_json,
  time_spent_seconds = MAX(COALESCE(coding_submissions.time_spent_seconds, 0), excluded.time_spent_seconds),
  updated_at = excluded.updated_at`;

function getStmt(database: Database.Database, key: keyof RepoStatements, sql: string): Statement {
  let entry = stmtCache.get(database);
  if (!entry) { entry = {}; stmtCache.set(database, entry); }
  if (!entry[key]) entry[key] = database.prepare(sql);
  return entry[key]!;
}

function toCanonicalEvaluation(params: PersistSubmissionParams): CanonicalPersistedEvaluation {
  const raw = params.evaluation && typeof params.evaluation === 'object' ? (params.evaluation as Record<string, any>) : {};
  const status: 'PASSED' | 'FAILED' = params.status === 'PASSED' ? 'PASSED' : 'FAILED';
  const sandboxResult = raw.sandboxResult as SandboxExecutionResponse | undefined;
  const assertionProbe = raw.assertionProbe ?? sandboxResult?.assertionProbe;
  const refactorResilienceProbe = raw.refactorResilienceProbe ?? raw.mutationScore?.refactorResilienceProbe;
  const aiEvaluationResult = raw.aiEvaluationResult as EvaluationResult | undefined;
  const aiFeedback = raw.aiFeedback as EvaluationAiFeedbackPayload | undefined;
  const compilationStatus = raw.compilationStatus ?? aiEvaluationResult?.compilationStatus ?? {
    isCompilable: sandboxResult?.isCompilable ?? status === 'PASSED',
    syntaxErrors: sandboxResult?.syntaxErrors ?? []
  };
  const scoreBreakdown = raw.scoreBreakdown ?? aiEvaluationResult?.scoreBreakdown ?? {
    overallScore: params.score,
    summaryReview: aiFeedback?.critique ?? ''
  };
  const canonical: CanonicalPersistedEvaluation = { schemaVersion: 2, status, compilationStatus, scoreBreakdown };
  if (sandboxResult !== undefined) canonical.sandboxResult = sandboxResult;
  if (raw.astViolations !== undefined) canonical.astViolations = raw.astViolations as EvaluationAstViolation[];
  if (raw.analysisStatus === 'OK' || raw.analysisStatus === 'ANALYSIS_UNAVAILABLE') {
    canonical.analysisStatus = raw.analysisStatus;
  }
  if (raw.errorCode === 'ANALYSIS_UNAVAILABLE') canonical.errorCode = 'ANALYSIS_UNAVAILABLE';
  if (Array.isArray(raw.analysisAttempts)) canonical.analysisAttempts = raw.analysisAttempts;
  if (raw.mutationScore !== undefined) canonical.mutationScore = raw.mutationScore as EvaluationMutationScorePayload;
  if (Array.isArray(raw.qualityFindings)) canonical.qualityFindings = raw.qualityFindings;
  if (assertionProbe !== undefined) canonical.assertionProbe = assertionProbe;
  if (refactorResilienceProbe !== undefined) canonical.refactorResilienceProbe = refactorResilienceProbe;
  if (aiFeedback !== undefined) canonical.aiFeedback = aiFeedback;
  if (aiEvaluationResult !== undefined) canonical.aiEvaluationResult = aiEvaluationResult;
  return canonical;
}

/** Encapsulates challenge manifest reads and canonical v2 submission writes against SQLite. */
export class ChallengeSubmissionRepository {
  constructor(private readonly database: Database.Database = db) {}

  public loadManifest(idOrSlug: string): CodingChallenge | undefined {
    return ChallengeSubmissionRepository.loadManifest(idOrSlug, this.database);
  }
  public resolveCanonicalChallengeId(idOrSlug: string): string {
    return ChallengeSubmissionRepository.resolveCanonicalChallengeId(idOrSlug, this.database);
  }
  public persistSubmission(params: PersistSubmissionParams): void {
    ChallengeSubmissionRepository.persistSubmission(params, this.database);
  }

  public static loadManifest(idOrSlug: string, database: Database.Database = db): CodingChallenge | undefined {
    try {
      const row = getStmt(database, 'load', SQL_LOAD).get(idOrSlug, idOrSlug) as any;
      if (row?.manifest_json) return JSON.parse(row.manifest_json);
    } catch (err: any) {
      console.warn(`⚠️ Could not query manifest for challenge ${idOrSlug}:`, err?.message);
    }
    return undefined;
  }

  public static resolveCanonicalChallengeId(idOrSlug: string, database: Database.Database = db): string {
    try {
      const row = getStmt(database, 'resolveId', SQL_RESOLVE).get(idOrSlug, idOrSlug) as any;
      if (row?.id) return row.id;
    } catch {}
    return idOrSlug;
  }

  public static persistSubmission(params: PersistSubmissionParams, database: Database.Database = db): void {
    const canonicalId = ChallengeSubmissionRepository.resolveCanonicalChallengeId(params.challengeId, database);
    const exists = getStmt(database, 'resolveId', SQL_RESOLVE).get(canonicalId, canonicalId) as { id?: string } | undefined;
    if (!exists?.id) {
      throw new UnknownChallengeError(`Coding challenge '${params.challengeId}' not found`);
    }
    const canonicalEvaluation = toCanonicalEvaluation(params);
    getStmt(database, 'upsert', SQL_UPSERT).run({
      id: `sub_${canonicalId}_${params.userId}`,
      challenge_id: canonicalId,
      user_id: params.userId,
      files_json: JSON.stringify(params.files),
      active_phase: params.activePhase,
      status: params.status,
      score: params.score,
      evaluation_json: JSON.stringify(canonicalEvaluation),
      time_spent_seconds: params.timeSpentSeconds,
      updated_at: new Date().toISOString()
    });
  }
}
