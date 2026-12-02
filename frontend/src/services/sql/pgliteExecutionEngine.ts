import { PGlite, types } from '@electric-sql/pglite';
import type { SqlChallenge, SqlExecutionResult } from '@interview-prep/shared';
import type { TutorSqlTableColumn, TutorSqlTableSummary } from '@interview-prep/shared/tutor';
import { evaluateSqlTabularDiff, tuplesToDisplayRecords } from './tableDiffEvaluator';

export interface SqlRunOptions {
  timeoutMs?: number;
}

export interface SqlScratchResult {
  mode: 'scratch' | 'explain';
  columns: string[];
  rows: Record<string, unknown>[];
  rowCells?: unknown[][];
  explainLines: string[];
  executionTimeMs: number;
  error?: string;
}

/**
 * Preserve native PostgreSQL text formatting for DATE, TIMESTAMP, and TIMESTAMPTZ
 * so browser local timezones (e.g. GMT+0300) never shift dates/timestamps by +/- hours.
 */
const SQL_ARENA_PARSERS = {
  [types.DATE]: (val: string) => val,
  [types.TIMESTAMP]: (val: string) => val,
  [types.TIMESTAMPTZ]: (val: string) => val
};

function normalizeSqlCell(value: unknown): unknown {
  if (value instanceof Date) {
    const iso = value.toISOString();
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.replace('T', ' ').slice(0, 19);
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  return value;
}

function normalizeSqlTuples(rows: unknown[][]): unknown[][] {
  return rows.map((row) => row.map(normalizeSqlCell));
}

function formatSqlExecutionError(err: any): string {
  const msg = String(err?.message || 'Ошибка выполнения SQL-запроса в PostgreSQL WASM');
  if (msg.includes('cannot insert multiple commands into a prepared statement')) {
    return 'В режиме «Проверить SQL» поддерживается один итоговый SELECT/WITH запрос. Для нескольких запросов подряд используйте кнопку Scratch.';
  }
  return msg;
}

async function createSeededPGlite(schemaSql: string, seedSql: string): Promise<PGlite> {
  const db = new PGlite({ parsers: SQL_ARENA_PARSERS });
  await db.waitReady;
  if (schemaSql?.trim()) {
    await db.exec(schemaSql);
  }
  if (seedSql?.trim()) {
    await db.exec(seedSql);
  }
  return db;
}

function quotePgIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

function extractLastStatementForExplain(sql: string): string {
  const stripped = sql
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n')
    .trim();
  if (!stripped) return '';
  const parts = stripped
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts[parts.length - 1] || '';
}

async function queryArrayIsolated(
  db: PGlite,
  sql: string,
  timeoutMs?: number
): Promise<{ columns: string[]; tuples: unknown[][] }> {
  await db.exec('BEGIN;');
  try {
    const execPromise = db.query<unknown[]>(sql, [], { rowMode: 'array', parsers: SQL_ARENA_PARSERS });
    const res = timeoutMs
      ? await Promise.race([
          execPromise,
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`PostgreSQL execution timeout (${timeoutMs}ms exceeded).`)), timeoutMs)
          )
        ])
      : await execPromise;
    return {
      columns: res.fields.map((f) => f.name),
      tuples: normalizeSqlTuples(res.rows || [])
    };
  } finally {
    try {
      await db.exec('ROLLBACK;');
    } catch {}
  }
}

