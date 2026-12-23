/**
 * Renders the human narrative + tables for a persisted Spec 76 spike report.
 * Pure function over the measured SpikeReportV1 payload (no hand-filled values).
 */

const { getBundle } = require('./spike_bundles');
const { fallbackMapping } = require('./spike_thresholds');

function fmt(value, digits = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return String(value);
  return Number.isInteger(value) ? String(value) : value.toFixed(digits);
}

function escapeCell(text) {
  return String(text == null ? '' : text).replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function jsonCell(value) {
  return JSON.stringify(value == null ? null : value);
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
  const cleanupLabel = report.bundle === 'S1'
    ? 'AutoCloseable store cleanup observed'
    : report.bundle === 'S3'
      ? 'Per-test mapper/validator cleanup callbacks observed'
      : 'Cleanup callbacks observed';
  const lines = [
    `- **Verdict:** ${g.passed ? 'PASS' : 'FAIL'}`,
    `- **Demonstrated capability:** ${g.demonstratedCapability}`,
    `- **Repeated runs:** ${s.passedRuns}/${s.runs} passed`,
    `- **Deterministic repeated runs:** ${g.deterministicRuns}`,
    `- **${cleanupLabel}:** ${s.cleanupObserved}`,
    `- **Lifecycle events complete:** ${s.eventsComplete}`,
    `- **Observed events:** \`${(s.events || []).join(', ')}\``,
    `- **Cleanup callbacks:** \`${(s.closed || []).join(', ')}\``
  ];
  const fixtures = s.fixtures || [];
  if (fixtures.length > 1) {
    lines.push('', table(
      ['Fixture', 'Runs', 'Passed', 'Deterministic', 'Cleanup', 'Events complete', 'Events', 'Closed'],
      fixtures.map(f => [
        f.className,
        f.runs,
        f.passedRuns,
        f.deterministicRuns,
        f.cleanupObserved,
        f.eventsComplete,
        (f.events || []).join(', '),
        (f.closed || []).join(', ')
      ])
    ));
  }
  return lines.join('\n');
}

function renderCleanup(report) {
  const c = report.raw.cleanup;
  const rows = [
    ['Classloader released (zero reachable weak refs)', `${c.classloaderReleased} (${c.classloadersStillReachable} reachable of ${c.classloadersCreated})`],
    ['TCCL restored', String(c.tcclRestored)],
    ['TCCL restored after every variant', `${c.tcclRestoredAfterEveryVariant} (${c.variantsObserved} variants observed)`],
    ['Inline mocks cleared after every variant', String(c.inlineMocksCleared)],
    ['Thread locals clean after every variant', String(c.threadLocalsClean)],
    ['Cleanup failures', `${c.cleanupFailureCount} across ${c.cleanupCount} cleanup passes`],
    ['Leaked threads', `${c.leakedThreads} (non-daemon: ${c.nonDaemonLeakedThreads})`],
    ['Native buffer growth (iteration 20 -> final)', `${fmt(c.nativeBufferGrowthBytes, 0)} bytes`],
    ['GC pause count', String(report.raw.details.gcPauseCount)]
  ];
  if (report.bundle === 'S3') {
    const s3 = report.s3Controls || {};
    rows.push(
      ['S3 per-test lifecycle runs', String(s3.soakLifecycleRuns)],
      ['ObjectMapper created / released per test', `${s3.mappersCreated} / ${s3.mappersReleased}`],
      ['ValidatorFactory created / closed per test', `${s3.validatorsCreated} / ${s3.validatorsClosed}`],
      ['ParameterMessageInterpolator configured instances', `${s3.interpolatorInstances} (configured=${s3.interpolatorConfigured})`],
      ['S3 lifecycle counter read failures', String(s3.counterReadFailures)]
    );
  }
  return table(['Proof', 'Measured result'], rows);
}

function renderControls(report) {
  const a = report.s2aControls || {};
  const b = report.s2bControls || {};
  const rb = report.retransformBudget || {};
  const rows = [];
  if (report.bundle === 'S2a') {
    rows.push(
      ['S2a applicable', String(a.applicable)],
      ['Active MockMaker', `${a.activeMockMaker} (proxy: ${a.activeMockMakerIsProxy})`],
      ['No JVM -javaagent', `${a.noJavaAgent} ${jsonCell(a.javaAgentArgs)}`],
      ['No ByteBuddy instrumentation', `${a.noByteBuddyInstrumentation} (PremainAttach=${a.premainAttachInstrumentationPresent}, PremainAttachAccess=${a.premainAttachAccessInstrumentationPresent}, Installer=${a.byteBuddyInstallerInstrumentationPresent})`],
      ['No mockitoboot temp jar', `${a.noMockitobootTempJar} ${jsonCell(a.mockitobootTempJars)}`],
      ['Final control validation', `${a.finalCheckPassed} violations=${jsonCell(a.finalViolations)}`]
    );
  } else if (report.bundle === 'S2b') {
    rows.push(
      ['S2b applicable', String(b.applicable)],
      ['Static agent only', `${b.staticAgentOnly} ${jsonCell(b.staticAgentArgs)}`],
      ['Active MockMaker', `${b.activeMockMaker} (inline: ${b.activeMockMakerIsInline})`],
      ['No ByteBuddyAgent self-attach', `attempted=${b.selfAttachAttempted}, loadedAtStartup=${b.byteBuddyAgentLoadedAtStartup}, loadedAtEnd=${b.byteBuddyAgentLoadedAtEnd}`],
      ['Final control validation', `${b.finalCheckPassed} violations=${jsonCell(b.finalViolations)}`]
    );
  } else if (report.bundle === 'S3') {
    const c3 = report.s3Controls || {};
    rows.push(
      ['S3 applicable', String(c3.applicable)],
      ['Jackson generation / version / jar', `${c3.jacksonGeneration} / ${c3.jacksonVersion} / ${c3.jacksonDatabindJar}`],
      ['Single Jackson generation', `single=${c3.singleJacksonGeneration}, gen2=${c3.jacksonGen2Present}, gen3=${c3.jacksonGen3Present}, jackson3Absent=${c3.jackson3Absent}`],
      ['Spring WebMvc standalone only', `springWebMvc=${c3.springWebMvcPresent}, standaloneMockMvcOnly=${c3.standaloneMockMvcOnly}, noFullApplicationContext=${c3.noFullApplicationContext}, applicationContextUsed=${c3.applicationContextUsed}`],
      ['ValidatorFactory present / closeable', `${c3.validatorFactoryPresent} / ${c3.validatorFactoryCloseable}`],
      ['ParameterMessageInterpolator / Unified EL absent', `${c3.parameterMessageInterpolatorPresent} / ${c3.unifiedElAbsent}`],
      ['Offline JSON/validation libraries', `networknt=${c3.networkntPresent}, jsonAssert=${c3.jsonAssertPresent}, jsonPath=${c3.jsonPathPresent}`],
      ['Per-test ObjectMapper lifecycle', `objectMapperCloseable=${c3.objectMapperCloseable}, createdAndReleased=${c3.mapperPerTestCreatedAndReleased}, mappers=${c3.mappersCreated}/${c3.mappersReleased}`],
      ['Per-test ValidatorFactory lifecycle', `createdAndClosed=${c3.validatorPerTestCreatedAndClosed}, validators=${c3.validatorsCreated}/${c3.validatorsClosed}, interpolatorInstances=${c3.interpolatorInstances}, interpolatorConfigured=${c3.interpolatorConfigured}`],
      ['Lifecycle totals', `perTestLifecycleOk=${c3.perTestLifecycleOk}, runs=${c3.soakLifecycleRuns}, counterReadFailures=${c3.counterReadFailures}`],
      ['Offline classpath schema IRI', String(c3.offlineSchemaClasspathIri)],
      ['Child bytecode scan', `completed=${c3.bytecodeScanCompleted} violations=${jsonCell(c3.bytecodeViolations)} startupViolations=${jsonCell(c3.startupViolations)}`]
    );
  }
  rows.push(
    ['Retransform budget applicable', String(rb.applicable)],
    ['Retransform budget limit (per submission)', fmt(rb.limit)],
    ['Submissions measured', fmt(rb.submissionsMeasured)],
    ['Max retransforms per submission (variant / cleanup / total)', `${fmt(rb.maxVariantRetransformsPerSubmission)} / ${fmt(rb.maxCleanupRetransformsPerSubmission)} / ${fmt(rb.maxTotalRetransformsPerSubmission)}`],
    ['Within retransform budget', String(rb.withinBudget)],
    ['Total retransforms (variant / cleanup / semantic / warmup / other)', `${fmt(rb.variantRetransforms)} / ${fmt(rb.cleanupRetransforms)} / ${fmt(rb.semanticRetransforms)} / ${fmt(rb.warmupRetransforms)} / ${fmt(rb.otherRetransforms)}`],
    ['Total retransformed classes', fmt(rb.totalRetransformedClasses)]
  );
  return table(['Control', 'Measured'], rows);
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
  const bundle = getBundle(report.bundle);
  const lines = [];
  if (c.fixtures && c.fixtures.length > 1) {
    lines.push(`- **Fixtures (${c.fixtures.length}) compiled against the Wave A stub baseline:**`);
    for (const f of c.fixtures) {
      lines.push(`  - \`${f.fixture}\`: javac exit \`${f.exitCode}\`, failed as required \`${f.failedAsExpected}\``);
    }
    lines.push(`- **All fixtures failed as required (semantic gate cannot be satisfied by stubs):** \`${c.failedAsExpected}\``);
  } else {
    lines.push(
      `- **Fixture:** \`${bundle.semanticFixture}\` compiled against the Wave A stub baseline.`,
      `- **javac exit code:** \`${c.exitCode}\``,
      `- **Failed as required (semantic gate cannot be satisfied by stubs):** \`${c.failedAsExpected}\``
    );
  }
  lines.push('', '```text', (c.outputPreview || '').trim(), '```');
  return lines.join('\n');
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
  const bundle = getBundle(report.bundle);
  const lines = [
    `# Spike Report — ${report.bundle} (commit \`${report.commit.slice(0, 7)}\`)`,
    '',
    `- **Schema:** SpikeReportV1 (schemaVersion ${report.schemaVersion})`,
    `- **Bundle:** ${report.bundle} — ${bundle.label}`,
    `- **Commit:** \`${report.commit}\``,
    `- **GitHub Actions run ID:** \`${report.runId}\``,
    `- **Verdict:** **${report.verdict}**`,
    `- **Soak iterations:** ${report.soakIterations}`
      + (report.aborted ? ` of ${report.plannedSoakIterations} (aborted early on measured gate breach)` : ''),
    `- **Early abort:** ${report.aborted ? report.abortReason : 'none'}`,
    '',
    '## Canonical Envelope',
    '',
    renderEnvelope(report),
    ...(report.aborted
      ? [
          '',
          '> **Early-abort rationale:** after the iteration-20 warm-up baseline, a monotonic Spec 76 '
            + '4.3 PASS gate was irreversibly violated. Per Spec 76 6.4 the harness aborted the '
            + 'remaining soak instead of risking a job timeout with no persisted evidence; the '
            + 'measured prefix and FAIL verdict are preserved without any threshold change.',
        ]
      : []),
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
    renderCleanup(report)
  ];
  if (report.bundle !== 'S1') {
    lines.push(
      '',
      '## Bundle Controls & Retransform Budget',
      '',
      renderControls(report)
    );
  }
  if (report.bundle === 'S3') {
    lines.push(
      '',
      '## Optional S4 (ArchUnit 1.5.1) — Skipped',
      '',
      'S4 was intentionally not run and no `s4_<shortCommit>` report exists. Spec 75 §4.6 plans the '
        + 'in-memory constant-pool/`Code` bytecode classifier (Wave A T21 #313 / T22 #314) with an explicit '
        + 'non-goal of an external ArchUnit JAR, so the classifier has not been proven insufficient for '
        + 'Plane 1 #3 fidelity. ArchUnit never gates any Wave B kata; if classifier insufficiency is later '
        + 'demonstrated, S4 can be dispatched separately.'
    );
  }
  lines.push(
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
    `> ${fallbackMapping(report.verdict, report.bundle)}`,
    '',
    '> Evidence only: production flags, sandbox image, catalogs, and the legacy 42 remain untouched unless a separate post-spike ADR/spec approves a diff.',
    ''
  );
  return lines.join('\n');
}

module.exports = { renderMarkdown };
