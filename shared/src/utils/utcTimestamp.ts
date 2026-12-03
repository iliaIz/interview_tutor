/**
 * utcTimestamp.ts
 * Strict UTC timestamp normalization & parsing for SQLite CURRENT_TIMESTAMP and ISO-8601 strings.
 * Prevents V8/browser local-timezone skew (e.g. '2026-12-03 12:00:00' parsed as UTC+3 instead of UTC).
 */

const SQLITE_DATETIME_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;
const ISO_NO_TZ_RE = /^\d{4}-\d{2}-\d{2}[tT]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;
const SHORT_TZ_OFFSET_RE = /^(.+[tT]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)([+-]\d{2})$/;
const MAX_DATE_MS = 8.64e15;

function isValidEpochMs(ms: number): boolean {
  return Number.isFinite(ms) && Math.abs(ms) <= MAX_DATE_MS;
}

export function normalizeUtcTimestampToIso(
  raw?: string | number | Date | null
): string | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;

  if (typeof raw === 'number') {
    return raw > 0 && isValidEpochMs(raw) ? new Date(raw).toISOString() : undefined;
  }

  if (raw instanceof Date) {
    const ms = raw.getTime();
    return isValidEpochMs(ms) ? raw.toISOString() : undefined;
  }

  const trimmed = String(raw).trim();
  if (!trimmed || /^\d+$/.test(trimmed)) return undefined;

  let candidate = trimmed;
  if (SQLITE_DATETIME_RE.test(trimmed)) {
    candidate = `${trimmed.replace(' ', 'T')}Z`;
  } else if (ISO_NO_TZ_RE.test(trimmed)) {
    candidate = `${trimmed.replace('t', 'T')}Z`;
  } else {
    const shortMatch = SHORT_TZ_OFFSET_RE.exec(trimmed);
    if (shortMatch) {
      candidate = `${shortMatch[1].replace('t', 'T')}${shortMatch[2]}:00`;
    }
  }

  const ms = Date.parse(candidate);
  return isValidEpochMs(ms) ? new Date(ms).toISOString() : undefined;
}

export function parseUtcEpochMs(raw?: string | number | Date | null): number {
  if (typeof raw === 'number') {
    return raw > 0 && isValidEpochMs(raw) ? raw : 0;
  }
  const iso = normalizeUtcTimestampToIso(raw);
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return isValidEpochMs(ms) ? ms : 0;
}
