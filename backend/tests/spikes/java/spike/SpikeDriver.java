package spike;

import java.io.File;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

/**
 * Spike driver: runs inside the canonical container envelope and writes raw measured
 * evidence to JSON for the selected bundle (S1, S2a, S2b). Every metric is sampled from the
 * real runtime; any sampling failure aborts the run (never replaced by a default).
 */
public final class SpikeDriver {

    private final Path work;
    private final Path fixtureRoot;
    private final int soak;
    private final long timeoutMs;
    private final boolean diagnostic;
    private final SpikeBundle bundle;
    private final SpikeMetrics metrics = new SpikeMetrics();
    private final SpikeDriverSupport support;
    private final long runStartNanos = System.nanoTime();
    private volatile long lastProgressNanos = System.nanoTime();
    private volatile String progressPhase = "init";
    private SpikeMockitoSupport mockito;
    private SpikeS3Support s3;

    private SpikeDriver(Path work, Path fixtureRoot, int soak, long timeoutMs, boolean diagnostic,
                        SpikeBundle bundle) {
        this.work = work;
        this.fixtureRoot = fixtureRoot;
        this.soak = soak;
        this.timeoutMs = timeoutMs;
        this.diagnostic = diagnostic;
        this.bundle = bundle;
        this.support = new SpikeDriverSupport(timeoutMs);
    }

    public static void main(String[] args) throws Exception {
        if (args.length < 6) {
            throw new IllegalArgumentException(
                "Usage: SpikeDriver <workDir> <fixtureRoot> <soakIterations> <timeoutMs> <outputFile> "
                    + "<bundle> [diagnostic]");
        }
        SpikeBundle bundle = SpikeBundle.parse(args[5]);
        boolean diagnostic = args.length > 6 && "diagnostic".equals(args[6]);
        int soak = Integer.parseInt(args[2]);
        if (soak != bundle.soak) {
            throw new IllegalArgumentException(
                "Soak mismatch for bundle " + bundle.id + ": expected " + bundle.soak + " got " + soak);
        }
        SpikeDriver driver = new SpikeDriver(Path.of(args[0]), Path.of(args[1]),
            soak, Long.parseLong(args[3]), diagnostic, bundle);
        Path output = Path.of(args[4]);
        Files.createDirectories(output.toAbsolutePath().getParent());
        String json = SpikeJson.stringify(driver.execute());
        Files.writeString(output, json, StandardCharsets.UTF_8);
        System.out.println("SPIKE_DRIVER_DONE soak=" + driver.soak + " bytes=" + json.length());
    }

    private void progress(String phase, String detail) {
        progressPhase = phase;
        lastProgressNanos = System.nanoTime();
        long elapsedMs = (lastProgressNanos - runStartNanos) / 1_000_000L;
        System.out.println("SPIKE_PROGRESS phase=" + phase + " elapsedMs=" + elapsedMs
            + (detail == null || detail.isEmpty() ? "" : " " + detail));
    }

    /**
     * Daemon watchdog started before the thread baseline snapshot (so it is part of the
     * baseline, never a leaked thread). If the main thread makes no progress for stallMs,
     * print its stack trace and halt with exit code 3 instead of hanging until job timeout.
     */
    private void startWatchdog(long stallMs) {
        Thread watchdog = new Thread(() -> {
            while (!Thread.currentThread().isInterrupted()) {
                try {
                    Thread.sleep(1000L);
                } catch (InterruptedException e) {
                    return;
                }
                if ((System.nanoTime() - lastProgressNanos) / 1_000_000L > stallMs) {
                    long elapsedMs = (System.nanoTime() - runStartNanos) / 1_000_000L;
                    System.err.println("SPIKE_STALL phase=" + progressPhase + " elapsedMs=" + elapsedMs
                        + " stallTimeoutMs=" + stallMs);
                    for (Map.Entry<Thread, StackTraceElement[]> e : Thread.getAllStackTraces().entrySet()) {
                        if ("main".equals(e.getKey().getName())) {
                            System.err.println("SPIKE_STALL main thread state=" + e.getKey().getState());
                            for (StackTraceElement frame : e.getValue()) {
                                System.err.println("SPIKE_STALL   at " + frame);
                            }
                        }
                    }
                    Runtime.getRuntime().halt(3);
                }
            }
        }, "spike-progress-watchdog");
        watchdog.setDaemon(true);
        watchdog.start();
    }

