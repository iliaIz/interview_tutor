package com.assessment.sandbox;

import java.io.File;
import java.io.IOException;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.lang.reflect.Parameter;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Stream;

/**
 * Creates @TempDir directories under /tmp (tmpfs in the sandbox container) and guarantees
 * recursive cleanup in the runner's finally path, including failure, abort and timeout.
 * Cleanup audits /proc/self/fd for open descriptors pointing into created directories.
 */
final class TempDirSupport {

    private TempDirSupport() {}

    static final class Invocation {
        final Map<Integer, Path> parameterDirs = new LinkedHashMap<>();
        final List<FieldBinding> fieldBindings = new ArrayList<>();
        final List<Path> allDirs = new ArrayList<>();

        Object parameterValue(int index, Class<?> targetType) {
            Path dir = parameterDirs.get(index);
            if (dir == null) {
                throw new IllegalStateException("No @TempDir prepared for parameter index " + index);
            }
            return convert(dir, targetType);
        }
    }

    static final class FieldBinding {
        final Class<?> ownerClass;
        final Field field;
        final Path dir;

        FieldBinding(Class<?> ownerClass, Field field, Path dir) {
            this.ownerClass = ownerClass;
            this.field = field;
            this.dir = dir;
        }
    }

    static final class Audit {
        int createdCount;
        int cleanedCount;
        final List<String> cleanupErrors = new ArrayList<>();
        final List<String> openDescriptors = new ArrayList<>();
        int openDescriptorCount;
        Throwable cleanupFailure;

        Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("createdCount", createdCount);
            map.put("cleanedCount", cleanedCount);
            map.put("cleanupSucceeded", cleanupErrors.isEmpty());
            map.put("cleanupErrors", cleanupErrors);
            map.put("openDescriptorCount", openDescriptorCount);
            map.put("openDescriptors", openDescriptors);
            return map;
        }
    }

    static Invocation prepare(Method method, List<Class<?>> classChain) throws IOException {
        Invocation inv = new Invocation();
        try {
            Parameter[] params = method.getParameters();
            for (int i = 0; i < params.length; i++) {
                if (JUnitAnnotations.isTempDirAnnotated(params[i])) {
                    Path dir = createTempDirectory();
                    inv.parameterDirs.put(i, dir);
                    inv.allDirs.add(dir);
                }
            }
            if (classChain != null) {
                for (Class<?> cls : classChain) {
                    Field[] fields = cls.getDeclaredFields();
                    Arrays.sort(fields, Comparator.comparing(Field::getName));
                    for (Field field : fields) {
                        if (!JUnitAnnotations.isTempDirAnnotated(field)) continue;
                        Path dir = createTempDirectory();
                        inv.fieldBindings.add(new FieldBinding(cls, field, dir));
                        inv.allDirs.add(dir);
                    }
                }
            }
        } catch (Throwable t) {
            deleteQuietly(inv.allDirs);
            if (t instanceof IOException io) throw io;
            throw new IOException("Failed to prepare @TempDir: " + t.getMessage(), t);
        }
        return inv;
    }

    static void injectFields(List<TestMethodSupport.LifecycleScope> scopes, Invocation inv) throws Throwable {
        if (inv == null || inv.fieldBindings.isEmpty()) return;
        for (FieldBinding binding : inv.fieldBindings) {
            Object owner = Modifier.isStatic(binding.field.getModifiers())
                ? null
                : findScopeInstance(scopes, binding.ownerClass);
            binding.field.setAccessible(true);
            Object value = convert(binding.dir, binding.field.getType());
            binding.field.set(owner, value);
        }
    }

    private static Object findScopeInstance(List<TestMethodSupport.LifecycleScope> scopes, Class<?> ownerClass) {
        for (TestMethodSupport.LifecycleScope scope : scopes) {
            if (scope.testClass == ownerClass) return scope.instance;
        }
        throw new IllegalStateException("No test instance for @TempDir owner " + ownerClass.getName());
    }

    private static Object convert(Path dir, Class<?> targetType) {
        if (targetType == Path.class) return dir;
        if (targetType == File.class) return dir.toFile();
        throw new IllegalArgumentException("@TempDir supports java.nio.file.Path or java.io.File, not " + targetType.getName());
    }

    private static Path createTempDirectory() throws IOException {
        Path root = Paths.get("/tmp");
        try {
            if (!Files.isDirectory(root) || !Files.isWritable(root)) {
                root = Paths.get(System.getProperty("java.io.tmpdir", "/tmp"));
            }
        } catch (Throwable ignored) {
            root = Paths.get(System.getProperty("java.io.tmpdir", "/tmp"));
        }
        return Files.createTempDirectory(root.toAbsolutePath().normalize(), "junit-tmp-");
    }

    static Audit cleanup(Invocation inv) {
        Audit audit = new Audit();
        if (inv == null) return audit;
        audit.createdCount = inv.allDirs.size();
        if (inv.allDirs.isEmpty()) return audit;

        List<String> open = scanOpenDescriptors(inv.allDirs);
        audit.openDescriptors.addAll(open);
        audit.openDescriptorCount = open.size();

        for (Path dir : inv.allDirs) {
            deleteRecursively(dir, audit);
            if (!Files.exists(dir, LinkOption.NOFOLLOW_LINKS)) {
                audit.cleanedCount++;
            }
        }
        if (!audit.cleanupErrors.isEmpty()) {
            audit.cleanupFailure = new AssertionError(
                "@TempDir cleanup failed: " + String.join("; ", audit.cleanupErrors));
        }
        return audit;
    }

    private static void deleteRecursively(Path dir, Audit audit) {
        if (!Files.exists(dir, LinkOption.NOFOLLOW_LINKS)) return;
        List<Path> paths = new ArrayList<>();
        try (Stream<Path> stream = Files.walk(dir)) {
            stream.sorted(Comparator.reverseOrder()).forEach(paths::add);
        } catch (Throwable t) {
            audit.cleanupErrors.add(dir + ": " + messageOf(t));
            return;
        }
        for (Path path : paths) {
            try {
                Files.deleteIfExists(path);
            } catch (Throwable t) {
                audit.cleanupErrors.add(path + ": " + messageOf(t));
            }
        }
    }

    private static void deleteQuietly(List<Path> dirs) {
        for (Path dir : dirs) {
            Audit ignored = new Audit();
            deleteRecursively(dir, ignored);
        }
    }

    private static List<String> scanOpenDescriptors(List<Path> dirs) {
        Set<String> matches = new LinkedHashSet<>();
        Path fdRoot = Paths.get("/proc/self/fd");
        if (!Files.isDirectory(fdRoot)) return new ArrayList<>();
        try (DirectoryStream<Path> stream = Files.newDirectoryStream(fdRoot)) {
            List<Path> entries = new ArrayList<>();
            for (Path entry : stream) entries.add(entry);
            entries.sort(Comparator.comparing(p -> p.getFileName().toString()));
            for (Path entry : entries) {
                try {
                    Path target = Files.readSymbolicLink(entry).toAbsolutePath().normalize();
                    for (Path dir : dirs) {
                        Path normalized = dir.toAbsolutePath().normalize();
                        if (target.startsWith(normalized)) {
                            matches.add(entry.getFileName() + "->" + target);
                            break;
                        }
                    }
                } catch (Throwable ignored) {}
            }
        } catch (Throwable ignored) {}
        return new ArrayList<>(matches);
    }

    private static String messageOf(Throwable t) {
        String message = t.getMessage();
        return message == null || message.isBlank() ? t.getClass().getSimpleName() : message;
    }
}
