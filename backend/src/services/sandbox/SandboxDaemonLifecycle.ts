import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { sendDaemonRequest } from './SandboxDaemonSocket';
import { resolveRealClasspathEnv } from './SandboxRealClasspathRuntime';

/**
 * Spec 80 §5: local resident-daemon identity, ownership, replacement and
 * explicit stop. Never kills an unknown listener; remote hosts are untouched.
 */
export interface DaemonInfo {
  ok: true;
  buildId: string | null;
  pid: number;
  port: number;
}

export interface DaemonPidFileData {
  pid: number;
  port: number;
  buildId: string | null;
  startedAt: string;
}

export type DaemonProbe =
  | { kind: 'absent' }
  | { kind: 'daemon'; info: DaemonInfo }
  | { kind: 'unknown'; detail: string };

export interface EnsureLocalDaemonOptions {
  host: string;
  port: number;
  binPath: string;
  buildId: string;
}

export interface EnsureLocalDaemonResult {
  reused: boolean;
  replaced: boolean;
  info: DaemonInfo;
}

export function isLocalHost(host: string): boolean {
  return host === '127.0.0.1' || host === 'localhost';
}

export function getDaemonPidFilePath(port: number): string {
  return path.join(os.tmpdir(), `interview-sandbox-daemon-${port}.json`);
}

export function readDaemonPidFile(port: number): DaemonPidFileData | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(getDaemonPidFilePath(port), 'utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Number.isInteger(parsed.pid) || parsed.pid <= 0) return null;
    if (parsed.port !== port) return null;
    if (!(parsed.buildId === null || typeof parsed.buildId === 'string')) return null;
    if (typeof parsed.startedAt !== 'string' || parsed.startedAt.length === 0) return null;
    return parsed as DaemonPidFileData;
  } catch {
    return null;
  }
}

function isZombieOnLinux(pid: number): boolean {
  if (process.platform !== 'linux') return false;
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const closeParen = stat.lastIndexOf(')');
    if (closeParen < 0) return false;
    const state = stat.slice(closeParen + 1).trim().split(/\s+/)[0];
    return state === 'Z' || state === 'X';
  } catch {
    return false;
  }
}

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return !isZombieOnLinux(pid);
  } catch (err: any) {
    if (err?.code === 'EPERM') return !isZombieOnLinux(pid);
    return false;
  }
}

export function removeDaemonPidFile(port: number, expectedPid?: number): boolean {
  const pidFile = getDaemonPidFilePath(port);
  try {
    if (expectedPid !== undefined) {
      const current = readDaemonPidFile(port);
      if (!current || current.pid !== expectedPid) return false;
    }
    fs.rmSync(pidFile, { force: true });
    return true;
  } catch {
    return false;
  }
}

function syncSleep(ms: number): void {
  const sab = new SharedArrayBuffer(4);
  Atomics.wait(new Int32Array(sab), 0, 0, ms);
}

function waitUntilDeadSync(pid: number, timeoutMs: number): boolean {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return true;
    syncSleep(100);
  }
  return !isProcessAlive(pid);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitUntilDead(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return true;
    await delay(100);
  }
  return !isProcessAlive(pid);
}

export interface StopOwnedResult {
  stopped: boolean;
  pid?: number;
  forced?: boolean;
  reason: string;
}

/** Synchronous variant used before rebuilding bin (Windows open-file safety). */
export function stopOwnedDaemonSync(port: number): StopOwnedResult {
  const pidData = readDaemonPidFile(port);
  if (!pidData) return { stopped: false, reason: 'no-owned-pid-file' };
  if (!isProcessAlive(pidData.pid)) {
    removeDaemonPidFile(port, pidData.pid);
    return { stopped: false, pid: pidData.pid, reason: 'stale-pid-file-removed' };
  }
  try {
    process.kill(pidData.pid, 'SIGTERM');
  } catch (err: any) {
    return { stopped: false, pid: pidData.pid, reason: `terminate-failed: ${err?.message}` };
  }
  let forced = false;
  if (!waitUntilDeadSync(pidData.pid, 2000)) {
    forced = true;
    try {
      process.kill(pidData.pid, 'SIGKILL');
    } catch {}
    waitUntilDeadSync(pidData.pid, 1000);
  }
  const dead = !isProcessAlive(pidData.pid);
  if (dead) removeDaemonPidFile(port, pidData.pid);
  return { stopped: dead, pid: pidData.pid, forced, reason: dead ? 'stopped' : 'still-alive' };
}

export async function stopOwnedDaemon(port: number): Promise<StopOwnedResult> {
  const pidData = readDaemonPidFile(port);
  if (!pidData) return { stopped: false, reason: 'no-owned-pid-file' };
  if (!isProcessAlive(pidData.pid)) {
    removeDaemonPidFile(port, pidData.pid);
    return { stopped: false, pid: pidData.pid, reason: 'stale-pid-file-removed' };
  }
  try {
    process.kill(pidData.pid, 'SIGTERM');
  } catch (err: any) {
    return { stopped: false, pid: pidData.pid, reason: `terminate-failed: ${err?.message}` };
  }
  let forced = false;
  if (!(await waitUntilDead(pidData.pid, 2000))) {
    forced = true;
    try {
      process.kill(pidData.pid, 'SIGKILL');
    } catch {}
    await waitUntilDead(pidData.pid, 1000);
  }
  const dead = !isProcessAlive(pidData.pid);
  if (dead) removeDaemonPidFile(port, pidData.pid);
  return { stopped: dead, pid: pidData.pid, forced, reason: dead ? 'stopped' : 'still-alive' };
}

