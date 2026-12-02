import { SqlResultDiff } from '@interview-prep/shared';

/**
 * tableDiffEvaluator.ts
 * Deterministic positional & relational tuple comparator for SQL Arena (Pillar 10).
 * Supports duplicate column names (via rowMode:'array' tuples), numeric formatting equivalence
 * ('30.00' === 30), Three-Valued Logic NULLs, 0-row column checking, and order checking.
 * File length limit: <= 350 lines (Rule 8).
 */

export interface SqlTabularDiffInput {
  expectedColumns: string[];
  actualColumns: string[];
  expectedRows: unknown[][];
  actualRows: unknown[][];
  orderMatters: boolean;
}

const CANONICAL_NUM_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

function normalizeValue(val: unknown): unknown {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') {
    return Math.round(val * 10000) / 10000;
  }
  if (typeof val === 'bigint') return val.toString();
  if (typeof val === 'boolean') return val;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string') return val.trim();
  return String(val).trim();
}

function toComparableNumber(norm: unknown): number | null {
  if (typeof norm === 'number' && Number.isFinite(norm)) return norm;
  if (typeof norm === 'string' && norm.length <= 15 && CANONICAL_NUM_RE.test(norm)) {
    const num = Number(norm);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function areValuesEqual(a: unknown, b: unknown): boolean {
  const normA = normalizeValue(a);
  const normB = normalizeValue(b);

  if (normA === null && normB === null) return true;
  if (normA === null || normB === null) return false;

  const numA = toComparableNumber(normA);
  const numB = toComparableNumber(normB);
  if (numA !== null && numB !== null) {
    return Math.abs(numA - numB) < 0.0001;
  }

  return normA === normB;
}

/**
 * Computes positional index mapping from each expectedCol[i] to a distinct actualCol[j].
 * Allows reordered projections (e.g. `SELECT total, id` vs `SELECT id, total`) while
 * strictly preserving duplicate column multiplicity.
 */
function buildColumnMapping(expectedCols: string[], actualCols: string[]): number[] | null {
  if (expectedCols.length !== actualCols.length) return null;
  const usedActual = new Array<boolean>(actualCols.length).fill(false);
  const mapping: number[] = [];

  for (const expCol of expectedCols) {
    const idx = actualCols.findIndex((actCol, j) => !usedActual[j] && actCol === expCol);
    if (idx === -1) return null;
    usedActual[idx] = true;
    mapping.push(idx);
  }
  return mapping;
}

function areTuplesEqual(
  expectedTuple: unknown[],
  actualTuple: unknown[],
  columnMapping: number[]
): boolean {
  for (let i = 0; i < columnMapping.length; i++) {
    if (!areValuesEqual(expectedTuple[i], actualTuple[columnMapping[i]])) {
      return false;
    }
  }
  return true;
}

export function tuplesToDisplayRecords(
  columns: string[],
  tuples: unknown[][]
): Record<string, unknown>[] {
  const counts = new Map<string, number>();
  const uniqueKeys = columns.map((raw) => {
    const base = String(raw || 'col');
    const seen = (counts.get(base) || 0) + 1;
    counts.set(base, seen);
    return seen === 1 ? base : `${base}#${seen}`;
  });

  return tuples.map((tuple) => {
    const rec: Record<string, unknown> = {};
    for (let i = 0; i < uniqueKeys.length; i++) {
      rec[uniqueKeys[i]] = tuple[i];
    }
    return rec;
  });
}

export function evaluateSqlTabularDiff(input: SqlTabularDiffInput): SqlResultDiff {
  const expectedCols = input.expectedColumns.map((c) => String(c).toLowerCase());
  const actualCols = input.actualColumns.map((c) => String(c).toLowerCase());
  const expectedTuples = input.expectedRows;
  const actualTuples = input.actualRows;

  const columnMapping = buildColumnMapping(expectedCols, actualCols);
  if (!columnMapping) {
    return {
      isMatched: false,
      columnMismatch: true,
      expectedColumns: expectedCols,
      actualColumns: actualCols,
      expectedRowCount: expectedTuples.length,
      actualRowCount: actualTuples.length,
      missingRows: tuplesToDisplayRecords(expectedCols, expectedTuples),
      unexpectedRows: tuplesToDisplayRecords(actualCols, actualTuples),
      missingRowCells: expectedTuples,
      unexpectedRowCells: actualTuples,
      orderMismatch: false
    };
  }

  // Row count mismatch -> full multiset bag diff
  if (expectedTuples.length !== actualTuples.length) {
    const unmatchedActual = [...actualTuples];
    const missingTuples: unknown[][] = [];

    for (const expTuple of expectedTuples) {
      const matchIdx = unmatchedActual.findIndex((actTuple) =>
        areTuplesEqual(expTuple, actTuple, columnMapping)
      );
      if (matchIdx !== -1) {
        unmatchedActual.splice(matchIdx, 1);
      } else {
        missingTuples.push(expTuple);
      }
    }

    return {
      isMatched: false,
      columnMismatch: false,
      expectedColumns: expectedCols,
      actualColumns: actualCols,
      expectedRowCount: expectedTuples.length,
      actualRowCount: actualTuples.length,
      missingRows: tuplesToDisplayRecords(expectedCols, missingTuples),
      unexpectedRows: tuplesToDisplayRecords(actualCols, unmatchedActual),
      missingRowCells: missingTuples,
      unexpectedRowCells: unmatchedActual,
      orderMismatch: false
    };
  }

  // Exact same row count -> check bag equality first when orderMatters=true to distinguish wrong data vs wrong ORDER BY
  const unmatchedActual = [...actualTuples];
  const missingTuples: unknown[][] = [];
  for (const expTuple of expectedTuples) {
    const matchIdx = unmatchedActual.findIndex((actTuple) =>
      areTuplesEqual(expTuple, actTuple, columnMapping)
    );
    if (matchIdx !== -1) {
      unmatchedActual.splice(matchIdx, 1);
    } else {
      missingTuples.push(expTuple);
    }
  }

  if (missingTuples.length > 0 || unmatchedActual.length > 0) {
    return {
      isMatched: false,
      columnMismatch: false,
      expectedColumns: expectedCols,
      actualColumns: actualCols,
      expectedRowCount: expectedTuples.length,
      actualRowCount: actualTuples.length,
      missingRows: tuplesToDisplayRecords(expectedCols, missingTuples),
      unexpectedRows: tuplesToDisplayRecords(actualCols, unmatchedActual),
      missingRowCells: missingTuples,
      unexpectedRowCells: unmatchedActual,
      orderMismatch: false
    };
  }

  if (input.orderMatters) {
    for (let i = 0; i < expectedTuples.length; i++) {
      if (!areTuplesEqual(expectedTuples[i], actualTuples[i], columnMapping)) {
        return {
          isMatched: false,
          columnMismatch: false,
          expectedColumns: expectedCols,
          actualColumns: actualCols,
          expectedRowCount: expectedTuples.length,
          actualRowCount: actualTuples.length,
          missingRows: tuplesToDisplayRecords(expectedCols, [expectedTuples[i]]),
          unexpectedRows: tuplesToDisplayRecords(actualCols, [actualTuples[i]]),
          missingRowCells: [expectedTuples[i]],
          unexpectedRowCells: [actualTuples[i]],
          orderMismatch: true
        };
      }
    }
  }

  return {
    isMatched: true,
    columnMismatch: false,
    expectedColumns: expectedCols,
    actualColumns: actualCols,
    expectedRowCount: expectedTuples.length,
    actualRowCount: actualTuples.length,
    missingRows: [],
    unexpectedRows: [],
    missingRowCells: [],
    unexpectedRowCells: [],
    orderMismatch: false
  };
}

/**
 * Backward-compatible wrapper accepting object-row arrays.
 */
export function evaluateSqlResultDiff(
  expectedRows: Record<string, unknown>[],
  actualRows: Record<string, unknown>[],
  orderMatters: boolean
): SqlResultDiff {
  const expectedColumns = expectedRows.length > 0 ? Object.keys(expectedRows[0]) : [];
  const actualColumns = actualRows.length > 0 ? Object.keys(actualRows[0]) : [];
  return evaluateSqlTabularDiff({
    expectedColumns,
    actualColumns,
    expectedRows: expectedRows.map((r) => expectedColumns.map((c) => r[c])),
    actualRows: actualRows.map((r) => actualColumns.map((c) => r[c])),
    orderMatters
  });
}
