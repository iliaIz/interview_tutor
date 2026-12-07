import type { TutorActiveContext } from '@interview-prep/shared/tutor';
import type { LiveAudioSessionParams } from '../../../audio/useLiveVoiceSession';
import type { InterviewConfig } from '../../../types/interviewConfig';
import type { ActiveWhiteboardArtifact, CodeArtifactRevision } from '../../../store/slices/whiteboardSlice';

export interface CompanySessionParamsInput {
  activeContext: TutorActiveContext;
  interviewConfig: InterviewConfig;
  tutorPersona?: string;
  activeArtifact?: ActiveWhiteboardArtifact | null;
  codeRevisions?: CodeArtifactRevision[];
}

export function buildCompanySessionParams(input: CompanySessionParamsInput): LiveAudioSessionParams {
  const { activeContext, interviewConfig, tutorPersona, activeArtifact, codeRevisions = [] } = input;
  const companyName = activeContext.companyContext?.companyName || 'Target Tech Company';
  const stage = activeContext.companyContext?.stageTitle || '';
  const chId = activeContext.entityId || 'company_prep';

  return {
    sessionId: `session_company_${chId}_${Date.now()}`,
    questionId: chId,
    sessionType: 'tutor',
    tutorMode: 'free_chat',
    topic: stage ? `${companyName}: ${stage}` : companyName,
    bugTitle: activeContext.entityTitle || companyName,
    questionText: activeContext.instructions || activeContext.entityTitle || '',
    referenceAnswer: [
      activeContext.companyContext?.greenFlags?.length
        ? `Green Flags: ${activeContext.companyContext.greenFlags.join('; ')}`
        : '',
      activeContext.companyContext?.redFlags?.length
        ? `Red Flags: ${activeContext.companyContext.redFlags.join('; ')}`
        : ''
    ]
      .filter(Boolean)
      .join('\n'),
    codeSnippet: activeContext.activeCodeOrQuery || '',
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
    tutorPersona: tutorPersona || activeContext.persona || 'company_interviewer'
  };
}
