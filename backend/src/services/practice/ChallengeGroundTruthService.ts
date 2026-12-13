import Database from 'better-sqlite3';
import { DEFAULT_REQUIRED_MUTATION_SCORE, type CodingChallenge } from '@interview-prep/shared';
import { db } from '../db';
import { ChallengeCatalogLoader } from '../db/ChallengeCatalogLoader';

/**
 * ChallengeGroundTruthService.ts
 * Unified server-side ground-truth retrieval & intent-aware disclosure policy engine (Spec 69 T1 / #263).
 * Cognitive bounding limit: <= 220 lines (Rule 8 compliant).
 */

export type GroundTruthDisclosureIntent =
  | 'internal_verification'
  | 'hint_pattern'
  | 'user_explicitly_requested_solution'
  | 'post_solve_review';

export type GroundTruthChallengeStatus = 'PASSED' | 'FAILED' | 'IN_PROGRESS' | 'NOT_STARTED';
export type GroundTruthDisclosurePolicy = 'ALLOW_FULL_DISCLOSURE' | 'INTERNAL_ONLY';

export interface InspectGroundTruthArgs {
  disclosureIntent: GroundTruthDisclosureIntent;
  includeMutants?: boolean;
}

export interface GroundTruthReferenceFile { path: string; content: string; }

export interface GroundTruthMutantSummary {
  id: string;
  name: string;
  description?: string;
  file?: string;
  line?: number;
  mutatedContent?: string;
}

export type InspectGroundTruthResult =
  | { available: false; reason: 'NOT_FOUND' | 'NOT_TESTING_MUTATION' | 'NO_REFERENCE_SOLUTION' }
  | {
      available: true;
      challengeId: string;
      challengeStatus: GroundTruthChallengeStatus;
      disclosurePolicy: GroundTruthDisclosurePolicy;
      requiredMutationScore: number;
      curriculumOrder?: number;
      referenceSolutionFiles: GroundTruthReferenceFile[];
      mutants?: GroundTruthMutantSummary[];
      directive: string;
    };

interface ResolvedChallengeRecord { canonicalId: string; track: string; manifest: CodingChallenge | null; }

function safeParseManifest(raw: string | null | undefined): CodingChallenge | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as CodingChallenge) : null;
  } catch { return null; }
}

function extractReferenceSolutionFiles(manifest: CodingChallenge | null): GroundTruthReferenceFile[] {
  if (!manifest || !Array.isArray(manifest.referenceSolutionFiles)) return [];
  const files: GroundTruthReferenceFile[] = [];
  for (const entry of manifest.referenceSolutionFiles) {
    if (!entry || typeof entry.content !== 'string' || entry.content.trim().length === 0) continue;
    const filePath = typeof entry.path === 'string' && entry.path.trim().length > 0 ? entry.path.trim() : 'ReferenceSolution.java';
    files.push({ path: filePath, content: entry.content });
  }
  return files;
}

function extractMutantSummaries(manifest: CodingChallenge | null): GroundTruthMutantSummary[] {
  if (!manifest || !Array.isArray(manifest.mutants)) return [];
  return manifest.mutants
    .filter((m) => Boolean(m && typeof m.id === 'string' && typeof m.name === 'string'))
    .map((m) => ({
      id: m.id,
      name: m.name,
      ...(typeof m.description === 'string' && m.description.length > 0 ? { description: m.description } : {}),
      ...(typeof m.file === 'string' && m.file.length > 0 ? { file: m.file } : {}),
      ...(typeof m.line === 'number' && Number.isFinite(m.line) ? { line: m.line } : {}),
      ...(typeof m.mutatedContent === 'string' && m.mutatedContent.length > 0 ? { mutatedContent: m.mutatedContent } : {})
    }));
}

