package com.assessment.sandbox;

import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.util.JavacTask;
import com.sun.source.util.SourcePositions;
import com.sun.source.util.Trees;
import javax.tools.Diagnostic;
import javax.tools.DiagnosticCollector;
import javax.tools.JavaCompiler;
import javax.tools.JavaFileObject;
import javax.tools.StandardJavaFileManager;
import javax.tools.ToolProvider;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * Spec 74 §4.3 baseline assertion-execution probe.
 * Instruments assertion call sites of test units purely in memory (javac AST +
 * source-range edits). No instrumentation files or candidate workspace rewrites.
 */
final class AssertionProbeInstrumenter {

    static final String RUNTIME_CLASS = "com.assessment.sandbox.AssertionProbeRuntime";
    static final String PROBE_UNAVAILABLE = "ASSERTION_PROBE_UNAVAILABLE";
    static final String SITES_UNEXECUTED = "ASSERTION_SITES_UNEXECUTED";

    private AssertionProbeInstrumenter() {}

    static final class Site {
        final int id;
        final String file;
        final int line;
        final int column;

        Site(int id, String file, int line, int column) {
            this.id = id;
            this.file = file;
            this.line = line;
            this.column = column;
        }
    }

    static final class Result {
        final boolean ok;
        final String error;
        final Map<String, String> sources;
        final List<Site> sites;

        private Result(boolean ok, String error, Map<String, String> sources, List<Site> sites) {
            this.ok = ok;
            this.error = error;
            this.sources = sources;
            this.sites = sites;
        }

        static Result failed(String error) {
            return new Result(false, error, null, Collections.emptyList());
        }
    }

    static Result instrument(Map<String, String> sources) {
        if (sources == null || sources.isEmpty()) {
            return new Result(true, null, new LinkedHashMap<>(), Collections.emptyList());
        }
        if (sources.containsKey(RUNTIME_CLASS)) {
            return Result.failed("ASSERTION_PROBE_RUNTIME_COLLISION");
        }
        Map<String, String> testSources = new TreeMap<>();
        for (Map.Entry<String, String> entry : sources.entrySet()) {
            if (entry.getKey() != null && entry.getValue() != null
                && isTestSource(entry.getKey(), entry.getValue())) {
                testSources.put(entry.getKey(), entry.getValue());
            }
        }
        Map<String, String> transformed = new LinkedHashMap<>(sources);
        List<Site> sites = new ArrayList<>();
        if (!testSources.isEmpty()) {
            String failure = instrumentTestSources(testSources, transformed, sites);
            if (failure != null) return Result.failed(failure);
        }
        transformed.put(RUNTIME_CLASS, runtimeSource());
        return new Result(true, null, transformed, sites);
    }

    private static String instrumentTestSources(
        Map<String, String> testSources,
        Map<String, String> transformed,
        List<Site> sites
    ) {
        JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
        if (compiler == null) return "ASSERTION_PROBE_COMPILER_UNAVAILABLE";
        List<JavaFileObject> units = new ArrayList<>();
        for (Map.Entry<String, String> entry : testSources.entrySet()) {
            units.add(new SandboxClassLoader.SourceJavaFileObject(entry.getKey(), entry.getValue()));
        }
        DiagnosticCollector<JavaFileObject> diagnostics = new DiagnosticCollector<>();
        try (StandardJavaFileManager fileManager =
                 compiler.getStandardFileManager(diagnostics, null, StandardCharsets.UTF_8)) {
            JavaCompiler.CompilationTask task = compiler.getTask(
                null, fileManager, diagnostics,
                Arrays.asList("-proc:none", "-Xlint:none", "--release", "21"), null, units
            );
            if (!(task instanceof JavacTask javacTask)) return "ASSERTION_PROBE_JAVAC_UNAVAILABLE";
            Iterable<? extends CompilationUnitTree> asts = javacTask.parse();
            for (Diagnostic<? extends JavaFileObject> diag : diagnostics.getDiagnostics()) {
                if (diag.getKind() == Diagnostic.Kind.ERROR) {
                    return "ASSERTION_PROBE_PARSE_ERROR: " + diag.getMessage(null);
                }
            }
            Trees trees = Trees.instance(javacTask);
            SourcePositions positions = trees.getSourcePositions();
            int[] nextId = {1};
            for (CompilationUnitTree unit : asts) {
                String key = sourceKey(unit);
                if (key == null || !testSources.containsKey(key)) continue;
                String original = testSources.get(key);
                AssertionProbeEditScanner scoped =
                    new AssertionProbeEditScanner(unit, key, original, positions, sites, nextId);
                scoped.scanUnit();
                if (scoped.error != null) return scoped.error;
                if (!scoped.edits.isEmpty()) transformed.put(key, scoped.render(original));
            }
            return null;
        } catch (Exception failure) {
            return "ASSERTION_PROBE_INSTRUMENTATION_ERROR: "
                + failure.getClass().getSimpleName() + ": " + failure.getMessage();
        }
    }

