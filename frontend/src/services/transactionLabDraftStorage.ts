/**
 * transactionLabDraftStorage.ts
 * Multi-tenant dual-tier persistence for Spring Transaction Lab scenarios (Spec 64 T3).
 * Uses strict UTC epoch parsing and tenant-scoped localStorage via tenantDraftStorage.
 * Cognitive bounding limit: <= 130 lines (Rule 8 compliant).
 */

import { normalizeUtcTimestampToIso, parseUtcEpochMs } from '@interview-prep/shared/tutor';
import type { TransactionAnnotationConfig, TransactionScenario } from '../types/transactionLab';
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

export function clampTxThreads(raw: unknown): number {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : 1;
  return Math.max(1, Math.min(64, n));
}

export function sanitizeTxUserConfigs(raw: unknown): Record<string, TransactionAnnotationConfig> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const result: Record<string, TransactionAnnotationConfig> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    const rec = v as Record<string, unknown>;
    result[k] = {
      propagation: (typeof rec.propagation === 'string' ? rec.propagation : 'NONE') as TransactionAnnotationConfig['propagation'],
      ...(typeof rec.isolation === 'string' && rec.isolation !== 'DEFAULT' ? { isolation: rec.isolation as TransactionAnnotationConfig['isolation'] } : {}),
      ...(typeof rec.timeout === 'number' && Number.isFinite(rec.timeout) ? { timeout: rec.timeout } : {}),
      ...(rec.readOnly === true ? { readOnly: true } : {}),
      ...(Array.isArray(rec.rollbackFor) && rec.rollbackFor.length > 0 ? { rollbackFor: rec.rollbackFor.filter((x) => typeof x === 'string') } : {})
    };
  }
  return result;
}

export function serializeCanonicalTxDraft(val: { userConfigs: Record<string, TransactionAnnotationConfig>; threads: number }): string {
  const clean = sanitizeTxUserConfigs(val.userConfigs) || {};
  const entries = Object.keys(clean)
    .sort()
    .map((k) => {
      const c = clean[k];
      return [
        k,
        c.propagation || 'NONE',
        c.isolation || 'DEFAULT',
        c.timeout ?? null,
        Boolean(c.readOnly),
        Array.isArray(c.rollbackFor) ? [...c.rollbackFor].sort() : []
      ];
    });
  return JSON.stringify({ entries, threads: clampTxThreads(val.threads) });
}

export function buildTxStarterState(scenario: TransactionScenario): TxDraftPayload {
  const initial: Record<string, TransactionAnnotationConfig> = {};
  scenario.services.forEach((svc) => {
    svc.methods.forEach((m) => {
      initial[m.id] = { propagation: 'NONE' };
    });
  });
  return { userConfigs: initial, threads: clampTxThreads(scenario.simulatedLoad.defaultThreads) };
}

export function saveTxLabLocalDraft(
  scenarioId: string,
  userConfigs: Record<string, TransactionAnnotationConfig>,
  threads: number,
  userId?: string | null,
  meta?: { dirty?: boolean; updatedAt?: number; syncedServerEpoch?: number }
): void {
  if (!scenarioId || !userConfigs) return;
  saveTenantDraft<TxDraftPayload>({
    namespace: TX_DRAFT_NAMESPACE,
    userId,
    entityId: scenarioId,
    payload: { userConfigs, threads: clampTxThreads(threads) },
    dirty: meta?.dirty ?? true,
    updatedAt: meta?.updatedAt,
    syncedServerEpoch: meta?.syncedServerEpoch
  });
}

export function getTxLabLocalDraft(
  scenarioId: string,
  userId?: string | null
): TransactionLabLocalDraft | null {
  if (!scenarioId) return null;
  const env = getTenantDraft<TxDraftPayload>(TX_DRAFT_NAMESPACE, scenarioId, userId);
  const cleanConfigs = sanitizeTxUserConfigs(env?.payload?.userConfigs);
  if (!env || !cleanConfigs) return null;
  return {
    scenarioId,
    userConfigs: cleanConfigs,
    threads: clampTxThreads(env.payload.threads),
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
): Promise<{ ok: boolean; savedAt?: string; staleIgnored?: boolean }> {
  try {
    const res = await fetch('/api/practice/transaction-lab/draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      keepalive: opts?.keepalive,
      signal: opts?.signal,
      body: JSON.stringify({
        scenarioId,
        userConfigs,
        threads: clampTxThreads(threads),
        ...(opts?.updatedAt ? { clientUpdatedAt: normalizeUtcTimestampToIso(opts.updatedAt) } : {})
      })
    });
    if (!res.ok) return { ok: false };
    const data = await res.json().catch(() => null);
    const savedAt: string | undefined = data?.savedAt;
    if (!data?.staleIgnored) {
      markTenantDraftSynced(
        TX_DRAFT_NAMESPACE,
        scenarioId,
        parseUtcEpochMs(savedAt) || Date.now(),
        opts?.userId,
        opts?.updatedAt
      );
    }
    return { ok: true, savedAt, staleIgnored: Boolean(data?.staleIgnored) };
  } catch {
    return { ok: false };
  }
}

export async function fetchTxLabDraftFromCloud(
  scenarioId: string
): Promise<{ known: boolean; draft: TransactionLabLocalDraft | null }> {
  try {
    const res = await fetch(`/api/practice/transaction-lab/draft/${encodeURIComponent(scenarioId)}`, {
      credentials: 'include'
    });
    if (!res.ok) return { known: false, draft: null };
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== 'object') return { known: false, draft: null };
    if (!data.draft) return { known: true, draft: null };

    const cleanConfigs = sanitizeTxUserConfigs(data.draft.userConfigs);
    if (!cleanConfigs) return { known: true, draft: null };

    return {
      known: true,
      draft: {
        scenarioId,
        userConfigs: cleanConfigs,
        threads: clampTxThreads(data.draft.threads),
        updatedAt: parseUtcEpochMs(data.draft.updatedAt)
      }
    };
  } catch {
    return { known: false, draft: null };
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
      credentials: 'include',
      keepalive: true
    });
  } catch {}
}
