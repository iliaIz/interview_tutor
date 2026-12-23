package spike;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.BiConsumer;
import java.util.function.Consumer;

/**
 * Runs the sequential soak submissions for SpikeDriver and enforces the fast-fail
 * acceptance-breach guard.
 *
 * Spec 76 4.3 makes PASS impossible once a monotonic gate (peak RSS, peak threads, a
 * cold-start/per-test timeout or baseline failure, cleanup failure, or the iteration-20 to
 * current Metaspace/loaded-class delta) is violated. Continuing a doomed soak risks a
 * multi-hour run ending in job timeout with no persisted evidence, so the aborted-report
 * path of Spec 76 6.4 ends the soak at the first measured breach and still finalizes a
 * valid FAIL report from measured values.
 */
final class SpikeSoakRunner {

    static final double METASPACE_DELTA_LIMIT_MB = 5.0;
    static final int CLASS_COUNT_DELTA_LIMIT = 200;
    static final double PEAK_RSS_LIMIT_MB = 320.0;
    static final int PEAK_THREADS_LIMIT = 100;
    static final double PER_TEST_MAX_MS = 2500.0;
    static final double COLD_START_LIMIT_MS = 2000.0;

    private final Path work;
    private final int soak;
    private final SpikeBundle bundle;
    private final SpikeMetrics metrics;
    private final SpikeDriverSupport support;
    private final SpikeMockitoSupport mockito;
    private final SpikeS3Support s3;
    private final SpikeDriverSupport.FixtureSources fixtures;
    private final String classpath;
    private final SpikeReport.Measurement m;
    private final BiConsumer<String, String> progress;
    private final Consumer<String> heartbeat;
    private double maxPerTestMs;

    SpikeSoakRunner(Path work, int soak, SpikeBundle bundle, SpikeMetrics metrics,
                    SpikeDriverSupport support, SpikeMockitoSupport mockito, SpikeS3Support s3,
                    SpikeDriverSupport.FixtureSources fixtures, String classpath,
                    SpikeReport.Measurement m, BiConsumer<String, String> progress,
                    Consumer<String> heartbeat) {
        this.work = work;
        this.soak = soak;
        this.bundle = bundle;
        this.metrics = metrics;
        this.support = support;
        this.mockito = mockito;
        this.s3 = s3;
        this.fixtures = fixtures;
        this.classpath = classpath;
        this.m = m;
        this.progress = progress;
        this.heartbeat = heartbeat;
    }

    /** Runs the soak and returns the number of completed iterations (may be < soak on abort). */
    int run() throws Exception {
        int completed = 0;
        for (int i = 1; i <= soak; i++) {
            SpikeMetrics.Sample sample = runIteration(i);
            completed = i;
            List<String> breaches = detectBreaches(i, sample);
            if (!breaches.isEmpty()) {
                m.aborted = true;
                m.abortReason = "acceptance-breach at iteration " + i + "/" + soak + ": "
                    + String.join("; ", breaches);
                progress.accept("abort", "iteration=" + i + "/" + soak + " reason="
                    + String.join("; ", breaches));
                break;
            }
        }
        return completed;
    }