function buildDirective(policy: GroundTruthDisclosurePolicy, status: GroundTruthChallengeStatus): string {
  if (policy === 'ALLOW_FULL_DISCLOSURE') {
    return status === 'PASSED'
      ? 'ALLOW_FULL_DISCLOSURE: Candidate has PASSED this kata. You may show relevant referenceSolutionFiles excerpts, compare idioms, or explain them on update_whiteboard.'
      : 'ALLOW_FULL_DISCLOSURE: Candidate explicitly requested the reference solution. You may reveal and explain the relevant referenceSolutionFiles code directly or via update_whiteboard.';
  }
  return 'INTERNAL_ONLY: Use referenceSolutionFiles and mutants strictly for silent verification of sandbox stubs, edge cases, and RIPR boundaries. Do NOT copy referenceSolutionFiles verbatim or leak full solution code in prose or update_whiteboard.';
}

/** Encapsulates server-authenticated ground-truth inspection and canonical solution extraction. */
export class ChallengeGroundTruthService {
  private static defaultInstance: ChallengeGroundTruthService | null = null;
  private static readonly dbInstances = new WeakMap<Database.Database, ChallengeGroundTruthService>();
  private cachedCatalog: CodingChallenge[] | null = null;
  private readonly catalogLoader: () => CodingChallenge[];

  constructor(private readonly database: Database.Database = db, catalogLoader?: () => CodingChallenge[]) {
    this.catalogLoader = catalogLoader ?? (() => ChallengeCatalogLoader.loadMutationChallenges());
  }

  private static forDb(database?: Database.Database): ChallengeGroundTruthService {
    if (database) {
      let cached = ChallengeGroundTruthService.dbInstances.get(database);
      if (!cached) {
        cached = new ChallengeGroundTruthService(database);
        ChallengeGroundTruthService.dbInstances.set(database, cached);
      }
      return cached;
    }
    if (!ChallengeGroundTruthService.defaultInstance) ChallengeGroundTruthService.defaultInstance = new ChallengeGroundTruthService();
    return ChallengeGroundTruthService.defaultInstance;
  }

  private getCatalogChallenges(): CodingChallenge[] {
    if (this.cachedCatalog) return this.cachedCatalog;
    try { this.cachedCatalog = this.catalogLoader(); } catch { this.cachedCatalog = []; }
    return this.cachedCatalog;
  }

  private resolveChallengeRecord(challengeId: string): ResolvedChallengeRecord | null {
    const normalized = typeof challengeId === 'string' ? challengeId.trim() : '';
    if (!normalized) return null;
    try {
      const row = this.database
        .prepare('SELECT id, track, manifest_json FROM coding_challenges WHERE id = ? OR slug = ? LIMIT 1')
        .get(normalized, normalized) as { id: string; track?: string | null; manifest_json?: string | null } | undefined;
      if (row) {
        const manifest = safeParseManifest(row.manifest_json);
        const track = (typeof row.track === 'string' && row.track.trim()) || (typeof manifest?.track === 'string' && manifest.track.trim()) || '';
        return { canonicalId: row.id, track, manifest };
      }
    } catch (err) {
      console.warn('[ChallengeGroundTruthService] Failed to query coding_challenges:', err);
    }
    const fallback = this.getCatalogChallenges().find((c) => c.id === normalized || c.slug === normalized);
    return fallback ? { canonicalId: fallback.id, track: typeof fallback.track === 'string' ? fallback.track.trim() : '', manifest: fallback } : null;
  }

  private queryLatestSubmissionStatus(canonicalId: string, userId: string): GroundTruthChallengeStatus {
    const uid = typeof userId === 'string' ? userId.trim() : '';
    if (!canonicalId || !uid) return 'NOT_STARTED';
    try {
      const subRow = this.database
        .prepare("SELECT status FROM coding_submissions WHERE challenge_id = ? AND user_id = ? ORDER BY datetime(COALESCE(updated_at, '')) DESC, rowid DESC LIMIT 1")
        .get(canonicalId, uid) as { status?: string | null } | undefined;
      if (!subRow) return 'NOT_STARTED';
      if (subRow.status === 'PASSED') return 'PASSED';
      return subRow.status === 'FAILED' ? 'FAILED' : 'IN_PROGRESS';
    } catch { return 'NOT_STARTED'; }
  }

