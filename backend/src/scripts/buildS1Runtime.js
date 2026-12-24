#!/usr/bin/env node
'use strict';

/**
 * Spec 79 T47: offline S1 real-classpath runtime bootstrap.
 * 1. Ensures every pinned jar in s1-jars.json exists in SANDBOX_S1_LIBS_DIR with matching SHA-256
 *    (downloads from Maven Central only when missing/corrupt).
 * 2. Writes an LF-normalized lock copy consumed by the daemon manifest check.
 * 3. Compiles the S1 bridge sources (outside runner/) against the pinned jars into
 *    SANDBOX_S1_BRIDGE_DIR via a staging directory and atomic rename.
 * Never touches buildSandbox stub compilation or backend/bin.
 */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { resolveS1Paths, S1_LOCK_FILENAME } = require('../services/sandbox/SandboxS1Runtime');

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

async function downloadJar(entry, targetPath) {
  const response = await fetch(entry.url, { redirect: 'follow' });
  if (!response.ok) {
    throw new Error(`[S1_RUNTIME] Failed to download ${entry.fileName}: HTTP ${response.status} (${entry.url})`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const tmpPath = `${targetPath}.download-${process.pid}`;
  fs.writeFileSync(tmpPath, bytes);
  const actual = sha256File(tmpPath);
  if (actual !== entry.sha256) {
    fs.rmSync(tmpPath, { force: true });
    throw new Error(`[S1_RUNTIME] SHA-256 mismatch for ${entry.fileName}: expected ${entry.sha256}, got ${actual}`);
  }
  fs.renameSync(tmpPath, targetPath);
}

function listJavaSources(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJavaSources(full));
    else if (entry.isFile() && entry.name.endsWith('.java')) out.push(full);
  }
  return out.sort();
}

async function ensureJars(paths) {
  const manifestText = normalizeLf(fs.readFileSync(paths.manifestPath, 'utf8'));
  const manifest = JSON.parse(manifestText);
  if (!Array.isArray(manifest.jars) || manifest.jars.length === 0) {
    throw new Error('[S1_RUNTIME] s1-jars.json declares no jars');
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
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        try {
          await downloadJar(entry, target);
          downloadError = null;
          break;
        } catch (err) {
          downloadError = err;
        }
      }
      if (downloadError) throw downloadError;
    }
    if (sha256File(target) !== entry.sha256) {
      throw new Error(`[S1_RUNTIME] Verification failed for ${entry.fileName}`);
    }
    jarPaths.push(target);
  }
  fs.writeFileSync(paths.lockPath, manifestText, 'utf8');
  console.log(`[S1_RUNTIME] Verified ${jarPaths.length} pinned jars -> ${paths.libsDir}`);
  return jarPaths;
}

function compileBridge(paths, jarPaths) {
  const sources = listJavaSources(paths.bridgeSourceDir);
  if (sources.length === 0) {
    throw new Error(`[S1_RUNTIME] No bridge sources found in ${paths.bridgeSourceDir}`);
  }
  const stagingDir = `${paths.bridgeDir}.staging-${process.pid}`;
  fs.rmSync(stagingDir, { recursive: true, force: true });
  fs.mkdirSync(stagingDir, { recursive: true });
  const argFile = path.join(os.tmpdir(), `s1-bridge-javac-${process.pid}.txt`);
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
      throw new Error(`[S1_RUNTIME] javac failed to start: ${result.error.message}`);
    }
    if (result.status !== 0) {
      throw new Error(`[S1_RUNTIME] Bridge compilation failed:\n${result.stderr || result.stdout}`);
    }
    fs.rmSync(paths.bridgeDir, { recursive: true, force: true });
    fs.renameSync(stagingDir, paths.bridgeDir);
  } finally {
    fs.rmSync(argFile, { force: true });
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
  if (!fs.existsSync(paths.bridgeClassPath)) {
    throw new Error(`[S1_RUNTIME] Bridge compilation produced no ${paths.bridgeClassPath}`);
  }
  console.log(`[S1_RUNTIME] Compiled ${sources.length} bridge sources -> ${paths.bridgeDir}`);
}

async function bootstrapS1Runtime(options = {}) {
  const paths = resolveS1Paths(options);
  const jarPaths = await ensureJars(paths);
  compileBridge(paths, jarPaths);
  return paths;
}

if (require.main === module) {
  bootstrapS1Runtime().catch((err) => {
    console.error(err && err.message ? err.message : `[S1_RUNTIME] ${String(err)}`);
    process.exit(1);
  });
}

module.exports = { bootstrapS1Runtime, ensureJars, compileBridge, sha256File, normalizeLf };
