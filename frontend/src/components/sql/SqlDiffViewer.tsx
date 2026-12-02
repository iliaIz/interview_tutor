import React from 'react';
import { SqlResultDiff } from '@interview-prep/shared';
import { AlertTriangle, CheckCircle2, ArrowRightLeft } from 'lucide-react';
import { SqlDataGrid } from './SqlDataGrid';

export interface SqlDiffViewerProps {
  diff: SqlResultDiff;
}

function collectColumns(rows: Record<string, any>[], fallbackCols: string[]): string[] {
  if (rows.length === 0) return fallbackCols;
  return Array.from(new Set([...fallbackCols, ...Object.keys(rows[0])]));
}

export const SqlDiffViewer: React.FC<SqlDiffViewerProps> = ({ diff }) => {
  if (diff.isMatched) {
    return (
      <div className="p-4 rounded-xl bg-emerald-950/30 border border-emerald-500/30 flex items-center gap-3">
        <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
        <div>
          <h4 className="text-sm font-bold text-emerald-300">Полное совпадение с эталоном!</h4>
          <p className="text-xs text-emerald-400/80">
            Все {diff.expectedRowCount} строк и все колонки идентичны ожидаемому набору данных.
          </p>
        </div>
      </div>
    );
  }

  const missingCols = diff.expectedColumns.length > 0
    ? diff.expectedColumns
    : collectColumns(diff.missingRows, []);
  const unexpectedCols = diff.actualColumns.length > 0
    ? diff.actualColumns
    : collectColumns(diff.unexpectedRows, []);

  return (
    <div className="space-y-4">
      {/* Status Banner */}
      <div className="p-3.5 rounded-xl bg-rose-950/30 border border-rose-500/30 flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
        <div className="space-y-1 text-xs">
          <h4 className="text-sm font-bold text-rose-300">Обнаружены расхождения с эталонным ответом</h4>
          {diff.columnMismatch && (
            <p className="text-rose-200/90">
              Колонки не совпадают. Ожидались:{' '}
              <code className="bg-rose-950 px-1.5 py-0.5 rounded font-mono text-emerald-300">
                [{diff.expectedColumns.join(', ')}]
              </code>
              , получены:{' '}
              <code className="bg-rose-950 px-1.5 py-0.5 rounded font-mono text-rose-300">
                [{diff.actualColumns.join(', ')}]
              </code>
            </p>
          )}
          {diff.expectedRowCount !== diff.actualRowCount && (
            <p className="text-amber-300">
              Количество строк: ожидалось <b>{diff.expectedRowCount}</b>, получено <b>{diff.actualRowCount}</b>.
            </p>
          )}
          {diff.orderMismatch && (
            <p className="text-amber-300 flex items-center gap-1.5">
              <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" />
              Набор строк совпал, но нарушен порядок сортировки (<code className="font-mono">ORDER BY</code>).
            </p>
          )}
        </div>
      </div>

      {/* Missing rows grid */}
      {diff.missingRows.length > 0 && (
        <div className="space-y-1.5">
          <h5 className="text-xs font-bold text-amber-300 flex items-center justify-between">
            <span>Пропущенные эталонные строки ({diff.missingRows.length})</span>
            {diff.missingRows.length > 10 && (
              <span className="text-[11px] text-slate-400 font-normal">показаны первые 10</span>
            )}
          </h5>
          <SqlDataGrid
            columns={missingCols}
            rows={diff.missingRows.slice(0, 10)}
            rowCells={diff.missingRowCells?.slice(0, 10)}
          />
        </div>
      )}

      {/* Unexpected extra rows grid */}
      {diff.unexpectedRows.length > 0 && (
        <div className="space-y-1.5">
          <h5 className="text-xs font-bold text-rose-300 flex items-center justify-between">
            <span>Лишние строки в вашем результате ({diff.unexpectedRows.length})</span>
            {diff.unexpectedRows.length > 10 && (
              <span className="text-[11px] text-slate-400 font-normal">показаны первые 10</span>
            )}
          </h5>
          <SqlDataGrid
            columns={unexpectedCols}
            rows={diff.unexpectedRows.slice(0, 10)}
            rowCells={diff.unexpectedRowCells?.slice(0, 10)}
          />
        </div>
      )}
    </div>
  );
};
