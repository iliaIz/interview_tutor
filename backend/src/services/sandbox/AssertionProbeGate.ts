import type { BaselineAssertionProbe, CodingChallenge } from '@interview-prep/shared';
import type { SandboxExecutionResponse } from './JvmExecutionService';

/**
 * AssertionProbeGate.ts
 * Spec 74 §4.3 fail-closed baseline assertion-probe gate.
 * Advisory when `assertionProbeRequired` is absent/false (never changes the verdict).
 */
export type AssertionProbeGateCode = 'ASSERTION_SITES_UNEXECUTED' | 'ASSERTION_PROBE_UNAVAILABLE';

export interface AssertionProbeGateResult {
  passed: boolean;
  required: boolean;
  code?: AssertionProbeGateCode;
  error?: string;
  probe?: BaselineAssertionProbe;
}

function isWellFormedSite(site: unknown): site is { file: string; line: number; executedInBaseline: boolean } {
  if (!site || typeof site !== 'object') return false;
  const s = site as Record<string, unknown>;
  return typeof s.file === 'string' && typeof s.line === 'number' && Number.isFinite(s.line)
    && typeof s.executedInBaseline === 'boolean';
}

function isWellFormedProbe(probe: unknown): probe is BaselineAssertionProbe {
  if (!probe || typeof probe !== 'object') return false;
  const p = probe as Record<string, unknown>;
  if (p.status !== 'OK' && p.status !== 'FAILED') return false;
  if (!Array.isArray(p.sites)) return false;
  if (!p.sites.every(isWellFormedSite)) return false;
  if (p.unexecutedSites !== undefined) {
    if (!Array.isArray(p.unexecutedSites) || !p.unexecutedSites.every(isWellFormedSite)) return false;
  }
  return true;
}

export function evaluateAssertionProbeGate(
  manifest: Pick<CodingChallenge, 'assertionProbeRequired'> | undefined | null,
  sandboxResult: Pick<SandboxExecutionResponse, 'assertionProbe'> | undefined | null
): AssertionProbeGateResult {
  const required = manifest?.assertionProbeRequired === true;
  const probe = sandboxResult?.assertionProbe;

  if (!required) {
    return { passed: true, required: false, ...(probe !== undefined ? { probe } : {}) };
  }

  if (!isWellFormedProbe(probe)) {
    return {
      passed: false,
      required: true,
      code: 'ASSERTION_PROBE_UNAVAILABLE',
      error: 'ASSERTION_PROBE_UNAVAILABLE: baseline assertion probe data is missing or malformed'
    };
  }

  const unexecuted = [
    ...(probe.unexecutedSites ?? []),
    ...probe.sites.filter((site) => site.executedInBaseline === false)
  ];
  const seen = new Set<string>();
  const uniqueUnexecuted = unexecuted.filter((site) => {
    const key = `${site.file}:${site.line}:${site.column ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  if (uniqueUnexecuted.length > 0) {
    const locations = uniqueUnexecuted.slice(0, 5).map((s) => `${s.file}:${s.line}`).join(', ');
    return {
      passed: false,
      required: true,
      code: 'ASSERTION_SITES_UNEXECUTED',
      error: `ASSERTION_SITES_UNEXECUTED: ${uniqueUnexecuted.length} assertion site(s) not executed in baseline (${locations})`,
      probe
    };
  }

  if (probe.status !== 'OK') {
    return {
      passed: false,
      required: true,
      code: 'ASSERTION_PROBE_UNAVAILABLE',
      error: probe.code === 'ASSERTION_PROBE_UNAVAILABLE'
        ? 'ASSERTION_PROBE_UNAVAILABLE: baseline assertion probe instrumentation failed'
        : 'ASSERTION_PROBE_UNAVAILABLE: baseline assertion probe did not complete cleanly',
      probe
    };
  }

  return { passed: true, required: true, probe };
}
