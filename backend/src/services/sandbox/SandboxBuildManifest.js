'use strict';

/**
 * Spec 80 §4: single source of truth for sandbox source hashing, build manifest
 * validation, and the clean atomic javac build. Shared by the builder CLI
 * (src/scripts/buildSandbox.js) and JvmDaemonClient. No second walker/hash.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const SCHEMA_VERSION = 1;
const ALGORITHM = 'sha256-paths-contents-v1';
const MANIFEST_FILENAME = 'sandbox-build.json';
const COMPILER_SERVICE_CLASS = 'com/assessment/sandbox/CompilerService.class';

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function toPosixRelative(fromDir, fullPath) {
  return path.relative(fromDir, fullPath).split(path.sep).join('/');
}

/** @param {string} runnerDir */
function listJavaSources(runnerDir) {
  /** @type {Array<{ relativePath: string, absolutePath: string }>} */
  const sources = [];
  if (!fs.existsSync(runnerDir)) return sources;
  const walk = (dir) => {
    const entries = fs.readdirSync(dir).sort();
    for (const entry of entries) {
      const fullPath = path.join(dir, entry);
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory()) walk(fullPath);
      else if (entry.endsWith('.java')) {
        sources.push({ relativePath: toPosixRelative(runnerDir, fullPath), absolutePath: fullPath });
      }
    }
  };
  walk(runnerDir);
  sources.sort((a, b) => (a.relativePath < b.relativePath ? -1 : a.relativePath > b.relativePath ? 1 : 0));
  return sources;
}

function computeJavacVersion() {
  const res = spawnSync('javac', ['-version'], { encoding: 'utf8' });
  const raw = `${res.stdout || ''}\n${res.stderr || ''}`.trim();
  const firstLine = raw.split(/\r?\n/).map((line) => line.trim()).find((line) => line.length > 0);
  if (res.error || res.status !== 0 || !firstLine) {
    const detail = res.error ? res.error.message : raw || `exit code ${res.status}`;
    throw new Error(`[SANDBOX_BUILD] Failed to determine javac version: ${detail}`);
  }
  return firstLine;
}

/** @param {string} runnerDir @param {string} [javacVersion] */
function computeBuildIdentity(runnerDir, javacVersion) {
  const version = javacVersion || computeJavacVersion();
  const sources = listJavaSources(runnerDir);
  const hash = crypto.createHash('sha256');
  hash.update(`javacVersion\0${version}\n`);
  hash.update(`algorithm\0${ALGORITHM}\n`);
  for (const source of sources) {
    const digest = sha256Hex(fs.readFileSync(source.absolutePath));
    hash.update(`${source.relativePath}\0${digest}\n`);
  }
  return { buildId: hash.digest('hex'), sourceCount: sources.length, sources, javacVersion: version };
}

