/**
 * proxyRouteHandler.ts — Pure control-frame parser & custody helper for LiteLLM_Proxy
 * routing frames (`proxy_route_selected`, `key_rotated`) inside UpstreamLiveChannel.
 */

export interface ProxyRouteSelectedEvent {
  type: 'proxy_route_selected';
  requestedModel: string;
  targetModel: string;
  previousModel?: string | null;
  keyMask: string;
  previousKeyMask?: string | null;
  apiVersion?: 'v1alpha' | 'v1beta';
  attemptIndex?: number;
  isFallback?: boolean;
  keyRotated?: boolean;
  modelRotated?: boolean;
  resumptionStripped?: boolean;
}

export interface UpstreamControlInspectionResult {
  handled: boolean;
  targetModel?: string;
  shouldClearResumption: boolean;
  rotated: boolean;
}

/**
 * Inspects upstream proxy control frames before pipeline dispatch so internal
 * gateway routing events never leak to downstream browser WebSockets.
 */
export function inspectUpstreamProxyControlFrame(parsed: any): UpstreamControlInspectionResult {
  if (parsed?.type === 'key_rotated') {
    console.warn(
      `🔁 Upstream rotated key [${parsed.previousKeyMask} -> ${parsed.activeKeyMask}]: clearing local stale resumption handle.`
    );
    return { handled: true, shouldClearResumption: true, rotated: true };
  }

  if (parsed?.type === 'proxy_route_selected') {
    const evt = parsed as Partial<ProxyRouteSelectedEvent>;
    const targetModel =
      typeof evt.targetModel === 'string' && evt.targetModel.trim().length > 0
        ? evt.targetModel.trim()
        : undefined;
    const shouldClearResumption = Boolean(
      evt.resumptionStripped || evt.keyRotated || evt.modelRotated
    );

    if (shouldClearResumption) {
      console.warn(
        `🔀 [UPSTREAM_ROUTE_SELECTED] ${JSON.stringify({
          requestedModel: evt.requestedModel ?? null,
          targetModel: targetModel ?? null,
          keyMask: evt.keyMask ?? null,
          apiVersion: evt.apiVersion ?? null,
          isFallback: Boolean(evt.isFallback),
          keyRotated: Boolean(evt.keyRotated),
          modelRotated: Boolean(evt.modelRotated),
          resumptionStripped: Boolean(evt.resumptionStripped)
        })}`
      );
    }

    return {
      handled: true,
      targetModel,
      shouldClearResumption,
      rotated: shouldClearResumption
    };
  }

  return { handled: false, shouldClearResumption: false, rotated: false };
}
