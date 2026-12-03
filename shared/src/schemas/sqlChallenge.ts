import { Type, Static } from '@sinclair/typebox';

/**
 * sqlChallenge.ts
 * SSOT TypeBox schema for In-Browser PGlite WASM SQL Arena (Pillar 10).
 * Governs PostgreSQL 16 challenges, traps, relational fixtures, and expected queries.
 * File length limit: <= 350 lines (Rule 8).
 */

export const SqlChallengeCategory = Type.Union([
  Type.Literal('traps'),
  Type.Literal('window_functions'),
  Type.Literal('aggregations'),
  Type.Literal('financial_analytics')
]);
export type SqlChallengeCategory = Static<typeof SqlChallengeCategory>;

export const SqlChallengeDifficulty = Type.Union([
  Type.Literal('middle'),
  Type.Literal('senior')
]);
export type SqlChallengeDifficulty = Static<typeof SqlChallengeDifficulty>;

export const SqlCompanyContextSchema = Type.Object({
  company: Type.String({ minLength: 1 }),
  stage: Type.String({ minLength: 1 }),
  importance: Type.Union([
    Type.Literal('CRITICAL'),
    Type.Literal('HIGH'),
    Type.Literal('MEDIUM')
  ]),
  interviewTrapDescription: Type.String({ default: '' })
});
export type SqlCompanyContext = Static<typeof SqlCompanyContextSchema>;

export const SqlChallengeSchema = Type.Object({
  id: Type.String({ minLength: 1 }),
  slug: Type.String({ minLength: 1 }),
  title: Type.String({ minLength: 1 }),
  category: SqlChallengeCategory,
  difficulty: SqlChallengeDifficulty,
  tags: Type.Array(Type.String(), { default: [] }),
  companyContext: SqlCompanyContextSchema,
  instructionsMarkdown: Type.String({ minLength: 1 }),
  schemaSql: Type.String({ minLength: 1 }),
  seedSql: Type.String({ minLength: 1 }),
  expectedQuery: Type.String({ minLength: 1 }),
  initialEditorSql: Type.String({ default: 'SELECT ' }),
  orderMatters: Type.Boolean({ default: false }),
  explanationMarkdown: Type.String({ default: '' })
});
export type SqlChallenge = Static<typeof SqlChallengeSchema>;

export const SqlSubmissionStatus = Type.Union([
  Type.Literal('PASSED'),
  Type.Literal('FAILED'),
  Type.Literal('DRAFT')
]);
export type SqlSubmissionStatus = Static<typeof SqlSubmissionStatus>;

export const SqlSubmissionRecordSchema = Type.Object({
  challengeId: Type.String({ minLength: 1 }),
  status: SqlSubmissionStatus,
  score: Type.Number({ minimum: 0, maximum: 100 }),
  executionTimeMs: Type.Optional(Type.Number({ minimum: 0 })),
  passedSql: Type.Optional(Type.String()),
  draftSql: Type.Optional(Type.String()),
  draftUpdatedAt: Type.Optional(Type.String()),
  updatedAt: Type.String()
});
export type SqlSubmissionRecord = Static<typeof SqlSubmissionRecordSchema>;

export const SqlDraftSaveRequestSchema = Type.Object({
  sqlQuery: Type.String({ maxLength: 100_000 }),
  clientUpdatedAt: Type.Optional(Type.String())
});
export type SqlDraftSaveRequest = Static<typeof SqlDraftSaveRequestSchema>;

export const SqlDraftSaveResponseSchema = Type.Object({
  challengeId: Type.String({ minLength: 1 }),
  draftSql: Type.String(),
  savedAt: Type.String(),
  staleIgnored: Type.Optional(Type.Boolean())
});
export type SqlDraftSaveResponse = Static<typeof SqlDraftSaveResponseSchema>;

export const SqlDraftClearResponseSchema = Type.Object({
  challengeId: Type.String({ minLength: 1 }),
  cleared: Type.Literal(true)
});
export type SqlDraftClearResponse = Static<typeof SqlDraftClearResponseSchema>;

export const SqlSubmitRequestSchema = Type.Object({
  sqlQuery: Type.String({ minLength: 1, maxLength: 100_000 }),
  passed: Type.Boolean(),
  executionTimeMs: Type.Optional(Type.Number({ minimum: 0 })),
  clientUpdatedAt: Type.Optional(Type.String())
});
export type SqlSubmitRequest = Static<typeof SqlSubmitRequestSchema>;

export const SqlSubmitResponseSchema = Type.Object({
  challengeId: Type.String({ minLength: 1 }),
  status: Type.Union([Type.Literal('PASSED'), Type.Literal('FAILED')]),
  score: Type.Number({ minimum: 0, maximum: 100 }),
  solvedIds: Type.Array(Type.String()),
  passedSql: Type.Optional(Type.String()),
  draftSql: Type.Union([Type.String(), Type.Null()]),
  savedAt: Type.String()
});
export type SqlSubmitResponse = Static<typeof SqlSubmitResponseSchema>;

export const SqlProgressResponseSchema = Type.Object({
  solvedIds: Type.Array(Type.String()),
  submissions: Type.Array(SqlSubmissionRecordSchema)
});
export type SqlProgressResponse = Static<typeof SqlProgressResponseSchema>;

export const SqlResultDiffSchema = Type.Object({
  isMatched: Type.Boolean(),
  columnMismatch: Type.Boolean({ default: false }),
  expectedColumns: Type.Array(Type.String(), { default: [] }),
  actualColumns: Type.Array(Type.String(), { default: [] }),
  expectedRowCount: Type.Number({ default: 0 }),
  actualRowCount: Type.Number({ default: 0 }),
  missingRows: Type.Array(Type.Record(Type.String(), Type.Any()), { default: [] }),
  unexpectedRows: Type.Array(Type.Record(Type.String(), Type.Any()), { default: [] }),
  missingRowCells: Type.Optional(Type.Array(Type.Array(Type.Any()))),
  unexpectedRowCells: Type.Optional(Type.Array(Type.Array(Type.Any()))),
  orderMismatch: Type.Boolean({ default: false })
});
export type SqlResultDiff = Static<typeof SqlResultDiffSchema>;

export const SqlExecutionResultSchema = Type.Object({
  success: Type.Boolean(),
  executionTimeMs: Type.Number(),
  rowCount: Type.Number(),
  columns: Type.Array(Type.String()),
  rows: Type.Array(Type.Record(Type.String(), Type.Any())),
  rowCells: Type.Optional(Type.Array(Type.Array(Type.Any()))),
  error: Type.Optional(Type.String()),
  diff: Type.Optional(SqlResultDiffSchema)
});
export type SqlExecutionResult = Static<typeof SqlExecutionResultSchema>;