export async function probeDaemon(host: string, port: number, timeoutMs = 1500): Promise<DaemonProbe> {
  let raw: string;
  try {
    raw = await sendDaemonRequest(host, port, JSON.stringify({ operation: 'daemonInfo' }), timeoutMs);
  } catch (err: any) {
    if (err?.code === 'ECONNREFUSED') return { kind: 'absent' };
    return { kind: 'unknown', detail: err?.message || String(err) };
  }
  try {
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      parsed.ok === true &&
      Number.isInteger(parsed.pid) &&
      Number.isInteger(parsed.port) &&
      (parsed.buildId === null || typeof parsed.buildId === 'string')
    ) {
      return {
        kind: 'daemon',
        info: { ok: true, buildId: parsed.buildId, pid: parsed.pid, port: parsed.port }
      };
    }
  } catch {}
  return { kind: 'unknown', detail: `invalid daemonInfo response: ${raw.slice(0, 160)}` };
}

export async function waitForMatchingDaemon(
  host: string,
  port: number,
  expectedBuildId: string,
  timeoutMs = 6000,
  pollMs = 100,
  spawnState?: { spawnError: string | null }
): Promise<DaemonInfo> {
  const deadline = Date.now() + timeoutMs;
  let lastDetail = 'no response';
  while (Date.now() < deadline) {
    if (spawnState?.spawnError) {
      throw new Error(`[SANDBOX_DAEMON] Failed to spawn ResidentSandboxDaemon on ${host}:${port}: ${spawnState.spawnError}`);
    }
    const probe = await probeDaemon(host, port, 1000);
    if (probe.kind === 'daemon' && probe.info.buildId === expectedBuildId) {
      return probe.info;
    }
    if (probe.kind === 'daemon') {
      lastDetail = `listener buildId=${String(probe.info.buildId)} != expected ${expectedBuildId}`;
    } else if (probe.kind === 'unknown') {
      lastDetail = probe.detail;
    }
    await delay(pollMs);
  }
  throw new Error(
    `[SANDBOX_DAEMON] Daemon at ${host}:${port} did not become ready with buildId=${expectedBuildId} within ${timeoutMs}ms (${lastDetail}).`
  );
}

function spawnDetachedDaemon(
  binPath: string,
  port: number,
  buildId: string,
  pidFile: string
): { spawnError: string | null } {
  const state: { spawnError: string | null } = { spawnError: null };
  const child = spawn(
    'java',
    [
      '-Xms32m',
      '-Xmx256m',
      '-XX:+UseSerialGC',
      '-cp',
      binPath,
      'com.assessment.sandbox.ResidentSandboxDaemon',
      String(port),
      '--build-id',
      buildId,
      '--pid-file',
      pidFile
    ],
    { stdio: 'ignore', detached: true, env: resolveRealClasspathEnv(path.dirname(binPath)) }
  );
  child.on('error', (err) => {
    state.spawnError = err.message;
  });
  child.unref();
  return state;
}

async function spawnAndWait(host: string, port: number, binPath: string, buildId: string): Promise<DaemonInfo> {
  const pidFile = getDaemonPidFilePath(port);
  const spawnState = spawnDetachedDaemon(binPath, port, buildId, pidFile);
  return waitForMatchingDaemon(host, port, buildId, 6000, 100, spawnState);
}

export async function ensureLocalDaemon(options: EnsureLocalDaemonOptions): Promise<EnsureLocalDaemonResult> {
  const { host, port, binPath, buildId } = options;
  const probe = await probeDaemon(host, port);
  if (probe.kind === 'daemon' && probe.info.buildId === buildId) {
    return { reused: true, replaced: false, info: probe.info };
  }
  if (probe.kind === 'unknown') {
    throw new Error(
      `[SANDBOX_DAEMON] Unknown listener on ${host}:${port} (${probe.detail}); no matching owned PID file. ` +
        `Refusing to kill it or execute against it. Stop the foreign process or set a different SANDBOX_DAEMON_PORT.`
    );
  }
  if (probe.kind === 'daemon') {
    const pidData = readDaemonPidFile(port);
    const owned =
      pidData !== null &&
      pidData.port === port &&
      pidData.pid === probe.info.pid &&
      isProcessAlive(pidData.pid);
    if (!owned) {
      throw new Error(
        `[SANDBOX_DAEMON] Listener on ${host}:${port} reports stale/legacy buildId=${String(probe.info.buildId)} ` +
          `(expected ${buildId}) but no matching owned PID file at ${getDaemonPidFilePath(port)}. ` +
          `Refusing to kill it or execute against it.`
      );
    }
    const stopResult = await stopOwnedDaemon(port);
    if (!stopResult.stopped) {
      throw new Error(
        `[SANDBOX_DAEMON] Failed to stop owned stale daemon pid=${probe.info.pid} on ${host}:${port}: ${stopResult.reason}`
      );
    }
    const info = await spawnAndWait(host, port, binPath, buildId);
    return { reused: false, replaced: true, info };
  }

  // No listener: clean stale PID file or replace a live owned process that is not serving.
  const pidData = readDaemonPidFile(port);
  if (pidData) {
    if (!isProcessAlive(pidData.pid)) {
      removeDaemonPidFile(port, pidData.pid);
    } else {
      try {
        const info = await waitForMatchingDaemon(host, port, buildId, 1000, 100);
        return { reused: true, replaced: false, info };
      } catch {
        const stopResult = await stopOwnedDaemon(port);
        if (!stopResult.stopped && stopResult.reason !== 'no-owned-pid-file') {
          throw new Error(
            `[SANDBOX_DAEMON] Owned daemon pid=${pidData.pid} on ${host}:${port} is not serving and could not be stopped: ${stopResult.reason}`
          );
        }
      }
    }
  }
  const info = await spawnAndWait(host, port, binPath, buildId);
  return { reused: false, replaced: false, info };
}