/** @param {string} binDir */
function readBuildManifest(binDir) {
  const manifestPath = path.join(binDir, MANIFEST_FILENAME);
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.schemaVersion !== SCHEMA_VERSION) return null;
    if (parsed.algorithm !== ALGORITHM) return null;
    if (typeof parsed.buildId !== 'string' || !/^[0-9a-f]{64}$/.test(parsed.buildId)) return null;
    if (!Number.isInteger(parsed.sourceCount) || parsed.sourceCount < 0) return null;
    if (typeof parsed.javacVersion !== 'string' || parsed.javacVersion.trim().length === 0) return null;
    if (typeof parsed.builtAt !== 'string' || parsed.builtAt.trim().length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * @param {{ runnerDir: string, binDir: string, javacVersion?: string }} options
 */
function checkBuildFreshness(options) {
  const manifest = readBuildManifest(options.binDir);
  if (!manifest) {
    return { fresh: false, reason: 'manifest-missing-or-invalid', manifest: null, buildId: null, javacVersion: null };
  }
  const identity = computeBuildIdentity(options.runnerDir, options.javacVersion);
  if (manifest.buildId !== identity.buildId) {
    return {
      fresh: false,
      reason: 'build-id-mismatch',
      manifest,
      buildId: identity.buildId,
      javacVersion: identity.javacVersion
    };
  }
  const classPath = path.join(options.binDir, COMPILER_SERVICE_CLASS);
  if (!fs.existsSync(classPath)) {
    return {
      fresh: false,
      reason: 'compiler-service-class-missing',
      manifest,
      buildId: identity.buildId,
      javacVersion: identity.javacVersion
    };
  }
  return {
    fresh: true,
    reason: 'fresh',
    manifest,
    buildId: identity.buildId,
    javacVersion: identity.javacVersion
  };
}

function quoteArgFileLine(filePath) {
  return /\s/.test(filePath) ? `"${filePath.replace(/"/g, '\\"')}"` : filePath;
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Windows antivirus/indexers can transiently hold freshly written class files,
 * making directory rename fail with EPERM/EBUSY. Retry those codes only.
 */
function renameDirectoryWithRetry(fromDir, toDir, attempts = 12, delayMs = 100) {
  let lastError = null;
  for (let i = 0; i < attempts; i++) {
    try {
      fs.renameSync(fromDir, toDir);
      return;
    } catch (err) {
      lastError = err;
      const code = err && err.code;
      if (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY' && code !== 'ENOTEMPTY') {
        throw err;
      }
      sleepSync(delayMs);
    }
  }
  throw lastError;
}

function resolveBuildPaths(options) {
  const backendDir = options.backendDir || path.resolve(__dirname, '../../..');
  const runnerDir = options.runnerDir || path.join(backendDir, 'src/services/sandbox/runner');
  const binDir = options.binDir || path.join(backendDir, 'bin');
  return { backendDir, runnerDir, binDir };
}

/**
 * Clean atomic build: compile into a sibling staging dir, write manifest, then
 * rename bin -> backup, staging -> bin, delete backup. Failure preserves bin.
 * @param {{ backendDir?: string, runnerDir?: string, binDir?: string, javacVersion?: string, quiet?: boolean }} [options]
 */
function buildSandbox(options = {}) {
  const { backendDir, runnerDir, binDir } = resolveBuildPaths(options);
  const identity = computeBuildIdentity(runnerDir, options.javacVersion);
  if (identity.sourceCount === 0) {
    throw new Error(`[SANDBOX_BUILD] No Java runner sources found under ${runnerDir}`);
  }
  const parentDir = path.dirname(binDir);
  fs.mkdirSync(parentDir, { recursive: true });
  const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const stagingDir = path.join(parentDir, `bin.sandbox-staging-${suffix}`);
  const backupDir = path.join(parentDir, `bin.sandbox-backup-${suffix}`);
  const argFile = path.join(parentDir, `bin.sandbox-sources-${suffix}.txt`);
  let movedOldBin = false;
  try {
    fs.mkdirSync(stagingDir, { recursive: true });
    const lines = identity.sources.map((source) => quoteArgFileLine(source.absolutePath));
    fs.writeFileSync(argFile, `${lines.join('\n')}\n`, 'utf8');
    if (!options.quiet) {
      console.log(`Compiling ${identity.sourceCount} Java sandbox files into staging...`);
    }
    const result = spawnSync('javac', ['-d', stagingDir, `@${argFile}`], { stdio: 'inherit' });
    if (result.error) throw new Error(`[SANDBOX_BUILD] javac invocation failed: ${result.error.message}`);
    if (result.status !== 0) {
      throw new Error(`[SANDBOX_BUILD] javac failed with exit code ${result.status}; previous bin preserved`);
    }
    const manifest = {
      schemaVersion: SCHEMA_VERSION,
      algorithm: ALGORITHM,
      buildId: identity.buildId,
      sourceCount: identity.sourceCount,
      javacVersion: identity.javacVersion,
      builtAt: new Date().toISOString()
    };
    fs.writeFileSync(path.join(stagingDir, MANIFEST_FILENAME), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    if (fs.existsSync(binDir)) {
      renameDirectoryWithRetry(binDir, backupDir);
      movedOldBin = true;
    }
    renameDirectoryWithRetry(stagingDir, binDir);
    if (movedOldBin) {
      fs.rmSync(backupDir, { recursive: true, force: true });
      movedOldBin = false;
    }
    if (!options.quiet) {
      console.log(`✅ Java sandbox runner compiled successfully. buildId=${identity.buildId}`);
    }
    return { buildId: identity.buildId, manifest, sourceCount: identity.sourceCount, binDir, backendDir };
  } catch (err) {
    if (movedOldBin && !fs.existsSync(binDir) && fs.existsSync(backupDir)) {
      try { fs.renameSync(backupDir, binDir); } catch {}
    }
    throw err;
  } finally {
    try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(argFile, { force: true }); } catch {}
    if (fs.existsSync(backupDir) && fs.existsSync(binDir)) {
      try { fs.rmSync(backupDir, { recursive: true, force: true }); } catch {}
    }
  }
}

module.exports = {
  SCHEMA_VERSION,
  ALGORITHM,
  MANIFEST_FILENAME,
  COMPILER_SERVICE_CLASS,
  listJavaSources,
  computeJavacVersion,
  computeBuildIdentity,
  readBuildManifest,
  checkBuildFreshness,
  resolveBuildPaths,
  buildSandbox
};