    private Map<String, Object> execute() throws Exception {
        SpikeReport.Measurement m = new SpikeReport.Measurement();
        m.bundle = bundle.id;
        m.envelope = SpikeEnvelope.verify(diagnostic);
        mockito = SpikeMockitoSupport.initialize(bundle);
        s3 = SpikeS3Support.initialize(bundle);
        m.soakIterations = soak;
        m.watchdogTimeoutMs = timeoutMs;
        m.demonstratedCapability = bundle.capability;
        startWatchdog(180_000L);
        progress("start", "bundle=" + bundle.id + " soak=" + soak);

        String nativeStart = metrics.jcmdNativeMemorySummary();
        Map<String, Object> buffersStart = SpikeMetrics.bufferPools();
        m.buffersStart = buffersStart;
        traceBuffers(m, "after-start-jcmd");
        Map<String, Boolean> threadBaseline = SpikeMetrics.threadSnapshot();
        Instant processStart = ProcessHandle.current().info().startInstant()
            .orElseThrow(() -> new IllegalStateException("Cannot read process start instant"));

        SpikeDriverSupport.FixtureSources fixtures = SpikeDriverSupport.loadFixtures(fixtureRoot, bundle);
        traceBuffers(m, "after-fixture-load");
        String classpath = compileClasspath();

        Path semanticClasses = SpikeDriverSupport.compileSemanticFixtures(work.resolve("semantic-build"),
            fixtures.semantics, classpath, fixtureRoot);
        Path coldClasses = SpikeDriverSupport.compileFixture(work.resolve("cold-build"),
            fixtures.model, fixtures.sut, fixtures.test, classpath);
        s3.recordSchemaResources(semanticClasses);
        s3.scanChildBytecode(semanticClasses);
        s3.scanChildBytecode(coldClasses);
        traceBuffers(m, "after-initial-compile");
        progress("cold", "classloaders=" + support.classloadersCreated());
        SpikeDriverSupport.ExecResult cold = support.executeInChild(coldClasses, "spike.SpikeFixtureTest",
            null, bundle, mockito, "warmup");
        s3.recordSoakCounters(cold.s3Counters);
        m.coldStartMs = Math.round(cold.durationMs);
        m.coldProcessStartMs = Duration.between(processStart, Instant.now()).toMillis();
        if (!cold.junit.passed) m.baselineFailures++;
        if (cold.junit.timedOut) m.timeoutFailures++;
        traceBuffers(m, "after-cold-run");
        progress("warmup", "coldStartMs=" + m.coldStartMs);

        SpikeDriverSupport.ExecResult warmCold = support.executeInChild(coldClasses, "spike.SpikeFixtureTest",
            null, bundle, mockito, "warmup");
        s3.recordSoakCounters(warmCold.s3Counters);
        for (SpikeBundle.SemanticFixture spec : bundle.semanticFixtures) {
            support.executeInChild(semanticClasses, spec.className(), spec, bundle, mockito, "warmup");
        }
        SpikeDriverSupport.deleteRecursively(work.resolve("cold-build"));
        traceBuffers(m, "after-warmup");
        progress("soak-start", "classloaders=" + support.classloadersCreated());

        for (int i = 1; i <= soak; i++) {
            runSoakIteration(m, i, fixtures, classpath);
        }

        traceBuffers(m, "after-soak");
        progress("semantic", "killed=" + m.killedMutantRuns + " survived=" + m.survivedMutants);
        runSemanticGate(m, semanticClasses);
        SpikeDriverSupport.deleteRecursively(work.resolve("semantic-build"));
        traceBuffers(m, "after-semantic-gate");
        mockito.validateFinalState();
        s3.validateFinalState();

        m.stillReachableLoaders = support.countReachableLoaders();
        m.classloadersCreated = support.classloadersCreated();
        m.classloaderRefsCount = m.classloadersCreated;
        m.tcclRestored = Thread.currentThread().getContextClassLoader() == SpikeDriver.class.getClassLoader();
        if (m.iteration20 == null) {
            throw new IllegalStateException("Soak too short: iteration 20 sample missing, cannot compute warm-up deltas");
        }
        System.gc();
        Thread.sleep(30);
        SpikeMetrics.Sample finalSample = metrics.sampleAfterGc();
        m.finalSample = finalSample;
        m.metaspaceDeltaMb = finalSample.metaspaceUsedMb - m.iteration20.metaspaceUsedMb;
        m.classCountDelta = finalSample.loadedClasses - m.iteration20.loadedClasses;
        m.peakChildPids = Math.max(m.peakChildPids, finalSample.cgroupPidsCurrent);
        m.peakHeapMb = Math.max(m.peakHeapMb, finalSample.heapUsedMb);
        m.peakMetaspaceUsedMb = Math.max(m.peakMetaspaceUsedMb, finalSample.metaspaceUsedMb);
        m.peakMetaspaceCommittedMb = Math.max(m.peakMetaspaceCommittedMb, finalSample.metaspaceCommittedMb);
        m.peakThreads = Math.max(m.peakThreads, finalSample.liveThreads);
        m.peakRssMb = Math.max(m.peakRssMb, finalSample.cgroupPeakMb);

        Map<String, Boolean> threadFinal = SpikeMetrics.threadSnapshot();
        for (Map.Entry<String, Boolean> entry : threadFinal.entrySet()) {
            if (!threadBaseline.containsKey(entry.getKey())) {
                m.leakedThreadNames.add(entry.getKey());
                if (!entry.getValue()) m.nonDaemonLeakedThreads++;
            }
        }
        m.nativeMemoryStart = nativeStart;
        m.nativeMemoryEnd = metrics.jcmdNativeMemorySummary();
        traceBuffers(m, "after-end-jcmd");
        if (m.buffersIteration20 == null) {
            throw new IllegalStateException("Soak too short: iteration 20 buffer sample missing");
        }
        m.buffersEnd = SpikeMetrics.bufferPools();
        // Spec 76 6: cleanup native-buffer growth is the warm steady-state (iteration 20) -> final delta.
        m.nativeBufferGrowthBytes = SpikeMetrics.bufferUsedBytes(m.buffersEnd)
            - SpikeMetrics.bufferUsedBytes(m.buffersIteration20);
        m.gcPauseMsTotal = metrics.gcPauseMsTotal();
        m.gcPauseCount = metrics.gcPauseCount();
        m.testDurationsCount = m.testDurationsMs.size();
        mockito.populateReport(m);
        m.s3Controls = SpikeS3Report.s3Controls(s3);
        return SpikeReport.build(m);
    }