export async function executeSqlChallenge(
  challenge: SqlChallenge,
  candidateQuery: string,
  options: SqlRunOptions = {}
): Promise<SqlExecutionResult> {
  const timeoutMs = options.timeoutMs || 8000;
  let db: PGlite | null = null;

  try {
    const trimmedQuery = candidateQuery.trim();
    if (!trimmedQuery) {
      return {
        success: false,
        executionTimeMs: 0,
        rowCount: 0,
        columns: [],
        rows: [],
        rowCells: [],
        error: 'Пустой SQL-запрос. Напишите SELECT выражение перед запуском.'
      };
    }

    db = await createSeededPGlite(challenge.schemaSql, challenge.seedSql);

    const expectedRes = await queryArrayIsolated(db, challenge.expectedQuery);

    const startMs = performance.now();
    const actualRes = await queryArrayIsolated(db, trimmedQuery, timeoutMs);
    const executionTimeMs = Math.round(performance.now() - startMs);

    const diff = evaluateSqlTabularDiff({
      expectedColumns: expectedRes.columns,
      actualColumns: actualRes.columns,
      expectedRows: expectedRes.tuples,
      actualRows: actualRes.tuples,
      orderMatters: challenge.orderMatters
    });

    return {
      success: true,
      executionTimeMs,
      rowCount: actualRes.tuples.length,
      columns: actualRes.columns,
      rows: tuplesToDisplayRecords(actualRes.columns, actualRes.tuples),
      rowCells: actualRes.tuples,
      diff
    };
  } catch (err: any) {
    return {
      success: false,
      executionTimeMs: 0,
      rowCount: 0,
      columns: [],
      rows: [],
      rowCells: [],
      error: formatSqlExecutionError(err)
    };
  } finally {
    if (db) {
      try {
        await db.close();
      } catch {
        // Ignore PGlite close errors
      }
    }
  }
}

export async function previewSqlQuery(
  schemaSql: string,
  seedSql: string,
  query: string
): Promise<{ columns: string[]; rows: Record<string, unknown>[]; rowCells?: unknown[][]; executionTimeMs: number; error?: string }> {
  let db: PGlite | null = null;
  try {
    db = await createSeededPGlite(schemaSql, seedSql);
    const startMs = performance.now();
    const res = await queryArrayIsolated(db, query);
    const executionTimeMs = Math.round(performance.now() - startMs);
    return {
      columns: res.columns,
      rows: tuplesToDisplayRecords(res.columns, res.tuples),
      rowCells: res.tuples,
      executionTimeMs
    };
  } catch (err: any) {
    return {
      columns: [],
      rows: [],
      rowCells: [],
      executionTimeMs: 0,
      error: formatSqlExecutionError(err)
    };
  } finally {
    if (db) {
      try {
        await db.close();
      } catch {}
    }
  }
}

export async function inspectSqlDatabase(
  schemaSql: string,
  seedSql: string,
  rowLimit = 50
): Promise<TutorSqlTableSummary[]> {
  let db: PGlite | null = null;
  try {
    db = await createSeededPGlite(schemaSql, seedSql);

    const tablesRes = await db.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       ORDER BY table_name;`
    );

    const columnsRes = await db.query<{
      table_name: string;
      column_name: string;
      data_type: string;
      is_nullable: string;
    }>(
      `SELECT table_name, column_name, data_type, is_nullable
       FROM information_schema.columns
       WHERE table_schema = 'public'
       ORDER BY table_name, ordinal_position;`
    );

    const keysRes = await db.query<{
      table_name: string;
      column_name: string;
      constraint_type: string;
    }>(
      `SELECT tc.table_name, kcu.column_name, tc.constraint_type
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
       WHERE tc.table_schema = 'public'
         AND tc.constraint_type IN ('PRIMARY KEY', 'FOREIGN KEY');`
    );

    const pkMap = new Map<string, Set<string>>();
    const fkMap = new Map<string, Set<string>>();
    for (const k of keysRes.rows) {
      const targetMap = k.constraint_type === 'PRIMARY KEY' ? pkMap : fkMap;
      if (!targetMap.has(k.table_name)) targetMap.set(k.table_name, new Set());
      targetMap.get(k.table_name)!.add(k.column_name);
    }

    const colsByTable = new Map<string, TutorSqlTableColumn[]>();
    for (const col of columnsRes.rows) {
      if (!colsByTable.has(col.table_name)) colsByTable.set(col.table_name, []);
      colsByTable.get(col.table_name)!.push({
        name: col.column_name,
        dataType: col.data_type,
        nullable: col.is_nullable === 'YES',
        isPrimaryKey: pkMap.get(col.table_name)?.has(col.column_name) || false,
        isForeignKey: fkMap.get(col.table_name)?.has(col.column_name) || false
      });
    }

    const summaries: TutorSqlTableSummary[] = [];
    for (const tbl of tablesRes.rows) {
      const safeName = quotePgIdentifier(tbl.table_name);
      const countRes = await db.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM ${safeName};`);
      const rowsRes = await db.query<unknown[]>(
        `SELECT * FROM ${safeName} LIMIT ${Math.max(1, Math.min(200, rowLimit))};`,
        [],
        { rowMode: 'array', parsers: SQL_ARENA_PARSERS }
      );
      const cols = rowsRes.fields.map((f) => f.name);
      const tuples = normalizeSqlTuples(rowsRes.rows || []);
      summaries.push({
        name: tbl.table_name,
        rowCount: Number(countRes.rows[0]?.cnt ?? 0),
        columns: colsByTable.get(tbl.table_name) || [],
        sampleRows: tuplesToDisplayRecords(cols, tuples)
      });
    }

    return summaries;
  } finally {
    if (db) {
      try {
        await db.close();
      } catch {}
    }
  }
}

