/**
 * Sanitizes analyzer transport failures before they enter persisted analysisAttempts
 * or client-facing error envelopes. Raw CLI stderr / daemon errors include internal
 * classpath, bin path and temp-file locations, so details are logged server-side only.
 */
export function sanitizeAnalyzerChannelError(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : err === undefined || err === null
          ? ''
          : String(err);
  console.error('[analyzer-channel] transport failure:', raw || '(empty)');
  if (/timeout|timed out|killed|\u0442\u0430\u0439\u043c\u0430\u0443\u0442/i.test(raw)) {
    return 'ANALYZER_CHANNEL_TIMEOUT';
  }
  return 'ANALYZER_CHANNEL_UNAVAILABLE';
}
