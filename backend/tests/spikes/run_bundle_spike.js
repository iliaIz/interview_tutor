#!/usr/bin/env node
/**
 * Spec 76 S1 real-classpath spike harness (runs on the GitHub Actions host runner).
 *
 * Flow: verify pinned jars + compiled driver + stub baseline -> negative control (the semantic
 * fixture must NOT compile against the Wave A stub baseline) -> canonical-container run ->
 * strict §4.3 evaluation -> optional raised-heap diagnostic -> verdict -> persist
 * SpikeReportV1 JSON + markdown under docs/roadmap/.../spikes/ and print SPIKE_REPORT_JSON=...
 *
 * Exit code 0 means a measured report was persisted (even FAIL/CONDITIONAL_FAIL).
 * Any harness or measurement failure exits non-zero (fail-closed, no default values).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const container = require('./spike_container');
const thresholds = require('./spike_thresholds');
const { renderMarkdown } = require('./spike_markdown');

const SUPPORTED_BUNDLES = new Set(['S1']);

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) throw new Error(`Unexpected positional argument: ${token}`);
    const key = token.slice(2);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`Missing value for --${key}`);
    args[key] = value;
    i++;
  }
  return args;
}

function requirePath(p, label, checker) {
  if (!fs.existsSync(p)) throw new Error(`Missing prerequisite (${label}): ${p}`);
  if (checker && !checker(p)) throw new Error(`Prerequisite failed check (${label}): ${p}`);
}

function verifyPrerequisites(spikeRoot, stubBaseline) {
  const libs = path.join(spikeRoot, '.libs');
  requirePath(libs, 'pinned bundle jars directory', p => fs.statSync(p).isDirectory());
  const jars = fs.readdirSync(libs).filter(f => f.endsWith('.jar'));
  const expectedJars = [
    'junit-platform-launcher-6.1.3.jar',
    'junit-jupiter-engine-6.1.3.jar',
    'junit-jupiter-api-6.1.3.jar',
    'assertj-core-3.27.7.jar'
  ];
  for (const jar of expectedJars) {
    if (!jars.includes(jar)) {
      throw new Error(`Pinned jar missing from ${libs}: ${jar} (present: ${jars.join(', ')})`);
    }
  }
  if (!jars.some(j => j.startsWith('byte-buddy-'))) {
    throw new Error(`AssertJ transitive ByteBuddy jar missing from ${libs}`);
  }
  requirePath(path.join(spikeRoot, '.build', 'driver', 'spike', 'SpikeDriver.class'), 'compiled spike driver');
  for (const rel of [
    'fixtures/spike/SpikeFixtureModel.java',
    'fixtures/spike/SpikeFixtureSut.java',
    'fixtures/spike/SpikeFixtureTest.java',
    'fixtures/spike/semantic/SpikeSemanticFixture.java'
  ]) {
    requirePath(path.join(spikeRoot, rel), `fixture source ${rel}`);
  }
  requirePath(stubBaseline, 'compiled Wave A stub baseline', p => fs.statSync(p).isDirectory());
  requirePath(path.join(stubBaseline, 'org', 'junit', 'jupiter', 'api', 'extension', 'ExtensionContext.class'),
    'stub baseline JUnit extension stubs');
}

function runStubBaselineControl(spikeRoot, stubBaseline) {
  const fixture = path.join(spikeRoot, 'fixtures', 'spike', 'semantic', 'SpikeSemanticFixture.java');
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spike-stub-control-'));
  try {
    const args = ['-d', outDir, '-cp', stubBaseline, '--release', '21', '-proc:none', fixture];
    const res = spawnSync('javac', args, { encoding: 'utf8' });
    if (res.error) throw new Error(`javac negative control failed to start: ${res.error.message}`);
    const output = `${res.stdout || ''}${res.stderr || ''}`.trim();
    const failedAsExpected = res.status !== 0;
    if (!failedAsExpected) {
      throw new Error('Semantic gate fixture unexpectedly compiled against the Wave A stub baseline; '
        + 'the fixture does not demonstrate a real-library capability.');
    }
    return {
      command: `javac -d <tmp> -cp <stub-baseline> --release 21 -proc:none ${path.basename(fixture)}`,
      exitCode: res.status,
      failedAsExpected,
      outputPreview: output.slice(0, 1500)
    };
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
}

function runContainerAndRead(opts) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spike-out-'));
  try {
    // mkdtemp creates 0700 owned by the runner user; the container runs as uid 0 with all
    // capabilities dropped, so /out needs world-writable permission to create raw_report.json.
    fs.chmodSync(outDir, 0o777);
    container.runContainer({ ...opts, outDir });
    const rawPath = path.join(outDir, 'raw_report.json');
    requirePath(rawPath, 'container raw_report.json');
    const rawText = fs.readFileSync(rawPath, 'utf8');
    let raw;
    try {
      raw = JSON.parse(rawText);
    } catch (e) {
      throw new Error(`Container raw_report.json is not valid JSON: ${e.message}`);
    }
    return raw;
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
}

function buildReport(args, raw, primaryEval, diagnostic, stubControl) {
  const verdictInfo = thresholds.deriveVerdict(primaryEval, diagnostic ? diagnostic.summary : null);
  const s = raw.semantic;
  const report = {
    schemaVersion: 1,
    bundle: 'S1',
    commit: args.commit,
    runId: String(args['run-id']),
    verdict: verdictInfo.verdict,
    envelope: {
      memoryMb: 384,
      pidsLimit: 512,
      tmpFsMb: 32,
      network: 'none',
      jvmFlags: '-Xms16m -Xmx128m -XX:+UseSerialGC'
    },
    soakIterations: raw.soakIterations,
    metrics: {
      peakRssMb: raw.metrics.peakRssMb,
      heapAfterGcMaxMb: raw.metrics.heapAfterGcMaxMb,
      metaspaceDeltaMb: raw.metrics.metaspaceDeltaMb,
      classCountDelta: raw.metrics.classCountDelta,
      peakThreads: raw.metrics.peakThreads,
      childPidsPeak: raw.metrics.childPidsPeak,
      coldStartMs: raw.coldStartMs,
      perTestMs: raw.metrics.perTestMs,
      submissionP50Ms: raw.metrics.submissionP50Ms,
      oomKills: raw.metrics.oomKills,
      timeoutFailures: raw.metrics.timeoutFailures,
      gcPauseMsTotal: raw.metrics.gcPauseMsTotal
    },
    semanticGate: {
      demonstratedCapability: s.demonstratedCapability,
      deterministicRuns: s.deterministicRuns && s.passedRuns === s.runs && s.passedRuns >= 3,
      passed: s.passedRuns === s.runs && s.cleanupObserved && s.eventsComplete
    },
    cleanup: {
      classloaderReleased: raw.cleanup.classloaderReleased,
      tcclRestored: raw.cleanup.tcclRestored,
      leakedThreads: raw.cleanup.leakedThreads
    },
    recommendation: verdictInfo.recommendation,
    thresholdChecks: primaryEval.conditions,
    failedGroups: primaryEval.failedGroups,
    stubBaselineControl: stubControl,
    diagnostic: diagnostic
      ? {
          verdict: diagnostic.summary.verdict,
          envelope: {
            memoryMb: diagnostic.raw.envelope.memoryMb,
            pidsLimit: diagnostic.raw.envelope.pidsLimit,
            tmpFsMb: diagnostic.raw.envelope.tmpFsMb,
            network: diagnostic.raw.envelope.network,
            jvmFlags: diagnostic.raw.envelope.jvmFlags
          },
          metrics: diagnostic.raw.metrics,
          coldStartMs: diagnostic.raw.coldStartMs,
          failedGroups: diagnostic.evalResult.failedGroups,
          thresholdChecks: diagnostic.evalResult.conditions,
          raw: diagnostic.raw
        }
      : null,
    raw
  };
  return report;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const bundle = args.bundle || 'S1';
  if (!SUPPORTED_BUNDLES.has(bundle)) {
    throw new Error(`Bundle ${bundle} is not implemented in this ticket (T40 covers S1 only; S2a/S2b/S3/S4 are separate tickets).`);
  }
  if (!args.commit) throw new Error('--commit is required');
  if (!args['output-dir']) throw new Error('--output-dir is required');
  if (!args['stub-baseline']) throw new Error('--stub-baseline is required');
  const spikeRoot = path.resolve(args['spike-root'] || path.join(__dirname));
  const stubBaseline = path.resolve(args['stub-baseline']);
  const outputDir = path.resolve(args['output-dir']);
  const soak = Number(args.soak || 100);
  const timeoutMs = Number(args['timeout-ms'] || 2500);
  if (!Number.isInteger(soak) || soak < 20) throw new Error(`Invalid --soak: ${args.soak}`);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error(`Invalid --timeout-ms: ${args['timeout-ms']}`);
  const runId = args['run-id'] || process.env.GITHUB_RUN_ID || 'local';
  const commit = String(args.commit);

  verifyPrerequisites(spikeRoot, stubBaseline);
  const stubControl = runStubBaselineControl(spikeRoot, stubBaseline);

  const raw = runContainerAndRead({ spikeRoot, soak, timeoutMs });
  const primaryEval = thresholds.evaluateRaw(raw, { stubBaselineFailed: stubControl.failedAsExpected });

  let diagnostic = null;
  if (thresholds.canPassWithRaisedHeap(primaryEval)) {
    const raised = container.DIAGNOSTIC_RAISED_HEAP;
    const diagRaw = runContainerAndRead({
      spikeRoot,
      soak,
      timeoutMs,
      memoryMb: raised.memoryMb,
      jvmFlags: raised.jvmFlags,
      diagnostic: true
    });
    const diagEval = thresholds.evaluateRaw(diagRaw, {
      stubBaselineFailed: stubControl.failedAsExpected,
      diagnostic: true
    });
    diagnostic = {
      raw: diagRaw,
      evalResult: diagEval,
      summary: { verdict: diagEval.allOk ? 'PASS' : 'FAIL' }
    };
  }

  const report = buildReport(
    { commit, 'run-id': runId },
    raw,
    primaryEval,
    diagnostic,
    stubControl
  );

  fs.mkdirSync(outputDir, { recursive: true });
  const shortCommit = commit.slice(0, 7);
  const baseName = `${bundle.toLowerCase()}_${shortCommit}`;
  const jsonPath = path.join(outputDir, `${baseName}.json`);
  const mdPath = path.join(outputDir, `${baseName}.md`);
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  fs.writeFileSync(mdPath, renderMarkdown(report), 'utf8');

  const logReport = { ...report };
  delete logReport.raw;
  if (logReport.diagnostic) {
    const diagLog = { ...logReport.diagnostic };
    delete diagLog.raw;
    logReport.diagnostic = diagLog;
  }
  console.log(`SPIKE_REPORT_JSON=${JSON.stringify(logReport)}`);
  console.log(`SPIKE_REPORT_PERSISTED json=${jsonPath} md=${mdPath} verdict=${report.verdict}`);
}

try {
  main();
} catch (err) {
  console.error(`SPIKE_HARNESS_FAILURE=${err && err.stack ? err.stack : String(err)}`);
  process.exit(1);
}