    private static boolean isTestSource(String key, String content) {
        int lastDot = key.lastIndexOf('.');
        String simple = lastDot >= 0 ? key.substring(lastDot + 1) : key;
        if (simple.endsWith("Test") || simple.endsWith("Tests") || simple.endsWith("IT")) return true;
        if (content.contains("@Test") || content.contains("@ParameterizedTest")
            || content.contains("@RepeatedTest") || content.contains("@TestFactory")) return true;
        return content.contains("org.junit.jupiter") || content.contains("org.assertj");
    }

    private static String sourceKey(CompilationUnitTree unit) {
        if (unit == null || unit.getSourceFile() == null) return null;
        if (unit.getSourceFile() instanceof SandboxClassLoader.SourceJavaFileObject src) {
            return src.getClassName();
        }
        JavaFileObject sourceFile = unit.getSourceFile();
        String path = null;
        try {
            if (sourceFile.toUri() != null) path = sourceFile.toUri().getPath();
        } catch (Exception ignored) {}
        if (path == null || path.isBlank()) path = sourceFile.getName();
        if (path == null || path.isBlank()) return null;
        path = path.replace('\\', '/');
        while (path.startsWith("/")) path = path.substring(1);
        if (path.endsWith(".java")) path = path.substring(0, path.length() - 5);
        return path.isEmpty() ? null : path.replace('/', '.');
    }

    private static String runtimeSource() {
        return "package com.assessment.sandbox;\n"
            + "public final class AssertionProbeRuntime {\n"
            + "    private static final java.util.Set<Integer> HIT_IDS = java.util.concurrent.ConcurrentHashMap.newKeySet();\n"
            + "    private AssertionProbeRuntime() {}\n"
            + "    public static void hit(int id) { HIT_IDS.add(id); }\n"
            + "    public static <T> T probed(int id, T value) { HIT_IDS.add(id); return value; }\n"
            + "    public static int[] snapshot() {\n"
            + "        java.util.List<Integer> ids = new java.util.ArrayList<>(HIT_IDS);\n"
            + "        java.util.Collections.sort(ids);\n"
            + "        int[] out = new int[ids.size()];\n"
            + "        for (int i = 0; i < ids.size(); i++) out[i] = ids.get(i);\n"
            + "        return out;\n"
            + "    }\n"
            + "}\n";
    }

    static String collectProbeJson(ClassLoader classLoader, List<Site> sites) {
        try {
            Class<?> runtime = classLoader.loadClass(RUNTIME_CLASS);
            Object snapshot = runtime.getMethod("snapshot").invoke(null);
            int[] hits = snapshot instanceof int[] ids ? ids : new int[0];
            return buildProbeJson(sites, hits);
        } catch (Throwable failure) {
            return unavailableJson("ASSERTION_PROBE_SNAPSHOT_FAILED: "
                + failure.getClass().getSimpleName());
        }
    }

    static String unavailableJson(String detail) {
        return "{\"status\":\"FAILED\",\"sites\":[],\"code\":\"" + PROBE_UNAVAILABLE + "\"}";
    }

    static String buildProbeJson(List<Site> sites, int[] hits) {
        Set<Integer> hitSet = new HashSet<>();
        for (int hit : hits) hitSet.add(hit);
        StringBuilder allSites = new StringBuilder("[");
        StringBuilder unexecutedSites = new StringBuilder("[");
        int unexecutedCount = 0;
        for (int i = 0; i < sites.size(); i++) {
            Site site = sites.get(i);
            boolean executed = hitSet.contains(site.id);
            String siteJson = siteJson(site, executed);
            if (i > 0) allSites.append(",");
            allSites.append(siteJson);
            if (!executed) {
                if (unexecutedCount > 0) unexecutedSites.append(",");
                unexecutedSites.append(siteJson);
                unexecutedCount++;
            }
        }
        allSites.append("]");
        unexecutedSites.append("]");
        if (unexecutedCount > 0) {
            return "{\"status\":\"FAILED\",\"sites\":" + allSites
                + ",\"unexecutedSites\":" + unexecutedSites
                + ",\"code\":\"" + SITES_UNEXECUTED + "\"}";
        }
        return "{\"status\":\"OK\",\"sites\":" + allSites + "}";
    }

    private static String siteJson(Site site, boolean executed) {
        StringBuilder sb = new StringBuilder();
        sb.append("{\"file\":\"").append(SandboxJsonCodec.escapeJson(site.file))
            .append("\",\"line\":").append(site.line);
        if (site.column > 0) sb.append(",\"column\":").append(site.column);
        sb.append(",\"executedInBaseline\":").append(executed).append("}");
        return sb.toString();
    }
}