    private static void traceBuffers(SpikeReport.Measurement m, String label) {
        Map<String, Object> entry = new LinkedHashMap<>();
        entry.put("label", label);
        entry.put("pools", SpikeMetrics.bufferPools());
        m.bufferTrace.add(entry);
    }

    /** Expands launcher classpath wildcards (e.g. .libs/*) into explicit jar paths for javac. */
    private static String compileClasspath() {
        String raw = System.getProperty("java.class.path");
        StringBuilder cp = new StringBuilder();
        for (String entry : raw.split(File.pathSeparator)) {
            if (entry.isEmpty()) {
                continue;
            }
            if (entry.endsWith("*")) {
                Path dir = Path.of(entry.substring(0, entry.length() - 1));
                if (!Files.isDirectory(dir)) {
                    throw new IllegalStateException("Wildcard classpath directory missing: " + dir);
                }
                List<Path> jars;
                try (Stream<Path> stream = Files.list(dir)) {
                    jars = stream.filter(p -> p.toString().endsWith(".jar")).sorted().toList();
                } catch (IOException e) {
                    throw new UncheckedIOException(e);
                }
                if (jars.isEmpty()) {
                    throw new IllegalStateException("No jars found in wildcard classpath directory: " + dir);
                }
                for (Path jar : jars) {
                    appendClasspath(cp, jar.toString());
                }
            } else {
                appendClasspath(cp, entry);
            }
        }
        return cp.toString();
    }

