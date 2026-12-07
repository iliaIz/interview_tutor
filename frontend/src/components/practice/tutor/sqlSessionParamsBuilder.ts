import type { TutorActiveContext, TutorSqlTableSummary } from '@interview-prep/shared/tutor';
import type { LiveAudioSessionParams } from '../../../audio/useLiveVoiceSession';
import type { InterviewConfig } from '../../../types/interviewConfig';
import type { ActiveWhiteboardArtifact, CodeArtifactRevision } from '../../../store/slices/whiteboardSlice';

export interface SqlSessionParamsInput {
  activeContext: TutorActiveContext;
  interviewConfig: InterviewConfig;
  tutorPersona?: string;
  activeArtifact?: ActiveWhiteboardArtifact | null;
  codeRevisions?: CodeArtifactRevision[];
  selectedCodeSnippet?: string | null;
  cursorLine?: number | null;
}

function buildSqlTablesSummaryBlock(sqlTables?: TutorSqlTableSummary[]): string {
  if (!sqlTables || sqlTables.length === 0) return '';
  return sqlTables
    .slice(0, 8)
    .map((t) => {
      const cols = t.columns
        .map((c) => `${c.name}:${c.dataType}${c.isPrimaryKey ? '[PK]' : ''}${c.isForeignKey ? '[FK]' : ''}`)
        .join(', ');
      return `- ${t.name} (${t.rowCount} стр.): ${cols}`;
    })
    .join('\n');
}

export function buildSqlSessionParams(input: SqlSessionParamsInput): LiveAudioSessionParams {
  const {
    activeContext,
    interviewConfig,
    tutorPersona,
    activeArtifact,
    codeRevisions = [],
    selectedCodeSnippet,
    cursorLine
  } = input;

  const chId = activeContext.entityId || 'sql-alfa-01';
  const queryContent = activeContext.activeCodeOrQuery || '-- SELECT ...\n';
  const schemaContent = activeContext.schemaOrDdl || '-- DDL / Seed не загружены';
  const companyLabel = activeContext.companyContext?.companyName || 'PostgreSQL 16 Арена';
  const tablesBlock = buildSqlTablesSummaryBlock(activeContext.sqlTables);

  const referenceAnswer = [
    `Банк/Контекст: ${companyLabel}`,
    schemaContent ? `DDL и Seed:\n${schemaContent}` : '',
    tablesBlock ? `Наполнение таблиц:\n${tablesBlock}` : ''
  ]
    .filter(Boolean)
    .join('\n\n');

  const files = [
    { path: 'query.sql', content: queryContent, isReadOnly: false },
    { path: 'schema.sql', content: schemaContent, isReadOnly: true }
  ];
  const workspaceManifest = {
    activeFile: { path: 'query.sql', content: queryContent, isReadOnly: false },
    fileCount: files.length,
    projectTree: files.map((f) => f.path),
    secondaryFiles: [files[1]],
    files
  };

  const focusNote =
    selectedCodeSnippet || cursorLine
      ? `[ФОКУС КАНДИДАТА${cursorLine ? ` на строке ${cursorLine} в query.sql` : ''}]: ${selectedCodeSnippet || `Строка ${cursorLine}`}`
      : undefined;

  return {
    sessionId: `session_sql_${chId}_${Date.now()}`,
    questionId: chId,
    sessionType: 'tutor',
    tutorMode: 'sql_pair',
    topic: `${companyLabel} · PostgreSQL 16`,
    bugTitle: activeContext.entityTitle || chId,
    questionText: activeContext.instructions || activeContext.entityTitle || '',
    bugExplanation: activeContext.runtimeError
      ? `Последняя ошибка PostgreSQL: ${activeContext.runtimeError}`
      : '',
    referenceAnswer,
    codeSnippet: queryContent,
    challengeCategory: 'SQL & PostgreSQL 16',
    challengeTrack: 'sql',
    challengeDomain: 'sql',
    workspaceManifest,
    activeCodeArtifact: activeArtifact
      ? { id: activeArtifact.id, title: activeArtifact.title, language: activeArtifact.language, code: activeArtifact.code }
      : undefined,
    codeRevisionsSummary: codeRevisions.length > 0 ? codeRevisions.map((r) => ({ id: r.id, title: r.title })) : undefined,
    voice: interviewConfig.voice,
    userGender: interviewConfig.userGender,
    turnMode: interviewConfig.turnMode,
    liveModel: interviewConfig.liveModel,
    vadPauseMs: interviewConfig.vadPauseMs,
    enableSilenceClarification: interviewConfig.enableSilenceClarification,
    announceStallRecovery: interviewConfig.announceStallRecovery,
    targetGrade: interviewConfig.targetGrade,
    strictness: interviewConfig.strictness,
    deepDive: interviewConfig.deepDive,
    liveCoaching: interviewConfig.liveCoaching,
    maxProbes: interviewConfig.maxProbes,
    tutorPersona: tutorPersona || 'senior_socratic',
    initialUserMessage: focusNote
  };
}
