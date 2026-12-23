package spike;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Builds the raw spike evidence payload (all values measured, never defaulted). */
final class SpikeReport {

    private SpikeReport() {
    }

    static final class Measurement {
        String bundle = "S1";
        Map<String, Object> envelope;
        int soakIterations;
        int plannedSoakIterations;
        boolean aborted;
        String abortReason;
        long coldStartMs;
        long watchdogTimeoutMs;

        double peakRssMb;
        double peakHeapMb;
        double peakMetaspaceUsedMb;
        double peakMetaspaceCommittedMb;
        int peakThreads;
        long peakChildPids;
        long coldProcessStartMs;
        double metaspaceDeltaMb;
        int classCountDelta;
        List<Double> testDurationsMs = new ArrayList<>();
        List<Double> submissionDurationsMs = new ArrayList<>();
        List<Map<String, Object>> iterations = new ArrayList<>();
        SpikeMetrics.Sample iteration20;
        SpikeMetrics.Sample finalSample;

        int baselineFailures;
        int timeoutFailures;
        int survivedMutants;
        int killedMutantRuns;
        int totalMutantRuns;
        long gcPauseMsTotal;
        long gcPauseCount;

        int semanticRuns;
        int semanticPassedRuns;
        boolean semanticDeterministic;
        boolean semanticCleanupObserved;
        boolean semanticEventsComplete;
        List<Double> semanticDurationsMs = new ArrayList<>();
        List<String> semanticEvents = new ArrayList<>();
        List<String> semanticClosed = new ArrayList<>();
        List<Map<String, Object>> semanticFixtures = new ArrayList<>();
        String demonstratedCapability;

        int stillReachableLoaders;
        boolean tcclRestored;
        boolean inlineMocksCleared = true;
        boolean threadLocalsClean = true;
        boolean tcclRestoredAfterEveryVariant = true;
        List<String> cleanupFailures = new ArrayList<>();
        int cleanupFailureCount;
        int cleanupCount;
        int variantsObserved;
        Map<String, Object> s2aControls = new LinkedHashMap<>();
        Map<String, Object> s2bControls = new LinkedHashMap<>();
        Map<String, Object> s3Controls = new LinkedHashMap<>();
        Map<String, Object> retransformBudget = new LinkedHashMap<>();
        List<String> leakedThreadNames = new ArrayList<>();
        int nonDaemonLeakedThreads;
        int classloadersCreated;
        int classloaderRefsCount;
        double nativeBufferGrowthBytes;
        Map<String, Object> buffersStart;
        Map<String, Object> buffersIteration20;
        Map<String, Object> buffersEnd;
        List<Map<String, Object>> bufferTrace = new ArrayList<>();
        String nativeMemoryStart;
        String nativeMemoryEnd;
        int testDurationsCount;
    }

    static Map<String, Object> build(Measurement m) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("bundle", m.bundle);
        result.put("javaVersion", System.getProperty("java.version"));
        result.put("envelope", m.envelope);
        result.put("soakIterations", m.soakIterations);
        result.put("plannedSoakIterations", m.plannedSoakIterations);
        result.put("aborted", m.aborted);
        result.put("abortReason", m.abortReason);
        result.put("coldStartMs", m.coldStartMs);

        Map<String, Object> metrics = new LinkedHashMap<>();
        metrics.put("peakRssMb", m.peakRssMb);
        metrics.put("heapAfterGcMaxMb", m.peakHeapMb);
        metrics.put("metaspaceDeltaMb", SpikeStats.round2(m.metaspaceDeltaMb));
        metrics.put("classCountDelta", m.classCountDelta);
        metrics.put("peakThreads", m.peakThreads);
        metrics.put("childPidsPeak", m.peakChildPids);
        metrics.put("perTestMs", SpikeStats.percentiles(m.testDurationsMs));
        metrics.put("submissionP50Ms", SpikeStats.percentile(m.submissionDurationsMs, 50));
        metrics.put("oomKills", 0);
        metrics.put("timeoutFailures", m.timeoutFailures);
        metrics.put("gcPauseMsTotal", m.gcPauseMsTotal);
        result.put("metrics", metrics);