    private static void appendClasspath(StringBuilder cp, String entry) {
        if (cp.length() > 0) {
            cp.append(File.pathSeparator);
        }
        cp.append(entry);
    }

    private void runSoakIteration(SpikeReport.Measurement m, int i,
                                  SpikeDriverSupport.FixtureSources fixtures, String classpath) throws Exception {
        long submissionStart = System.nanoTime();
        Path iterDir = work.resolve("iter").resolve(String.format("%03d", i));
        mockito.beginSubmission();
        Path baselineClasses = SpikeDriverSupport.compileFixture(iterDir.resolve("baseline"),
            fixtures.model, fixtures.sut, fixtures.test, classpath);
        SpikeDriverSupport.ExecResult baseline = support.executeInChild(baselineClasses, "spike.SpikeFixtureTest",
            null, bundle, mockito, "variant");
        lastProgressNanos = System.nanoTime();
        s3.recordSoakCounters(baseline.s3Counters);
        if (!baseline.junit.passed) m.baselineFailures++;
        if (baseline.junit.timedOut) m.timeoutFailures++;
        m.testDurationsMs.addAll(baseline.junit.testDurationsMs);

        int killedThisIteration = 0;
        for (int k = 0; k < SpikeDriverSupport.MUTANTS.length; k++) {
            String mutated = SpikeDriverSupport.applyMutation(fixtures.sut, SpikeDriverSupport.MUTANTS[k]);
            Path mutantClasses = SpikeDriverSupport.compileFixture(iterDir.resolve("m" + (k + 1)),
                fixtures.model, mutated, fixtures.test, classpath);
            SpikeDriverSupport.ExecResult mutant = support.executeInChild(mutantClasses, "spike.SpikeFixtureTest",
                null, bundle, mockito, "variant");
            lastProgressNanos = System.nanoTime();
            s3.recordSoakCounters(mutant.s3Counters);
            m.totalMutantRuns++;
            if (mutant.junit.timedOut) m.timeoutFailures++;
            m.testDurationsMs.addAll(mutant.junit.testDurationsMs);
            if (mutant.junit.passed) {
                m.survivedMutants++;
            } else {
                m.killedMutantRuns++;
                killedThisIteration++;
            }
        }
        mockito.endSubmission();
        double submissionMs = (System.nanoTime() - submissionStart) / 1_000_000.0;
        m.submissionDurationsMs.add(submissionMs);

        SpikeMetrics.Sample sample = metrics.sampleAfterGc();
        if (i == 1) traceBuffers(m, "after-iteration-1");
        if (i == 20) {
            m.iteration20 = sample;
            m.buffersIteration20 = SpikeMetrics.bufferPools();
            traceBuffers(m, "after-iteration-20");
        }
        if (i == soak) traceBuffers(m, "after-iteration-" + soak);
        m.peakHeapMb = Math.max(m.peakHeapMb, sample.heapUsedMb);
        m.peakMetaspaceUsedMb = Math.max(m.peakMetaspaceUsedMb, sample.metaspaceUsedMb);
        m.peakMetaspaceCommittedMb = Math.max(m.peakMetaspaceCommittedMb, sample.metaspaceCommittedMb);
        m.peakThreads = Math.max(m.peakThreads, sample.liveThreads);
        m.peakRssMb = Math.max(m.peakRssMb, sample.cgroupPeakMb);
        m.peakChildPids = Math.max(m.peakChildPids, sample.cgroupPidsCurrent);

        Map<String, Object> row = new LinkedHashMap<>();
        row.put("iteration", i);
        row.put("submissionMs", submissionMs);
        row.put("baselinePassed", baseline.junit.passed);
        row.put("mutantsKilled", killedThisIteration);
        row.put("heapUsedMb", sample.heapUsedMb);
        row.put("heapCommittedMb", sample.heapCommittedMb);
        row.put("metaspaceUsedMb", sample.metaspaceUsedMb);
        row.put("metaspaceCommittedMb", sample.metaspaceCommittedMb);
        row.put("loadedClasses", sample.loadedClasses);
        row.put("liveThreads", sample.liveThreads);
        row.put("cgroupCurrentMb", sample.cgroupCurrentMb);
        row.put("cgroupPeakMb", sample.cgroupPeakMb);
        row.put("cgroupPidsCurrent", sample.cgroupPidsCurrent);
        m.iterations.add(row);
        int step = Math.max(1, soak / 20);
        if (i == 1 || i == soak || i % step == 0) {
            progress("soak", "iteration=" + i + "/" + soak + " submissionMs=" + Math.round(submissionMs)
                + " heapUsedMb=" + sample.heapUsedMb + " loadedClasses=" + sample.loadedClasses
                + " classloaders=" + support.classloadersCreated());
        }
        SpikeDriverSupport.deleteRecursively(iterDir);
    }

