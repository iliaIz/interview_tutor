/**
 * llmStreamToolEvents.ts
 * Streaming OpenAI-compatible SSE reader supporting interleaved text deltas and tool_calls (Spec 63 T3).
 */

export interface LlmStreamToolCall {
  id: string;
  name: string;
  argumentsJson: string;
}

export type LlmStreamEvent =
  | { type: 'delta'; delta: string }
  | { type: 'tool_calls'; calls: LlmStreamToolCall[] };

function createAbortErr(): Error {
  const err = new Error('Request aborted by client');
  err.name = 'AbortError';
  return err;
}

export async function* readOpenAiToolStream(
  res: globalThis.Response,
  abortSignal?: AbortSignal
): AsyncIterable<LlmStreamEvent> {
  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error('No readable SSE stream body returned from proxy');
  }

  const decoder = new TextDecoder('utf-8');
  let lineBuffer = '';
  const accumulatedCalls = new Map<number, LlmStreamToolCall>();
  let flushedToolCalls = false;

  const processLine = (rawLine: string): LlmStreamEvent[] => {
    const events: LlmStreamEvent[] = [];
    const trimmed = rawLine.trim();
    if (!trimmed || !trimmed.startsWith('data:')) return events;
    const data = trimmed.slice(5).trim();
    if (!data || data === '[DONE]') return events;

    try {
      const parsed = JSON.parse(data);
      const choice = parsed?.choices?.[0];
      const delta = choice?.delta;

      if (typeof delta?.content === 'string' && delta.content.length > 0) {
        events.push({ type: 'delta', delta: delta.content });
      }

      if (Array.isArray(delta?.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const idx = typeof tc.index === 'number' ? tc.index : 0;
          const prev = accumulatedCalls.get(idx) || {
            id: tc.id || `call_${idx}_${Date.now()}`,
            name: '',
            argumentsJson: ''
          };
          if (tc.id) prev.id = String(tc.id);
          if (tc.function?.name) prev.name += String(tc.function.name);
          if (typeof tc.function?.arguments === 'string') {
            prev.argumentsJson += tc.function.arguments;
          }
          accumulatedCalls.set(idx, prev);
        }
      }

      if (choice?.finish_reason === 'tool_calls' && accumulatedCalls.size > 0 && !flushedToolCalls) {
        flushedToolCalls = true;
        events.push({ type: 'tool_calls', calls: Array.from(accumulatedCalls.values()) });
      }
    } catch {
      // Ignore incomplete keepalive or non-JSON SSE chunks
    }
    return events;
  };

  try {
    while (true) {
      if (abortSignal?.aborted) throw createAbortErr();
      const { done, value } = await reader.read();
      if (done) break;
      lineBuffer += decoder.decode(value, { stream: true });
      const lines = lineBuffer.split('\n');
      lineBuffer = lines.pop() ?? '';
      for (const line of lines) {
        for (const ev of processLine(line)) yield ev;
      }
    }
    const trailing = decoder.decode();
    for (const line of (lineBuffer + trailing).split('\n')) {
      for (const ev of processLine(line)) yield ev;
    }
    if (accumulatedCalls.size > 0 && !flushedToolCalls) {
      yield { type: 'tool_calls', calls: Array.from(accumulatedCalls.values()) };
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {}
  }
}
