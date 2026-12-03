/**
 * draftAutosaveCoordinator.ts
 * Pure, testable multi-tier autosave state coordinator (SOTA Late 2026).
 * Cognitive bounding limit: <= 320 lines (Rule 8 compliant).
 */

import { parseUtcEpochMs } from '@interview-prep/shared/tutor';
import {
  type DraftAutosaveCoordinatorOptions,
  type DraftAutosaveState,
  type DraftCloudSaveResult,
  type DraftSyncStatus,
  estimateUtf8Bytes,
  formatAutosaveClock,
  normalizeCloudSaveResult
} from './draftAutosaveTypes';

export type { DraftAutosaveCoordinatorOptions, DraftAutosaveState, DraftCloudSaveResult, DraftSyncStatus };

export class DraftAutosaveCoordinator<T> {
  private entityId: string;
  private currentValue: T;
  private currentSerialized: string;
  private starterSerialized: string;
  private lastLocalSerialized: string;
  private lastCloudSyncedSerialized: string | null;
  private lastEditAt = 0;
  private generation = 0;

  private localTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private maxWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private inFlightPromise: Promise<boolean> | null = null;
  private inFlightGen = -1;
  private inFlightSeq = 0;
  private inFlightAbort: AbortController | null = null;
  private pendingCoalescedSync = false;

  private state: DraftAutosaveState = {
    syncStatus: 'saved',
    isSaving: false,
    lastSavedTime: null,
    lastSavedEpoch: 0
  };

  private readonly opts: DraftAutosaveCoordinatorOptions<T>;

  constructor(opts: DraftAutosaveCoordinatorOptions<T>) {
    this.opts = opts;
    this.entityId = opts.entityId;
    this.currentValue = opts.initialValue;
    this.currentSerialized = opts.serialize(opts.initialValue);
    this.starterSerialized = opts.serialize(opts.starterValue);
    this.lastLocalSerialized = this.currentSerialized;
    const synced = opts.isInitialCloudSynced ?? true;
    this.lastCloudSyncedSerialized = synced ? this.currentSerialized : null;

    if (!synced && this.currentSerialized !== this.starterSerialized) {
      this.state = { ...this.state, syncStatus: 'local_only' };
      this.scheduleCloudSync();
    }
  }

  public getState(): DraftAutosaveState {
    return this.state;
  }

  private emitState(patch: Partial<DraftAutosaveState>): void {
    this.state = { ...this.state, ...patch };
    this.opts.onStatusChange?.(this.state);
  }

  private clearCloudTimers(): void {
    if (this.idleTimer !== null) { clearTimeout(this.idleTimer); this.idleTimer = null; }
    if (this.maxWaitTimer !== null) { clearTimeout(this.maxWaitTimer); this.maxWaitTimer = null; }
  }

  private clearTimers(): void {
    if (this.localTimer !== null) { clearTimeout(this.localTimer); this.localTimer = null; }
    this.clearCloudTimers();
  }

  public isDirtyVsCloud(): boolean {
    return Boolean(this.entityId) && this.currentSerialized !== this.lastCloudSyncedSerialized;
  }

  public update(nextValue: T): void {
    const nextSerialized = this.opts.serialize(nextValue);
    this.currentValue = nextValue;
    if (nextSerialized === this.currentSerialized) return;

    this.currentSerialized = nextSerialized;
    this.lastEditAt = Date.now();
    if (!this.entityId) return;

    if (nextSerialized === this.starterSerialized) {
      this.clearTimers();
      if (this.lastCloudSyncedSerialized !== this.starterSerialized) {
        this.inFlightAbort?.abort();
        this.inFlightAbort = null;
        this.generation++;
        this.pendingCoalescedSync = false;
        this.lastLocalSerialized = nextSerialized;
        this.lastCloudSyncedSerialized = nextSerialized;
        const clearTarget = this.entityId;
        const priorPromise = this.inFlightPromise;
        void (async () => {
          if (priorPromise) await priorPromise.catch(() => false);
          await Promise.resolve(this.opts.clearDraft?.(clearTarget)).catch(() => {});
        })();
      }
      this.emitState({ syncStatus: 'saved', isSaving: false });
      return;
    }

    if (nextSerialized !== this.lastCloudSyncedSerialized) {
      this.emitState({ syncStatus: 'dirty' });
    }

    if (this.localTimer !== null) clearTimeout(this.localTimer);
    this.localTimer = setTimeout(() => {
      this.localTimer = null;
      this.flushLocal();
    }, this.opts.localDebounceMs ?? 400);

    this.scheduleCloudSync();
  }

