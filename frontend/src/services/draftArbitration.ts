/**
 * draftArbitration.ts
 * Pure UTC Last-Write-Wins (LWW) draft resolution across local cache and server storage.
 * Prevents local-timezone skew and server-restart manifest wipe bugs.
 * Cognitive bounding limit: <= 100 lines (Rule 8 compliant).
 */

import { parseUtcEpochMs } from '@interview-prep/shared/tutor';

export interface LocalDraftCandidate<T> {
  payload: T;
  updatedAt: number;
  syncedServerEpoch?: number;
  dirty?: boolean;
  starterFingerprint?: string;
}

export interface ServerDraftCandidate<T> {
  payload: T;
  updatedAt?: string | number | null;
}

export interface ArbitrateDraftInput<T> {
  local: LocalDraftCandidate<T> | null;
  server: ServerDraftCandidate<T> | null;
  serverKnown?: boolean;
  starter: T;
  currentStarterFingerprint?: string;
  isValidPayload?: (payload: T) => boolean;
}

export interface ArbitratedDraftResult<T> {
  payload: T;
  source: 'local' | 'server' | 'starter';
  needsCloudSync: boolean;
  serverEpoch: number;
  resolvedUpdatedAt: number;
}

export function resolveDraftWinner<T>(input: ArbitrateDraftInput<T>): ArbitratedDraftResult<T> {
  const validate = input.isValidPayload ?? (() => true);

  let validLocal: LocalDraftCandidate<T> | null =
    input.local && validate(input.local.payload) ? input.local : null;

  // Discard stale local draft only when starter schema fingerprint explicitly changed
  if (
    validLocal &&
    input.currentStarterFingerprint &&
    validLocal.starterFingerprint &&
    validLocal.starterFingerprint !== input.currentStarterFingerprint
  ) {
    validLocal = null;
  }

  const validServer: ServerDraftCandidate<T> | null =
    input.server && validate(input.server.payload) ? input.server : null;

  const serverEpoch = validServer ? parseUtcEpochMs(validServer.updatedAt) : 0;

  if (validLocal && validServer) {
    if (validLocal.dirty === false) {
      if (serverEpoch > (validLocal.syncedServerEpoch || 0)) {
        return {
          payload: validServer.payload,
          source: 'server',
          needsCloudSync: false,
          serverEpoch,
          resolvedUpdatedAt: serverEpoch
        };
      }
      return {
        payload: validLocal.payload,
        source: 'local',
        needsCloudSync: false,
        serverEpoch,
        resolvedUpdatedAt: validLocal.updatedAt
      };
    }

    if (validLocal.updatedAt >= serverEpoch) {
      return {
        payload: validLocal.payload,
        source: 'local',
        needsCloudSync: true,
        serverEpoch,
        resolvedUpdatedAt: validLocal.updatedAt
      };
    }

    return {
      payload: validServer.payload,
      source: 'server',
      needsCloudSync: false,
      serverEpoch,
      resolvedUpdatedAt: serverEpoch
    };
  }

  if (validLocal) {
    // Only treat synced local cache as remotely deleted when server state was actually fetched
    if (input.serverKnown !== false && validLocal.dirty === false && (validLocal.syncedServerEpoch || 0) > 0) {
      return {
        payload: input.starter,
        source: 'starter',
        needsCloudSync: false,
        serverEpoch: 0,
        resolvedUpdatedAt: 0
      };
    }
    return {
      payload: validLocal.payload,
      source: 'local',
      needsCloudSync: validLocal.dirty !== false,
      serverEpoch: 0,
      resolvedUpdatedAt: validLocal.updatedAt
    };
  }

  if (validServer) {
    return {
      payload: validServer.payload,
      source: 'server',
      needsCloudSync: false,
      serverEpoch,
      resolvedUpdatedAt: serverEpoch
    };
  }

  return {
    payload: input.starter,
    source: 'starter',
    needsCloudSync: false,
    serverEpoch: 0,
    resolvedUpdatedAt: 0
  };
}
