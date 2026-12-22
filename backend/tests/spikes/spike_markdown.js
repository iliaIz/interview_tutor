/**
 * Renders the human narrative + tables for a persisted Spec 76 spike report.
 * Pure function over the measured SpikeReportV1 payload (no hand-filled values).
 */

function fmt(value, digits = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return String(value);
  return Number.isInteger(value) ? String(value) : value.toFixed(digits);
}

function escapeCell(text) {
  return String(text == null ? '' : text).replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function table(headers, rows) {
  const lines = [];
  lines.push(`| ${headers.join(' | ')} |`);
  lines.push(`| ${headers.map(() => ':---').join(' | ')} |`);
  for (const row of rows) {
    lines.push(`| ${row.map(c => escapeCell(c)).join(' | ')} |`);
  }
  return lines.join('\n');
}

function renderEnvelope(report) {
  const env = report.envelope;
  return table(
    ['Dimension', 'Measured contract'],
    [
      ['Container memory', `--memory=${env.memoryMb}m`],
      ['PIDs limit', `--pids-limit=${env.pidsLimit}`],
      ['/tmp tmpfs', `${env.tmpFsMb} MB`],
      ['Network', env.network],
      ['JVM flags', `\`${env.jvmFlags}\``]
    ]
  );
}

function renderMetrics(report) {
  const m = report.metrics;
  return table(
    ['Metric', 'Value', 'Threshold'],
    [
      ['Peak container RSS (cgroup memory.peak)', `${fmt(m.peakRssMb)} MB`, '<= 320 MB'],
      ['Heap used after GC (max)', `${fmt(m.heapAfterGcMaxMb)} MB`, 'informational (-Xmx128m)'],
      ['Metaspace delta (iter 20 -> final)', `${fmt(m.metaspaceDeltaMb)} MB`, '<= +/-5 MB'],
      ['Loaded-class delta (iter 20 -> final)', fmt(m.classCountDelta), '<= +/-200'],
      ['Peak threads', fmt(m.peakThreads), '< 100'],
      ['Peak child PIDs', fmt(m.childPidsPeak), '<= 512'],
      ['Cold-start first test run', `${fmt(m.coldStartMs)} ms`, '<= 2000 ms'],
      ['Per-test p50', `${fmt(m.perTestMs.p50)} ms`, '-'],
      ['Per-test p95', `${fmt(m.perTestMs.p95)} ms`, '<= 1000 ms'],
      ['Per-test p99', `${fmt(m.perTestMs.p99)} ms`, '-'],
      ['Per-test max', `${fmt(m.perTestMs.max)} ms`, '<= 2500 ms'],
      ['Submission wall p50', `${fmt(m.submissionP50Ms)} ms`, 'informational'],
      ['OOM kills', fmt(m.oomKills), '0'],
      ['Timeout failures', fmt(m.timeoutFailures), '0'],
      ['GC pause total', `${fmt(m.gcPauseMsTotal)} ms`, 'informational']
    ]
  );
}

function renderThresholds(report) {
  const checks = report.thresholdChecks || [];
  return table(
    ['Check', 'Group', 'Result', 'Evidence'],
    checks.map(c => [c.id, c.group, c.ok ? 'PASS' : 'FAIL', c.detail])
  );
}

function renderSemantic(report) {
  const s = report.raw.semantic;
  const g = report.semanticGate;
  const lines = [
    `- **Verdict:** ${g.passed ? 'PASS' : 'FAIL'}`,
    `- **Demonstrated capability:** ${g.demonstratedCapability}`,
    `- **Repeated runs:** ${s.passedRuns}/${s.runs} passed`,
    `- **Deterministic repeated runs:** ${g.deterministicRuns}`,
    `- **AutoCloseable store cleanup observed:** ${s.cleanupObserved}`,
    `- **Lifecycle events complete:** ${s.eventsComplete}`,
    `- **Observed events:** \`${(s.events || []).join(', ')}\``,
    `- **Store close callbacks:** \`${(s.closed || []).join(', ')}\``
  ];
  return lines.join('\n');
}

function renderCleanup(report) {
  const c = report.raw.cleanup;
  return table(
    ['Proof', 'Measured result'],
    [
      ['Classloader released (zero reachable weak refs)', `${c.classloaderReleased} (${c.classloadersStillReachable} reachable of ${c.classloadersCreated})`],
      ['TCCL restored', String(c.tcclRestored)],
      ['Leaked threads', `${c.leakedThreads} (non-daemon: ${c.nonDaemonLeakedThreads})`],
      ['Native buffer growth (iteration 20 -> final)', `${fmt(c.nativeBufferGrowthBytes, 0)} bytes`],
      ['GC pause count', String(report.raw.details.gcPauseCount)]
    ]
  );
}

function renderIterations(report) {
  const rows = report.raw.details.iterations || [];
  if (rows.length === 0) return '_No iterations recorded._';
  const pick = new Set([1, 5, 10, 20, 50, rows.length]);
  const selected = rows.filter(r => pick.has(r.iteration));
  return table(
    ['Iteration', 'Submission ms', 'Baseline', 'Mutants killed', 'Heap MB', 'Metaspace MB', 'Classes', 'Threads', 'cgroup current MB', 'cgroup peak MB'],
    selected.map(r => [
      r.iteration,
      fmt(r.submissionMs, 1),
      r.baselinePassed ? 'pass' : 'FAIL',
      `${r.mutantsKilled}/5`,
      fmt(r.heapUsedMb),
      fmt(r.metaspaceUsedMb),
      r.loadedClasses,
      r.liveThreads,
      fmt(r.cgroupCurrentMb),
      fmt(r.cgroupPeakMb)
    ])
  );
}

function renderStubControl(report) {
  const c = report.stubBaselineControl;
  if (!c) return '_Not recorded._';
  return [
    `- **Fixture:** \`fixtures/spike/semantic/SpikeSemanticFixture.java\` compiled against the Wave A stub baseline.`,
    `- **javac exit code:** \`${c.exitCode}\``,
    `- **Failed as required (semantic gate cannot be satisfied by stubs):** \`${c.failedAsExpected}\``,
    '',
    '```text',
    (c.outputPreview || '').trim(),
    '```'
  ].join('\n');
}

function renderDiagnostic(report) {
  if (!report.diagnostic) return '_Not run: the canonical envelope either passed or failed outside the memory/latency groups._';
  const d = report.diagnostic;
  return [
    `- **Diagnostic envelope:** \`--memory=${d.envelope.memoryMb}m\`, JVM \`${d.envelope.jvmFlags}\` (diagnostic only, never a production proposal by itself).`,
    `- **Diagnostic verdict:** ${d.verdict}`,
    `- **Diagnostic failed checks:** ${d.failedGroups.length ? d.failedGroups.join(', ') : 'none'}`,
    `- **Diagnostic peak RSS:** ${fmt(d.metrics.peakRssMb)} MB; per-test p95 ${fmt(d.metrics.perTestMs.p95)} ms; cold start ${fmt(d.metrics.coldStartMs)} ms.`
  ].join('\n');
}

function renderMarkdown(report) {
  const fallbackMap = require('./spike_thresholds').fallbackMapping;
  const lines = [
    `# Spike Report — ${report.bundle} (commit \`${report.commit.slice(0, 7)}\`)`,
    '',
    `- **Schema:** SpikeReportV1 (schemaVersion ${report.schemaVersion})`,
    `- **Bundle:** ${report.bundle} — JUnit 6.1.3 + AssertJ 3.27.7 (parent-loader design)`,
    `- **Commit:** \`${report.commit}\``,
    `- **GitHub Actions run ID:** \`${report.runId}\``,
    `- **Verdict:** **${report.verdict}**`,
    `- **Soak iterations:** ${report.soakIterations}`,
    '',
    '## Canonical Envelope',
    '',
    renderEnvelope(report),
    '',
    '## Metrics',
    '',
    renderMetrics(report),
    '',
    '## Threshold Checklist (Spec 76 §4.3)',
    '',
    renderThresholds(report),
    '',
    '## Semantic Gate',
    '',
    renderSemantic(report),
    '',
    '## Stub Baseline Negative Control',
    '',
    renderStubControl(report),
    '',
    '## Cleanup Proof',
    '',
    renderCleanup(report),
    '',
    '## Soak Samples',
    '',
    renderIterations(report),
    '',
    '## Diagnostic Raised-Heap Run (Conditional-Fail Evidence)',
    '',
    renderDiagnostic(report),
    '',
    '## Recommendation & Fallback Mapping (Spec 76 §4.4)',
    '',
    report.recommendation,
    '',
    `> ${fallbackMap(report.verdict)}`,
    '',
    '> Evidence only: production flags, sandbox image, catalogs, and the legacy 42 remain untouched unless a separate post-spike ADR/spec approves a diff.',
    ''
  ];
  return lines.join('\n');
}

module.exports = { renderMarkdown };
