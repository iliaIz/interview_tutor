package spike;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Percentile and sample serialization helpers (no defaults: empty samples fail loudly). */
final class SpikeStats {
    private SpikeStats() {
    }

    static Map<String, Object> percentiles(List<Double> values) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("p50", percentile(values, 50));
        out.put("p95", percentile(values, 95));
        out.put("p99", percentile(values, 99));
        out.put("max", percentile(values, 100));
        return out;
    }

    static double percentile(List<Double> values, double p) {
        if (values == null || values.isEmpty()) {
            throw new IllegalStateException("No samples recorded for percentile calculation");
        }
        List<Double> sorted = new ArrayList<>(values);
        sorted.sort(Comparator.naturalOrder());
        int index = (int) Math.ceil(p / 100.0 * sorted.size()) - 1;
        if (index < 0) index = 0;
        if (index >= sorted.size()) index = sorted.size() - 1;
        return sorted.get(index);
    }

    static double round2(double value) {
        return Math.round(value * 100.0) / 100.0;
    }

    static Map<String, Object> sampleMap(SpikeMetrics.Sample s) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("heapUsedMb", s.heapUsedMb);
        m.put("heapCommittedMb", s.heapCommittedMb);
        m.put("metaspaceUsedMb", s.metaspaceUsedMb);
        m.put("metaspaceCommittedMb", s.metaspaceCommittedMb);
        m.put("loadedClasses", s.loadedClasses);
        m.put("liveThreads", s.liveThreads);
        m.put("peakThreads", s.peakThreads);
        m.put("cgroupCurrentMb", s.cgroupCurrentMb);
        m.put("cgroupPeakMb", s.cgroupPeakMb);
        m.put("cgroupPidsCurrent", s.cgroupPidsCurrent);
        return m;
    }
}
