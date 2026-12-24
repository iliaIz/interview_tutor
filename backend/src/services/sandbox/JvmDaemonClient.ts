import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFile } from 'child_process';
import {
  COMPILER_SERVICE_CLASS,
  buildSandbox,
  checkBuildFreshness,
  readBuildManifest,
  resolveBuildPaths
} from './SandboxBuildManifest';
import { sendDaemonRequest, probeTcpPort } from './SandboxDaemonSocket';
import { resolveRealClasspathEnv } from './SandboxRealClasspathRuntime';
import {
  ensureLocalDaemon,
  getDaemonPidFilePath,
  isLocalHost,
  stopOwnedDaemon,
  stopOwnedDaemonSync
} from './SandboxDaemonLifecycle';

/**
 * JvmDaemonClient.ts
 * Manages low-latency communication with the Hot Resident JVM Sandbox Daemon (< 80ms)
 * and provides resilient fallback to isolated subprocess execution.
 * Freshness/lifecycle logic lives in SandboxBuildManifest + SandboxDaemonLifecycle (Spec 80).
 * Cognitive bounding limit: <= 350 lines.
 */
export class JvmDaemonClient {
  private static binPath = resolveBuildPaths({}).binDir;
  private static portOverride: number | null = null;
  private static hostOverride: string | null = null;
  private static verifiedFresh = false;
  private static daemonEnsurePromise: Promise<boolean> | null = null;

  public static get daemonPort(): number {
    if (this.portOverride !== null) return this.portOverride;
    const parsed = parseInt(process.env.SANDBOX_DAEMON_PORT || '8099', 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 8099;
  }

  public static set daemonPort(value: number) {
    this.portOverride = value;
  }

  public static get daemonHost(): string {
    if (this.hostOverride !== null) return this.hostOverride;
    return process.env.SANDBOX_DAEMON_HOST || '127.0.0.1';
  }

  public static set daemonHost(value: string) {
    this.hostOverride = value;
  }

  public static getLocalDaemonPidFilePath(portOverride?: number): string {
    return getDaemonPidFilePath(portOverride ?? this.daemonPort);
  }

  /**
   * Spec 80 §4.3: rebuild a missing/stale local bin via the shared clean builder.
   * Successful checks are cached per process; failures throw explicit errors.
   */
  public static ensureCompiled(): void {
    if (!isLocalHost(this.daemonHost)) return;
    if (this.verifiedFresh) return;
    const { runnerDir, binDir } = resolveBuildPaths({ binDir: this.binPath });
    const freshness = checkBuildFreshness({ runnerDir, binDir });
    if (!freshness.fresh) {
      // Stop an owned local daemon before replacing bin (Windows open-file safety).
      try {
        stopOwnedDaemonSync(this.daemonPort);
      } catch {}
      try {
        buildSandbox({
          runnerDir,
          binDir,
          javacVersion: freshness.javacVersion || undefined
        });
      } catch (err: any) {
        throw new Error(`[SANDBOX_BUILD] Fresh bin build failed: ${err?.message || String(err)}`);
      }
      const rebuilt = readBuildManifest(binDir);
      if (!rebuilt) {
        throw new Error(`[SANDBOX_BUILD] Build completed without a valid sandbox-build.json in ${binDir}`);
      }
    }
    const classFile = path.join(binDir, COMPILER_SERVICE_CLASS);
    if (!fs.existsSync(classFile)) {
      throw new Error(`[SANDBOX_BUILD] Missing compiled class ${classFile} after freshness check`);
    }
    this.verifiedFresh = true;
  }

  public static async waitForDaemonPort(timeoutMs = 2000, pollIntervalMs = 50): Promise<boolean> {
    const host = this.daemonHost;
    const port = this.daemonPort;
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (await probeTcpPort(host, port, Math.min(pollIntervalMs + 200, 1500))) return true;
      await new Promise((r) => setTimeout(r, pollIntervalMs));
    }
    return false;
  }

  /**
   * Spec 80 §5.2: local host verifies identity/ownership and may replace only an
   * owned stale daemon; remote host keeps wait-only behavior.
   */
  public static async ensureDaemonRunning(): Promise<boolean> {
    if (this.daemonEnsurePromise) return this.daemonEnsurePromise;
    this.daemonEnsurePromise = this.ensureDaemonRunningInternal().finally(() => {
      this.daemonEnsurePromise = null;
    });
    return this.daemonEnsurePromise;
  }