    private void runSemanticGate(SpikeReport.Measurement m, Path semanticClasses) throws Exception {
        final int runsPerFixture = 3;
        m.semanticRuns = bundle.semanticFixtures.size() * runsPerFixture;
        m.semanticDeterministic = true;
        m.semanticCleanupObserved = true;
        m.semanticEventsComplete = true;
        for (SpikeBundle.SemanticFixture spec : bundle.semanticFixtures) {
            List<String> firstEvents = null;
            List<String> firstClosed = null;
            int fixturePassed = 0;
            boolean fixtureDeterministic = true;
            boolean fixtureCleanup = true;
            boolean fixtureEventsComplete = true;
            for (int r = 0; r < runsPerFixture; r++) {
                SpikeDriverSupport.ExecResult sem = support.executeInChild(semanticClasses,
                    spec.className(), spec, bundle, mockito, "semantic");
                m.semanticDurationsMs.add(sem.durationMs);
                if (sem.junit.passed) {
                    m.semanticPassedRuns++;
                    fixturePassed++;
                } else if (r == 0) {
                    progress("semantic-failure", spec.className() + " " + sem.junit.failures);
                }
                fixtureCleanup &= sem.semanticCleanupObserved;
                fixtureEventsComplete &= sem.semanticEventsComplete;
                if (firstEvents == null) {
                    firstEvents = sem.semanticEvents;
                    firstClosed = sem.semanticClosed;
                } else {
                    fixtureDeterministic &= firstEvents.equals(sem.semanticEvents)
                        && firstClosed.equals(sem.semanticClosed);
                }
            }
            m.semanticCleanupObserved &= fixtureCleanup;
            m.semanticEventsComplete &= fixtureEventsComplete;
            m.semanticDeterministic &= fixtureDeterministic;
            m.semanticEvents.addAll(firstEvents != null ? firstEvents : List.of());
            m.semanticClosed.addAll(firstClosed != null ? firstClosed : List.of());
            Map<String, Object> fixtureRow = new LinkedHashMap<>();
            fixtureRow.put("className", spec.className());
            fixtureRow.put("source", spec.relPath());
            fixtureRow.put("runs", runsPerFixture);
            fixtureRow.put("passedRuns", fixturePassed);
            fixtureRow.put("deterministicRuns", fixtureDeterministic && fixturePassed == runsPerFixture);
            fixtureRow.put("cleanupObserved", fixtureCleanup);
            fixtureRow.put("eventsComplete", fixtureEventsComplete);
            fixtureRow.put("events", firstEvents != null ? firstEvents : List.of());
            fixtureRow.put("closed", firstClosed != null ? firstClosed : List.of());
            m.semanticFixtures.add(fixtureRow);
        }
        s3.recordSemanticEvents(m.semanticEvents);
    }
}
