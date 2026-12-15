/**
 * practiceVoiceLauncher.ts
 * Pure session connect-target resolution extracted from PracticeVoiceContext (Rule 8 cognitive bounding).
 */

import type { TutorActiveContext, TutorPersona } from '@interview-prep/shared/tutor';
import type { LiveAudioSessionParams } from '../../../audio/useLiveVoiceSession';
import { selectActiveWhiteboardArtifact } from '../../../store/useAppStore';
import type { AppState } from '../../../store/useAppStore';
import type { InterviewConfig } from '../../../types/interviewConfig';
import { buildPracticeSessionParams } from './practiceSessionParamsBuilder';
import { buildSqlSessionParams } from './sqlSessionParamsBuilder';
import { buildCompanySessionParams } from './companySessionParamsBuilder';

export interface PracticeVoiceConnectTarget {
  params: LiveAudioSessionParams;
  entityKey: string;
}

export interface PracticeLaunchInput {
  appState: AppState;
  activeContext: TutorActiveContext | null;
  focus: { text?: string | null; startLine?: number | null } | null;
  interviewConfig: InterviewConfig;
  tutorPersona: TutorPersona;
  fallbackPracticeChallenge?: AppState['activePracticeChallenge'];
  fallbackFiles?: AppState['practiceWorkspaceFiles'];
  fallbackFileIndex?: number;
  fallbackTxScenarioId?: string | null;
  seniorReviewPayload?: any;
}

export function resolvePracticeVoiceConnectTarget(
  input: PracticeLaunchInput
): PracticeVoiceConnectTarget | null {
  const { appState, activeContext, focus, interviewConfig, tutorPersona, seniorReviewPayload } = input;
  const activeArtifact = selectActiveWhiteboardArtifact(appState);
  const codeRevisions = appState.codeRevisions || [];

  if (appState.currentStudioTab === 'companies' && appState.activeCompanySubTab === 'sql_arena') {
    if (activeContext?.arena !== 'sql_arena' || !activeContext.entityId) return null;
    return {
      entityKey: `sql_arena:${activeContext.entityId}`,
      params: buildSqlSessionParams({
        activeContext,
        interviewConfig,
        tutorPersona,
        activeArtifact,
        codeRevisions,
        selectedCodeSnippet: focus?.text || null,
        cursorLine: focus?.startLine || null
      })
    };
  }

  if (appState.currentStudioTab === 'companies' || activeContext?.arena === 'companies') {
    if (activeContext?.arena !== 'companies' || !activeContext.entityId) return null;
    return {
      entityKey: `companies:${activeContext.entityId}`,
      params: buildCompanySessionParams({
        activeContext,
        interviewConfig,
        tutorPersona,
        activeArtifact,
        codeRevisions
      })
    };
  }

  const challengeEntity = input.fallbackPracticeChallenge || appState.activePracticeChallenge;
  const txScenarioId = input.fallbackTxScenarioId || appState.activeTransactionLabScenarioId;
  if (!challengeEntity && !txScenarioId) return null;

  const files = appState.practiceWorkspaceFiles.length > 0 ? appState.practiceWorkspaceFiles : (input.fallbackFiles || []);
  const activeIndex =
    typeof appState.activeWorkspaceFileIndex === 'number'
      ? appState.activeWorkspaceFileIndex
      : (input.fallbackFileIndex ?? 0);
  const entityKey = txScenarioId
    ? `practice_tx:${txScenarioId}`
    : `practice:${challengeEntity!.id || challengeEntity!.slug}`;

  return {
    entityKey,
    params: buildPracticeSessionParams({
      activePracticeChallenge: challengeEntity,
      files,
      activeFileIndex: activeIndex,
      activeTransactionLabScenarioId: txScenarioId,
      activeArtifact,
      codeRevisions,
      interviewConfig,
      tutorPersona,
      seniorReviewPayload,
      latestMutationResult: appState.latestMutationResult,
      activePracticeReport: appState.activePracticeReport,
      academyBreadcrumbContext: appState.academyBreadcrumbContext
    })
  };
}
