import crypto from 'crypto';
import type Database from 'better-sqlite3';
import { db } from '../db';
import { CandidateMemoryAggregate } from '../memory/CandidateMemoryAggregate';
import { QuestionEvaluationRepository, normalizeUserId } from '../evaluation/QuestionEvaluationRepository';
import { QuestionEvaluationRecordInput, QuestionEvaluationService, questionEvaluationService } from '../evaluation/QuestionEvaluationService';
import { resolveWorkspaceFileMatch } from './LiveWorkspaceStore';
import { findSqlChallengeById } from '../companies/sqlChallengeCatalog';
import {
  ChallengeGroundTruthService,
  type GroundTruthChallengeStatus,
  type InspectGroundTruthArgs,
  type InspectGroundTruthResult
} from '../practice/ChallengeGroundTruthService';

/**
 * liveToolPersistencePort.ts
 * Default SQLite + catalog persistence port for LiveToolExecutor and Live workspace handlers.
 * Cognitive bounding limit: <= 160 lines (Rule 8).
 */

export interface UpdateBugSolvedInput {
  challengeId: string;
  status: 'solved';
  decayedTopic?: string;
  userId: string;
  isSolved?: boolean;
  score?: number;
  feedback?: string;
  keyTakeaways?: string[];
  assistanceLevel?: 'solo' | 'assisted' | 'relapse';
  resolvedGapIds?: string[];
}

export interface SystemDesignSubmissionInput {
  userId: string;
  scenarioId: string;
  diagramMermaid: string;
  overallScore: number;
  verdictJson: string;
  submissionId?: string;
  notesMarkdown?: string;
}

export interface ToolPersistencePort {
  saveEvaluationOutcome(input: QuestionEvaluationRecordInput): Promise<{ evaluationId: string; deltaProgress?: unknown; knowledgeUpdate?: unknown }>;
  saveSystemDesignSubmission(input: SystemDesignSubmissionInput): void;
  updateBugSolved(input: UpdateBugSolvedInput): Promise<{ knowledgeUpdate?: unknown } | void>;
  readChallengeFileFromStore(challengeId: string, filePath: string): Promise<{ path: string; content: string } | null>;
  inspectChallengeGroundTruth?(challengeId: string, userId: string, args: InspectGroundTruthArgs): InspectGroundTruthResult;
  getChallengeTargetSolutions?(challengeId: string): string[];
  getChallengeStarterSources?(challengeId: string): string[];
  getChallengeSubmissionStatus?(challengeId: string, userId: string): GroundTruthChallengeStatus;
  isBugChallengeSolved?(challengeId: string): boolean;
}

export function createDefaultToolPersistencePort(deps: {
  database?: Database.Database;
  evaluationService?: Pick<QuestionEvaluationService, 'recordOutcome'>;
  memoryAggregate?: Pick<CandidateMemoryAggregate, 'applyKnowledgeDecay'>;
} = {}): ToolPersistencePort {
  const database = deps.database ?? db;
  const groundTruthService = new ChallengeGroundTruthService(database);
  const memory = deps.memoryAggregate ?? CandidateMemoryAggregate.getInstance();
  const evalSvc = deps.evaluationService ?? (
    deps.database
      ? new QuestionEvaluationService(new QuestionEvaluationRepository(database), { memoryAggregate: memory as any })
      : questionEvaluationService
  );

  return {
    async saveEvaluationOutcome(input) {
      const outcome = await evalSvc.recordOutcome(input);
      return { evaluationId: outcome.evalId, deltaProgress: outcome.progress, knowledgeUpdate: outcome.knowledgeUpdate };
    },
    saveSystemDesignSubmission(input) {
      const id = input.submissionId || `sd_hc_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      database.prepare(
        'INSERT INTO system_design_submissions (id, scenario_id, user_id, architecture_mermaid, notes_markdown, evaluation_json) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, input.scenarioId, normalizeUserId(input.userId), input.diagramMermaid, input.notesMarkdown ?? '', input.verdictJson);
    },
    async updateBugSolved(input) {
      const userId = normalizeUserId(input.userId);
      const isSolved = input.isSolved ?? true;
      try {
        database.prepare(`
          UPDATE bug_challenges
          SET is_solved = ?, last_score = COALESCE(?, last_score), last_feedback = COALESCE(?, last_feedback),
              key_takeaways_json = COALESCE(?, key_takeaways_json), updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(
          isSolved ? 1 : 0,
          input.score ?? null,
          input.feedback ?? null,
          input.keyTakeaways ? JSON.stringify(input.keyTakeaways) : null,
          input.challengeId
        );
      } catch (e) {
        console.warn('Could not update bug challenge status in db:', e);
      }
      try {
        const knowledgeUpdate = await memory.applyKnowledgeDecay({
          userId,
          questionId: input.challengeId,
          topic: input.decayedTopic || 'General',
          assistanceLevel: input.assistanceLevel || 'solo',
          resolvedGapIds: input.resolvedGapIds
        });
        return { knowledgeUpdate };
      } catch (decayErr) {
        console.warn('Bug challenge decay error:', decayErr);
        return {};
      }
    },
    async readChallengeFileFromStore(challengeId, filePath) {
      try {
        const row = database.prepare('SELECT manifest_json FROM coding_challenges WHERE id = ? OR slug = ?').get(challengeId, challengeId) as any;
        if (row?.manifest_json) {
          const parsed = JSON.parse(row.manifest_json);
          if (!Array.isArray(parsed.workspaceFiles)) return null;
          const workspaceFiles = parsed.workspaceFiles as Array<{ path?: string; content?: string }>;
          const hit = resolveWorkspaceFileMatch(workspaceFiles, filePath).match;
          return hit?.path && typeof hit.content === 'string' ? { path: hit.path, content: hit.content } : null;
        }
        const sql = findSqlChallengeById(challengeId);
        if (!sql) return null;
        const sqlFiles = [
          { path: 'query.sql', content: sql.initialEditorSql || '-- SELECT ...\n' },
          { path: 'schema.sql', content: sql.schemaSql || '' },
          { path: 'seed.sql', content: sql.seedSql || '' }
        ];
        const hit = resolveWorkspaceFileMatch(sqlFiles, filePath).match;
        return hit?.path && typeof hit.content === 'string' ? { path: hit.path, content: hit.content } : null;
      } catch {
        return null;
      }
    },
    inspectChallengeGroundTruth(challengeId, userId, args) { return groundTruthService.inspect(challengeId, userId, args); },
    getChallengeTargetSolutions(challengeId) { return groundTruthService.getTargetSolutions(challengeId); },
    getChallengeStarterSources(challengeId) { return groundTruthService.getStarterSources(challengeId); },
    getChallengeSubmissionStatus(challengeId, userId) { return groundTruthService.getSubmissionStatus(challengeId, userId); },
    isBugChallengeSolved(challengeId) { return groundTruthService.isBugSolved(challengeId); }
  };
}

let cachedDefaultPort: ToolPersistencePort | null = null;
export function getDefaultToolPersistencePort(): ToolPersistencePort {
  if (!cachedDefaultPort) cachedDefaultPort = createDefaultToolPersistencePort();
  return cachedDefaultPort;
}
