import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, BookOpen, Bot, FileCode2, Radio, Sparkles, Table2 } from 'lucide-react';
import { usePracticeTutorStore } from '../../store/usePracticeTutorStore';
import { usePracticeVoice } from '../practice/tutor/PracticeVoiceContext';
import { PracticeCopilotDock, type PracticeCopilotCapabilities } from '../practice/tutor/PracticeCopilotDock';
import { WorkbenchDragSplitter } from '../practice/arena/WorkbenchDragSplitter';
import { useWorkbenchViewport } from '../practice/arena/useWorkbenchViewport';
import { WORKBENCH_BOUNDS, computeTwoColumnWorkbenchTracks } from '../practice/arena/workbenchLayoutKernel';
import { SqlArenaHeader } from './SqlArenaHeader';
import { SqlDatabaseExplorer } from './SqlDatabaseExplorer';
import { SqlSchemaViewer } from './SqlSchemaViewer';
import { SqlWorkbenchPanel } from './components/SqlWorkbenchPanel';
import { SqlChallengeDetailCard } from './components/SqlChallengeDetailCard';
import { SqlOutputDeck, type SqlOutputTab } from './components/SqlOutputDeck';
import { useSqlArena } from './hooks/useSqlArena';

export interface SqlArenaProps {
  initialChallengeId?: string | null;
  onBackToCompanyTrack?: () => void;
  companyId?: string | null;
  companyContextName?: string;
  onProgressUpdated?: () => void;
}

type LeftPaneTab = 'task' | 'tables' | 'schema';

