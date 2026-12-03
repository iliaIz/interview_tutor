import React, { useMemo, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { PostgreSQL, sql } from '@codemirror/lang-sql';
import { Bot, Check, Cloud, Database, History, Loader2, Play, RotateCcw, Save, Terminal, Zap } from 'lucide-react';
import type { TutorSqlTableSummary } from '@interview-prep/shared/tutor';
import { luxuryPastelTheme } from '../../practice/editorTheme';
import { useSelectionFocusStore } from '../../../store/useSelectionFocusStore';
import type { DraftSyncStatus } from '../../../hooks/useDraftAutosave';
import { NativeModalDialog } from '../../shared/NativeModalDialog';

export interface SqlWorkbenchPanelProps {
  editorSql: string;
  onEditorSqlChange: (value: string) => void;
  onRun: () => void;
  onRunScratch?: () => void;
  onRunExplain?: () => void;
  onReset: () => void;
  onSaveDraft?: () => Promise<boolean> | boolean | void;
  onRestorePassedSql?: () => void;
  passedSql?: string | null;
  syncStatus?: DraftSyncStatus;
  lastSavedTime?: string | null;
  isSavingDraft?: boolean;
  isExecuting: boolean;
  isScratchExecuting?: boolean;
  sqlTables?: TutorSqlTableSummary[];
  onAskTutor?: () => void;
}

export const SqlWorkbenchPanel: React.FC<SqlWorkbenchPanelProps> = ({
  editorSql,
  onEditorSqlChange,
  onRun,
  onRunScratch,
  onRunExplain,
  onReset,
  onSaveDraft,
  onRestorePassedSql,
  passedSql,
  syncStatus = 'saved',
  lastSavedTime = null,
  isSavingDraft = false,
  isExecuting,
  isScratchExecuting = false,
  sqlTables = [],
  onAskTutor
}) => {
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [manualSaveBanner, setManualSaveBanner] = useState(false);
  const showRestorePassed = Boolean(passedSql && onRestorePassedSql && editorSql.trim() !== passedSql.trim());

  const sqlExtensions = useMemo(() => {
    const schema: Record<string, string[]> = {};
    for (const table of sqlTables) {
      schema[table.name] = table.columns.map((c) => c.name);
    }
    return [
      sql({
        dialect: PostgreSQL,
        schema,
        upperCaseKeywords: true
      })
    ];
  }, [sqlTables]);

  return (
    <div
      className="flex flex-col flex-1 min-h-0 bg-white border border-pastel-border rounded-2xl overflow-hidden shadow-xs"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !isExecuting) {
          e.preventDefault();
          onRun();
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && onSaveDraft) {
          e.preventDefault();
          void Promise.resolve(onSaveDraft()).then((ok) => {
            if (ok !== false) {
              setManualSaveBanner(true);
              setTimeout(() => setManualSaveBanner(false), 1800);
            }
          });
        }
      }}
    >
      {/* Toolbar */}
      <div className="shrink-0 bg-pastel-bg/80 border-b border-pastel-border px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-pastel-text">
          <Database className="w-3.5 h-3.5 text-emerald-600" />
          <span>query.sql</span>
          <span className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
            Ctrl+Enter
          </span>
          <span className="hidden md:inline-flex items-center gap-1 text-[10px] font-semibold">
            {manualSaveBanner ? (
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <Check className="w-3 h-3" />
                Сохранено (Ctrl+S)
              </span>
            ) : syncStatus === 'saving' || isSavingDraft ? (
              <span className="inline-flex items-center gap-1 text-amber-700">
                <Loader2 className="w-3 h-3 animate-spin" />
                Сохранение...
              </span>
            ) : syncStatus === 'local_only' ? (
              <span className="inline-flex items-center gap-1 text-amber-700" title="Черновик сохранён локально в браузере">
                <Cloud className="w-3 h-3" />
                Локально
              </span>
            ) : syncStatus === 'dirty' ? (
              <span className="text-pastel-muted">Несохранено...</span>
            ) : lastSavedTime ? (
              <span className="inline-flex items-center gap-1 text-emerald-700" title="Черновик синхронизирован с сервером">
                <Check className="w-3 h-3" />
                Сохранено {lastSavedTime}
              </span>
            ) : null}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onAskTutor && (
            <button
              type="button"
              onClick={onAskTutor}
              className="px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 border border-purple-200 text-xs font-bold flex items-center gap-1 hover:bg-purple-100 transition cursor-pointer"
              title="Открыть Socratic AI-Напарника"
            >
              <Bot className="w-3.5 h-3.5" />
              Напарник
            </button>
          )}
          {showRestorePassed && (
            <button
              type="button"
              onClick={onRestorePassedSql}
              disabled={isExecuting || isScratchExecuting}
              title="Отменить черновик и вернуть последнее зачтённое решение"
              className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer disabled:opacity-40 flex items-center gap-1 transition"
            >
              <History className="w-3 h-3" />
              Вернуть принятый SQL
            </button>
          )}
          {onSaveDraft && (
            <button
              type="button"
              onClick={onSaveDraft}
              disabled={isExecuting || isScratchExecuting || isSavingDraft}
              title="Сохранить черновик сейчас (Ctrl+S)"
              className="px-2.5 py-1 rounded-lg bg-white border border-pastel-border text-xs font-semibold text-pastel-text hover:bg-slate-50 cursor-pointer disabled:opacity-40 flex items-center gap-1 transition"
            >
              <Save className="w-3 h-3" />
              <span className="hidden xl:inline">Сохранить</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            disabled={isExecuting || isScratchExecuting}
            className="px-2.5 py-1 rounded-lg bg-white border border-pastel-border text-xs font-semibold text-pastel-muted hover:text-pastel-text cursor-pointer disabled:opacity-40 flex items-center gap-1 transition"
          >
            <RotateCcw className="w-3 h-3" />
            Сброс
          </button>
          {onRunScratch && (
            <button
              type="button"
              onClick={onRunScratch}
              disabled={isExecuting || isScratchExecuting}
              title="Выполнить как песочницу (BEGIN...ROLLBACK, не меняет БД проверки)"
              className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-xs font-bold text-indigo-700 hover:bg-indigo-100 cursor-pointer disabled:opacity-40 flex items-center gap-1 transition"
            >
              <Terminal className="w-3 h-3" />
              Scratch
            </button>
          )}
          {onRunExplain && (
            <button
              type="button"
              onClick={onRunExplain}
              disabled={isExecuting || isScratchExecuting}
              title="Построить реальный план EXPLAIN (ANALYZE, BUFFERS)"
              className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer disabled:opacity-40 flex items-center gap-1 transition"
            >
              <Zap className="w-3 h-3 text-amber-500" />
              EXPLAIN
            </button>
          )}
          <button
            type="button"
            onClick={onRun}
            disabled={isExecuting || isScratchExecuting}
            className="px-3.5 py-1 rounded-lg bg-gradient-to-r from-pastel-accentRose to-pink-500 hover:opacity-95 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50 flex items-center gap-1.5 transition"
          >
            <Play className="w-3 h-3 fill-current" />
            {isExecuting ? 'Выполняется...' : 'Проверить SQL'}
          </button>
        </div>
      </div>

      {/* CodeMirror 6 PostgreSQL 16 Editor */}
      <div className="flex-1 min-h-[160px] overflow-hidden text-sm [&_.cm-theme]:h-full [&_.cm-editor]:h-full [&_.cm-scroller]:overflow-auto">
        <CodeMirror
          value={editorSql}
          height="100%"
          minHeight="160px"
          className="h-full"
          theme={luxuryPastelTheme}
          extensions={sqlExtensions}
          basicSetup={{
            lineNumbers: true,
            foldGutter: true,
            highlightActiveLine: true,
            autocompletion: true,
            closeBrackets: true
          }}
          onUpdate={(viewUpdate) => {
            if (viewUpdate.selectionSet) {
              const main = viewUpdate.state.selection.main;
              if (!main.empty) {
                const doc = viewUpdate.state.doc;
                const text = doc.sliceString(main.from, main.to).trim();
                if (text.length >= 2) {
                  const startLine = doc.lineAt(main.from).number;
                  const endLine = doc.lineAt(main.to).number;
                  useSelectionFocusStore.getState().setFocus({
                    zone: 'code',
                    text,
                    fileName: 'query.sql',
                    language: 'sql',
                    startLine: Math.min(startLine, endLine),
                    endLine: Math.max(startLine, endLine),
                    timestamp: Date.now()
                  });
                }
              }
            }
          }}
          onChange={(val) => onEditorSqlChange(val)}
        />
      </div>

      <NativeModalDialog
        isOpen={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        ariaLabel="Подтверждение сброса SQL-запроса"
        panelClassName="relative w-full max-w-md rounded-2xl bg-white border border-pastel-border p-5 shadow-2xl"
      >
        <h3 className="text-base font-extrabold text-pastel-text">Сбросить запрос в query.sql?</h3>
        <p className="mt-1.5 text-xs text-pastel-muted leading-relaxed">
          Текущий код в редакторе будет заменён на стартовый шаблон задачи.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setConfirmResetOpen(false)}
            className="px-3.5 py-1.5 rounded-xl border border-pastel-border text-xs font-bold text-pastel-muted hover:text-pastel-text cursor-pointer"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirmResetOpen(false);
              onReset();
            }}
            className="px-3.5 py-1.5 rounded-xl bg-pastel-accentRose text-white text-xs font-bold cursor-pointer hover:opacity-95"
          >
            Сбросить
          </button>
        </div>
      </NativeModalDialog>
    </div>
  );
};
