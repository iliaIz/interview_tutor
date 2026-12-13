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
  let openingFenceLen = 0;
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

  const guardAndEmitFence = (blockText: string, unclosed: boolean, fenceLen = 3) => {
    const closeTicks = '`'.repeat(Math.max(3, fenceLen));
    const candidate = unclosed ? `${blockText}\n${closeTicks}` : blockText;
    const guardOpts = { leakThreshold: 0.40, isSocraticEnforced: true };
    let guard =
      fenceLen === 3
        ? TreeEditDistanceGuard.guardResponse(candidate, options.targetSolutions, guardOpts)
        : { leakDetected: false, maxSimilarity: 0, redactedText: candidate, matchedSnippetsCount: 0 };

    if (fenceLen > 3) {
      const openHeaderMatch = candidate.match(new RegExp(`^(\`{${fenceLen},}[^\\n]*)\\n`));
      const openHeader = openHeaderMatch ? openHeaderMatch[1] : closeTicks;
      const inner = candidate
        .replace(new RegExp(`^\`{${fenceLen},}[^\\n]*\\n?`), '')
        .replace(new RegExp(`\\n?\`{${fenceLen},}\\s*$`), '');
      const innerGuard = TreeEditDistanceGuard.guardResponse(inner, options.targetSolutions, guardOpts);
      if (innerGuard.leakDetected) {
        guard = { ...innerGuard, redactedText: `${openHeader}\n${innerGuard.redactedText}\n${closeTicks}` };
      } else {
        const rawGuard = TreeEditDistanceGuard.guardRawSnippet(inner, options.targetSolutions, guardOpts);
        if (rawGuard.leakDetected) {
          guard = {
            leakDetected: true,
            maxSimilarity: rawGuard.maxSimilarity,
            matchedSnippetsCount: 1,
            redactedText: '```java\n// 💡 [Socratic Guard]: Прямое решение скрыто для тренировки навыка.\n```'
          };
        }
      }
    }

    if (guard.leakDetected) anyLeakDetected = true;
    if (guard.maxSimilarity > maxSimilarity) maxSimilarity = guard.maxSimilarity;
    writeDelta(guard.leakDetected || !unclosed ? guard.redactedText : blockText);
  };

  const processDeltaChunk = (incoming: string) => {
    if (!incoming) return;
    if (!isGuardActive()) {
      if (prosePending) { writeDelta(prosePending); prosePending = ''; }
      if (inFence && fenceBuffer) { writeDelta(fenceBuffer); fenceBuffer = ''; inFence = false; openingFenceLen = 0; }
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
          openingFenceLen = 0;
          fenceBuffer = '```';
          remaining = prosePending.slice(openIdx + 3);
          prosePending = '';
        } else {
          const tailTicks = prosePending.endsWith('``') ? 2 : prosePending.endsWith('`') ? 1 : 0;
          const safeLen = prosePending.length - tailTicks;
          if (safeLen > 0) { writeDelta(prosePending.slice(0, safeLen)); prosePending = prosePending.slice(safeLen); }
        }
      } else {
        fenceBuffer += remaining;
        remaining = '';
        if (openingFenceLen === 0) {
          const openRunMatch = fenceBuffer.match(/^`{3,}/);
          const runLen = openRunMatch ? openRunMatch[0].length : 3;
          if (runLen === fenceBuffer.length) continue;
          openingFenceLen = runLen;
        }
        let searchFrom = openingFenceLen;
        while (searchFrom < fenceBuffer.length) {
          const closeIdx = fenceBuffer.indexOf('```', searchFrom);
          if (closeIdx === -1) break;
          let runEnd = closeIdx + 3;
          while (runEnd < fenceBuffer.length && fenceBuffer[runEnd] === '`') runEnd++;
          if (runEnd === fenceBuffer.length) break;
          if (runEnd - closeIdx >= openingFenceLen) {
            const completedBlock = fenceBuffer.slice(0, runEnd);
            remaining = fenceBuffer.slice(runEnd);
            const closedFenceLen = openingFenceLen;
            inFence = false;
            openingFenceLen = 0;
            fenceBuffer = '';
            guardAndEmitFence(completedBlock, false, closedFenceLen);
            break;
          }
          searchFrom = runEnd;
        }
      }
    }
  };

  const emitEvent = (raw: string | TutorStreamEvent) => {
    if (!raw) return;
    if (typeof raw === 'string') { processDeltaChunk(raw); return; }
    if (raw.type === 'whiteboard') {
      res.write(`data: ${JSON.stringify({ whiteboard: raw.payload })}\n\n`);
      resWithFlush.flush?.();
      return;
    }
    if (raw.type === 'delta' && raw.delta) processDeltaChunk(raw.delta);
  };

  if (!firstStep.done) {
    emitEvent(firstStep.value);
    while (true) {
      const step = await iterator.next();
      if (step.done) break;
      emitEvent(step.value);
    }
  }

  if (prosePending.length > 0) { writeDelta(prosePending); prosePending = ''; }
  if (inFence && fenceBuffer.length > 0) {
    const effLen = openingFenceLen || 3;
    if (isGuardActive()) {
      const tailMatch = fenceBuffer.slice(effLen).match(/`{3,}$/);
      const alreadyClosed = Boolean(tailMatch && tailMatch[0].length >= effLen);
      guardAndEmitFence(fenceBuffer, !alreadyClosed, effLen);
    } else {
      writeDelta(fenceBuffer);
    }
    inFence = false;
    openingFenceLen = 0;
    fenceBuffer = '';
  }

  res.write(`data: ${JSON.stringify({ done: true, leakDetected: anyLeakDetected, maxSimilarity })}\n\n`);
  res.end();
}
