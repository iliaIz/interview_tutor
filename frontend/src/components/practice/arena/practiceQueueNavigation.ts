import type { CodingChallenge } from '../../../types/practice';
import type { ScrollAnchorSnapshot } from '../../../store/slices/catalogNavigationSlice';

export interface QueueNeighbors {
  index: number;
  total: number;
  prevId: string | null;
  nextId: string | null;
}

export interface QueueChallengeMeta {
  id: string;
  title: string;
  taskCode?: string;
  status: 'COMPLETED' | 'IN_PROGRESS' | 'NOT_STARTED';
  hasMeta: boolean;
}

export interface SwitchPracticeQueueTaskParams {
  targetId: string;
  currentId?: string | null;
  flushDraft?: () => Promise<boolean | void>;
  openChallengeById: (id: string) => Promise<boolean>;
  updateScrollAnchorEntityId?: (targetId: string) => void;
  isSwitching?: boolean;
}

/** Returns 0-based index, total, and prev/next IDs, or null if queue <= 1 or currentId is missing. */
export function resolveQueueNeighbors(
  activeQueueIds: string[],
  currentId: string | null | undefined
): QueueNeighbors | null {
  if (!currentId || !Array.isArray(activeQueueIds) || activeQueueIds.length <= 1) return null;
  const index = activeQueueIds.indexOf(currentId);
  if (index < 0) return null;
  return {
    index,
    total: activeQueueIds.length,
    prevId: index > 0 ? activeQueueIds[index - 1] : null,
    nextId: index + 1 < activeQueueIds.length ? activeQueueIds[index + 1] : null
  };
}

/** Resolves title, taskCode, and status for a queue item from swrCaches.practice. */
export function resolveQueueChallengeMeta(
  items: CodingChallenge[] | undefined,
  id: string
): QueueChallengeMeta {
  const item = Array.isArray(items) ? items.find((c) => c && (c.id === id || c.slug === id)) : undefined;
  const status: QueueChallengeMeta['status'] =
    item?.status === 'COMPLETED' || item?.isCompleted === true
      ? 'COMPLETED'
      : item?.status === 'IN_PROGRESS' || item?.status === 'FAILED'
      ? 'IN_PROGRESS'
      : 'NOT_STARTED';
  return { id, title: item?.title || id, taskCode: item?.taskCode, status, hasMeta: Boolean(item) };
}

/** Pure visibility predicate for Verdict Modal "Следующая задача →" CTA. */
export function shouldShowNextQueueTaskCta(isPassed: boolean, nextId: string | null | undefined): boolean {
  return Boolean(isPassed && typeof nextId === 'string' && nextId.length > 0);
}

/** Builds updated scroll anchor preserving scroll offsets and computing neighbors from activeQueueIds. */
export function buildUpdatedPracticeScrollAnchor(
  prevAnchor: ScrollAnchorSnapshot | null | undefined,
  targetId: string,
  activeQueueIds: string[]
): ScrollAnchorSnapshot {
  const neighbors = resolveQueueNeighbors(activeQueueIds, targetId);
  return {
    entityId: targetId,
    fallbackNextId: neighbors?.nextId ?? null,
    fallbackPrevId: neighbors?.prevId ?? null,
    listScrollTop: prevAnchor?.listScrollTop ?? 0,
    windowScrollY: prevAnchor?.windowScrollY ?? 0,
    capturedAt: Date.now()
  };
}

/** Flushes pending draft autosave BEFORE opening targetId and updates catalog scroll anchor + selection. */
export async function switchPracticeQueueTask({
  targetId,
  currentId,
  flushDraft,
  openChallengeById,
  updateScrollAnchorEntityId,
  isSwitching = false
}: SwitchPracticeQueueTaskParams): Promise<boolean> {
  if (isSwitching || !targetId || targetId === currentId) return false;
  if (flushDraft) {
    await Promise.resolve(flushDraft()).catch(() => false);
  }
  const opened = await openChallengeById(targetId);
  if (opened) {
    updateScrollAnchorEntityId?.(targetId);
  }
  return opened;
}
