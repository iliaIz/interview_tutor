import { Response } from 'express';

/**
 * Server-side client-disconnect signal shared by HTTP routes.
 *
 * Node 24 added `IncomingMessage.signal`, which is aborted as soon as the request
 * body has been fully read (normally at handler start). Routes must therefore
 * never use `req.signal` to detect a dropped client. A response 'close' emitted
 * before `res.writableEnded` is the portable disconnect signal on Node 22/24.
 */
export function createCloseAbortController(res: Response): AbortController {
  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) abortController.abort();
  });
  return abortController;
}

export function isClientAbort(abortController: AbortController, err?: any): boolean {
  return (
    abortController.signal.aborted ||
    err?.name === 'AbortError' ||
    err?.message === 'Request aborted by client'
  );
}
