import React from 'react';
import { Database } from 'lucide-react';

export interface SqlDataGridProps {
  columns: string[];
  rows: Record<string, any>[];
  rowCells?: unknown[][];
  columnTypes?: Record<string, string>;
  emptyMessage?: string;
}

function formatSqlCellValue(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (val instanceof Date) {
    const iso = val.toISOString();
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.replace('T', ' ').slice(0, 19);
  }
  if (typeof val === 'object') {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  return String(val);
}

export const SqlDataGrid: React.FC<SqlDataGridProps> = ({
  columns,
  rows,
  rowCells,
  columnTypes,
  emptyMessage = 'Запрос выполнен успешно, но вернул 0 строк.'
}) => {
  if (!columns || columns.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center p-6 text-slate-500 text-xs">
        <Database className="w-6 h-6 mb-2 text-slate-600" />
        <p>{emptyMessage}</p>
      </div>
    );
  }

  const colTotalCounts = new Map<string, number>();
  for (const col of columns) {
    const k = String(col).toLowerCase();
    colTotalCounts.set(k, (colTotalCounts.get(k) || 0) + 1);
  }
  const colSeenCounts = new Map<string, number>();
  const rowCount = rowCells ? rowCells.length : rows.length;

  return (
    <div className="overflow-x-auto border border-slate-800 rounded-xl bg-slate-950">
      <table className="w-full text-left border-collapse text-xs font-mono">
        <thead>
          <tr className="bg-slate-900 border-b border-slate-800 text-slate-300">
            <th className="py-2 px-3 border-r border-slate-800/80 text-slate-500 font-semibold w-10 text-center">
              #
            </th>
            {columns.map((col, idx) => {
              const lower = String(col).toLowerCase();
              const isDup = (colTotalCounts.get(lower) || 0) > 1;
              const seen = (colSeenCounts.get(lower) || 0) + 1;
              colSeenCounts.set(lower, seen);
              return (
                <th
                  key={`${col}_${idx}`}
                  className="py-2 px-3 border-r border-slate-800/80 font-bold tracking-tight text-blue-300 whitespace-nowrap"
                >
                  <span>{col}</span>
                  {isDup && (
                    <span className="ml-1 text-[10px] font-semibold text-amber-400/90">
                      #{seen}
                    </span>
                  )}
                  {columnTypes?.[col] && (
                    <span className="ml-1.5 text-[10px] font-normal uppercase text-slate-500">
                      {columnTypes[col]}
                    </span>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800/60">
          {rowCount === 0 ? (
            <tr>
              <td
                colSpan={columns.length + 1}
                className="py-5 px-4 text-center text-slate-500 font-sans italic"
              >
                {emptyMessage}
              </td>
            </tr>
          ) : (
            Array.from({ length: rowCount }).map((_, rowIdx) => {
              const tuple = rowCells?.[rowIdx];
              const rowObj = rows[rowIdx] || {};
              return (
                <tr
                  key={rowIdx}
                  className="hover:bg-slate-900/70 transition-colors"
                >
                  <td className="py-2 px-3 border-r border-slate-800/60 text-slate-600 text-center select-none tabular-nums">
                    {rowIdx + 1}
                  </td>
                  {columns.map((col, colIdx) => {
                    const val = tuple ? tuple[colIdx] : rowObj[col];
                  const isNull = val === null || val === undefined;
                  const isNumeric = typeof val === 'number' || typeof val === 'bigint';
                  const formatted = formatSqlCellValue(val);

                  return (
                    <td
                      key={`${rowIdx}_${colIdx}`}
                      className={`py-2 px-3 border-r border-slate-800/60 whitespace-nowrap max-w-[260px] truncate ${
                        isNull
                          ? 'text-slate-600 italic'
                          : isNumeric
                          ? 'text-emerald-300 text-right tabular-nums'
                          : 'text-slate-200'
                      }`}
                      title={formatted}
                    >
                      {isNull ? (
                        <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[10px]">
                          NULL
                        </span>
                      ) : (
                        formatted
                      )}
                    </td>
                  );
                })}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
};
