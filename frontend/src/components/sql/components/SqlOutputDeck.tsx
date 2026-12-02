import React from 'react';
import { ChevronRight, Database, GitCompare, Terminal } from 'lucide-react';
import { SqlExecutionResult } from '@interview-prep/shared';
import type { SqlScratchResult } from '../../../services/sql/pgliteExecutionEngine';
import { SqlDataGrid } from '../SqlDataGrid';
import { SqlDiffViewer } from '../SqlDiffViewer';

export type SqlOutputTab = 'result' | 'diff' | 'scratch';

export interface SqlOutputDeckProps {
  outputTab: SqlOutputTab;
  onChangeOutputTab: (tab: SqlOutputTab) => void;
  result: SqlExecutionResult | null;
  scratchResult: SqlScratchResult | null;
}

export const SqlOutputDeck: React.FC<SqlOutputDeckProps> = ({
  outputTab,
  onChangeOutputTab,
  result,
  scratchResult
}) => {
  return (
    <div className="h-[44%] min-h-[190px] flex flex-col bg-slate-950 border border-slate-800 rounded-2xl overflow-hidden shadow-xs">
      <div className="shrink-0 bg-slate-900/90 border-b border-slate-800 px-3 py-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onChangeOutputTab('result')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
              outputTab === 'result' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Database className="w-3.5 h-3.5 text-emerald-400" />
            Результат {result?.success ? `(${result.rowCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => onChangeOutputTab('diff')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
              outputTab === 'diff' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5 text-amber-400" />
            Diff {result?.diff ? (result.diff.isMatched ? '✓' : '!') : ''}
          </button>
          <button
            type="button"
            onClick={() => onChangeOutputTab('scratch')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
              outputTab === 'scratch' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Terminal className="w-3.5 h-3.5 text-indigo-400" />
            Scratch / EXPLAIN
          </button>
        </div>

        {result?.success && (
          <span className="text-[11px] font-mono text-slate-400">{result.executionTimeMs} мс</span>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3">
        {outputTab === 'result' && (
          <>
            {!result && (
              <div className="h-full flex flex-col items-center justify-center text-slate-500 text-xs text-center p-4">
                <ChevronRight className="w-5 h-5 mb-1 text-slate-600" />
                Нажмите <b>Проверить SQL</b> (или <code className="font-mono">Ctrl+Enter</code>) для сверки результата с эталоном.
              </div>
            )}
            {result && !result.success && (
              <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs font-mono text-rose-200 whitespace-pre-wrap">
                {result.error || 'Ошибка выполнения SQL'}
              </div>
            )}
            {result && result.success && (
              <SqlDataGrid
                columns={result.columns}
                rows={result.rows}
                rowCells={result.rowCells}
              />
            )}
          </>
        )}

        {outputTab === 'diff' && (
          <>
            {result?.diff ? (
              <SqlDiffViewer diff={result.diff} />
            ) : (
              <div className="p-6 text-center text-xs text-slate-500">
                Запустите проверку SQL, чтобы увидеть сравнение строк с эталоном.
              </div>
            )}
          </>
        )}

        {outputTab === 'scratch' && (
          <>
            {!scratchResult && (
              <div className="p-6 text-center text-xs text-slate-500">
                Кнопка <b>Scratch</b> выполняет ваш SQL в изолированной транзакции{' '}
                <code className="font-mono text-slate-400">BEGIN...ROLLBACK</code>, а{' '}
                <b>EXPLAIN</b> строит реальный план <code className="font-mono text-slate-400">PostgreSQL 16</code>.
              </div>
            )}
            {scratchResult?.error && (
              <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs font-mono text-rose-200 whitespace-pre-wrap">
                {scratchResult.error}
              </div>
            )}
            {scratchResult && !scratchResult.error && scratchResult.mode === 'explain' && (
              <pre className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 text-xs font-mono text-emerald-300 whitespace-pre-wrap overflow-x-auto">
                {scratchResult.explainLines.join('\n')}
              </pre>
            )}
            {scratchResult && !scratchResult.error && scratchResult.mode === 'scratch' && (
              <SqlDataGrid
                columns={scratchResult.columns}
                rows={scratchResult.rows}
                rowCells={scratchResult.rowCells}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
};
