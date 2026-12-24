package com.assessment.sandbox.realclasspath.s3;

import com.assessment.sandbox.realclasspath.common.BridgeCleanup;
import com.assessment.sandbox.realclasspath.common.BridgeCompiler;
import com.assessment.sandbox.realclasspath.common.BridgeJson;
import com.assessment.sandbox.realclasspath.common.BridgeJUnitRunner;
import java.io.IOException;
import java.lang.ref.WeakReference;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Narrow reflection entrypoint between the stub daemon and the resident S3 framework loader
 * (standalone Spring WebMvc 7.1.1 + Jackson 2.22.1 + Hibernate Validator + offline JSON schema).
 * Boundary contract: JDK types only (String json -> String json).
 */
public final class S3Bridge {
    private static final long TEST_TIMEOUT_MS = BridgeJUnitRunner.DEFAULT_TIMEOUT_MS;
    private static final String CONTROL_VIOLATION = "S3_CONTROL_VIOLATION";

    private S3Bridge() {}

    private static boolean startupChecked;
    private static String startupError;

    public static synchronized String runVariant(String requestJson) {
        Map<String, Object> request;
        try {
            Object parsed = BridgeJson.parse(requestJson);
            if (!(parsed instanceof Map<?, ?> map)) {
                throw new IllegalArgumentException("Request must be a JSON object");
            }
            @SuppressWarnings("unchecked")
            Map<String, Object> typed = (Map<String, Object>) map;
            request = typed;
        } catch (Throwable t) {
            return errorJson("REAL_CLASSPATH_REQUEST_INVALID: " + messageOf(t), cleanAudit(), null);
        }

        ensureStartup();
        if (startupError != null) {
            return errorJson(CONTROL_VIOLATION + ": " + startupError, cleanAudit(), CONTROL_VIOLATION);
        }

        List<BridgeCompiler.SourceFile> files = extractFiles(request);
        if (files.isEmpty()) {
            Map<String, Object> response = new LinkedHashMap<>();
            response.put("isCompilable", false);
            response.put("error", "No source files found in payload");
            response.put("runtimeProfile", "s3");
            response.put("cleanupAudit", cleanAudit());
            return BridgeJson.stringify(response);
        }

        Path classesDir = null;
        BridgeCompiler.CompileOutcome compile = null;
        List<String> cleanupFailures = new ArrayList<>();
        boolean tcclRestored = true, classloaderReleased = true, cachesCleared = false;
        List<String> leakedThreads = new ArrayList<>(), bytecodeViolations = new ArrayList<>();
        VariantRun runData = null;

        try {
            classesDir = Files.createTempDirectory("s3-");
            writeResources(request, classesDir);
            String classpath = buildJarClasspath();
            compile = BridgeCompiler.compile(files, classesDir, classpath);
            if (compile.compilable) {
                bytecodeViolations = S3Controls.scanChildBytecode(classesDir);
            }
            if (compile.compilable && bytecodeViolations.isEmpty()) {
                Set<Long> baselineThreads = BridgeCleanup.snapshotThreadIds();
                runData = runTestsInChild(compile.classNames, classesDir, cleanupFailures);
                tcclRestored = runData.tcclRestored;
                cachesCleared = runData.cachesCleared;
                if (runData.loaderRef != null) {
                    classloaderReleased = BridgeCleanup.awaitClassLoaderReleased(runData.loaderRef);
                    if (!classloaderReleased) cleanupFailures.add("classloader-not-released");
                }
                leakedThreads = BridgeCleanup.leakedThreadNames(baselineThreads);
                if (!leakedThreads.isEmpty()) {
                    cleanupFailures.add("leaked-threads: " + String.join(",", leakedThreads));
                }
            } else {
                classloaderReleased = true;
                List<String> cacheFailures = S3Controls.clearCaches(S3Bridge.class.getClassLoader());
                cleanupFailures.addAll(cacheFailures);
                cachesCleared = cacheFailures.isEmpty();
            }
        } catch (Throwable t) {
            throw new IllegalStateException("S3 bridge execution failure: " + messageOf(t), t);
        } finally {
            String deleteFailure = BridgeCleanup.deleteRecursively(classesDir);
            if (deleteFailure != null) cleanupFailures.add(deleteFailure);
        }

        Map<String, Object> audit = audit(tcclRestored, classloaderReleased, leakedThreads, cleanupFailures, cachesCleared);
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("isCompilable", compile.compilable && bytecodeViolations.isEmpty());
        if (!compile.compilable || !bytecodeViolations.isEmpty()) {
            response.put("compilationTimeMs", compile.compileMs);
            List<Object> errors = new ArrayList<>();
            if (!bytecodeViolations.isEmpty()) {
                response.put("error", CONTROL_VIOLATION + ": " + String.join("; ", bytecodeViolations));
                response.put("errorCode", CONTROL_VIOLATION);
            }
            for (String raw : compile.syntaxErrors) {
                try {
                    errors.add(BridgeJson.parse(raw));
                } catch (Throwable ignored) {
                    Map<String, Object> fallback = new LinkedHashMap<>();
                    fallback.put("lineNumber", 1);
                    fallback.put("errorMessage", raw);
                    errors.add(fallback);
                }
            }
            response.put("syntaxErrors", errors);
            response.put("runtimeProfile", "s3");
            response.put("cleanupAudit", audit);
            return BridgeJson.stringify(response);
        }

        List<BridgeJUnitRunner.Outcome> outcomes = new ArrayList<>();
        if (runData != null) {
            outcomes.addAll(runData.loadFailures);
            outcomes.addAll(runData.outcomes);
        }
        int skippedCount = runData != null ? runData.skippedCount : 0;
        int passed = 0, failed = 0, aborted = 0;
        for (BridgeJUnitRunner.Outcome o : outcomes) {
            if ("PASSED".equals(o.status)) passed++;
            else if ("FAILED".equals(o.status)) failed++;
            else if ("ABORTED".equals(o.status)) aborted++;
        }
        if (passed + failed + aborted + skippedCount == 0) {
            BridgeJUnitRunner.Outcome synthetic = new BridgeJUnitRunner.Outcome();
            synthetic.testName = "S3_DISCOVERY";
            synthetic.status = "FAILED";
            synthetic.failureType = "NO_TESTS_DISCOVERED";
            synthetic.failureReason = "NO_TESTS_DISCOVERED: no JUnit test classes discovered in compiled sources";
            outcomes.add(synthetic);
            failed++;
        }

        List<Object> testResults = new ArrayList<>();
        for (BridgeJUnitRunner.Outcome o : outcomes) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("testName", o.testName != null ? o.testName : "");
            item.put("status", o.status);
            item.put("durationMs", o.durationMs);
            if (o.failureReason != null) item.put("failureReason", o.failureReason);
            if (o.failureType != null) item.put("failureType", o.failureType);
            testResults.add(item);
        }
        Map<String, Object> concurrency = new LinkedHashMap<>();
        concurrency.put("concurrentThreadsRan", 0);
        concurrency.put("deadlockDetected", false);
        concurrency.put("raceConditionDetected", false);