  /** Returns the latest submission status scoped strictly to (challengeId, userId). */
  public getSubmissionStatus(challengeId: string, userId: string): GroundTruthChallengeStatus {
    const cid = typeof challengeId === 'string' ? challengeId.trim() : '';
    const uid = typeof userId === 'string' ? userId.trim() : '';
    if (!cid || !uid) return 'NOT_STARTED';
    const canonicalId = this.resolveChallengeRecord(cid)?.canonicalId ?? cid;
    return this.queryLatestSubmissionStatus(canonicalId, uid);
  }

  /** Extracts deduplicated referenceSolutionFiles[].content (strictly excluding workspaceFiles). */
  public getTargetSolutions(challengeId: string): string[] {
    const record = this.resolveChallengeRecord(challengeId);
    return record ? Array.from(new Set(extractReferenceSolutionFiles(record.manifest).map((f) => f.content))) : [];
  }

  /** Inspects ground truth for a testing_mutation kata with server-enforced disclosure policy. */
  public inspect(challengeId: string, userId: string, args: InspectGroundTruthArgs): InspectGroundTruthResult {
    const record = this.resolveChallengeRecord(challengeId);
    if (!record) return { available: false, reason: 'NOT_FOUND' };
    if (record.track !== 'testing_mutation') return { available: false, reason: 'NOT_TESTING_MUTATION' };

    const referenceSolutionFiles = extractReferenceSolutionFiles(record.manifest);
    if (referenceSolutionFiles.length === 0) return { available: false, reason: 'NO_REFERENCE_SOLUTION' };

    const challengeStatus = this.queryLatestSubmissionStatus(record.canonicalId, userId);
    const allowFullDisclosure = challengeStatus === 'PASSED' || args.disclosureIntent === 'user_explicitly_requested_solution';
    const disclosurePolicy: GroundTruthDisclosurePolicy = allowFullDisclosure ? 'ALLOW_FULL_DISCLOSURE' : 'INTERNAL_ONLY';
    const requiredMutationScore =
      typeof record.manifest?.requiredMutationScore === 'number' && Number.isFinite(record.manifest.requiredMutationScore)
        ? record.manifest.requiredMutationScore
        : DEFAULT_REQUIRED_MUTATION_SCORE;
    const curriculumOrder =
      typeof record.manifest?.curriculumOrder === 'number' && Number.isFinite(record.manifest.curriculumOrder)
        ? record.manifest.curriculumOrder
        : undefined;

    return {
      available: true,
      challengeId: record.canonicalId,
      challengeStatus,
      disclosurePolicy,
      requiredMutationScore,
      ...(curriculumOrder !== undefined ? { curriculumOrder } : {}),
      referenceSolutionFiles,
      ...(args.includeMutants !== false ? { mutants: extractMutantSummaries(record.manifest) } : {}),
      directive: buildDirective(disclosurePolicy, challengeStatus)
    };
  }

  public static getSubmissionStatus(challengeId: string, userId: string, database?: Database.Database): GroundTruthChallengeStatus {
    return ChallengeGroundTruthService.forDb(database).getSubmissionStatus(challengeId, userId);
  }

  public static getTargetSolutions(challengeId: string, database?: Database.Database): string[] {
    return ChallengeGroundTruthService.forDb(database).getTargetSolutions(challengeId);
  }

  public static inspect(challengeId: string, userId: string, args: InspectGroundTruthArgs, database?: Database.Database): InspectGroundTruthResult {
    return ChallengeGroundTruthService.forDb(database).inspect(challengeId, userId, args);
  }
}
