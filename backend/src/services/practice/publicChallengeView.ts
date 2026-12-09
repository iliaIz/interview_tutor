/**
 * publicChallengeView.ts
 * Anti-spoiler projection for public practice HTTP DTOs.
 * Server-side tutor / CI access keeps reading the raw manifest directly.
 */

const PRIVATE_CHALLENGE_KEYS = new Set(['referenceSolutionFiles']);

function redactValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactValue);
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const redacted: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (PRIVATE_CHALLENGE_KEYS.has(key)) continue;
    redacted[key] = redactValue(child);
  }
  return redacted;
}

/**
 * Returns a deep copy of a public HTTP payload with spoiler-bearing manifest fields removed.
 * Never mutates the server-side manifest object.
 */
export function redactPublicChallengeSecrets<T>(value: T): T {
  return redactValue(value) as T;
}
