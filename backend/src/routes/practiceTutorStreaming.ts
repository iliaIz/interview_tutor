import { Response } from 'express';
import { TreeEditDistanceGuard } from '../services/sandbox/TreeEditDistanceGuard';
import type { TutorStreamEvent } from './practiceTutorWhiteboardLoop';

/**
 * practiceTutorStreaming.ts
 * Streaming SSE writer & AST/SQL solution guard for Socratic Tutor over LlmGatewayClient (Spec 49 / 63).
 */

export async function streamTutorSse(
  eventStream: AsyncIterable<string | TutorStreamEvent>,
  res: Response,
  options: { targetSolutions: string[]; isSocratic: boolean }
): Promise<void> {
  // Pull first event BEFORE flushing HTTP 200 SSE headers so pre-stream 429/503 errors can return JSON status cleanly
  const iterator = eventStream[Symbol.asyncIterator]();
  const firstStep = await iterator.next();

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.flushHeaders();

  const resWithFlush = res as unknown as { flush?: () => void };
  let accumulatedContent = '';

  const emitEvent = (raw: string | TutorStreamEvent) => {
    if (!raw) return;
    if (typeof raw === 'string') {
      accumulatedContent += raw;
      res.write(`data: ${JSON.stringify({ delta: raw })}\n\n`);
      resWithFlush.flush?.();
      return;
    }
    if (raw.type === 'whiteboard') {
      res.write(`data: ${JSON.stringify({ whiteboard: raw.payload })}\n\n`);
      resWithFlush.flush?.();
      return;
    }
    if (raw.type === 'delta' && raw.delta) {
      accumulatedContent += raw.delta;
      res.write(`data: ${JSON.stringify({ delta: raw.delta })}\n\n`);
      resWithFlush.flush?.();
    }
  };

  if (!firstStep.done) {
    emitEvent(firstStep.value);
    while (true) {
      const step = await iterator.next();
      if (step.done) break;
      emitEvent(step.value);
    }
  }

  const finalGuard = TreeEditDistanceGuard.guardResponse(accumulatedContent, options.targetSolutions, {
    leakThreshold: 0.40,
    isSocraticEnforced: options.isSocratic
  });

  res.write(
    `data: ${JSON.stringify({
      done: true,
      leakDetected: finalGuard.leakDetected,
      maxSimilarity: finalGuard.maxSimilarity
    })}\n\n`
  );
  res.end();
}
