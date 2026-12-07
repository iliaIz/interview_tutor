import type { TutorActiveContext, TutorArenaType } from '@interview-prep/shared/tutor';

export interface VoiceEntityAppSnapshot {
  currentStudioTab?: string;
  activeCompanySubTab?: string;
  activeTopicBugHunt?: { topicId?: string; topicName?: string } | null;
  activeBugHuntChallenge?: { id?: string; title?: string; codeSnippet?: string; language?: string } | null;
  activeTransactionLabScenarioId?: string | null;
  activePracticeChallenge?: { id?: string; slug?: string; title?: string } | null;
  practiceWorkspaceFiles?: Array<{ path?: string; content?: string }>;
  activeWorkspaceFileIndex?: number;
}

export interface ResolvedVoiceEntity {
  entityKey: string | null;
  arena: TutorArenaType | null;
  challengeId: string | null;
  displayTitle: string | null;
}

const EMPTY_ENTITY: ResolvedVoiceEntity = {
  entityKey: null,
  arena: null,
  challengeId: null,
  displayTitle: null
};

/**
 * Single Source of Truth mapping the active workbench/challenge UI state to an
 * immutable voice-session ownership key (`arena:entityId`).
 * Whenever this key changes, any live Gemini Live WebSocket bound to a different
 * key MUST be terminated immediately because Gemini Live `setup` & KV-cache
 * are immutable per session.
 */
export function resolveActiveVoiceEntity(
  appState: VoiceEntityAppSnapshot,
  activeContext: TutorActiveContext | null | undefined
): ResolvedVoiceEntity {
  const { currentStudioTab, activeCompanySubTab } = appState;

  if (currentStudioTab === 'incidents') {
    const bug = appState.activeBugHuntChallenge;
    if (appState.activeTopicBugHunt && bug?.id) {
      return {
        entityKey: `incidents:${bug.id}`,
        arena: 'incidents',
        challengeId: bug.id,
        displayTitle: bug.title || null
      };
    }
    return { ...EMPTY_ENTITY, arena: 'incidents' };
  }

  if (currentStudioTab === 'companies' && activeCompanySubTab === 'sql_arena') {
    if (activeContext?.arena === 'sql_arena' && activeContext.entityId) {
      return {
        entityKey: `sql_arena:${activeContext.entityId}`,
        arena: 'sql_arena',
        challengeId: activeContext.entityId,
        displayTitle: activeContext.entityTitle || null
      };
    }
    return { ...EMPTY_ENTITY, arena: 'sql_arena' };
  }

  if (currentStudioTab === 'companies') {
    if (activeContext?.arena === 'companies' && activeContext.entityId) {
      return {
        entityKey: `companies:${activeContext.entityId}`,
        arena: 'companies',
        challengeId: activeContext.entityId,
        displayTitle: activeContext.entityTitle || null
      };
    }
    return { ...EMPTY_ENTITY, arena: 'companies' };
  }

  if (currentStudioTab === 'practice') {
    if (appState.activeTransactionLabScenarioId) {
      return {
        entityKey: `practice_tx:${appState.activeTransactionLabScenarioId}`,
        arena: 'practice',
        challengeId: appState.activeTransactionLabScenarioId,
        displayTitle: activeContext?.entityTitle || 'Spring Transactions Lab'
      };
    }
    const ch = appState.activePracticeChallenge;
    if (ch) {
      const chId = ch.id || ch.slug || null;
      return {
        entityKey: chId ? `practice:${chId}` : null,
        arena: 'practice',
        challengeId: chId,
        displayTitle: ch.title || null
      };
    }
    return { ...EMPTY_ENTITY, arena: 'practice' };
  }

  if (activeContext?.entityId && activeContext.arena !== 'system_design') {
    return {
      entityKey: `${activeContext.arena}:${activeContext.entityId}`,
      arena: activeContext.arena,
      challengeId: activeContext.entityId,
      displayTitle: activeContext.entityTitle || null
    };
  }

  return EMPTY_ENTITY;
}

/**
 * Fail-closed send guard for incremental workspace/telemetry frames so edits
 * from a newly selected challenge can never be written into an outgoing/stale socket.
 */
export function doesBoundSessionMatchEntity(
  boundEntityKey: string | null,
  boundChallengeId: string | null,
  currentEntityKey: string | null,
  expectedChallengeId?: string
): boolean {
  if (!boundEntityKey || !currentEntityKey) return false;
  if (boundEntityKey !== currentEntityKey) return false;
  if (expectedChallengeId && boundChallengeId !== expectedChallengeId) return false;
  return true;
}

export interface LiveActiveWorkspaceMeta {
  code: string;
  fileName: string;
  language: string;
}

export function resolveLiveActiveWorkspaceMeta(
  appState: VoiceEntityAppSnapshot,
  activeContext: TutorActiveContext | null | undefined
): LiveActiveWorkspaceMeta {
  if (
    activeContext?.arena === 'sql_arena' ||
    (appState.currentStudioTab === 'companies' && appState.activeCompanySubTab === 'sql_arena')
  ) {
    return {
      code: activeContext?.arena === 'sql_arena' ? (activeContext.activeCodeOrQuery || '') : '',
      fileName: 'query.sql',
      language: 'sql'
    };
  }
  if (appState.currentStudioTab === 'incidents' && appState.activeBugHuntChallenge) {
    const bug = appState.activeBugHuntChallenge;
    const lang = bug.language || 'java';
    return {
      code: bug.codeSnippet || '',
      fileName: `${bug.title || 'BugChallenge'}.${lang}`,
      language: lang
    };
  }
  const files = appState.practiceWorkspaceFiles || [];
  const current = files[appState.activeWorkspaceFileIndex ?? 0] || files[0];
  return {
    code: current?.content || '',
    fileName: current?.path?.split('/').pop() || current?.path || 'Solution.java',
    language: 'java'
  };
}
