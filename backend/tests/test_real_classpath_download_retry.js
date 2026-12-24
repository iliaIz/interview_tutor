#!/usr/bin/env node
'use strict';

/**
 * Spec 79: real-classpath jar bootstrap retry policy.
 * Ensures transient Maven Central 429/5xx responses are retried with backoff,
 * while permanent 4xx and SHA-256 mismatches still fail closed without retry.
 */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { downloadJarWithRetry } = require('../src/scripts/buildRealClasspathRuntime');

const PAYLOAD = Buffer.from('pinned-jar-payload-v1');
const PAYLOAD_SHA = crypto.createHash('sha256').update(PAYLOAD).digest('hex');

async function main() {
  const counts = { flaky: 0, notFound: 0, badSha: 0 };
  const server = http.createServer((req, res) => {
    if (req.url === '/flaky429') {
      counts.flaky += 1;
      if (counts.flaky <= 2) {
        res.writeHead(429, { 'Retry-After': '0' });
        res.end('rate limited');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/java-archive' });
      res.end(PAYLOAD);
      return;
    }
    if (req.url === '/notfound') {
      counts.notFound += 1;
      res.writeHead(404);
      res.end('missing');
      return;
    }
    if (req.url === '/badsha') {
      counts.badSha += 1;
      res.writeHead(200);
      res.end(Buffer.from('corrupted'));
      return;
    }
    res.writeHead(500);
    res.end('unexpected');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'real-classpath-retry-'));
  const base = `http://127.0.0.1:${port}`;

  try {
    const delays = [];
    const sleepFn = async (ms) => { delays.push(ms); };
    const target = path.join(tmpDir, 'flaky.jar');
    await downloadJarWithRetry(
      { fileName: 'flaky.jar', url: `${base}/flaky429`, sha256: PAYLOAD_SHA },
      target,
      'S1_TEST',
      { maxAttempts: 5, baseDelayMs: 10, maxDelayMs: 40, sleepFn }
    );
    assert.strictEqual(counts.flaky, 3, 'expected two 429 retries then success');
    assert.strictEqual(delays.length, 2, 'expected backoff sleeps between retries');
    assert.ok(delays[0] >= 10 && delays[1] >= 20, `expected exponential backoff, got ${delays.join(',')}`);
    assert.ok(fs.readFileSync(target).equals(PAYLOAD), 'downloaded bytes must match payload');

    let notFoundErr = null;
    try {
      await downloadJarWithRetry(
        { fileName: 'missing.jar', url: `${base}/notfound`, sha256: PAYLOAD_SHA },
        path.join(tmpDir, 'missing.jar'),
        'S1_TEST',
        { maxAttempts: 5, baseDelayMs: 1, maxDelayMs: 2, sleepFn }
      );
    } catch (err) {
      notFoundErr = err;
    }
    assert.ok(notFoundErr && /HTTP 404/.test(notFoundErr.message), 'HTTP 404 must fail closed');
    assert.strictEqual(counts.notFound, 1, 'HTTP 404 must not be retried');

    let shaErr = null;
    try {
      await downloadJarWithRetry(
        { fileName: 'bad.jar', url: `${base}/badsha`, sha256: PAYLOAD_SHA },
        path.join(tmpDir, 'bad.jar'),
        'S1_TEST',
        { maxAttempts: 5, baseDelayMs: 1, maxDelayMs: 2, sleepFn }
      );
    } catch (err) {
      shaErr = err;
    }
    assert.ok(shaErr && /SHA-256 mismatch/.test(shaErr.message), 'SHA-256 mismatch must fail closed');
    assert.strictEqual(counts.badSha, 1, 'SHA-256 mismatch must not be retried');
    assert.ok(!fs.existsSync(path.join(tmpDir, 'bad.jar')), 'corrupt jar must not be promoted');
    assert.ok(!fs.existsSync(`${path.join(tmpDir, 'bad.jar')}.download-${process.pid}`), 'temp download must be cleaned');

    console.log('PASS test_real_classpath_download_retry');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : String(err));
  process.exit(1);
});
