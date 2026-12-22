package spike;

import java.io.IOException;
import java.lang.management.ManagementFactory;
import java.net.NetworkInterface;
import java.nio.file.FileStore;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Canonical envelope self-check: fails hard (no defaults) if the container/cgroup/JVM
 * shape differs from the production-mirroring contract (384m / 512 pids / read-only rootfs /
 * 32 MB /tmp tmpfs / no network / -Xms16m -Xmx128m -XX:+UseSerialGC).
 */
final class SpikeEnvelope {
    static final long EXPECTED_MEMORY_BYTES = 384L * 1024 * 1024;
    static final long DIAGNOSTIC_MEMORY_BYTES = 768L * 1024 * 1024;
    static final long EXPECTED_PIDS_LIMIT = 512;
    static final long EXPECTED_TMPFS_BYTES = 32L * 1024 * 1024;
    static final List<String> REQUIRED_JVM_FLAGS = List.of("-Xms16m", "-Xmx128m", "-XX:+UseSerialGC");
    static final List<String> DIAGNOSTIC_JVM_FLAGS = List.of("-Xms16m", "-Xmx256m", "-XX:+UseSerialGC");

    private SpikeEnvelope() {
    }

    static Map<String, Object> verify(boolean diagnostic) {
        Map<String, Object> out = new LinkedHashMap<>();
        long expectedMemory = diagnostic ? DIAGNOSTIC_MEMORY_BYTES : EXPECTED_MEMORY_BYTES;
        List<String> expectedFlags = diagnostic ? DIAGNOSTIC_JVM_FLAGS : REQUIRED_JVM_FLAGS;

        String memoryMaxText = SpikeMetrics.readCgroupText("memory.max");
        long memoryMax = parseLong(memoryMaxText, "memory.max");
        if (memoryMax != expectedMemory) {
            throw new IllegalStateException("Envelope violation: cgroup memory.max=" + memoryMaxText
                + " expected " + expectedMemory);
        }

        long pidsMax = SpikeMetrics.readCgroupLong("pids.max");
        if (pidsMax != EXPECTED_PIDS_LIMIT) {
            throw new IllegalStateException("Envelope violation: cgroup pids.max=" + pidsMax
                + " expected " + EXPECTED_PIDS_LIMIT);
        }

        long tmpBytes;
        try {
            FileStore tmpStore = Files.getFileStore(Path.of("/tmp"));
            tmpBytes = tmpStore.getTotalSpace();
        } catch (IOException e) {
            throw new IllegalStateException("Envelope check failure reading /tmp filesystem: " + e.getMessage(), e);
        }
        long tolerance = 1024L * 1024;
        if (Math.abs(tmpBytes - EXPECTED_TMPFS_BYTES) > tolerance) {
            throw new IllegalStateException("Envelope violation: /tmp total bytes=" + tmpBytes
                + " expected ~" + EXPECTED_TMPFS_BYTES);
        }

        Path probe = Path.of("/spike-rootfs-write-probe");
        boolean rootWritable = false;
        try {
            Files.writeString(probe, "probe");
            rootWritable = true;
        } catch (IOException expected) {
            rootWritable = false;
        } finally {
            if (rootWritable) {
                try {
                    Files.deleteIfExists(probe);
                } catch (IOException ignored) {
                }
            }
        }
        if (rootWritable) {
            throw new IllegalStateException("Envelope violation: root filesystem is writable (must be read-only)");
        }

        boolean nonLoopbackUp = false;
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (ni.isUp() && !ni.isLoopback()) {
                    nonLoopbackUp = true;
                    break;
                }
            }
        } catch (IOException e) {
            throw new IllegalStateException("Envelope check failure enumerating network interfaces: " + e.getMessage(), e);
        }
        if (nonLoopbackUp) {
            throw new IllegalStateException("Envelope violation: non-loopback network interface is up (network must be none)");
        }

        List<String> jvmArgs = ManagementFactory.getRuntimeMXBean().getInputArguments();
        for (String required : expectedFlags) {
            if (!jvmArgs.contains(required)) {
                throw new IllegalStateException("Envelope violation: JVM input arguments " + jvmArgs
                    + " missing required flag " + required);
            }
        }

        out.put("memoryMb", diagnostic ? 768 : 384);
        out.put("pidsLimit", 512);
        out.put("tmpFsMb", 32);
        out.put("network", "none");
        out.put("jvmFlags", String.join(" ", expectedFlags));
        out.put("diagnostic", diagnostic);
        out.put("selfCheckPassed", true);
        out.put("cgroupMemoryMaxBytes", memoryMax);
        out.put("cgroupPidsMax", pidsMax);
        out.put("tmpTotalBytes", tmpBytes);
        out.put("rootfsReadOnly", true);
        out.put("nonLoopbackInterfaces", 0);
        out.put("jvmInputArguments", jvmArgs);
        return out;
    }

    private static long parseLong(String text, String name) {
        try {
            return Long.parseLong(text.trim());
        } catch (NumberFormatException e) {
            throw new IllegalStateException("Envelope violation: non-numeric cgroup " + name + "=" + text, e);
        }
    }
}
