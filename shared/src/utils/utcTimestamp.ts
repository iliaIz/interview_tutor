/**
 * utcTimestamp.ts
 * Strict UTC timestamp normalization & parsing for SQLite CURRENT_TIMESTAMP and ISO-8601 strings.
 * Prevents V8/browser local-timezone skew (e.g. '2026-12-03 12:00:00' parsed as UTC+3 instead of UTC).
 */

const SQLITE_DATETIME_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/;
const ISO_NO_TZ_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/;

export function normalizeUtcTimestampToIso(
  raw?: string | number | Date | null
): string | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;

  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? new Date(raw).toISOString() : undefined;
  }

  if (raw instanceof Date) {
    const ms = raw.getTime();
    return Number.isFinite(ms) ? raw.toISOString() : undefined;
  }

  const trimmed = String(raw).trim();
  if (!trimmed) return undefined;

  let candidate = trimmed;
  if (SQLITE_DATETIME_RE.test(trimmed)) {
    candidate = `${trimmed.replace(' ', 'T')}Z`;
  } else if (ISO_NO_TZ_RE.test(trimmed)) {
    candidate = `${trimmed}Z`;
  }

  const ms = Date.parse(candidate);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

export function parseUtcEpochMs(raw?: string | number | Date | null): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  }
  const iso = normalizeUtcTimestampToIso(raw);
  return iso ? Date.parse(iso) : 0;
}