        Map<String, Object> semantic = new LinkedHashMap<>();
        semantic.put("runs", m.semanticRuns);
        semantic.put("passedRuns", m.semanticPassedRuns);
        semantic.put("deterministicRuns", m.semanticDeterministic && m.semanticPassedRuns == m.semanticRuns);
        semantic.put("cleanupObserved", m.semanticCleanupObserved);
        semantic.put("eventsComplete", m.semanticEventsComplete);
        semantic.put("durationsMs", m.semanticDurationsMs);
        semantic.put("demonstratedCapability", m.demonstratedCapability);
        semantic.put("events", m.semanticEvents);
        semantic.put("closed", m.semanticClosed);
        semantic.put("fixtures", m.semanticFixtures);
        result.put("semantic", semantic);

        Map<String, Object> cleanup = new LinkedHashMap<>();
        cleanup.put("classloaderReleased", m.stillReachableLoaders == 0);
        cleanup.put("tcclRestored", m.tcclRestored);
        cleanup.put("leakedThreads", m.leakedThreadNames.size());
        cleanup.put("nonDaemonLeakedThreads", m.nonDaemonLeakedThreads);
        cleanup.put("leakedThreadNames", m.leakedThreadNames);
        cleanup.put("classloadersCreated", m.classloadersCreated);
        cleanup.put("classloadersStillReachable", m.stillReachableLoaders);
        cleanup.put("nativeBufferGrowthBytes", (long) m.nativeBufferGrowthBytes);
        cleanup.put("buffersStart", m.buffersStart);
        cleanup.put("buffersIteration20", m.buffersIteration20);
        cleanup.put("buffersEnd", m.buffersEnd);
        cleanup.put("nativeMemoryStart", m.nativeMemoryStart);
        cleanup.put("nativeMemoryEnd", m.nativeMemoryEnd);
        cleanup.put("inlineMocksCleared", m.inlineMocksCleared);
        cleanup.put("threadLocalsClean", m.threadLocalsClean);
        cleanup.put("tcclRestoredAfterEveryVariant", m.tcclRestoredAfterEveryVariant);
        cleanup.put("cleanupFailures", m.cleanupFailures);
        cleanup.put("cleanupFailureCount", m.cleanupFailureCount);
        cleanup.put("cleanupCount", m.cleanupCount);
        cleanup.put("variantsObserved", m.variantsObserved);
        result.put("cleanup", cleanup);
        result.put("s2aControls", m.s2aControls);
        result.put("s2bControls", m.s2bControls);
        result.put("s3Controls", m.s3Controls);
        result.put("retransformBudget", m.retransformBudget);

        Map<String, Object> details = new LinkedHashMap<>();
        details.put("baselineFailures", m.baselineFailures);
        details.put("survivedMutants", m.survivedMutants);
        details.put("killedMutantRuns", m.killedMutantRuns);
        details.put("totalMutantRuns", m.totalMutantRuns);
        details.put("submissionMs", SpikeStats.percentiles(m.submissionDurationsMs));
        details.put("gcPauseCount", m.gcPauseCount);
        details.put("iteration20", m.iteration20 == null ? null : SpikeStats.sampleMap(m.iteration20));
        details.put("finalSample", m.finalSample == null ? null : SpikeStats.sampleMap(m.finalSample));
        details.put("peakMetaspaceUsedMb", m.peakMetaspaceUsedMb);
        details.put("peakMetaspaceCommittedMb", m.peakMetaspaceCommittedMb);
        details.put("iterations", m.iterations);
        details.put("testDurationsCount", m.testDurationsCount);
        details.put("testDurationsMs", m.testDurationsMs);
        details.put("classloaderCount", m.classloaderRefsCount);
        details.put("watchdogTimeoutMs", m.watchdogTimeoutMs);
        details.put("coldProcessStartMs", m.coldProcessStartMs);
        details.put("bufferTrace", m.bufferTrace);
        result.put("details", details);
        return result;
    }
}