export async function runSqlScratchOrExplain(
  schemaSql: string,
  seedSql: string,
  query: string,
  mode: 'scratch' | 'explain'
): Promise<SqlScratchResult> {
  const trimmed = query.trim();
  if (!trimmed) {
    return {
      mode,
      columns: [],
      rows: [],
      rowCells: [],
      explainLines: [],
      executionTimeMs: 0,
      error: 'Введите SQL-запрос для выполнения в Scratch / EXPLAIN.'
    };
  }

  let db: PGlite | null = null;
  try {
    db = await createSeededPGlite(schemaSql, seedSql);
    await db.exec('BEGIN;');
    const startMs = performance.now();

    try {
      if (mode === 'explain') {
        const stmt = extractLastStatementForExplain(trimmed);
        if (!stmt) {
          throw new Error('Не найден исполняемый SQL-оператор для EXPLAIN ANALYZE.');
        }
        const planRes = await db.query<Record<string, any>>(`EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) ${stmt}`);
        const executionTimeMs = Math.round(performance.now() - startMs);
        const explainLines = planRes.rows.map((r) => String(r['QUERY PLAN'] ?? Object.values(r)[0] ?? ''));
        return {
          mode: 'explain',
          columns: planRes.fields.map((f) => f.name),
          rows: planRes.rows,
          explainLines,
          executionTimeMs
        };
      }

      const execResults = await db.exec(trimmed, { rowMode: 'array', parsers: SQL_ARENA_PARSERS });
      const executionTimeMs = Math.round(performance.now() - startMs);
      const lastWithFields = [...execResults].reverse().find((r) => Array.isArray(r.fields) && r.fields.length > 0);
      if (!lastWithFields) {
        return {
          mode: 'scratch',
          columns: ['status'],
          rows: [{ status: 'OK (выполнено внутри изолированной транзакции BEGIN...ROLLBACK)' }],
          rowCells: [['OK (выполнено внутри изолированной транзакции BEGIN...ROLLBACK)']],
          explainLines: [],
          executionTimeMs
        };
      }

      const cols = lastWithFields.fields.map((f) => f.name);
      const tuples = normalizeSqlTuples((lastWithFields.rows as unknown[][]) || []);
      return {
        mode: 'scratch',
        columns: cols,
        rows: tuplesToDisplayRecords(cols, tuples),
        rowCells: tuples,
        explainLines: [],
        executionTimeMs
      };
    } finally {
      try {
        await db.exec('ROLLBACK;');
      } catch {}
    }
  } catch (err: any) {
    return {
      mode,
      columns: [],
      rows: [],
      rowCells: [],
      explainLines: [],
      executionTimeMs: 0,
      error: err?.message || 'Ошибка выполнения Scratch / EXPLAIN в PGlite'
    };
  } finally {
    if (db) {
      try {
        await db.close();
      } catch {}
    }
  }
}
