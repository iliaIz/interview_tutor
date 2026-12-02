import { PGlite } from '@electric-sql/pglite';
import type { SqlChallenge, SqlExecutionResult } from '@interview-prep/shared';
import type { TutorSqlTableColumn, TutorSqlTableSummary } from '@interview-prep/shared/tutor';
import { evaluateSqlResultDiff } from './tableDiffEvaluator';

export interface SqlRunOptions {
  timeoutMs?: number;
}

export interface SqlScratchResult {
  mode: 'scratch' | 'explain';
  columns: string[];
  rows: Record<string, unknown>[];
  explainLines: string[];
  executionTimeMs: number;
  error?: string;
}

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

function normalizeSqlRows(rows: Record<string, any>[]): Record<string, any>[] {
  return rows.map((row) => {
    const out: Record<string, any> = {};
    for (const key of Object.keys(row)) {
      out[key] = normalizeSqlCell(row[key]);
    }
    return out;
  });
}

async function createSeededPGlite(schemaSql: string, seedSql: string): Promise<PGlite> {
  const db = new PGlite();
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

export async function executeSqlChallenge(
  challenge: SqlChallenge,
  candidateQuery: string,
  options: SqlRunOptions = {}
): Promise<SqlExecutionResult> {
  const timeoutMs = options.timeoutMs || 8000;
  let db: PGlite | null = null;

  try {
    db = await createSeededPGlite(challenge.schemaSql, challenge.seedSql);

    const expectedRes = await db.query(challenge.expectedQuery);
    const expectedRows = normalizeSqlRows((expectedRes.rows as Record<string, any>[]) || []);

    const startMs = performance.now();
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`PostgreSQL execution timeout (${timeoutMs}ms exceeded).`)), timeoutMs)
    );

    const trimmedQuery = candidateQuery.trim();
    if (!trimmedQuery) {
      return {
        success: false,
        executionTimeMs: 0,
        rowCount: 0,
        columns: [],
        rows: [],
        error: 'Пустой SQL-запрос. Напишите SELECT выражение перед запуском.'
      };
    }

    const actualRes = (await Promise.race([db.query(trimmedQuery), timeoutPromise])) as {
      fields: { name: string }[];
      rows: Record<string, any>[];
    };

    const executionTimeMs = Math.round(performance.now() - startMs);
    const columns = actualRes.fields.map((f) => f.name);
    const actualRows = normalizeSqlRows(actualRes.rows || []);
    const diff = evaluateSqlResultDiff(expectedRows, actualRows, challenge.orderMatters);

    return {
      success: true,
      executionTimeMs,
      rowCount: actualRows.length,
      columns,
      rows: actualRows,
      diff
    };
  } catch (err: any) {
    return {
      success: false,
      executionTimeMs: 0,
      rowCount: 0,
      columns: [],
      rows: [],
      error: err?.message || 'Ошибка выполнения SQL-запроса в PostgreSQL WASM'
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
): Promise<{ columns: string[]; rows: Record<string, unknown>[]; executionTimeMs: number; error?: string }> {
  let db: PGlite | null = null;
  try {
    db = await createSeededPGlite(schemaSql, seedSql);
    const startMs = performance.now();
    const res = await db.query(query);
    const executionTimeMs = Math.round(performance.now() - startMs);
    return {
      columns: res.fields.map((f) => f.name),
      rows: normalizeSqlRows((res.rows as Record<string, unknown>[]) || []),
      executionTimeMs
    };
  } catch (err: any) {
    return {
      columns: [],
      rows: [],
      executionTimeMs: 0,
      error: err?.message || 'Ошибка SQL-запроса'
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
      const rowsRes = await db.query(`SELECT * FROM ${safeName} LIMIT ${Math.max(1, Math.min(200, rowLimit))};`);
      summaries.push({
        name: tbl.table_name,
        rowCount: Number(countRes.rows[0]?.cnt ?? 0),
        columns: colsByTable.get(tbl.table_name) || [],
        sampleRows: normalizeSqlRows((rowsRes.rows as Record<string, any>[]) || [])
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
          rows: normalizeSqlRows(planRes.rows),
          explainLines,
          executionTimeMs
        };
      }

      const execResults = await db.exec(trimmed);
      const executionTimeMs = Math.round(performance.now() - startMs);
      const lastWithFields = [...execResults].reverse().find((r) => Array.isArray(r.fields) && r.fields.length > 0);
      if (!lastWithFields) {
        return {
          mode: 'scratch',
          columns: ['status'],
          rows: [{ status: 'OK (выполнено внутри изолированной транзакции BEGIN...ROLLBACK)' }],
          explainLines: [],
          executionTimeMs
        };
      }

      return {
        mode: 'scratch',
        columns: lastWithFields.fields.map((f) => f.name),
        rows: normalizeSqlRows((lastWithFields.rows as Record<string, any>[]) || []),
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
