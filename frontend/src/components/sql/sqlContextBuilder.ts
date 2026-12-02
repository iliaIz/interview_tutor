import type { SqlChallenge, SqlExecutionResult } from '@interview-prep/shared';
import {
  normalizeSqlArenaContext,
  type TutorActiveContext,
  type TutorPersona,
  type TutorSqlTableSummary,
  type TutorWhiteboardSnippet
} from '@interview-prep/shared/tutor';

export interface BuildSqlTutorContextInput {
  activeChallenge: SqlChallenge;
  editorSql: string;
  executionResult: SqlExecutionResult | null;
  companyId?: string | null;
  companyName?: string;
  sqlTables?: TutorSqlTableSummary[];
  selectedCodeSnippet?: string;
  cursorLine?: number;
  activeWhiteboardSnippet?: TutorWhiteboardSnippet;
  persona?: TutorPersona;
  assistanceLevel?: number;
}

export function resolveSqlCompanyName(companyId?: string | null, challengeCompany?: string): string {
  const normalized = (companyId || challengeCompany || '').toLowerCase();
  if (normalized.includes('alfa') || normalized.includes('альфа')) return 'Альфа-Банк (Alfa Digital)';
  if (normalized.includes('raiff') || normalized.includes('райфф')) return 'Райффайзенбанк (Raiffeisen DGTL)';
  return companyId || challengeCompany || 'Финтех SQL Арена';
}

export function buildSqlTutorContext(input: BuildSqlTutorContextInput): TutorActiveContext {
  const {
    activeChallenge,
    editorSql,
    executionResult,
    companyId,
    companyName,
    sqlTables,
    selectedCodeSnippet,
    cursorLine,
    activeWhiteboardSnippet,
    persona,
    assistanceLevel
  } = input;

  const challengeCompany =
    typeof activeChallenge.companyContext === 'string'
      ? activeChallenge.companyContext
      : activeChallenge.companyContext?.company;

  return normalizeSqlArenaContext({
    challenge: {
      id: activeChallenge.id,
      slug: activeChallenge.slug,
      title: activeChallenge.title,
      instructionsMarkdown: activeChallenge.instructionsMarkdown,
      schemaSql: activeChallenge.schemaSql,
      seedSql: activeChallenge.seedSql,
      category: activeChallenge.category,
      companyContext: activeChallenge.companyContext
    },
    currentSql: editorSql,
    executionResult: executionResult
      ? {
          success: executionResult.success,
          error: executionResult.error,
          columns: executionResult.columns,
          rows: executionResult.rows,
          diff: executionResult.diff
            ? {
                missingRows: executionResult.diff.missingRows,
                unexpectedRows: executionResult.diff.unexpectedRows,
                columnMismatch: executionResult.diff.columnMismatch,
                orderMismatch: executionResult.diff.orderMismatch,
                expectedColumns: executionResult.diff.expectedColumns,
                actualColumns: executionResult.diff.actualColumns,
                expectedRowCount: executionResult.diff.expectedRowCount,
                actualRowCount: executionResult.diff.actualRowCount
              }
            : undefined
        }
      : undefined,
    companyId: companyId || undefined,
    companyContextName: companyName || resolveSqlCompanyName(companyId, challengeCompany),
    sqlTables,
    selectedCodeSnippet,
    cursorLine,
    activeWhiteboardSnippet,
    persona,
    assistanceLevel
  });
}
