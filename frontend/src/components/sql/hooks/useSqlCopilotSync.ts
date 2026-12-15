/**
 * useSqlCopilotSync.ts
 * Synchronizes SQL Workbench state, selection focus, whiteboard artifacts, and Voice sql_pair stream.
 * Cognitive bounding limit: <= 110 lines (Rule 8 compliant).
 */

import { useEffect, useRef } from 'react';
import type { SqlChallenge, SqlExecutionResult, TutorSqlTableSummary } from '@interview-prep/shared';
import { usePracticeTutorStore } from '../../../store/usePracticeTutorStore';
import { useAppStore } from '../../../store/useAppStore';
import { useAuthStore } from '../../../store/useAuthStore';
import { useSelectionFocusStore } from '../../../store/useSelectionFocusStore';
import { usePracticeVoice } from '../../practice/tutor/PracticeVoiceContext';
import { buildSqlTutorContext } from '../sqlContextBuilder';

interface UseSqlCopilotSyncOptions {
  activeChallenge: SqlChallenge | null;
  editorSql: string;
  result: SqlExecutionResult | null;
  companyId?: string | null;
  companyContextName?: string;
  sqlTables: TutorSqlTableSummary[];
  onChallengeChanged: (challenge: SqlChallenge) => void;
}

export function useSqlCopilotSync({
  activeChallenge,
  editorSql,
  result,
  companyId,
  companyContextName,
  sqlTables,
  onChallengeChanged
}: UseSqlCopilotSyncOptions): void {
  const setActiveContext = usePracticeTutorStore((s) => s.setActiveContext);
  const initChallengeContext = usePracticeTutorStore((s) => s.initChallengeContext);
  const persona = usePracticeTutorStore((s) => s.persona);
  const assistanceLevel = usePracticeTutorStore((s) => s.assistanceLevel);
  const activeWhiteboardState = useAppStore((s) => s.activeWhiteboardState);
  const hydrateTaskWhiteboard = useAppStore((s) => s.hydrateTaskWhiteboard);
  const currentUserId = useAuthStore((s) => s.currentUser?.id ?? 'anonymous');
  const activeFocus = useSelectionFocusStore((s) => s.activeFocus);
  const clearFocus = useSelectionFocusStore((s) => s.clearFocus);
  const { isConnected: isVoiceConnected, activeEntityKey, syncEditorCode } = usePracticeVoice();

  const onChallengeChangedRef = useRef(onChallengeChanged);
  onChallengeChangedRef.current = onChallengeChanged;

  const activeId = activeChallenge?.id || '';
  useEffect(() => {
    if (!activeChallenge) return;
    clearFocus();
    initChallengeContext('sql', activeChallenge.title, 'sql_arena');
    onChallengeChangedRef.current(activeChallenge);
  }, [activeId, activeChallenge?.title, clearFocus, initChallengeContext]);

  useEffect(() => {
    hydrateTaskWhiteboard(currentUserId, activeId ? `sql_arena:${activeId}` : null);
  }, [currentUserId, activeId, hydrateTaskWhiteboard]);

  useEffect(() => {
    return () => {
      hydrateTaskWhiteboard(useAuthStore.getState().currentUser?.id ?? 'anonymous', null);
      clearFocus();
      if (usePracticeTutorStore.getState().activeContext?.arena === 'sql_arena') {
        setActiveContext(null);
      }
    };
  }, [hydrateTaskWhiteboard, clearFocus, setActiveContext]);

  useEffect(() => {
    if (!activeChallenge) return;
    const wb = activeWhiteboardState?.code
      ? {
          title: activeWhiteboardState.title || 'Доска ИИ',
          code: activeWhiteboardState.code,
          language: activeWhiteboardState.language || 'sql'
        }
      : undefined;

    setActiveContext(
      buildSqlTutorContext({
        activeChallenge,
        editorSql,
        executionResult: result,
        companyId,
        companyName: companyContextName,
        sqlTables,
        selectedCodeSnippet: activeFocus?.zone === 'code' ? activeFocus.text : undefined,
        cursorLine: activeFocus?.zone === 'code' ? activeFocus.startLine : undefined,
        activeWhiteboardSnippet: wb,
        persona,
        assistanceLevel
      })
    );
  }, [
    activeChallenge,
    editorSql,
    result,
    companyId,
    companyContextName,
    sqlTables,
    activeFocus,
    activeWhiteboardState,
    persona,
    assistanceLevel,
    setActiveContext
  ]);

  const lastSyncedSqlRef = useRef<string>('');
  const lastChallengeIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (lastChallengeIdRef.current !== activeChallenge?.id) {
      lastChallengeIdRef.current = activeChallenge?.id;
      lastSyncedSqlRef.current = '';
    }
    if (!isVoiceConnected || !syncEditorCode || !activeChallenge) return;
    if (activeEntityKey !== `sql_arena:${activeChallenge.id}`) return;
    if (lastSyncedSqlRef.current === editorSql) return;
    const targetId = activeChallenge.id;
    const timer = setTimeout(() => {
      lastSyncedSqlRef.current = editorSql;
      syncEditorCode(editorSql, 'query.sql', 'sql', false, targetId);
    }, 600);
    return () => clearTimeout(timer);
  }, [isVoiceConnected, activeEntityKey, syncEditorCode, editorSql, activeChallenge]);
}