  private static async ensureDaemonRunningInternal(): Promise<boolean> {
    const host = this.daemonHost;
    const port = this.daemonPort;
    if (!isLocalHost(host)) {
      if (await probeTcpPort(host, port, 1500)) return true;
      return this.waitForDaemonPort(2500, 100);
    }
    this.ensureCompiled();
    const { binDir } = resolveBuildPaths({ binDir: this.binPath });
    const manifest = readBuildManifest(binDir);
    if (!manifest) {
      throw new Error(`[SANDBOX_DAEMON] Missing/invalid sandbox-build.json in ${binDir}; cannot verify daemon identity`);
    }
    const result = await ensureLocalDaemon({
      host,
      port,
      binPath: binDir,
      buildId: manifest.buildId
    });
    return result.info.port === port;
  }

  /**
   * Spec 80 §5.2: explicit stop of the owned local daemon recorded in the PID file.
   */
  public static async stopLocalDaemon(portOverride?: number): Promise<boolean> {
    if (!isLocalHost(this.daemonHost)) return false;
    const port = portOverride ?? this.daemonPort;
    const result = await stopOwnedDaemon(port);
    return result.stopped;
  }

  public static async sendToDaemon(payloadJson: string, timeoutMs = 4000): Promise<string> {
    return sendDaemonRequest(this.daemonHost, this.daemonPort, payloadJson, timeoutMs);
  }

  /**
   * Fallback: executes via classic isolated execFile subprocess
   */
  public static async executeViaCli(payloadJson: string, timeoutMs = 4000): Promise<{ output: string; error?: string }> {
    const tempFilePath = path.join(os.tmpdir(), `sandbox_req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.json`);
    fs.writeFileSync(tempFilePath, payloadJson, 'utf-8');

    return new Promise((resolve) => {
      execFile(
        'java',
        ['-Xms32m', '-Xmx256m', '-XX:+UseSerialGC', '-cp', this.binPath, 'com.assessment.sandbox.CompilerService', tempFilePath],
        {
          timeout: timeoutMs,
          maxBuffer: 10 * 1024 * 1024,
          env: resolveRealClasspathEnv(path.dirname(this.binPath))
        },
        (error, stdout, stderr) => {
          try {
            if (fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);
          } catch {}

          if (error) {
            if (error.killed) {
              return resolve({
                output: '',
                error: `Превышен лимит времени выполнения (${timeoutMs} мс). Возможен бесконечный цикл или deadlock!`
              });
            }
            return resolve({
              output: '',
              error: stderr || error.message || 'Ошибка запуска песочницы Java'
            });
          }

          resolve({ output: stdout.trim() });
        }
      );
    });
  }

  /**
   * Dual-mode compiler runner: tries fast Hot Resident Daemon with transient retry, falls back to CLI.
   */
  public static async runCompiler(payloadJson: string, timeoutMs = 10000): Promise<{ output: string; error?: string }> {
    try {
      this.ensureCompiled();
      const isDaemonUp = await this.ensureDaemonRunning();
      if (isDaemonUp) {
        try {
          const output = await this.sendToDaemon(payloadJson, timeoutMs);
          return { output };
        } catch (err: any) {
          console.warn(`⚠️ Daemon failed during execution (${err?.message}), attempting 1 retry...`);
          try {
            await new Promise((r) => setTimeout(r, 120));
            const output = await this.sendToDaemon(payloadJson, timeoutMs);
            return { output };
          } catch (retryErr: any) {
            console.warn(`⚠️ Daemon retry failed (${retryErr?.message}), evaluating fallback options...`);
          }
        }
      }
    } catch (err: any) {
      return { output: '', error: err?.message || String(err) };
    }

    if (!isLocalHost(this.daemonHost)) {
      return {
        output: '',
        error: `Sandbox daemon (${this.daemonHost}:${this.daemonPort}) недоступен. Убедитесь, что контейнер interview-sandbox запущен в Docker Compose.`
      };
    }

    return this.executeViaCli(payloadJson, timeoutMs);
  }
}
