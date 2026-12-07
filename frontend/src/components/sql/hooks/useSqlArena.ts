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
import { splitTenantEntityKey } from '../../../services/tenantDraftStorage';
import {
  clearSqlDraftEverywhere,
  computeSqlDraftIds,
  fetchSqlCatalogAndProgress,
  getSqlStarter,
  removeDraftFromProgressMap,
  resolveSqlInitialState,
  resolveTargetSqlChallenge,
  saveSqlCloudDraft,
  saveSqlLocalDraft,
  submitSqlChallengeOutcome,
  upsertDraftInProgressMap
} from '../sqlDraftPersistence';
import { appendSqlIdentifier, normalizeSqlCompanySlug } from '../sqlContextBuilder';
import { useSqlCopilotSync } from './useSqlCopilotSync';

export { normalizeSqlCompanySlug as normalizeCompanySlug };

export interface UseSqlArenaProps {
  initialChallengeId?: string | null;
  companyId?: string | null;
  companyContextName?: string;
  onProgressUpdated?: () => void;
}

export function useSqlArena({
  initialChallengeId,
  companyId,
  companyContextName,
  onProgressUpdated
}: UseSqlArenaProps) {
  const [allChallenges, setAllChallenges] = useState<SqlChallenge[]>([]);
  const activeBankSlug = useMemo(() => normalizeSqlCompanySlug(companyId), [companyId]);
  const [companyScope, setCompanyScope] = useState<SqlCompanyScope>(activeBankSlug ? 'active' : 'all');
  const [activeChallengeId, setActiveChallengeId] = useState<string>('');
  const [solvedIds, setSolvedIds] = useState<Set<string>>(new Set());
  const [progressMap, setProgressMap] = useState<Map<string, SqlSubmissionRecord>>(new Map());
  const [editorSql, setEditorSql] = useState<string>('');
  const [result, setResult] = useState<SqlExecutionResult | null>(null);
  const [scratchResult, setScratchResult] = useState<SqlScratchResult | null>(null);
  const [sqlTablesState, setSqlTablesState] = useState<{ challengeId: string; tables: TutorSqlTableSummary[] }>({ challengeId: '', tables: [] });
  const [isInspectingDb, setIsInspectingDb] = useState<boolean>(false);
  const [dbInspectError, setDbInspectError] = useState<string | null>(null);
  const [isExecuting, setIsExecuting] = useState<boolean>(false);
  const [isScratchExecuting, setIsScratchExecuting] = useState<boolean>(false);
  const [isLoadingChallenges, setIsLoadingChallenges] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const currentUserId = useAuthStore((s) => s.currentUser?.id ?? '');
  const [progressKnown, setProgressKnown] = useState<boolean>(true);
  const [initialCloudSynced, setInitialCloudSynced] = useState<boolean>(true);
  const showToast = useAppStore((s) => s.showToast);

  useEffect(() => {
    setCompanyScope(activeBankSlug ? 'active' : 'all');
  }, [activeBankSlug]);

  const visibleChallenges = useMemo(() => {
    if (companyScope === 'all' || !activeBankSlug) return allChallenges;
    const filtered = allChallenges.filter(
      (c) => normalizeSqlCompanySlug(c.companyContext?.company) === activeBankSlug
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

  const sqlTables = useMemo(
    () => (activeChallenge && sqlTablesState.challengeId === activeChallenge.id ? sqlTablesState.tables : []),
    [activeChallenge, sqlTablesState]
  );

  const hydratedKeyRef = useRef<string>('');
  const consumedInitialIdRef = useRef<string | null | undefined>(undefined);
  const runSeqRef = useRef<number>(0);
  const inspectSeqRef = useRef<number>(0);
  const activeChallengeIdRef = useRef<string>(activeChallengeId);
  const currentUserIdRef = useRef<string>(currentUserId);
  const latestEditorSqlRef = useRef<string>(editorSql);
  const allChallengesRef = useRef(allChallenges);
  activeChallengeIdRef.current = activeChallenge?.id ?? activeChallengeId;
  currentUserIdRef.current = currentUserId;
  latestEditorSqlRef.current = editorSql;
  allChallengesRef.current = allChallenges;

  // Reload SQL catalog + persisted progress cleanly whenever authenticated tenant changes
  useEffect(() => {
    let active = true;
    hydratedKeyRef.current = '';
    consumedInitialIdRef.current = undefined;
    setActiveChallengeId('');
    setSolvedIds(new Set());
    setProgressMap(new Map());
    const fetchAll = async () => {
      setIsLoadingChallenges(true);
      setLoadError(null);
      try {
        const res = await fetchSqlCatalogAndProgress();
        if (!active) return;
        setSolvedIds(new Set(res.solvedIds));
        setProgressMap(res.progressMap);
        setProgressKnown(res.progressKnown);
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
  }, [currentUserId]);

  const activeSubmission = activeChallenge ? progressMap.get(activeChallenge.id) : undefined;
  const passedSql = activeSubmission?.passedSql ?? null;
  const starterSql = activeChallenge ? getSqlStarter(activeChallenge) : 'SELECT ';
  const baselineSql = passedSql ?? starterSql;

  const autosave = useDraftAutosave<string>({
    entityId: activeChallengeId && currentUserId ? `${currentUserId}:${activeChallengeId}` : '',
    value: editorSql,
    starterValue: baselineSql,
    isInitialCloudSynced: initialCloudSynced,
    enabled: Boolean(activeChallengeId && currentUserId && !isLoadingChallenges),
    serialize: (sql) => sql,
    saveLocal: (entityKey, sql, meta) => {
      const { uid, entityId: cid } = splitTenantEntityKey(entityKey);
      const ch = allChallengesRef.current.find((c) => c.id === cid);
      if (ch && uid) saveSqlLocalDraft(ch, sql, uid, meta);
    },
    saveCloud: async (entityKey, sql, opts) => {
      const { uid, entityId: cid } = splitTenantEntityKey(entityKey);
      const res = await saveSqlCloudDraft(cid, sql, uid, opts);
      if (res.ok && !res.staleIgnored && currentUserIdRef.current === uid) {
        setProgressMap((prev) => upsertDraftInProgressMap(prev, cid, sql, res.savedAt));
      }
      return res;
    },
    clearDraft: async (entityKey) => {
      const { uid, entityId: cid } = splitTenantEntityKey(entityKey);
      await clearSqlDraftEverywhere(cid, uid);
      if (currentUserIdRef.current === uid) setProgressMap((prev) => removeDraftFromProgressMap(prev, cid));
    }
  });

  useEffect(() => {
    if (isLoadingChallenges || allChallenges.length === 0 || !currentUserId) return;

    const { target, consumedInitialId } = resolveTargetSqlChallenge({
      allChallenges,
      visibleChallenges,
      initialChallengeId,
      consumedInitialId: consumedInitialIdRef.current,
      activeChallengeId
    });
    if (consumedInitialId) {
      consumedInitialIdRef.current = consumedInitialId;
      if (target && activeBankSlug && normalizeSqlCompanySlug(target.companyContext?.company) !== activeBankSlug) {
        setCompanyScope('all');
      }
    }
    if (!target) return;

    const hydrateKey = `${currentUserId}:${target.id}`;
    if (hydratedKeyRef.current === hydrateKey) return;
    hydratedKeyRef.current = hydrateKey;

    const resolved = resolveSqlInitialState({
      challenge: target,
      serverSubmission: progressMap.get(target.id),
      serverKnown: progressKnown,
      userId: currentUserId
    });
    setActiveChallengeId(target.id);
    setEditorSql(resolved.editorSql);
    setInitialCloudSynced(!resolved.needsCloudSync);
    setResult(null);
    setScratchResult(null);
  }, [isLoadingChallenges, allChallenges, visibleChallenges, initialChallengeId, activeBankSlug, activeChallengeId, currentUserId, progressMap, progressKnown]);

  const refreshDatabaseExplorer = useCallback(async (challenge: SqlChallenge) => {
    const seq = ++inspectSeqRef.current;
    const targetId = challenge.id;
    setIsInspectingDb(true);
    setDbInspectError(null);
    setSqlTablesState({ challengeId: targetId, tables: [] });
    try {
      const tables = await inspectSqlDatabase(challenge.schemaSql, challenge.seedSql, 50);
      if (inspectSeqRef.current === seq && activeChallengeIdRef.current === targetId) {
        setSqlTablesState({ challengeId: targetId, tables });
      }
    } catch (err: any) {
      if (inspectSeqRef.current === seq && activeChallengeIdRef.current === targetId) {
        setSqlTablesState({ challengeId: targetId, tables: [] });
        setDbInspectError(err?.message || 'Ошибка интроспекции таблиц PGlite');
      }
    } finally {
      if (inspectSeqRef.current === seq) setIsInspectingDb(false);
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
        serverKnown: progressKnown,
        userId: currentUserId
      });
      setActiveChallengeId(ch.id);
      setEditorSql(resolved.editorSql);
      setInitialCloudSynced(!resolved.needsCloudSync);
      setResult(null);
      setScratchResult(null);
    },
    [allChallenges, activeChallengeId, progressMap, progressKnown, currentUserId]
  );

  const handleRun = useCallback(async () => {
    if (!activeChallenge || isExecuting) return;
    const runChallenge = activeChallenge;
    const runSql = editorSql;
    const runUserId = currentUserId;
    const runSeq = ++runSeqRef.current;
    const runStartedAt = Date.now();
    setIsExecuting(true);
    setResult(null);
    try {
      const res = await executeSqlChallenge(runChallenge, runSql);
      if (activeChallengeIdRef.current !== runChallenge.id || currentUserIdRef.current !== runUserId || runSeqRef.current !== runSeq) {
        return;
      }
      setResult(res);
      const passed = Boolean(res.success && res.diff?.isMatched);
      if (passed) setSolvedIds((prev) => new Set([...prev, runChallenge.id]));
      if (!runSql.trim()) return;

      const outcome = await submitSqlChallengeOutcome({
        challenge: runChallenge,
        sqlQuery: runSql,
        passed,
        executionTimeMs: res.executionTimeMs,
        userId: runUserId,
        clientUpdatedAt: runStartedAt
      });
      if (currentUserIdRef.current !== runUserId) return;

      if (!outcome.ok) {
        if (activeChallengeIdRef.current === runChallenge.id) {
          showToast({
            type: 'warning',
            title: outcome.networkError ? 'Нет связи с сервером' : 'Прогресс сохранён локально',
            message: outcome.networkError
              ? 'Запрос сохранён локально и будет синхронизирован автоматически.'
              : `Сервер вернул HTTP ${outcome.httpStatus} при сохранении результата.`
          });
        }
        return;
      }

      if (outcome.solvedIds) setSolvedIds(new Set(outcome.solvedIds));
      if (outcome.record) setProgressMap((prev) => new Map(prev).set(runChallenge.id, outcome.record!));

      if (activeChallengeIdRef.current === runChallenge.id && runSeqRef.current === runSeq) {
        if (latestEditorSqlRef.current === runSql) {
          if (passed) {
            autosave.hydrateBaseline(runSql, runSql, true, outcome.savedAt);
          } else {
            autosave.markClean(runSql, outcome.savedAt);
          }
        }
        if (passed) onProgressUpdated?.();
      }
    } finally {
      setIsExecuting(false);
    }
  }, [activeChallenge, editorSql, isExecuting, currentUserId, onProgressUpdated, autosave, showToast]);

  const handleRunScratch = useCallback(
    async (overrideSql?: string) => {
      if (!activeChallenge || isScratchExecuting) return;
      const runId = activeChallenge.id;
      setIsScratchExecuting(true);
      try {
        const scratchRes = await runSqlScratchOrExplain(activeChallenge.schemaSql, activeChallenge.seedSql, overrideSql ?? editorSql, 'scratch');
        if (activeChallengeIdRef.current === runId) setScratchResult(scratchRes);
      } finally {
        setIsScratchExecuting(false);
      }
    },
    [activeChallenge, editorSql, isScratchExecuting]
  );

  const handleRunExplain = useCallback(async () => {
    if (!activeChallenge || isScratchExecuting) return;
    const runId = activeChallenge.id;
    setIsScratchExecuting(true);
    try {
      const explainRes = await runSqlScratchOrExplain(activeChallenge.schemaSql, activeChallenge.seedSql, editorSql, 'explain');
      if (activeChallengeIdRef.current === runId) setScratchResult(explainRes);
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

  const handleSaveDraft = useCallback(async (): Promise<boolean> => {
    if (!activeChallenge || autosave.isSaving) return false;
    const ok = await autosave.flushNow();
    showToast(
      ok
        ? { type: 'success', title: 'Черновик сохранён', message: 'SQL-запрос синхронизирован с базой данных.' }
        : { type: 'warning', title: 'Сохранено локально', message: 'Сервер недоступен; черновик сохранён в браузере.' }
    );
    return ok;
  }, [activeChallenge, autosave, showToast]);

  const handleInsertIdentifier = useCallback((identifier: string) => {
    setEditorSql((prev) => appendSqlIdentifier(prev, identifier));
  }, []);

  const draftIds = useMemo(() => {
    const ids = computeSqlDraftIds(progressMap, currentUserId);
    if (
      activeChallenge &&
      editorSql !== baselineSql &&
      (autosave.syncStatus === 'dirty' || autosave.syncStatus === 'local_only' || autosave.syncStatus === 'saving')
    ) {
      ids.add(activeChallenge.id);
    }
    return ids;
  }, [progressMap, currentUserId, activeChallenge, editorSql, baselineSql, autosave.syncStatus]);

  return {
    allChallenges, visibleChallenges, activeChallenge, solvedIds, draftIds, passedSql,
    companyScope, setCompanyScope, editorSql, setEditorSql, result, scratchResult,
    sqlTables, isInspectingDb, dbInspectError, isExecuting, isScratchExecuting,
    isLoadingChallenges, loadError, syncStatus: autosave.syncStatus,
    lastSavedTime: autosave.lastSavedTime, isSavingDraft: autosave.isSaving,
    handleSelectChallenge, handleRun, handleRunScratch, handleRunExplain,
    handleReset, handleRestorePassedSql, handleSaveDraft, handleInsertIdentifier, refreshDatabaseExplorer
  };
}
