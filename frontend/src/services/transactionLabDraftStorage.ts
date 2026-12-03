/**
 * transactionLabDraftStorage.ts
 * Multi-tenant dual-tier persistence for Spring Transaction Lab scenarios (Spec 64 T3).
 * Uses strict UTC epoch parsing and tenant-scoped localStorage via tenantDraftStorage.
 * Cognitive bounding limit: <= 130 lines (Rule 8 compliant).
 */

import { parseUtcEpochMs } from '@interview-prep/shared/tutor';
import type { TransactionAnnotationConfig } from '../types/transactionLab';
import {
  getTenantDraft,
  markTenantDraftSynced,
  removeTenantDraft,
  saveTenantDraft
} from './tenantDraftStorage';

export interface TransactionLabLocalDraft {
  scenarioId: string;
  userConfigs: Record<string, TransactionAnnotationConfig>;
  threads: number;
  updatedAt: number;
  syncedServerEpoch?: number;
  dirty?: boolean;
}

interface TxDraftPayload {
  userConfigs: Record<string, TransactionAnnotationConfig>;
  threads: number;
}

export const TX_DRAFT_NAMESPACE = 'tx_lab';

export function saveTxLabLocalDraft(
  scenarioId: string,
  userConfigs: Record<string, TransactionAnnotationConfig>,
  threads: number,
  userId?: string | null,
  meta?: { dirty?: boolean; updatedAt?: number }
): void {
  if (!scenarioId || !userConfigs) return;
  saveTenantDraft<TxDraftPayload>({
    namespace: TX_DRAFT_NAMESPACE,
    userId,
    entityId: scenarioId,
    payload: { userConfigs, threads },
    dirty: meta?.dirty ?? true,
    updatedAt: meta?.updatedAt
  });
}

export function getTxLabLocalDraft(
  scenarioId: string,
  userId?: string | null
): TransactionLabLocalDraft | null {
  if (!scenarioId) return null;
  const env = getTenantDraft<TxDraftPayload>(TX_DRAFT_NAMESPACE, scenarioId, userId);
  if (!env?.payload?.userConfigs) return null;
  return {
    scenarioId,
    userConfigs: env.payload.userConfigs,
    threads: env.payload.threads || 1,
    updatedAt: env.updatedAt,
    syncedServerEpoch: env.syncedServerEpoch,
    dirty: env.dirty
  };
}

export function removeTxLabLocalDraft(scenarioId: string, userId?: string | null): void {
  if (!scenarioId) return;
  removeTenantDraft(TX_DRAFT_NAMESPACE, scenarioId, userId);
}

export async function syncTxLabDraftWithCloud(
  scenarioId: string,
  userConfigs: Record<string, TransactionAnnotationConfig>,
  threads: number,
  opts?: { userId?: string | null; keepalive?: boolean; signal?: AbortSignal; updatedAt?: number }
): Promise<{ ok: boolean; savedAt?: string }> {
  try {
    const res = await fetch('/api/practice/transaction-lab/draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      keepalive: opts?.keepalive,
      signal: opts?.signal,
      body: JSON.stringify({ scenarioId, userConfigs, threads })
    });
    if (!res.ok) return { ok: false };
    const data = await res.json().catch(() => null);
    const savedAt: string | undefined = data?.savedAt;
    markTenantDraftSynced(
      TX_DRAFT_NAMESPACE,
      scenarioId,
      parseUtcEpochMs(savedAt) || Date.now(),
      opts?.userId,
      opts?.updatedAt
    );
    return { ok: true, savedAt };
  } catch {
    return { ok: false };
  }
}

export async function fetchTxLabDraftFromCloud(
  scenarioId: string
): Promise<TransactionLabLocalDraft | null> {
  try {
    const res = await fetch(`/api/practice/transaction-lab/draft/${encodeURIComponent(scenarioId)}`, {
      credentials: 'include'
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.draft) return null;

    return {
      scenarioId,
      userConfigs: data.draft.userConfigs || {},
      threads: data.draft.threads || 1,
      updatedAt: parseUtcEpochMs(data.draft.updatedAt)
    };
  } catch {
    return null;
  }
}

export async function clearTxLabDraftEverywhere(
  scenarioId: string,
  userId?: string | null
): Promise<void> {
  removeTxLabLocalDraft(scenarioId, userId);
  try {
    await fetch(`/api/practice/transaction-lab/draft/${encodeURIComponent(scenarioId)}`, {
      method: 'DELETE',
      credentials: 'include'
    });
  } catch {}
}
