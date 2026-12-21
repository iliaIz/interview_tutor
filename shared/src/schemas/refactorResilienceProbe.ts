/**
 * Spec 74 §4.4-4.5: observe-only Refactor-Resilience Probe contract.
 * Persisted only as telemetry/result; fixture source is never stored in payloads.
 */
export interface RefactorResilienceProbeFile {
  path: string;
  content: string;
}

export interface RefactorResilienceFixture {
  fixtureId: string;
  description: string;
  refactoredWorkspaceFiles: RefactorResilienceProbeFile[];
}

export interface RefactorResilienceProbeResult {
  fixtureId: string;
  status: 'PASSED' | 'FAILED' | 'SKIPPED';
  mode: 'observe_only';
  baselinePassed: boolean;
  mutationScore?: number;
  stillbornCount?: number;
  error?: string;
}
