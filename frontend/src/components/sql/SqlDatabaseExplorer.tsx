import React, { useEffect, useMemo, useState } from 'react';
import { Database, KeyRound, Link2, Play, Plus, RefreshCw, Table2 } from 'lucide-react';
import type { TutorSqlTableSummary } from '@interview-prep/shared/tutor';
import { SqlDataGrid } from './SqlDataGrid';

export interface SqlDatabaseExplorerProps {
  tables: TutorSqlTableSummary[];
  isLoading?: boolean;
  error?: string | null;
  onRefresh?: () => void;
  onInsertIdentifier?: (identifier: string) => void;
  onQuickPreviewTable?: (tableName: string) => void;
}

export const SqlDatabaseExplorer: React.FC<SqlDatabaseExplorerProps> = ({
  tables,
  isLoading = false,
  error = null,
  onRefresh,
  onInsertIdentifier,
  onQuickPreviewTable
}) => {
  const [selectedTableName, setSelectedTableName] = useState<string>('');

  useEffect(() => {
    if (tables.length === 0) {
      setSelectedTableName('');
      return;
    }
    const stillExists = tables.some((t) => t.name === selectedTableName);
    if (!stillExists) {
      setSelectedTableName(tables[0].name);
    }
  }, [tables, selectedTableName]);

  const activeTable = useMemo(
    () => tables.find((t) => t.name === selectedTableName) || tables[0] || null,
    [tables, selectedTableName]
  );

  const columnTypes = useMemo(() => {
    if (!activeTable) return undefined;
    const map: Record<string, string> = {};
    for (const c of activeTable.columns) {
      map[c.name] = c.dataType
        .replace('character varying', 'varchar')
        .replace('timestamp without time zone', 'timestamp');
    }
    return map;
  }, [activeTable]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-8 text-xs text-slate-400 gap-2">
        <RefreshCw className="w-4 h-4 animate-spin text-pastel-accentRose" />
        Загружаем таблицы из PostgreSQL 16 (WASM)...
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 space-y-2">
        <p className="font-bold">Не удалось прочитать таблицы PGlite:</p>
        <p className="font-mono">{error}</p>
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 font-bold cursor-pointer hover:bg-rose-100 transition"
          >
            Повторить интроспекцию
          </button>
        )}
      </div>
    );
  }

  if (!activeTable) {
    return (
      <div className="p-6 text-center text-xs text-slate-400">
        Таблицы для текущей задачи пока не созданы.
      </div>
    );
  }

  const columnsList = activeTable.columns.map((c) => c.name);
  const sampleRows = activeTable.sampleRows || [];

  return (
    <div className="space-y-3">
      {/* Table selector pills */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Таблицы базы данных">
          {tables.map((tbl) => {
            const isActive = tbl.name === activeTable.name;
            return (
              <button
                key={tbl.name}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setSelectedTableName(tbl.name)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold transition cursor-pointer border ${
                  isActive
                    ? 'bg-pastel-accentRose/15 border-pastel-accentRose/40 text-pastel-accentRose shadow-2xs'
                    : 'bg-white border-pastel-border text-pastel-muted hover:text-pastel-text hover:bg-slate-50'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                <span className="font-mono">{tbl.name}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                    isActive ? 'bg-white text-pastel-accentRose' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {tbl.rowCount}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          {onInsertIdentifier && (
            <button
              type="button"
              onClick={() => onInsertIdentifier(activeTable.name)}
              title={`Вставить ${activeTable.name} в редактор`}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-pastel-border text-[11px] font-semibold text-pastel-text hover:border-pastel-accentRose/50 cursor-pointer transition"
            >
              <Plus className="w-3 h-3 text-pastel-accentRose" />
              <span className="font-mono">{activeTable.name}</span>
            </button>
          )}
          {onQuickPreviewTable && (
            <button
              type="button"
              onClick={() => onQuickPreviewTable(activeTable.name)}
              title={`Выполнить SELECT * FROM ${activeTable.name} LIMIT 50 в Scratch`}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold hover:bg-slate-800 cursor-pointer transition"
            >
              <Play className="w-3 h-3 text-emerald-400" />
              SELECT *
            </button>
          )}
        </div>
      </div>

      {/* Interactive Column Schema Chips */}
      <div className="bg-slate-900/95 border border-slate-800 rounded-xl p-2.5">
        <div className="flex items-center justify-between mb-2 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-300">
            <Database className="w-3.5 h-3.5 text-emerald-400" />
            Колонки таблицы <code className="font-mono text-blue-300">{activeTable.name}</code>
          </span>
          <span className="text-[10px] text-slate-500">Клик по колонке вставляет имя в SQL</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {activeTable.columns.map((col) => (
            <button
              key={col.name}
              type="button"
              onClick={() => onInsertIdentifier?.(col.name)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 hover:border-blue-500/60 text-[11px] font-mono text-slate-200 transition cursor-pointer"
              title={`${col.name} ${col.dataType}${col.nullable ? ' NULL' : ' NOT NULL'}`}
            >
              {col.isPrimaryKey && (
                <span title="PRIMARY KEY" className="inline-flex">
                  <KeyRound className="w-3 h-3 text-amber-400" />
                </span>
              )}
              {col.isForeignKey && (
                <span title="FOREIGN KEY" className="inline-flex">
                  <Link2 className="w-3 h-3 text-indigo-400" />
                </span>
              )}
              <span className="font-semibold text-blue-200">{col.name}</span>
              <span className="text-[10px] text-slate-500">{columnTypes?.[col.name] || col.dataType}</span>
              {col.nullable && <span className="text-[9px] text-amber-400/80 font-sans">NULL</span>}
            </button>
          ))}
        </div>
      </div>

      {/* Live Seeded Table Rows */}
      <SqlDataGrid
        columns={columnsList}
        rows={sampleRows}
        columnTypes={columnTypes}
        emptyMessage={`Таблица ${activeTable.name} не содержит строк.`}
      />

      {activeTable.rowCount > sampleRows.length && (
        <p className="text-[11px] text-pastel-muted text-right">
          Показаны первые {sampleRows.length} из {activeTable.rowCount} строк.
        </p>
      )}
    </div>
  );
};
