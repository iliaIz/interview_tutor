import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SqlChallenge, SqlExecutionResult, type SqlSubmissionRecord, type TutorSqlTableSummary } from '@interview-prep/shared';
import {
  executeSqlChallenge,
  inspectSqlDatabase,
  runSqlScratchOrExplain,
  type SqlScratchResult
} from '../../../services/sql/pgliteExecutionEngine';
import { useAppStore } from '../../../store/useAppStore';
import { useAuthStore } from '../../../store/useAuthStore';
import { useDraftAutosave } from '../../../hooks/useDraftAutosave';
import type { SqlCompanyScope } from '../SqlArenaHeader';
import {
  clearSqlDraftEverywhere,
  computeSqlDraftIds,
  fetchSqlCatalogAndProgress,
  getSqlStarter,
  removeDraftFromProgressMap,
  resolveSqlInitialState,
  saveSqlCloudDraft,
  saveSqlLocalDraft,
  submitSqlChallengeOutcome,
  upsertDraftInProgressMap
} from '../sqlDraftPersistence';
import { useSqlCopilotSync } from './useSqlCopilotSync';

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
  const [progressMap, setProgressMap] = useState<Map<string, SqlSubmissionRecord>>(new Map());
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

  const currentUserId = useAuthStore((s) => s.currentUser?.id ?? 'default_user');
  const showToast = useAppStore((s) => s.showToast);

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

  // Load SQL catalog + persisted progress & drafts
  useEffect(() => {
    let active = true;
    const fetchAll = async () => {
      setIsLoadingChallenges(true);
      setLoadError(null);
      try {
        const res = await fetchSqlCatalogAndProgress();
        if (!active) return;
        setSolvedIds(new Set(res.solvedIds));
        setProgressMap(res.progressMap);
        setAllChallenges(res.challenges);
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

  const hydratedKeyRef = useRef<string>('');
  const consumedInitialIdRef = useRef<string | null | undefined>(undefined);
  const allChallengesRef = useRef(allChallenges);
  allChallengesRef.current = allChallenges;

  const activeSubmission = activeChallenge ? progressMap.get(activeChallenge.id) : undefined;
  const passedSql = activeSubmission?.passedSql ?? null;
  const starterSql = activeChallenge ? getSqlStarter(activeChallenge) : 'SELECT ';
  const baselineSql = passedSql ?? starterSql;

  const autosave = useDraftAutosave<string>({
    entityId: activeChallenge ? activeChallenge.id : '',
    value: editorSql,
    starterValue: baselineSql,
    enabled: Boolean(activeChallenge && !isLoadingChallenges),
    serialize: (sql) => sql,
    saveLocal: (cid, sql, meta) => {
      const ch = allChallengesRef.current.find((c) => c.id === cid) || activeChallenge;
      if (ch) saveSqlLocalDraft(ch, sql, currentUserId, meta);
    },
    saveCloud: async (cid, sql, opts) => {
      const res = await saveSqlCloudDraft(cid, sql, currentUserId, opts);
      if (res.ok) setProgressMap((prev) => upsertDraftInProgressMap(prev, cid, sql, res.savedAt));
      return res;
    },
    clearDraft: async (cid) => {
      await clearSqlDraftEverywhere(cid, currentUserId);
      setProgressMap((prev) => removeDraftFromProgressMap(prev, cid));
    }
  });

  const hydrateBaseline = autosave.hydrateBaseline;
  useEffect(() => {
    if (allChallenges.length === 0) return;

    let target: SqlChallenge | undefined;
    if (initialChallengeId && initialChallengeId !== consumedInitialIdRef.current) {
      target = allChallenges.find((c) => c.id === initialChallengeId);
      if (target) {
        consumedInitialIdRef.current = initialChallengeId;
        if (activeBankSlug && normalizeCompanySlug(target.companyContext?.company) !== activeBankSlug) {
          setCompanyScope('all');
        }
      }
    }
    if (!target) {
      const stillVisible = visibleChallenges.find((c) => c.id === activeChallengeId);
      target = stillVisible || visibleChallenges[0];
    }
    if (!target) return;

    const hydrateKey = `${currentUserId}:${target.id}`;
    if (hydratedKeyRef.current === hydrateKey) return;
    hydratedKeyRef.current = hydrateKey;

    const resolved = resolveSqlInitialState({
      challenge: target,
      serverSubmission: progressMap.get(target.id),
      userId: currentUserId
    });
    setActiveChallengeId(target.id);
    setEditorSql(resolved.editorSql);
    setResult(null);
    setScratchResult(null);
    hydrateBaseline(
      resolved.editorSql,
      resolved.passedSql ?? resolved.starterSql,
      !resolved.needsCloudSync,
      resolved.resolvedUpdatedAt
    );
  }, [allChallenges, visibleChallenges, initialChallengeId, activeBankSlug, activeChallengeId, currentUserId, progressMap, hydrateBaseline]);

  const refreshDatabaseExplorer = useCallback(async (challenge: SqlChallenge) => {
    setIsInspectingDb(true);
    setDbInspectError(null);
    try {
      setSqlTables(await inspectSqlDatabase(challenge.schemaSql, challenge.seedSql, 50));
    } catch (err: any) {
      setSqlTables([]);
      setDbInspectError(err?.message || 'Ошибка интроспекции таблиц PGlite');
    } finally {
      setIsInspectingDb(false);
    }
  }, []);

  useSqlCopilotSync({
    activeChallenge,
    editorSql,
    result,
    companyId,
    companyContextName,
    sqlTables,
    onChallengeChanged: (ch) => void refreshDatabaseExplorer(ch)
  });

  const handleSelectChallenge = useCallback(
    (id: string) => {
      const ch = allChallenges.find((c) => c.id === id);
      if (!ch || ch.id === activeChallengeId) return;
      hydratedKeyRef.current = `${currentUserId}:${ch.id}`;
      const resolved = resolveSqlInitialState({
        challenge: ch,
        serverSubmission: progressMap.get(ch.id),
        userId: currentUserId
      });
      setActiveChallengeId(ch.id);
      setEditorSql(resolved.editorSql);
      setResult(null);
      setScratchResult(null);
    },
    [allChallenges, activeChallengeId, progressMap, currentUserId]
  );

  const handleRun = useCallback(async () => {
    if (!activeChallenge || isExecuting) return;
    setIsExecuting(true);
    setResult(null);
    try {
      const res = await executeSqlChallenge(activeChallenge, editorSql);
      setResult(res);
      const passed = Boolean(res.success && res.diff?.isMatched);
      if (passed) setSolvedIds((prev) => new Set([...prev, activeChallenge.id]));
      if (!editorSql.trim()) return;

      const outcome = await submitSqlChallengeOutcome({
        challenge: activeChallenge,
        sqlQuery: editorSql,
        passed,
        executionTimeMs: res.executionTimeMs,
        userId: currentUserId
      });

      if (!outcome.ok) {
        showToast({
          type: 'warning',
          title: outcome.networkError ? 'Нет связи с сервером' : 'Прогресс сохранён локально',
          message: outcome.networkError
            ? 'Запрос сохранён локально и будет синхронизирован автоматически.'
            : `Сервер вернул HTTP ${outcome.httpStatus} при сохранении результата.`
        });
        return;
      }

      if (outcome.solvedIds) setSolvedIds(new Set(outcome.solvedIds));
      if (outcome.record) setProgressMap((prev) => new Map(prev).set(activeChallenge.id, outcome.record!));

      if (passed) {
        autosave.hydrateBaseline(editorSql, editorSql, true, outcome.savedAt);
        onProgressUpdated?.();
      } else {
        autosave.markClean(editorSql, outcome.savedAt);
      }
    } finally {
      setIsExecuting(false);
    }
  }, [activeChallenge, editorSql, isExecuting, currentUserId, onProgressUpdated, autosave, showToast]);

  const handleRunScratch = useCallback(
    async (overrideSql?: string) => {
      if (!activeChallenge || isScratchExecuting) return;
      setIsScratchExecuting(true);
      try {
        setScratchResult(await runSqlScratchOrExplain(activeChallenge.schemaSql, activeChallenge.seedSql, overrideSql ?? editorSql, 'scratch'));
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
      setScratchResult(await runSqlScratchOrExplain(activeChallenge.schemaSql, activeChallenge.seedSql, editorSql, 'explain'));
    } finally {
      setIsScratchExecuting(false);
    }
  }, [activeChallenge, editorSql, isScratchExecuting]);

  const handleReset = useCallback(() => {
    if (!activeChallenge) return;
    const starter = getSqlStarter(activeChallenge);
    setEditorSql(starter);
    setResult(null);
    setScratchResult(null);
    void autosave.reset(starter);
  }, [activeChallenge, autosave]);

  const handleRestorePassedSql = useCallback(() => {
    if (!activeChallenge || !passedSql) return;
    setEditorSql(passedSql);
    setResult(null);
    setScratchResult(null);
    void autosave.reset(passedSql);
  }, [activeChallenge, passedSql, autosave]);

  const handleSaveDraft = useCallback(async () => {
    if (!activeChallenge || autosave.isSaving) return;
    const ok = await autosave.flushNow();
    showToast(
      ok
        ? { type: 'success', title: 'Черновик сохранён', message: 'SQL-запрос синхронизирован с базой данных.' }
        : { type: 'warning', title: 'Сохранено локально', message: 'Сервер недоступен; черновик сохранён в браузере.' }
    );
  }, [activeChallenge, autosave, showToast]);

  const handleInsertIdentifier = useCallback((identifier: string) => {
    setEditorSql((prev) => {
      const trimmedEnd = prev.trimEnd();
      if (!trimmedEnd) return `${identifier} `;
      const lastChar = trimmedEnd.slice(-1);
      const separator = lastChar === '(' || lastChar === '.' || lastChar === ',' ? '' : ' ';
      return `${trimmedEnd}${separator}${identifier}`;
    });
  }, []);

  const draftIds = useMemo(() => {
    const ids = computeSqlDraftIds(progressMap, currentUserId);
    if (activeChallenge && editorSql !== baselineSql) ids.add(activeChallenge.id);
    return ids;
  }, [progressMap, currentUserId, activeChallenge, editorSql, baselineSql]);

  return {
    allChallenges,
    visibleChallenges,
    activeChallenge,
    solvedIds,
    draftIds,
    passedSql,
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
    syncStatus: autosave.syncStatus,
    lastSavedTime: autosave.lastSavedTime,
    isSavingDraft: autosave.isSaving,
    handleSelectChallenge,
    handleRun,
    handleRunScratch,
    handleRunExplain,
    handleReset,
    handleRestorePassedSql,
    handleSaveDraft,
    handleInsertIdentifier,
    refreshDatabaseExplorer
  };
}
