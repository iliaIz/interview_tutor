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
 * S1 spike driver: runs inside the canonical container envelope and writes raw measured
 * evidence to JSON. Every metric is sampled from the real runtime; any sampling failure
 * aborts the run (never replaced by a default).
 */
public final class SpikeDriver {

    private static final String DEMONSTRATED_CAPABILITY =
        "@RegisterExtension @Order onion + ExtensionContext.Store AutoCloseable cleanup + AssertJ SoftAssertions "
            + "(JUnit 6.1.3 / AssertJ 3.27.7)";

    private final Path work;
    private final Path fixtureRoot;
    private final int soak;
    private final long timeoutMs;
    private final boolean diagnostic;
    private final SpikeMetrics metrics = new SpikeMetrics();
    private final SpikeJUnitRunner runner;
    private final SpikeDriverSupport support;

    private SpikeDriver(Path work, Path fixtureRoot, int soak, long timeoutMs, boolean diagnostic) {
        this.work = work;
        this.fixtureRoot = fixtureRoot;
        this.soak = soak;
        this.timeoutMs = timeoutMs;
        this.diagnostic = diagnostic;
        this.runner = new SpikeJUnitRunner(timeoutMs);
        this.support = new SpikeDriverSupport(runner);
    }

    public static void main(String[] args) throws Exception {
        if (args.length < 5) {
            throw new IllegalArgumentException(
                "Usage: SpikeDriver <workDir> <fixtureRoot> <soakIterations> <timeoutMs> <outputFile> [diagnostic]");
        }
        boolean diagnostic = args.length > 5 && "diagnostic".equals(args[5]);
        SpikeDriver driver = new SpikeDriver(Path.of(args[0]), Path.of(args[1]),
            Integer.parseInt(args[2]), Long.parseLong(args[3]), diagnostic);
        Path output = Path.of(args[4]);
        Files.createDirectories(output.toAbsolutePath().getParent());
        String json = SpikeJson.stringify(driver.execute());
        Files.writeString(output, json, StandardCharsets.UTF_8);
        System.out.println("SPIKE_DRIVER_DONE soak=" + driver.soak + " bytes=" + json.length());
    }

    private Map<String, Object> execute() throws Exception {
        SpikeReport.Measurement m = new SpikeReport.Measurement();
        m.envelope = SpikeEnvelope.verify(diagnostic);
        m.soakIterations = soak;
        m.watchdogTimeoutMs = timeoutMs;
        m.demonstratedCapability = DEMONSTRATED_CAPABILITY;

        String nativeStart = metrics.jcmdNativeMemorySummary();
        Map<String, Object> buffersStart = SpikeMetrics.bufferPools();
        m.buffersStart = buffersStart;
        traceBuffers(m, "after-start-jcmd");
        Map<String, Boolean> threadBaseline = SpikeMetrics.threadSnapshot();
        Instant processStart = ProcessHandle.current().info().startInstant()
            .orElseThrow(() -> new IllegalStateException("Cannot read process start instant"));

        SpikeDriverSupport.FixtureSources fixtures = SpikeDriverSupport.loadFixtures(fixtureRoot);
        traceBuffers(m, "after-fixture-load");
        String classpath = compileClasspath();

        Path semanticClasses = SpikeDriverSupport.compileSingle(work.resolve("semantic-build"),
            "spike/semantic/SpikeSemanticFixture.java", fixtures.semantic, classpath);
        Path coldClasses = SpikeDriverSupport.compileFixture(work.resolve("cold-build"),
            fixtures.model, fixtures.sut, fixtures.test, classpath);
        traceBuffers(m, "after-initial-compile");
        SpikeDriverSupport.ExecResult cold = support.executeInChild(coldClasses, "spike.SpikeFixtureTest", false);
        m.coldStartMs = Math.round(cold.durationMs);
        m.coldProcessStartMs = Duration.between(processStart, Instant.now()).toMillis();
        if (!cold.junit.passed) m.baselineFailures++;
        if (cold.junit.timedOut) m.timeoutFailures++;
        traceBuffers(m, "after-cold-run");

        support.executeInChild(coldClasses, "spike.SpikeFixtureTest", false);
        support.executeInChild(semanticClasses, "spike.semantic.SpikeSemanticFixture", true);
        SpikeDriverSupport.deleteRecursively(work.resolve("cold-build"));
        traceBuffers(m, "after-warmup");

        for (int i = 1; i <= soak; i++) {
            runSoakIteration(m, i, fixtures, classpath);
        }

        traceBuffers(m, "after-soak");
        runSemanticGate(m, semanticClasses);
        SpikeDriverSupport.deleteRecursively(work.resolve("semantic-build"));
        traceBuffers(m, "after-semantic-gate");

        runner.close();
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
        Path baselineClasses = SpikeDriverSupport.compileFixture(iterDir.resolve("baseline"),
            fixtures.model, fixtures.sut, fixtures.test, classpath);
        SpikeDriverSupport.ExecResult baseline = support.executeInChild(baselineClasses, "spike.SpikeFixtureTest", false);
        if (!baseline.junit.passed) m.baselineFailures++;
        if (baseline.junit.timedOut) m.timeoutFailures++;
        m.testDurationsMs.addAll(baseline.junit.testDurationsMs);

        int killedThisIteration = 0;
        for (int k = 0; k < SpikeDriverSupport.MUTANTS.length; k++) {
            String mutated = SpikeDriverSupport.applyMutation(fixtures.sut, SpikeDriverSupport.MUTANTS[k]);
            Path mutantClasses = SpikeDriverSupport.compileFixture(iterDir.resolve("m" + (k + 1)),
                fixtures.model, mutated, fixtures.test, classpath);
            SpikeDriverSupport.ExecResult mutant = support.executeInChild(mutantClasses, "spike.SpikeFixtureTest", false);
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
        SpikeDriverSupport.deleteRecursively(iterDir);
    }

    private void runSemanticGate(SpikeReport.Measurement m, Path semanticClasses) throws Exception {
        m.semanticRuns = 3;
        m.semanticDeterministic = true;
        m.semanticCleanupObserved = true;
        m.semanticEventsComplete = true;
        List<String> firstEvents = null;
        List<String> firstClosed = null;
        for (int r = 0; r < m.semanticRuns; r++) {
            SpikeDriverSupport.ExecResult sem = support.executeInChild(semanticClasses,
                "spike.semantic.SpikeSemanticFixture", true);
            m.semanticDurationsMs.add(sem.durationMs);
            if (sem.junit.passed) m.semanticPassedRuns++;
            m.semanticCleanupObserved &= sem.semanticCleanupObserved;
            m.semanticEventsComplete &= sem.semanticEventsComplete;
            if (firstEvents == null) {
                firstEvents = sem.semanticEvents;
                firstClosed = sem.semanticClosed;
            } else {
                m.semanticDeterministic &= firstEvents.equals(sem.semanticEvents)
                    && firstClosed.equals(sem.semanticClosed);
            }
        }
        m.semanticEvents = firstEvents != null ? firstEvents : List.of();
        m.semanticClosed = firstClosed != null ? firstClosed : List.of();
    }
}
