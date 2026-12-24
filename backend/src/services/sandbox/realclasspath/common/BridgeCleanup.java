package com.assessment.sandbox.realclasspath.common;

import java.io.IOException;
import java.lang.ref.WeakReference;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Stream;

/** Shared per-variant cleanup and leak auditing helpers. */
public final class BridgeCleanup {
    private BridgeCleanup() {}

    public static Set<Long> snapshotThreadIds() {
        Set<Long> ids = new HashSet<>();
        for (Thread t : Thread.getAllStackTraces().keySet()) {
            ids.add(t.threadId());
        }
        return ids;
    }

    public static List<String> leakedThreadNames(Set<Long> baselineIds) {
        List<String> names = new ArrayList<>();
        for (int attempt = 0; attempt < 5; attempt++) {
            names = collectNewThreads(baselineIds);
            if (names.isEmpty()) return names;
            try {
                Thread.sleep(50);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }
        }
        names.sort(String::compareTo);
        return names;
    }

    private static List<String> collectNewThreads(Set<Long> baselineIds) {
        List<String> names = new ArrayList<>();
        long currentId = Thread.currentThread().threadId();
        for (Thread t : Thread.getAllStackTraces().keySet()) {
            if (t.threadId() == currentId) continue;
            if (baselineIds.contains(t.threadId())) continue;
            if (!t.isAlive()) continue;
            names.add(t.getName() + "#" + t.threadId());
        }
        return names;
    }

    public static boolean awaitClassLoaderReleased(WeakReference<ClassLoader> ref) {
        for (int attempt = 0; attempt < 8; attempt++) {
            System.gc();
            try {
                Thread.sleep(40);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return ref.get() == null;
            }
            if (ref.get() == null) return true;
        }
        return ref.get() == null;
    }

    public static String deleteRecursively(Path root) {
        if (root == null || !Files.exists(root)) return null;
        try (Stream<Path> stream = Files.walk(root)) {
            List<Path> paths = new ArrayList<>(stream.sorted(Comparator.reverseOrder()).toList());
            for (Path p : paths) {
                Files.deleteIfExists(p);
            }
            return null;
        } catch (IOException e) {
            return "temp-dir-cleanup: " + BridgeJUnitRunner.sanitize(e.getMessage() != null ? e.getMessage() : e.toString());
        }
    }
}
