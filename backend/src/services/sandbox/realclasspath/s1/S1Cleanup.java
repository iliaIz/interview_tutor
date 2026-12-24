package com.assessment.sandbox.realclasspath.s1;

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

/** S1 per-variant cleanup and leak auditing helpers. */
final class S1Cleanup {
    private S1Cleanup() {}

    static Set<Long> snapshotThreadIds() {
        Set<Long> ids = new HashSet<>();
        for (Thread t : Thread.getAllStackTraces().keySet()) {
            ids.add(t.threadId());
        }
        return ids;
    }

    static List<String> leakedThreadNames(Set<Long> baselineIds) {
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

    static boolean awaitClassLoaderReleased(WeakReference<ClassLoader> ref) {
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

    static String clearAssertjCache(ClassLoader frameworkLoader) {
        try {
            Class<?> softProxies = Class.forName("org.assertj.core.api.SoftProxies", false, frameworkLoader);
            Field cacheField = softProxies.getDeclaredField("CACHE");
            cacheField.setAccessible(true);
            Object cache = cacheField.get(null);
            if (cache != null) {
                Class<?> typeCache = Class.forName("net.bytebuddy.TypeCache", false, frameworkLoader);
                Method clear = typeCache.getMethod("clear");
                clear.invoke(cache);
            }
            return null;
        } catch (Throwable t) {
            String msg = t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName();
            Throwable cause = t.getCause();
            if (cause != null && cause.getMessage() != null) msg = cause.getMessage();
            return "assertj-cleanup: " + S1JUnitRunner.sanitize(msg);
        }
    }

    static String deleteRecursively(Path root) {
        if (root == null || !Files.exists(root)) return null;
        try (Stream<Path> stream = Files.walk(root)) {
            List<Path> paths = new ArrayList<>(stream.sorted(Comparator.reverseOrder()).toList());
            for (Path p : paths) {
                Files.deleteIfExists(p);
            }
            return null;
        } catch (IOException e) {
            return "temp-dir-cleanup: " + S1JUnitRunner.sanitize(e.getMessage() != null ? e.getMessage() : e.toString());
        }
    }
}
