/**
 * Spec 74 §4.3-4.4: baseline assertion-execution probe wire & persistence contracts.
 * Additive, optional; absent on legacy payloads and rows.
 */
export interface AssertionSiteProbe {
  file: string;
  line: number;           // 1-based
  column?: number;
  executedInBaseline: boolean;
}

export interface BaselineAssertionProbe {
  status: 'OK' | 'FAILED';
  sites: AssertionSiteProbe[];
  unexecutedSites?: AssertionSiteProbe[];
  code?: 'ASSERTION_SITES_UNEXECUTED' | 'ASSERTION_PROBE_UNAVAILABLE';
}
