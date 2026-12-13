import { Response } from 'express';
import { TreeEditDistanceGuard } from '../services/sandbox/TreeEditDistanceGuard';
import type { TutorStreamEvent } from './practiceTutorWhiteboardLoop';

/**
 * practiceTutorStreaming.ts
 * Streaming SSE writer & pre-emit code-fence AST/SQL solution guard for Socratic Tutor (Spec 49 / 63 / 69).
 */

export interface StreamTutorSseOptions {
  targetSolutions: string[];
  isSocratic: boolean;
  shouldBypassAntiSpoiler?: () => boolean;
}

export async function streamTutorSse(
  eventStream: AsyncIterable<string | TutorStreamEvent>,
  res: Response,
  options: StreamTutorSseOptions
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
  let inFence = false;
  let fenceBuffer = '';
  let prosePending = '';
  let anyLeakDetected = false;
  let maxSimilarity = 0;

  const isGuardActive = () =>
    !(options.shouldBypassAntiSpoiler?.() ?? !options.isSocratic) && options.targetSolutions.length > 0;

  const writeDelta = (text: string) => {
    if (!text) return;
    res.write(`data: ${JSON.stringify({ delta: text })}\n\n`);
    resWithFlush.flush?.();
  };

  const guardAndEmitFence = (blockText: string, unclosed: boolean) => {
    const candidate = unclosed ? `${blockText}\n\`\`\`` : blockText;
    const guard = TreeEditDistanceGuard.guardResponse(candidate, options.targetSolutions, {
      leakThreshold: 0.40,
      isSocraticEnforced: true
    });
    if (guard.leakDetected) anyLeakDetected = true;
    if (guard.maxSimilarity > maxSimilarity) maxSimilarity = guard.maxSimilarity;
    writeDelta(guard.leakDetected || !unclosed ? guard.redactedText : blockText);
  };

  const processDeltaChunk = (incoming: string) => {
    if (!incoming) return;
    if (!isGuardActive()) {
      if (prosePending) {
        writeDelta(prosePending);
        prosePending = '';
      }
      if (inFence && fenceBuffer) {
        writeDelta(fenceBuffer);
        fenceBuffer = '';
        inFence = false;
      }
      writeDelta(incoming);
      return;
    }

    let remaining = incoming;
    while (remaining.length > 0) {
      if (!inFence) {
        prosePending += remaining;
        remaining = '';
        const openIdx = prosePending.indexOf('```');
        if (openIdx !== -1) {
          if (openIdx > 0) writeDelta(prosePending.slice(0, openIdx));
          inFence = true;
          fenceBuffer = '```';
          remaining = prosePending.slice(openIdx + 3);
          prosePending = '';
        } else {
          const tailTicks = prosePending.endsWith('``') ? 2 : prosePending.endsWith('`') ? 1 : 0;
          const safeLen = prosePending.length - tailTicks;
          if (safeLen > 0) {
            writeDelta(prosePending.slice(0, safeLen));
            prosePending = prosePending.slice(safeLen);
          }
        }
      } else {
        fenceBuffer += remaining;
        remaining = '';
        let searchFrom = 3;
        while (searchFrom < fenceBuffer.length && fenceBuffer[searchFrom] === '`') {
          searchFrom++;
        }
        const closeIdx = fenceBuffer.indexOf('```', searchFrom);
        if (closeIdx !== -1) {
          const completedBlock = fenceBuffer.slice(0, closeIdx + 3);
          remaining = fenceBuffer.slice(closeIdx + 3);
          inFence = false;
          fenceBuffer = '';
          guardAndEmitFence(completedBlock, false);
        }
      }
    }
  };

  const emitEvent = (raw: string | TutorStreamEvent) => {
    if (!raw) return;
    if (typeof raw === 'string') {
      processDeltaChunk(raw);
      return;
    }
    if (raw.type === 'whiteboard') {
      res.write(`data: ${JSON.stringify({ whiteboard: raw.payload })}\n\n`);
      resWithFlush.flush?.();
      return;
    }
    if (raw.type === 'delta' && raw.delta) {
      processDeltaChunk(raw.delta);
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

  if (prosePending.length > 0) {
    writeDelta(prosePending);
    prosePending = '';
  }
  if (inFence && fenceBuffer.length > 0) {
    if (isGuardActive()) {
      guardAndEmitFence(fenceBuffer, true);
    } else {
      writeDelta(fenceBuffer);
    }
    inFence = false;
    fenceBuffer = '';
  }

  res.write(
    `data: ${JSON.stringify({
      done: true,
      leakDetected: anyLeakDetected,
      maxSimilarity
    })}\n\n`
  );
  res.end();
}
