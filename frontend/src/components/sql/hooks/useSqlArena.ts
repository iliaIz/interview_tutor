import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SqlChallenge, SqlExecutionResult, type TutorSqlTableSummary } from '@interview-prep/shared';
import {
  executeSqlChallenge,
  inspectSqlDatabase,
  runSqlScratchOrExplain,
  type SqlScratchResult
} from '../../../services/sql/pgliteExecutionEngine';
import { usePracticeTutorStore } from '../../../store/usePracticeTutorStore';
import { useAppStore } from '../../../store/useAppStore';
import { useSelectionFocusStore } from '../../../store/useSelectionFocusStore';
import { usePracticeVoice } from '../../practice/tutor/PracticeVoiceContext';
import { buildSqlTutorContext } from '../sqlContextBuilder';
import type { SqlCompanyScope } from '../SqlArenaHeader';

export interface UseSqlArenaProps {
  initialChallengeId?: string | null;
  companyId?: string | null;
  companyContextName?: string;
  onProgressUpdated?: () => void;
}

export function normalizeCompanySlug(raw?: string | null): string {
  const s = (raw || '').toLowerCase();
  if (s.includes('alfa') || s.includes('альфа')) return 'alfa';
  if (s.includes('raiff') || s.includes('райфф')) return 'raiffeisen';
  return s;
}