export const SqlArena: React.FC<SqlArenaProps> = ({
  initialChallengeId,
  onBackToCompanyTrack,
  companyId,
  companyContextName,
  onProgressUpdated
}) => {
  const {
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
    syncStatus,
    lastSavedTime,
    isSavingDraft,
    handleSelectChallenge,
    handleRun,
    handleRunScratch,
    handleRunExplain,
    handleReset,
    handleRestorePassedSql,
    handleSaveDraft,
    handleInsertIdentifier,
    refreshDatabaseExplorer
  } = useSqlArena({ initialChallengeId, companyId, companyContextName, onProgressUpdated });

  const [leftTab, setLeftTab] = useState<LeftPaneTab>('task');
  const [outputTab, setOutputTab] = useState<SqlOutputTab>('result');

  useEffect(() => {
    if (result) {
      setOutputTab(result.success && result.diff && !result.diff.isMatched ? 'diff' : 'result');
    }
  }, [result]);

  useEffect(() => {
    if (scratchResult) setOutputTab('scratch');
  }, [scratchResult]);

  const isTutorOpen = usePracticeTutorStore((s) => s.isOpen);
  const toggleOpen = usePracticeTutorStore((s) => s.toggleOpen);
  const rightDockTab = usePracticeTutorStore((s) => s.rightDockTab);
  const setRightDockTab = usePracticeTutorStore((s) => s.setRightDockTab);
  const isCopilotStealth = usePracticeTutorStore((s) => s.isCopilotStealth);
  const exitStealthMode = usePracticeTutorStore((s) => s.exitStealthMode);
  const tutorWidthPx = usePracticeTutorStore((s) => s.tutorWidthPx);
  const whiteboardWidthPx = usePracticeTutorStore((s) => s.whiteboardWidthPx);
  const isWhiteboardExpanded = usePracticeTutorStore((s) => s.isWhiteboardExpanded);
  const setPanelWidth = usePracticeTutorStore((s) => s.setPanelWidth);

  const { isConnected: isVoiceConnected, isError: isVoiceError } = usePracticeVoice();
  const workspaceGridRef = useRef<HTMLDivElement | null>(null);
  const { containerWidth, isDesktopLg } = useWorkbenchViewport(workspaceGridRef);

  const isDockVisible = isTutorOpen && !isCopilotStealth;
  const isDockInline = isDockVisible && isDesktopLg;

  const gridTracks = useMemo(
    () =>
      computeTwoColumnWorkbenchTracks({
        viewportWidth: containerWidth,
        isDockVisible: isDockInline,
        rightDockTab,
        isWhiteboardExpanded,
        tutorWidthPx,
        whiteboardWidthPx
      }),
    [containerWidth, isDockInline, rightDockTab, isWhiteboardExpanded, tutorWidthPx, whiteboardWidthPx]
  );

  const handleSelectDockTab = (tab: 'tutor' | 'whiteboard') => {
    if (isCopilotStealth) {
      exitStealthMode(tab);
      return;
    }
    if (isDockVisible && rightDockTab === tab) {
      toggleOpen(false);
    } else {
      setRightDockTab(tab);
      toggleOpen(true);
    }
  };

  const dockHeaderSlot = isCopilotStealth ? (
    <button
      type="button"
      onClick={() => exitStealthMode('tutor')}
      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold border transition cursor-pointer shadow-2xs shrink-0 ${
        isVoiceError
          ? 'bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100'
          : isVoiceConnected
          ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
          : 'bg-pastel-rose text-pastel-accentRoseText border-pastel-accentRose/40 hover:bg-[#B5433E] hover:text-white'
      }`}
      title="Вернуть панель AI-Напарника из тихого режима"
    >
      <Radio className="w-3.5 h-3.5" />
      <span>{isVoiceError ? 'Ошибка связи' : isVoiceConnected ? 'AI в эфире' : 'Вернуть AI'}</span>
    </button>
  ) : (
    <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-pastel-border gap-0.5 shrink-0">
      <button
        type="button"
        onClick={() => handleSelectDockTab('tutor')}
        aria-label="Открыть AI-Напарника"
        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
          isDockVisible && rightDockTab === 'tutor'
            ? 'bg-[#B5433E] text-white shadow-2xs'
            : 'text-slate-700 hover:text-slate-950'
        }`}
      >
        <Bot className="w-3.5 h-3.5" />
        <span className="hidden lg:inline">Напарник</span>
      </button>

      <button
        type="button"
        onClick={() => handleSelectDockTab('whiteboard')}
        aria-label="Открыть Доску ИИ"
        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
          isDockVisible && rightDockTab === 'whiteboard'
            ? 'bg-[#B5433E] text-white shadow-2xs'
            : 'text-slate-700 hover:text-slate-950'
        }`}
      >
        <Sparkles className="w-3.5 h-3.5" />
        <span className="hidden lg:inline">Доска</span>
      </button>
    </div>
  );

  const sqlCapabilities: PracticeCopilotCapabilities = useMemo(
    () => ({
      canInsertToEditor: true,
      onInsertToEditor: (code, language) => {
        if (String(language).toLowerCase() === 'mermaid') return;
        setEditorSql((prev) =>
          !prev.trim() || prev.trim() === (activeChallenge?.initialEditorSql || '').trim()
            ? code
            : `${prev.trimEnd()}\n\n-- Фрагмент с Доски ИИ:\n${code}`
        );
      },
      showIdeBridge: false,
      showPersonasAndHints: true,
      showBugRoleSwitcher: false,
      showVerifyDiagnosis: false
    }),
    [activeChallenge?.initialEditorSql, setEditorSql]
  );

  const gridTemplateColumns = isDockInline
    ? `${gridTracks.primaryTrack} ${WORKBENCH_BOUNDS.SASH_WIDTH_PX}px var(--copilot-w)`
    : gridTracks.primaryTrack;

  if (isLoadingChallenges) {
    return (
      <div className="flex flex-col items-center justify-center flex-1 min-h-[60vh] space-y-3 bg-pastel-bg">
        <div className="w-10 h-10 border-4 border-pastel-accentRose/30 border-t-pastel-accentRose rounded-full animate-spin" />
        <p className="text-sm text-pastel-muted font-medium">Загрузка SQL-песочницы...</p>
      </div>
    );
  }

  if (loadError || !activeChallenge) {
    return (
      <div className="flex flex-col items-center justify-center flex-1 min-h-[60vh] p-6 text-center bg-pastel-bg">
        <AlertCircle className="w-10 h-10 text-rose-500 mb-3" />
        <p className="text-sm font-bold text-pastel-text">Не удалось загрузить PostgreSQL WASM Арену</p>
        <p className="text-xs text-pastel-muted mt-1">{loadError || 'Список задач пуст'}</p>
        {onBackToCompanyTrack && (
          <button
            type="button"
            onClick={onBackToCompanyTrack}
            className="mt-4 px-4 py-2 rounded-xl bg-white border border-pastel-border text-xs font-bold text-pastel-text cursor-pointer"
          >
            Назад к профилю компании
          </button>
        )}
      </div>
    );
  }

  const leftTabs: Array<{ id: LeftPaneTab; label: string; icon: React.ReactNode }> = [
    { id: 'task', label: 'Задача', icon: <BookOpen className="w-3.5 h-3.5" /> },
    { id: 'tables', label: `Таблицы БД (${sqlTables.length})`, icon: <Table2 className="w-3.5 h-3.5" /> },
    { id: 'schema', label: 'DDL / Seed', icon: <FileCode2 className="w-3.5 h-3.5" /> }
  ];

  return (
    <div className="flex flex-col flex-1 min-h-0 h-full overflow-hidden bg-pastel-bg text-pastel-text font-sans">
      <SqlArenaHeader
        challenges={visibleChallenges}
        activeChallenge={activeChallenge}
        onSelectChallenge={handleSelectChallenge}
        solvedIds={solvedIds}
        draftIds={draftIds}
        companyId={companyId}
        companyContextName={companyContextName}
        companyScope={companyScope}
        onChangeCompanyScope={setCompanyScope}
        totalCatalogCount={allChallenges.length}
        onBackToCompanyTrack={onBackToCompanyTrack}
        dockHeaderSlot={dockHeaderSlot}
      />

      <div
        ref={workspaceGridRef}
        data-testid="sql-workbench-grid"
        style={isDesktopLg ? ({ '--copilot-w': gridTracks.copilotTrack, gridTemplateColumns } as React.CSSProperties) : undefined}
        className="flex-1 min-h-0 flex lg:grid overflow-hidden relative"
      >
        <div className="flex-1 min-w-0 h-full min-h-0 overflow-y-auto lg:overflow-hidden p-2.5 sm:p-3.5">
          <div className="lg:h-full min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3.5">
            <div className="lg:col-span-5 flex flex-col min-h-[260px] lg:min-h-0 bg-white/90 border border-pastel-border rounded-2xl overflow-hidden shadow-xs">
              <div className="shrink-0 bg-pastel-bg/80 border-b border-pastel-border px-2.5 pt-2 flex items-center gap-1 overflow-x-auto">
                {leftTabs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setLeftTab(t.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-t-xl text-xs font-bold border-b-2 transition cursor-pointer whitespace-nowrap ${
                      leftTab === t.id
                        ? 'border-pastel-accentRose text-pastel-accentRoseText bg-white'
                        : 'border-transparent text-pastel-muted hover:text-pastel-text'
                    }`}
                  >
                    {t.icon}
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3.5">
                {leftTab === 'task' && (
                  <SqlChallengeDetailCard
                    challenge={activeChallenge}
                    isSolved={solvedIds.has(activeChallenge.id)}
                  />
                )}
                {leftTab === 'tables' && (
                  <SqlDatabaseExplorer
                    tables={sqlTables}
                    isLoading={isInspectingDb}
                    error={dbInspectError}
                    onRefresh={() => void refreshDatabaseExplorer(activeChallenge)}
                    onInsertIdentifier={handleInsertIdentifier}
                    onQuickPreviewTable={(tbl) => {
                      const q = `SELECT * FROM "${tbl}" LIMIT 50;`;
                      setEditorSql(q);
                      void handleRunScratch(q);
                    }}
                  />
                )}
                {leftTab === 'schema' && (
                  <SqlSchemaViewer
                    schemaSql={activeChallenge.schemaSql}
                    seedSql={activeChallenge.seedSql}
                  />
                )}
              </div>
            </div>

            <div className="lg:col-span-7 flex flex-col min-h-0 gap-3">
              <div className="flex-1 min-h-[220px] flex flex-col">
                <SqlWorkbenchPanel
                  editorSql={editorSql}
                  onEditorSqlChange={setEditorSql}
                  onRun={() => void handleRun()}
                  onRunScratch={() => void handleRunScratch()}
                  onRunExplain={() => void handleRunExplain()}
                  onReset={handleReset}
                  onSaveDraft={() => void handleSaveDraft()}
                  onRestorePassedSql={handleRestorePassedSql}
                  passedSql={passedSql}
                  syncStatus={syncStatus}
                  lastSavedTime={lastSavedTime}
                  isSavingDraft={isSavingDraft}
                  isExecuting={isExecuting}
                  isScratchExecuting={isScratchExecuting}
                  sqlTables={sqlTables}
                  onAskTutor={() => handleSelectDockTab('tutor')}
                />
              </div>

              <SqlOutputDeck
                outputTab={outputTab}
                onChangeOutputTab={setOutputTab}
                result={result}
                scratchResult={scratchResult}
              />
            </div>
          </div>
        </div>

        {isDockInline && (
          <WorkbenchDragSplitter
            edge="right"
            label={rightDockTab === 'whiteboard' ? 'Изменить ширину Доски ИИ' : 'Изменить ширину AI-Напарника'}
            minWidth={WORKBENCH_BOUNDS.MIN_COPILOT_WIDTH_PX}
            maxWidth={gridTracks.maxCopilotPx}
            currentWidth={gridTracks.resolvedCopilotPx}
            onPreviewWidth={(px) => workspaceGridRef.current?.style.setProperty('--copilot-w', `${px}px`)}
            onCommitWidth={(px) => setPanelWidth(rightDockTab, px, containerWidth)}
            onResetWidth={() =>
              setPanelWidth(
                rightDockTab,
                rightDockTab === 'whiteboard'
                  ? WORKBENCH_BOUNDS.DEFAULT_WHITEBOARD_WIDTH_PX
                  : WORKBENCH_BOUNDS.DEFAULT_TUTOR_WIDTH_PX,
                containerWidth
              )
            }
            testId="sql-copilot-drag-splitter"
          />
        )}

        <PracticeCopilotDock capabilities={sqlCapabilities} />
      </div>
    </div>
  );
};

export default SqlArena;
