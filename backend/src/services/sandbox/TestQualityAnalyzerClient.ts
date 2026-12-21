import { JvmDaemonClient } from './JvmDaemonClient';
import { sanitizeAnalyzerChannelError } from './analyzerChannelErrors';
import {
  AnalyzeTestQualityRequest,
  AnalyzeTestQualityResponse,
  AnalyzerChannelAttempt,
  TestQualityAnalysisResult
} from './testQualityTypes';

/**
 * TestQualityAnalyzerClient.ts
 * Single transport seam for the compiler-grade analyzer daemon operation.
 * Channel 1: resident daemon (one bounded retry on failure).
 * Channel 2: same Java analyzer through isolated CLI subprocess.
 * Returns explicit channel attempts so Gate 2 can fail closed with ANALYSIS_UNAVAILABLE.
 */
export class TestQualityAnalyzerClient {
  private static readonly TIMEOUT_MS = 8000;
  private static readonly RETRY_DELAY_MS = 120;

  public static async analyze(request: AnalyzeTestQualityRequest): Promise<TestQualityAnalysisResult> {
    JvmDaemonClient.ensureCompiled();
    const payload = JSON.stringify(request);
    const attempts: AnalyzerChannelAttempt[] = [];

    let daemonReady = false;
    try {
      daemonReady = await JvmDaemonClient.ensureDaemonRunning();
    } catch (err: any) {
      attempts.push({ channel: 'daemon', error: sanitizeAnalyzerChannelError(err) });
    }

    if (daemonReady) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const outcome = await this.tryDaemon(payload, attempts);
        if (outcome) return outcome;
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, this.RETRY_DELAY_MS));
        }
      }
    } else if (attempts.length === 0) {
      attempts.push({ channel: 'daemon', error: 'Resident sandbox daemon is unavailable' });
    }

    return this.analyzeViaCli(payload, attempts);
  }

  private static async tryDaemon(
    payload: string,
    attempts: AnalyzerChannelAttempt[]
  ): Promise<TestQualityAnalysisResult | null> {
    try {
      const output = await JvmDaemonClient.sendToDaemon(payload, this.TIMEOUT_MS);
      const parsed = this.parseResponse(output);
      if (!parsed.okResponse || !parsed.response) {
        attempts.push({ channel: 'daemon', error: parsed.error || 'Malformed analyzer response' });
        return null;
      }
      const response = parsed.response;
      if (response.ok) return { response, attempts };
      if (response.parseErrors && response.parseErrors.length > 0) {
        attempts.push({ channel: 'daemon', error: response.error || 'ANALYSIS_PARSE_FAILED' });
        return { response, attempts };
      }
      attempts.push({ channel: 'daemon', error: response.error || 'ANALYZER_FAILED' });
      return null;
    } catch (err: any) {
      attempts.push({ channel: 'daemon', error: sanitizeAnalyzerChannelError(err) });
      return null;
    }
  }

  private static async analyzeViaCli(
    payload: string,
    attempts: AnalyzerChannelAttempt[]
  ): Promise<TestQualityAnalysisResult> {
    try {
      const result = await JvmDaemonClient.executeViaCli(payload, this.TIMEOUT_MS);
      if (result.error) {
        const channelError = sanitizeAnalyzerChannelError(result.error);
        attempts.push({ channel: 'cli', error: channelError });
        return { response: null, attempts, error: `CLI analyzer failed: ${channelError}` };
      }
      const parsed = this.parseResponse(result.output);
      if (!parsed.okResponse || !parsed.response) {
        const error = parsed.error || 'Malformed analyzer response';
        attempts.push({ channel: 'cli', error });
        return { response: null, attempts, error };
      }
      const response = parsed.response;
      if (response.ok) return { response, attempts };
      if (response.parseErrors && response.parseErrors.length > 0) {
        attempts.push({ channel: 'cli', error: response.error || 'ANALYSIS_PARSE_FAILED' });
        return { response, attempts };
      }
      const error = response.error || 'ANALYZER_FAILED';
      attempts.push({ channel: 'cli', error });
      return { response: null, attempts, error };
    } catch (err: any) {
      const error = sanitizeAnalyzerChannelError(err);
      attempts.push({ channel: 'cli', error });
      return { response: null, attempts, error };
    }
  }

  private static parseResponse(output: string): {
    okResponse: boolean;
    response?: AnalyzeTestQualityResponse;
    error?: string;
  } {
    if (!output || !output.trim()) {
      return { okResponse: false, error: 'Empty analyzer output' };
    }
    const trimmed = output.trim();
    const start = trimmed.indexOf('{');
    if (start < 0) {
      return { okResponse: false, error: 'Analyzer output contains no JSON object' };
    }
    try {
      const parsed = JSON.parse(trimmed.slice(start));
      if (parsed && typeof parsed.ok === 'boolean' && Array.isArray(parsed.findings)) {
        return { okResponse: true, response: parsed as AnalyzeTestQualityResponse };
      }
      return { okResponse: false, error: 'Analyzer response missing ok/findings fields' };
    } catch (err: any) {
      return { okResponse: false, error: `Malformed analyzer JSON: ${err?.message || 'parse error'}` };
    }
  }
}