export function useSqlArena({
  initialChallengeId,
  companyId,
  companyContextName,
  onProgressUpdated
}: UseSqlArenaProps) {
  const [allChallenges, setAllChallenges] = useState<SqlChallenge[]>([]);
  const activeBankSlug = useMemo(() => normalizeCompanySlug(companyId), [companyId]);
  const [companyScope, setCompanyScope] = useState<SqlCompanyScope>(activeBankSlug ? 'active' : 'all');
  const [activeChallengeId, setActiveChallengeId] = useState<string>('');
  const [solvedIds, setSolvedIds] = useState<Set<string>>(new Set());
  const [editorSql, setEditorSql] = useState<string>('');
  const [result, setResult] = useState<SqlExecutionResult | null>(null);
  const [scratchResult, setScratchResult] = useState<SqlScratchResult | null>(null);
  const [sqlTables, setSqlTables] = useState<TutorSqlTableSummary[]>([]);
  const [isInspectingDb, setIsInspectingDb] = useState<boolean>(false);
  const [dbInspectError, setDbInspectError] = useState<string | null>(null);
  const [isExecuting, setIsExecuting] = useState<boolean>(false);
  const [isScratchExecuting, setIsScratchExecuting] = useState<boolean>(false);
  const [isLoadingChallenges, setIsLoadingChallenges] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const setActiveContext = usePracticeTutorStore((s) => s.setActiveContext);
  const initChallengeContext = usePracticeTutorStore((s) => s.initChallengeContext);
  const persona = usePracticeTutorStore((s) => s.persona);
  const assistanceLevel = usePracticeTutorStore((s) => s.assistanceLevel);
  const activeWhiteboardState = useAppStore((s) => s.activeWhiteboardState);
  const clearCodeRevisions = useAppStore((s) => s.clearCodeRevisions);
  const activeFocus = useSelectionFocusStore((s) => s.activeFocus);
  const clearFocus = useSelectionFocusStore((s) => s.clearFocus);
  const { isConnected: isVoiceConnected, syncEditorCode } = usePracticeVoice();

  // Keep scope synchronized when navigating between banks
  useEffect(() => {
    setCompanyScope(activeBankSlug ? 'active' : 'all');
  }, [activeBankSlug]);

  const visibleChallenges = useMemo(() => {
    if (companyScope === 'all' || !activeBankSlug) return allChallenges;
    const filtered = allChallenges.filter(
      (c) => normalizeCompanySlug(c.companyContext?.company) === activeBankSlug
    );
    return filtered.length > 0 ? filtered : allChallenges;
  }, [allChallenges, companyScope, activeBankSlug]);

  const activeChallenge = useMemo(
    () =>
      visibleChallenges.find((c) => c.id === activeChallengeId) ||
      allChallenges.find((c) => c.id === activeChallengeId) ||
      visibleChallenges[0] ||
      null,
    [visibleChallenges, allChallenges, activeChallengeId]
  );

  // Load SQL catalog + persisted solved progress
  useEffect(() => {
    let active = true;
    const fetchAll = async () => {
      setIsLoadingChallenges(true);
      setLoadError(null);
      try {
        const [challengesRes, progressRes] = await Promise.all([
          fetch('/api/sql-challenges', { credentials: 'include' }),
          fetch('/api/sql-challenges/progress', { credentials: 'include' }).catch(() => null)
        ]);
        if (!challengesRes.ok) throw new Error(`HTTP ${challengesRes.status}`);
        const data: SqlChallenge[] = await challengesRes.json();
        if (!active) return;
        setAllChallenges(data);

        if (progressRes && progressRes.ok) {
          const prog = await progressRes.json();
          if (active && Array.isArray(prog?.solvedIds)) {
            setSolvedIds(new Set(prog.solvedIds));
          }
        }
      } catch (err: any) {
        if (active) setLoadError(err?.message || 'Ошибка загрузки SQL задач');
      } finally {
        if (active) setIsLoadingChallenges(false);
      }
    };
    void fetchAll();
    return () => {
      active = false;
    };
  }, []);

  // Resolve active challenge when catalog / initialChallengeId / bank filter changes
  useEffect(() => {
    if (allChallenges.length === 0) return;
    if (initialChallengeId) {
      const target = allChallenges.find((c) => c.id === initialChallengeId);
      if (target) {
        setActiveChallengeId(target.id);
        setEditorSql(target.initialEditorSql || 'SELECT ');
        setResult(null);
        setScratchResult(null);
        if (activeBankSlug && normalizeCompanySlug(target.companyContext?.company) !== activeBankSlug) {
          setCompanyScope('all');
        }
        return;
      }
    }
    const stillVisible = visibleChallenges.some((c) => c.id === activeChallengeId);
    if (!stillVisible && visibleChallenges[0]) {
      setActiveChallengeId(visibleChallenges[0].id);
      setEditorSql(visibleChallenges[0].initialEditorSql || 'SELECT ');
      setResult(null);
      setScratchResult(null);
    }
  }, [allChallenges, visibleChallenges, initialChallengeId, activeBankSlug, activeChallengeId]);

  const refreshDatabaseExplorer = useCallback(async (challenge: SqlChallenge) => {
    setIsInspectingDb(true);
    setDbInspectError(null);
    try {
      const tables = await inspectSqlDatabase(challenge.schemaSql, challenge.seedSql, 50);
      setSqlTables(tables);
    } catch (err: any) {
      setSqlTables([]);
      setDbInspectError(err?.message || 'Ошибка интроспекции таблиц PGlite');
    } finally {
      setIsInspectingDb(false);
    }
  }, []);

  // Reset per-challenge AI chat, whiteboard & focus + inspect DB when challenge changes
  const activeId = activeChallenge?.id || '';
  useEffect(() => {
    if (!activeChallenge) return;
    clearCodeRevisions();
    clearFocus();
    initChallengeContext('sql', activeChallenge.title, 'sql_arena');
    void refreshDatabaseExplorer(activeChallenge);
  }, [activeId, activeChallenge?.title, clearCodeRevisions, clearFocus, initChallengeContext, refreshDatabaseExplorer]);

  // Clear AI whiteboard artifacts on unmount
  useEffect(() => {
    return () => {
      clearCodeRevisions();
      clearFocus();
    };
  }, [clearCodeRevisions, clearFocus]);

  // Unconditionally synchronize active SQL Workbench context into AI Tutor & Voice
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

  // Debounced live SQL sync to active Gemini Live voice session
  const lastSyncedSqlRef = useRef<string>('');
  useEffect(() => {
    if (!isVoiceConnected || !syncEditorCode || !activeChallenge) return;
    if (lastSyncedSqlRef.current === editorSql) return;
    const timer = setTimeout(() => {
      lastSyncedSqlRef.current = editorSql;
      syncEditorCode(editorSql, 'query.sql', 'sql', false);
    }, 600);
    return () => clearTimeout(timer);
  }, [isVoiceConnected, syncEditorCode, editorSql, activeChallenge]);

  const handleSelectChallenge = useCallback(
    (id: string) => {
      const ch = allChallenges.find((c) => c.id === id);
      if (!ch) return;
      setActiveChallengeId(ch.id);
      setEditorSql(ch.initialEditorSql || 'SELECT ');
      setResult(null);
      setScratchResult(null);
    },
    [allChallenges]
  );

  const handleRun = useCallback(async () => {
    if (!activeChallenge || isExecuting) return;
    setIsExecuting(true);
    setResult(null);
    try {
      const res = await executeSqlChallenge(activeChallenge, editorSql);
      setResult(res);

      const passed = Boolean(res.success && res.diff?.isMatched);
      if (passed) {
        setSolvedIds((prev) => new Set([...prev, activeChallenge.id]));
      }
      fetch(`/api/sql-challenges/${encodeURIComponent(activeChallenge.id)}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          status: passed ? 'PASSED' : 'FAILED',
          score: passed ? 100 : 0,
          executionTimeMs: res.executionTimeMs
        })
      })
        .then((r) => {
          if (r.ok && passed) onProgressUpdated?.();
        })
        .catch(() => {});
    } finally {
      setIsExecuting(false);
    }
  }, [activeChallenge, editorSql, isExecuting, onProgressUpdated]);

  const handleRunScratch = useCallback(
    async (overrideSql?: string) => {
      if (!activeChallenge || isScratchExecuting) return;
      setIsScratchExecuting(true);
      try {
        const res = await runSqlScratchOrExplain(
          activeChallenge.schemaSql,
          activeChallenge.seedSql,
          overrideSql ?? editorSql,
          'scratch'
        );
        setScratchResult(res);
      } finally {
        setIsScratchExecuting(false);
      }
    },
    [activeChallenge, editorSql, isScratchExecuting]
  );

  const handleRunExplain = useCallback(async () => {
    if (!activeChallenge || isScratchExecuting) return;
    setIsScratchExecuting(true);
    try {
      const res = await runSqlScratchOrExplain(
        activeChallenge.schemaSql,
        activeChallenge.seedSql,
        editorSql,
        'explain'
      );
      setScratchResult(res);
    } finally {
      setIsScratchExecuting(false);
    }
  }, [activeChallenge, editorSql, isScratchExecuting]);

  const handleReset = useCallback(() => {
    if (activeChallenge) {
      setEditorSql(activeChallenge.initialEditorSql || 'SELECT ');
      setResult(null);
      setScratchResult(null);
    }
  }, [activeChallenge]);

  const handleInsertIdentifier = useCallback((identifier: string) => {
    setEditorSql((prev) => {
      const trimmedEnd = prev.trimEnd();
      if (!trimmedEnd) return `${identifier} `;
      const lastChar = trimmedEnd.slice(-1);
      const separator = lastChar === '(' || lastChar === '.' || lastChar === ',' ? '' : ' ';
      return `${trimmedEnd}${separator}${identifier}`;
    });
  }, []);

  return {
    allChallenges,
    visibleChallenges,
    activeChallenge,
    solvedIds,
    companyScope,
    setCompanyScope,
    editorSql,
    setEditorSql,
    result,
    scratchResult,
    sqlTables,
    isInspectingDb,
    dbInspectError,
    isExecuting,
    isScratchExecuting,
    isLoadingChallenges,
    loadError,
    handleSelectChallenge,
    handleRun,
    handleRunScratch,
    handleRunExplain,
    handleReset,
    handleInsertIdentifier,
    refreshDatabaseExplorer
  };
}