        long executionMs = runData != null ? runData.executionMs : 0;
        response.put("executionTimeMs", executionMs);
        response.put("totalTests", passed + failed);
        response.put("passedCount", passed);
        response.put("failedCount", failed);
        response.put("executedTestCount", passed + failed);
        response.put("skippedCount", skippedCount);
        response.put("abortedCount", aborted);
        response.put("testResults", testResults);
        response.put("concurrencyDiagnostics", concurrency);
        response.put("runtimeProfile", "s3");
        response.put("cleanupAudit", audit);
        return BridgeJson.stringify(response);
    }

    private static synchronized void ensureStartup() {
        if (startupChecked) return;
        startupChecked = true;
        try {
            S3Controls.validateStartup(S3Bridge.class.getClassLoader());
        } catch (Throwable t) {
            startupError = messageOf(t);
        }
    }

    private static final class VariantRun {
        WeakReference<ClassLoader> loaderRef;
        final List<BridgeJUnitRunner.Outcome> outcomes = new ArrayList<>();
        final List<BridgeJUnitRunner.Outcome> loadFailures = new ArrayList<>();
        int skippedCount;
        long executionMs;
        boolean tcclRestored = true;
        boolean cachesCleared = false;
    }

    private static VariantRun runTestsInChild(
        List<String> classNames,
        Path classesDir,
        List<String> cleanupFailures
    ) throws IOException {
        VariantRun out = new VariantRun();
        BridgeJUnitRunner runner = new BridgeJUnitRunner(TEST_TIMEOUT_MS, "s3-watchdog", "S3_TIMEOUT");
        S3ClassLoader loader = S3ClassLoader.create(classesDir, S3Bridge.class.getClassLoader());
        out.loaderRef = new WeakReference<>(loader);
        ClassLoader originalTccl = Thread.currentThread().getContextClassLoader();
        long start = System.currentTimeMillis();
        try {
            Thread.currentThread().setContextClassLoader(loader);
            List<Class<?>> testClasses = new ArrayList<>();
            for (String className : classNames) {
                String simpleName = className.substring(className.lastIndexOf('.') + 1);
                if (!simpleName.contains("Test")) continue;
                try {
                    testClasses.add(Class.forName(className, false, loader));
                } catch (Throwable t) {
                    BridgeJUnitRunner.Outcome failure = new BridgeJUnitRunner.Outcome();
                    failure.testName = "S3_LOAD_ERROR";
                    failure.status = "FAILED";
                    String simple = t.getClass().getSimpleName();
                    failure.failureType = simple != null && !simple.isBlank() ? simple : t.getClass().getName();
                    failure.failureReason = BridgeJUnitRunner.sanitize(
                        className + ": " + (t.getMessage() != null ? t.getMessage() : failure.failureType));
                    out.loadFailures.add(failure);
                }
            }
            if (!testClasses.isEmpty()) {
                BridgeJUnitRunner.RunResult result = runner.run(testClasses);
                out.outcomes.addAll(result.outcomes);
                out.skippedCount = result.skippedCount;
            }
        } finally {
            out.executionMs = System.currentTimeMillis() - start;
            Thread.currentThread().setContextClassLoader(originalTccl);
            out.tcclRestored = Thread.currentThread().getContextClassLoader() == originalTccl;
            if (!out.tcclRestored) cleanupFailures.add("tccl-not-restored");
            List<String> cacheFailures = S3Controls.clearCaches(loader);
            cleanupFailures.addAll(cacheFailures);
            out.cachesCleared = cacheFailures.isEmpty();
            String watchdogFailure = runner.shutdownWithAudit();
            if (watchdogFailure != null) cleanupFailures.add(watchdogFailure);
            try {
                loader.close();
            } catch (IOException e) {
                cleanupFailures.add("classloader-close: " + BridgeJUnitRunner.sanitize(
                    e.getMessage() != null ? e.getMessage() : e.toString()));
            }
        }
        return out;
    }

    private static List<BridgeCompiler.SourceFile> extractFiles(Map<String, Object> request) {
        List<BridgeCompiler.SourceFile> files = new ArrayList<>();
        Object rawFiles = request.get("files");
        if (!(rawFiles instanceof List<?> list)) return files;
        for (Object item : list) {
            if (!(item instanceof Map<?, ?> map)) continue;
            Object pathValue = map.get("path") != null ? map.get("path") : map.get("name");
            Object contentValue = map.get("content");
            if (!(pathValue instanceof String path) || !(contentValue instanceof String content)) continue;
            if (!path.endsWith(".java")) continue;
            files.add(new BridgeCompiler.SourceFile(path, content));
        }
        return files;
    }

    /** Writes non-Java payload files (e.g. JSON schemas) into classesDir for classpath IRIs. */
    private static void writeResources(Map<String, Object> request, Path classesDir) throws IOException {
        Object rawFiles = request.get("files");
        if (!(rawFiles instanceof List<?> list)) return;
        for (Object item : list) {
            if (!(item instanceof Map<?, ?> map)) continue;
            Object pathValue = map.get("path") != null ? map.get("path") : map.get("name");
            Object contentValue = map.get("content");
            if (!(pathValue instanceof String path) || !(contentValue instanceof String content)) continue;
            if (path.endsWith(".java")) continue;
            String normalized = path.replace('\\', '/');
            if (normalized.startsWith("src/main/resources/")) normalized = normalized.substring(19);
            else if (normalized.startsWith("src/test/resources/")) normalized = normalized.substring(19);
            while (normalized.startsWith("/")) normalized = normalized.substring(1);
            if (normalized.isEmpty() || normalized.contains("..") || normalized.contains(":")) continue;
            Path target = classesDir.resolve(normalized).normalize();
            if (!target.startsWith(classesDir)) continue;
            Path parent = target.getParent();
            if (parent != null) Files.createDirectories(parent);
            Files.writeString(target, content, java.nio.charset.StandardCharsets.UTF_8);
        }
    }

    private static String buildJarClasspath() {
        ClassLoader loader = S3Bridge.class.getClassLoader();
        List<String> jars = new ArrayList<>();
        if (loader instanceof URLClassLoader urlLoader) {
            for (URL url : urlLoader.getURLs()) {
                String path = url.getPath();
                if (!path.endsWith(".jar")) continue;
                try { jars.add(Paths.get(url.toURI()).toString()); }
                catch (Exception ignored) { jars.add(path); }
            }
        }
        return String.join(java.io.File.pathSeparator, jars);
    }

    private static Map<String, Object> cleanAudit() {
        return audit(true, true, List.of(), List.of(), true);
    }

    private static Map<String, Object> audit(
        boolean tcclRestored,
        boolean classloaderReleased,
        List<String> leakedThreads,
        List<String> cleanupFailures,
        boolean cachesCleared
    ) {
        Map<String, Object> audit = new LinkedHashMap<>();
        audit.put("classloaderReleased", classloaderReleased);
        audit.put("tcclRestored", tcclRestored);
        audit.put("leakedThreads", new ArrayList<>(leakedThreads));
        audit.put("cleanupFailures", new ArrayList<>(cleanupFailures));
        audit.put("cachesCleared", cachesCleared);
        return audit;
    }

    private static String errorJson(String error, Map<String, Object> audit, String errorCode) {
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("isCompilable", false);
        response.put("compilationTimeMs", 0);
        response.put("syntaxErrors", new ArrayList<>());
        response.put("error", error);
        if (errorCode != null) response.put("errorCode", errorCode);
        response.put("runtimeProfile", "s3");
        response.put("cleanupAudit", audit);
        return BridgeJson.stringify(response);
    }

    private static String messageOf(Throwable t) {
        String msg = t.getMessage();
        return msg != null ? msg : t.getClass().getSimpleName();
    }
}