    private SpikeMetrics.Sample runIteration(int i) throws Exception {
        long submissionStart = System.nanoTime();
        Path iterDir = work.resolve("iter").resolve(String.format("%03d", i));
        mockito.beginSubmission();
        Path baselineClasses = SpikeDriverSupport.compileFixture(iterDir.resolve("baseline"),
            fixtures.model, fixtures.sut, fixtures.test, classpath);
        SpikeDriverSupport.ExecResult baseline = support.executeInChild(baselineClasses,
            "spike.SpikeFixtureTest", null, bundle, mockito, "variant");
        heartbeat.accept("soak");
        s3.recordSoakCounters(baseline.s3Counters);
        if (!baseline.junit.passed) m.baselineFailures++;
        if (baseline.junit.timedOut) m.timeoutFailures++;
        recordTestDurations(baseline.junit.testDurationsMs);

        int killedThisIteration = 0;
        for (int k = 0; k < SpikeDriverSupport.MUTANTS.length; k++) {
            String mutated = SpikeDriverSupport.applyMutation(fixtures.sut, SpikeDriverSupport.MUTANTS[k]);
            Path mutantClasses = SpikeDriverSupport.compileFixture(iterDir.resolve("m" + (k + 1)),
                fixtures.model, mutated, fixtures.test, classpath);
            SpikeDriverSupport.ExecResult mutant = support.executeInChild(mutantClasses,
                "spike.SpikeFixtureTest", null, bundle, mockito, "variant");
            heartbeat.accept("soak");
            s3.recordSoakCounters(mutant.s3Counters);
            m.totalMutantRuns++;
            if (mutant.junit.timedOut) m.timeoutFailures++;
            recordTestDurations(mutant.junit.testDurationsMs);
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
        if (i == 1) SpikeDriver.traceBuffers(m, "after-iteration-1");
        if (i == 20) {
            m.iteration20 = sample;
            m.buffersIteration20 = SpikeMetrics.bufferPools();
            SpikeDriver.traceBuffers(m, "after-iteration-20");
        }
        if (i == soak) SpikeDriver.traceBuffers(m, "after-iteration-" + soak);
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
            progress.accept("soak", "iteration=" + i + "/" + soak + " submissionMs=" + Math.round(submissionMs)
                + " heapUsedMb=" + sample.heapUsedMb + " loadedClasses=" + sample.loadedClasses
                + " classloaders=" + support.classloadersCreated());
        }
        SpikeDriverSupport.deleteRecursively(iterDir);
        return sample;
    }

    private void recordTestDurations(List<Double> durations) {
        m.testDurationsMs.addAll(durations);
        for (double duration : durations) {
            maxPerTestMs = Math.max(maxPerTestMs, duration);
        }
    }

    /**
     * Only checked once the iteration-20 warm-up baseline exists (so deltas and buffer
     * samples are defined); every listed condition is a monotonic Spec 76 4.3 PASS gate.
     */
    private List<String> detectBreaches(int i, SpikeMetrics.Sample sample) {
        List<String> reasons = new ArrayList<>();
        if (i < 20 || m.iteration20 == null) {
            return reasons;
        }
        if (m.coldStartMs > COLD_START_LIMIT_MS) {
            reasons.add("coldStartMs=" + m.coldStartMs + " > " + COLD_START_LIMIT_MS);
        }
        if (m.peakRssMb > PEAK_RSS_LIMIT_MB) {
            reasons.add("peakRssMb=" + m.peakRssMb + " > " + PEAK_RSS_LIMIT_MB);
        }
        if (m.peakThreads >= PEAK_THREADS_LIMIT) {
            reasons.add("peakThreads=" + m.peakThreads + " >= " + PEAK_THREADS_LIMIT);
        }
        if (m.baselineFailures > 0) {
            reasons.add("baselineFailures=" + m.baselineFailures);
        }
        if (m.timeoutFailures > 0) {
            reasons.add("timeoutFailures=" + m.timeoutFailures);
        }
        if (maxPerTestMs > PER_TEST_MAX_MS) {
            reasons.add("perTestMaxMs=" + maxPerTestMs + " > " + PER_TEST_MAX_MS);
        }
        if (mockito.cleanupFailureCount > 0) {
            reasons.add("cleanupFailureCount=" + mockito.cleanupFailureCount);
        }
        double metaspaceDeltaMb = SpikeStats.round2(sample.metaspaceUsedMb - m.iteration20.metaspaceUsedMb);
        if (Math.abs(metaspaceDeltaMb) > METASPACE_DELTA_LIMIT_MB) {
            reasons.add("metaspaceDeltaMb=" + metaspaceDeltaMb + " |delta| > " + METASPACE_DELTA_LIMIT_MB);
        }
        int classCountDelta = sample.loadedClasses - m.iteration20.loadedClasses;
        if (Math.abs(classCountDelta) > CLASS_COUNT_DELTA_LIMIT) {
            reasons.add("classCountDelta=" + classCountDelta + " |delta| > " + CLASS_COUNT_DELTA_LIMIT);
        }
        return reasons;
    }
}
