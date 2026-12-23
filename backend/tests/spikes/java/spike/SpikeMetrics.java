package spike;

import com.sun.management.GarbageCollectionNotificationInfo;
import java.io.IOException;
import java.lang.management.BufferPoolMXBean;
import java.lang.management.ManagementFactory;
import java.lang.management.MemoryPoolMXBean;
import java.lang.management.MemoryUsage;
import java.lang.management.ThreadMXBean;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.IntSupplier;
import javax.management.NotificationEmitter;

/**
 * Real metric sampling for the S1 spike: cgroup memory, heap/Metaspace/class loading,
 * threads, BufferPoolMXBeans, GC pauses and jcmd VM.native_memory summaries.
 * Any missing source raises an exception (never silently defaulted).
 */
final class SpikeMetrics {

    private final AtomicLong gcPauseMsNanos = new AtomicLong();
    private final AtomicLong gcPauseCount = new AtomicLong();
    private IntSupplier loadedClassCounter;

    /**
     * Optional redefinition-safe live class counter. HotSpot's ClassLoadingMXBean inflates
     * getLoadedClassCount() on every retransformClasses() entry (S2b Mockito inline mocks),
     * so S2b uses Instrumentation.getAllLoadedClasses().length instead.
     */
    void setLoadedClassCounter(IntSupplier counter) {
        this.loadedClassCounter = counter;
    }

    SpikeMetrics() {
        Object memoryBean = ManagementFactory.getMemoryMXBean();
        if (memoryBean instanceof NotificationEmitter emitter) {
            emitter.addNotificationListener((notification, handback) -> {
                if (GarbageCollectionNotificationInfo.GARBAGE_COLLECTION_NOTIFICATION.equals(notification.getType())) {
                    GarbageCollectionNotificationInfo info =
                        GarbageCollectionNotificationInfo.from((javax.management.openmbean.CompositeData) notification.getUserData());
                    gcPauseMsNanos.addAndGet(info.getGcInfo().getDuration() * 1_000_000L);
                    gcPauseCount.incrementAndGet();
                }
            }, null, null);
        }
    }

    long gcPauseMsTotal() {
        return gcPauseMsNanos.get() / 1_000_000L;
    }

    long gcPauseCount() {
        return gcPauseCount.get();
    }

    static double readCgroupBytes(String file) {
        Path path = Path.of("/sys/fs/cgroup", file);
        try {
            String raw = Files.readString(path, StandardCharsets.UTF_8).trim();
            if (raw.equals("max")) {
                throw new IllegalStateException("Unexpected unlimited cgroup value in " + path);
            }
            return Long.parseLong(raw);
        } catch (IOException | NumberFormatException e) {
            throw new IllegalStateException("Metric sampling failure reading " + path + ": " + e.getMessage(), e);
        }
    }

    static long readCgroupLong(String file) {
        Path path = Path.of("/sys/fs/cgroup", file);
        try {
            return Long.parseLong(Files.readString(path, StandardCharsets.UTF_8).trim());
        } catch (IOException | NumberFormatException e) {
            throw new IllegalStateException("Metric sampling failure reading " + path + ": " + e.getMessage(), e);
        }
    }

    static String readCgroupText(String file) {
        Path path = Path.of("/sys/fs/cgroup", file);
        try {
            return Files.readString(path, StandardCharsets.UTF_8).trim();
        } catch (IOException e) {
            throw new IllegalStateException("Metric sampling failure reading " + path + ": " + e.getMessage(), e);
        }
    }

    static final class Sample {
        double heapUsedMb;
        double heapCommittedMb;
        double metaspaceUsedMb;
        double metaspaceCommittedMb;
        int loadedClasses;
        int liveThreads;
        int peakThreads;
        double cgroupCurrentMb;
        double cgroupPeakMb;
        long cgroupPidsCurrent;
    }

    Sample sampleAfterGc() {
        System.gc();
        try {
            Thread.sleep(15);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        Sample s = new Sample();
        MemoryUsage heap = ManagementFactory.getMemoryMXBean().getHeapMemoryUsage();
        s.heapUsedMb = mb(heap.getUsed());
        s.heapCommittedMb = mb(heap.getCommitted());
        MemoryPoolMXBean metaspace = null;
        for (MemoryPoolMXBean pool : ManagementFactory.getMemoryPoolMXBeans()) {
            if ("Metaspace".equals(pool.getName())) {
                metaspace = pool;
                break;
            }
        }
        if (metaspace == null) {
            throw new IllegalStateException("Metric sampling failure: Metaspace pool not found");
        }
        MemoryUsage ms = metaspace.getUsage();
        s.metaspaceUsedMb = mb(ms.getUsed());
        s.metaspaceCommittedMb = mb(ms.getCommitted());
        s.loadedClasses = loadedClassCounter != null
            ? loadedClassCounter.getAsInt()
            : ManagementFactory.getClassLoadingMXBean().getLoadedClassCount();
        ThreadMXBean threads = ManagementFactory.getThreadMXBean();
        s.liveThreads = threads.getThreadCount();
        s.peakThreads = threads.getPeakThreadCount();
        s.cgroupCurrentMb = mb((long) readCgroupBytes("memory.current"));
        s.cgroupPeakMb = mb((long) readCgroupBytes("memory.peak"));
        s.cgroupPidsCurrent = readCgroupLong("pids.current");
        return s;
    }

    static double mb(long bytes) {
        return bytes / (1024.0 * 1024.0);
    }

    static String jcmdNativeMemorySummary() {
        long pid = ProcessHandle.current().pid();
        try {
            Process process = new ProcessBuilder("jcmd", Long.toString(pid), "VM.native_memory", "summary")
                .redirectErrorStream(true)
                .start();
            byte[] out = process.getInputStream().readAllBytes();
            int exit = process.waitFor();
            String text = new String(out, StandardCharsets.UTF_8).trim();
            if (exit != 0 || text.isEmpty() || text.contains("Native Memory Tracking is not enabled")) {
                throw new IllegalStateException("Metric sampling failure: jcmd VM.native_memory summary failed (exit="
                    + exit + "): " + text);
            }
            return text;
        } catch (IOException e) {
            throw new IllegalStateException("Metric sampling failure running jcmd: " + e.getMessage(), e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Metric sampling failure: jcmd interrupted", e);
        }
    }

    static Map<String, Object> bufferPools() {
        Map<String, Object> out = new LinkedHashMap<>();
        List<BufferPoolMXBean> pools = ManagementFactory.getPlatformMXBeans(BufferPoolMXBean.class);
        if (pools.isEmpty()) {
            throw new IllegalStateException("Metric sampling failure: no BufferPoolMXBeans available");
        }
        for (BufferPoolMXBean pool : pools) {
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("count", pool.getCount());
            entry.put("usedBytes", pool.getMemoryUsed());
            out.put(pool.getName(), entry);
        }
        return out;
    }

    static double bufferUsedBytes(Map<String, Object> pools) {
        double total = 0;
        for (Object v : pools.values()) {
            if (v instanceof Map<?, ?> m && m.get("usedBytes") instanceof Number n) {
                total += n.doubleValue();
            }
        }
        return total;
    }

    static Map<String, Boolean> threadSnapshot() {
        Map<String, Boolean> out = new TreeMap<>();
        for (Thread t : Thread.getAllStackTraces().keySet()) {
            out.put(t.getName(), t.isDaemon());
        }
        return out;
    }
}
