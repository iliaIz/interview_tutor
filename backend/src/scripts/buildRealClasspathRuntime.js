#!/usr/bin/env node
'use strict';

/**
 * Spec 79 T47/T52: offline real-classpath runtime bootstrap (profile-aware).
 * 1. Ensures every pinned jar in <profile>-jars.json exists in the profile libs dir with
 *    matching SHA-256 (downloads from Maven Central only when missing/corrupt).
 * 2. Writes an LF-normalized lock copy consumed by the daemon manifest check.
 * 3. Compiles the profile bridge sources (plus shared common sources, outside runner/)
 *    against the pinned jars into the profile bridge dir via staging + atomic rename.
 * Never touches buildSandbox stub compilation or backend/bin.
 */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { resolveRealClasspathPaths } = require('../services/sandbox/SandboxRealClasspathRuntime');

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function normalizeLf(text) {
  return text.replace(/\r\n/g, '\n');
}

function quoteArg(value) {
  const normalized = value.replace(/\\/g, '/');
  return /\s/.test(normalized) ? `"${normalized}"` : normalized;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableHttpStatus(status) {
  return status === 429 || status === 408 || (status >= 500 && status <= 599);
}

function parseRetryAfterMs(response) {
  const raw = response.headers && typeof response.headers.get === 'function'
    ? response.headers.get('retry-after')
    : null;
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) return Math.max(0, dateMs - Date.now());
  return null;
}

async function downloadJar(entry, targetPath, tag) {
  const response = await fetch(entry.url, { redirect: 'follow' });
  if (!response.ok) {
    const err = new Error(`[${tag}] Failed to download ${entry.fileName}: HTTP ${response.status} (${entry.url})`);
    err.retryable = isRetryableHttpStatus(response.status);
    err.retryAfterMs = parseRetryAfterMs(response);
    throw err;
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const tmpPath = `${targetPath}.download-${process.pid}`;
  fs.writeFileSync(tmpPath, bytes);
  const actual = sha256File(tmpPath);
  if (actual !== entry.sha256) {
    fs.rmSync(tmpPath, { force: true });
    const err = new Error(`[${tag}] SHA-256 mismatch for ${entry.fileName}: expected ${entry.sha256}, got ${actual}`);
    err.retryable = false;
    throw err;
  }
  fs.renameSync(tmpPath, targetPath);
}

async function downloadJarWithRetry(entry, targetPath, tag, options = {}) {
  const maxAttempts = options.maxAttempts || 5;
  const baseDelayMs = options.baseDelayMs === undefined ? 1000 : options.baseDelayMs;
  const maxDelayMs = options.maxDelayMs || 10000;
  const sleepFn = options.sleepFn || sleep;
  let lastError = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await downloadJar(entry, targetPath, tag);
      return;
    } catch (err) {
      lastError = err;
      const retryable = err && err.retryable !== false;
      if (!retryable || attempt === maxAttempts) break;
      const exponentialMs = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt - 1));
      const retryAfterMs = Number.isFinite(err.retryAfterMs) ? Math.min(maxDelayMs, err.retryAfterMs) : 0;
      await sleepFn(Math.max(exponentialMs, retryAfterMs));
    }
  }
  throw lastError;
}

function listJavaSources(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJavaSources(full));
    else if (entry.isFile() && entry.name.endsWith('.java')) out.push(full);
  }
  return out;
}

function listProfileJavaSources(paths) {
  const out = [];
  for (const dir of paths.bridgeSourceDirs) out.push(...listJavaSources(dir));
  return out.sort();
}

async function ensureJars(paths) {
  const tag = paths.logTag;
  const manifestText = normalizeLf(fs.readFileSync(paths.manifestPath, 'utf8'));
  const manifest = JSON.parse(manifestText);
  if (!Array.isArray(manifest.jars) || manifest.jars.length === 0) {
    throw new Error(`[${tag}] ${path.basename(paths.manifestPath)} declares no jars`);
  }
  fs.mkdirSync(paths.libsDir, { recursive: true });
  const jarPaths = [];
  for (const entry of manifest.jars) {
    const target = path.join(paths.libsDir, entry.fileName);
    let downloadError = null;
    let needsDownload = true;
    if (fs.existsSync(target) && sha256File(target) === entry.sha256) {
      needsDownload = false;
    }
    if (needsDownload) {
      try {
        await downloadJarWithRetry(entry, target, tag);
        downloadError = null;
      } catch (err) {
        downloadError = err;
      }
      if (downloadError) throw downloadError;
    }
    if (sha256File(target) !== entry.sha256) {
      throw new Error(`[${tag}] Verification failed for ${entry.fileName}`);
    }
    jarPaths.push(target);
  }
  fs.writeFileSync(paths.lockPath, manifestText, 'utf8');
  console.log(`[${tag}] Verified ${jarPaths.length} pinned jars -> ${paths.libsDir}`);
  return jarPaths;
}

function compileBridge(paths, jarPaths) {
  const tag = paths.logTag;
  const sources = listProfileJavaSources(paths);
  if (sources.length === 0) {
    throw new Error(`[${tag}] No bridge sources found in ${paths.bridgeSourceDirs.join(', ')}`);
  }
  const stagingDir = `${paths.bridgeDir}.staging-${process.pid}`;
  fs.rmSync(stagingDir, { recursive: true, force: true });
  fs.mkdirSync(stagingDir, { recursive: true });
  const argFile = path.join(os.tmpdir(), `${paths.profile}-bridge-javac-${process.pid}.txt`);
  const classpath = jarPaths.join(path.delimiter);
  const lines = [
    '--release', '21',
    '-proc:none',
    '-parameters',
    '-Xlint:none',
    '-encoding', 'UTF-8',
    '-d', quoteArg(stagingDir),
    '-classpath', quoteArg(classpath),
    ...sources.map(quoteArg)
  ];
  fs.writeFileSync(argFile, `${lines.join('\n')}\n`, 'utf8');
  try {
    const result = spawnSync('javac', [`@${argFile}`], { encoding: 'utf8' });
    if (result.error) {
      throw new Error(`[${tag}] javac failed to start: ${result.error.message}`);
    }
    if (result.status !== 0) {
      throw new Error(`[${tag}] Bridge compilation failed:\n${result.stderr || result.stdout}`);
    }
    fs.rmSync(paths.bridgeDir, { recursive: true, force: true });
    fs.renameSync(stagingDir, paths.bridgeDir);
  } finally {
    fs.rmSync(argFile, { force: true });
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
  if (!fs.existsSync(paths.bridgeClassPath)) {
    throw new Error(`[${tag}] Bridge compilation produced no ${paths.bridgeClassPath}`);
  }
  console.log(`[${tag}] Compiled ${sources.length} bridge sources -> ${paths.bridgeDir}`);
}

async function bootstrapRealClasspathRuntime(profile, options = {}) {
  const paths = resolveRealClasspathPaths(profile, options);
  const jarPaths = await ensureJars(paths);
  compileBridge(paths, jarPaths);
  return paths;
}

module.exports = {
  bootstrapRealClasspathRuntime,
  ensureJars,
  compileBridge,
  downloadJarWithRetry,
  sha256File,
  normalizeLf
};