  private scheduleCloudSync(): void {
    if (!this.entityId) return;
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.clearTimers();
      this.flushLocal();
      void this.executeCloudSync(false);
    }, this.opts.cloudIdleMs ?? 2000);

    if (this.maxWaitTimer === null) {
      this.maxWaitTimer = setTimeout(() => {
        this.clearTimers();
        this.flushLocal();
        void this.executeCloudSync(false);
      }, this.opts.cloudMaxWaitMs ?? 20_000);
    }
  }

  public flushLocal(): void {
    if (!this.entityId || this.currentSerialized === this.starterSerialized) return;
    if (this.currentSerialized !== this.lastLocalSerialized) {
      this.opts.saveLocal(this.entityId, this.currentValue, {
        updatedAt: this.lastEditAt || Date.now(),
        dirty: this.isDirtyVsCloud()
      });
      this.lastLocalSerialized = this.currentSerialized;
    }
  }

  private canUseKeepalive(serializedPayload: string): boolean {
    return estimateUtf8Bytes(serializedPayload) <= (this.opts.maxKeepaliveBytes ?? 56_000);
  }

  private async executeCloudSync(useKeepalive: boolean): Promise<boolean> {
    if (!this.entityId || !this.isDirtyVsCloud()) return true;
    if (this.inFlightPromise) {
      if (this.inFlightGen === this.generation) {
        this.pendingCoalescedSync = true;
        return this.inFlightPromise;
      }
      await this.inFlightPromise.catch(() => false);
      if (!this.entityId || !this.isDirtyVsCloud()) return true;
      if (this.inFlightPromise) {
        this.pendingCoalescedSync = true;
        return this.inFlightPromise;
      }
    }

    const targetEntity = this.entityId;
    const snapshotValue = this.currentValue;
    const snapshotSerialized = this.currentSerialized;
    const snapshotEditAt = this.lastEditAt || Date.now();
    const capturedGen = this.generation;
    const keepaliveFlag = useKeepalive && this.canUseKeepalive(snapshotSerialized);

    const abortCtrl = !keepaliveFlag && typeof AbortController !== 'undefined' ? new AbortController() : null;
    this.inFlightAbort = abortCtrl;
    this.inFlightGen = capturedGen;
    const mySeq = ++this.inFlightSeq;
    if (!keepaliveFlag) this.emitState({ syncStatus: 'saving', isSaving: true });

    const runPromise = (async (): Promise<boolean> => {
      try {
        const raw = await this.opts.saveCloud(targetEntity, snapshotValue, {
          keepalive: keepaliveFlag,
          signal: abortCtrl?.signal,
          updatedAt: snapshotEditAt
        });
        return this.applyCloudOutcome(targetEntity, capturedGen, snapshotSerialized, normalizeCloudSaveResult(raw));
      } catch {
        return this.applyCloudOutcome(targetEntity, capturedGen, snapshotSerialized, { ok: false });
      } finally {
        if (this.inFlightAbort === abortCtrl) this.inFlightAbort = null;
        if (this.inFlightSeq === mySeq) this.inFlightPromise = null;
        if (this.pendingCoalescedSync && capturedGen === this.generation && targetEntity === this.entityId && this.isDirtyVsCloud()) {
          this.pendingCoalescedSync = false;
          void this.executeCloudSync(false);
        } else {
          this.pendingCoalescedSync = false;
        }
      }
    })();

    this.inFlightPromise = runPromise;
    return runPromise;
  }

  private applyCloudOutcome(
    targetEntity: string,
    capturedGen: number,
    snapshotSer: string,
    outcome: { ok: boolean; savedAt?: string | number }
  ): boolean {
    if (capturedGen !== this.generation || targetEntity !== this.entityId) return outcome.ok;
    if (outcome.ok) {
      this.lastCloudSyncedSerialized = snapshotSer;
      const epoch = parseUtcEpochMs(outcome.savedAt) || Date.now();
      this.emitState({
        syncStatus: this.currentSerialized !== this.lastCloudSyncedSerialized ? 'dirty' : 'saved',
        isSaving: false,
        lastSavedEpoch: epoch,
        lastSavedTime: formatAutosaveClock(epoch)
      });
      return true;
    }
    this.emitState({ syncStatus: 'local_only', isSaving: false });
    return false;
  }

  public async flushNow(): Promise<boolean> {
    this.clearTimers();
    this.flushLocal();
    return this.entityId && this.isDirtyVsCloud() ? this.executeCloudSync(false) : true;
  }

  public flushForLifecycleExit(): void {
    const targetEntity = this.entityId;
    if (!targetEntity) return;
    this.clearTimers();
    this.flushLocal();
    const snapshotValue = this.currentValue;
    const snapshotSer = this.currentSerialized;
    const snapshotEditAt = this.lastEditAt || Date.now();
    const targetGen = this.generation;
    if (snapshotSer !== this.lastCloudSyncedSerialized && snapshotSer !== this.starterSerialized) {
      this.inFlightAbort?.abort();
      this.inFlightAbort = null;
      this.inFlightGen = targetGen;
      const mySeq = ++this.inFlightSeq;
      const keepalive = this.canUseKeepalive(snapshotSer);
      const p = Promise.resolve(this.opts.saveCloud(targetEntity, snapshotValue, { keepalive, updatedAt: snapshotEditAt }))
        .then((raw) => this.applyCloudOutcome(targetEntity, targetGen, snapshotSer, normalizeCloudSaveResult(raw)))
        .catch(() => this.applyCloudOutcome(targetEntity, targetGen, snapshotSer, { ok: false }))
        .finally(() => { if (this.inFlightSeq === mySeq) this.inFlightPromise = null; });
      this.inFlightPromise = p;
    }
  }

  public setEntity(nextEntityId: string, nextInitialValue: T, nextStarterValue: T, isInitialCloudSynced = true): void {
    const nextInitSer = this.opts.serialize(nextInitialValue);
    const nextStarterSer = this.opts.serialize(nextStarterValue);
    if (nextEntityId === this.entityId) {
      this.starterSerialized = nextStarterSer;
      if (!this.isDirtyVsCloud() && nextInitSer !== this.currentSerialized) {
        this.currentValue = nextInitialValue;
        this.currentSerialized = nextInitSer;
        this.lastLocalSerialized = nextInitSer;
        this.lastCloudSyncedSerialized = isInitialCloudSynced ? nextInitSer : null;
      }
      return;
    }

    this.flushForLifecycleExit();
    this.entityId = nextEntityId;
    this.hydrateBaseline(nextInitialValue, nextStarterValue, isInitialCloudSynced);
  }

  public markClean(syncedValue?: T, savedAt?: string | number): void {
    this.clearTimers();
    this.generation++;
    this.pendingCoalescedSync = false;
    this.inFlightAbort?.abort();
    this.inFlightAbort = null;
    if (syncedValue !== undefined) {
      this.currentValue = syncedValue;
      this.currentSerialized = this.opts.serialize(syncedValue);
    }
    this.lastLocalSerialized = this.currentSerialized;
    this.lastCloudSyncedSerialized = this.currentSerialized;
    const epoch = parseUtcEpochMs(savedAt) || Date.now();
    this.emitState({ syncStatus: 'saved', isSaving: false, lastSavedEpoch: epoch, lastSavedTime: formatAutosaveClock(epoch) });
  }

  public hydrateBaseline(value: T, starterValue?: T, isCloudSynced = true, savedAt?: string | number): void {
    this.clearTimers();
    this.generation++;
    this.pendingCoalescedSync = false;
    this.inFlightAbort?.abort();
    this.inFlightAbort = null;

    const ser = this.opts.serialize(value);
    this.currentValue = value;
    this.currentSerialized = ser;
    if (starterValue !== undefined) this.starterSerialized = this.opts.serialize(starterValue);
    this.lastLocalSerialized = ser;
    this.lastCloudSyncedSerialized = isCloudSynced ? ser : null;
    this.lastEditAt = parseUtcEpochMs(savedAt) || 0;

    if (!isCloudSynced && ser !== this.starterSerialized) {
      this.emitState({ syncStatus: 'local_only', isSaving: false });
      this.scheduleCloudSync();
    } else {
      const epoch = parseUtcEpochMs(savedAt);
      this.emitState({
        syncStatus: 'saved',
        isSaving: false,
        lastSavedEpoch: epoch,
        lastSavedTime: epoch > 0 ? formatAutosaveClock(epoch) : null
      });
    }
  }

  public async reset(nextValue: T): Promise<void> {
    const targetId = this.entityId;
    const prevInFlight = this.inFlightPromise;
    this.hydrateBaseline(nextValue, nextValue, true, 0);
    if (prevInFlight) await prevInFlight.catch(() => false);
    if (targetId) await Promise.resolve(this.opts.clearDraft?.(targetId)).catch(() => {});
  }

  public destroy(): void {
    this.flushForLifecycleExit();
    this.generation++;
    this.clearTimers();
    this.inFlightAbort?.abort();
  }
}
