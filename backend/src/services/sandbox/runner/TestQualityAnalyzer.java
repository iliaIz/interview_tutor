package com.assessment.sandbox;

import com.sun.source.tree.ClassTree;
import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.util.JavacTask;
import com.sun.source.util.TreePathScanner;
import com.sun.source.util.Trees;
import javax.lang.model.element.Element;
import javax.lang.model.element.TypeElement;
import javax.lang.model.util.Elements;
import javax.lang.model.util.Types;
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
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Compiler-grade test quality analyzer entry point (Spec 72 §4.1-4.2).
 * Parses with JavacTask.parse(), resolves symbols with analyze()+Trees, and scans
 * every compilation unit with TestQualityAstScanner. Zero dependency on source regexes.
 */
final class TestQualityAnalyzer {

    private TestQualityAnalyzer() {}

    static String analyze(String inputJson) {
        try {
            return analyzeInternal(inputJson);
        } catch (Throwable t) {
            return failure("ANALYZER_FAILURE: " + describe(t));
        }
    }

    private static String analyzeInternal(String inputJson) {
        Map<String, String> pathByKey = new LinkedHashMap<>();
        Map<String, String> contentByKey = new LinkedHashMap<>();
        for (String obj : SandboxJsonCodec.extractJsonArrayObjects(inputJson, "files")) {
            String rawPath = SandboxJsonCodec.extractJsonValue(obj, "path");
            String rawContent = SandboxJsonCodec.extractJsonValue(obj, "content");
            if (rawPath == null || rawContent == null) continue;
            String path = SandboxJsonCodec.unescapeJson(rawPath).replace('\\', '/').trim();
            if (!path.endsWith(".java")) continue;
            String key = MutantTargetResolver.pathToClassName(path);
            pathByKey.putIfAbsent(key, path);
            contentByKey.putIfAbsent(key, SandboxJsonCodec.unescapeJson(rawContent));
        }
        if (pathByKey.isEmpty()) {
            return "{\"ok\":true,\"parseErrors\":[],\"findings\":[]}";
        }

        JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
        if (compiler == null) {
            return failure("ANALYSIS_UNAVAILABLE: JDK compiler not found");
        }
        List<String> keys = new ArrayList<>(pathByKey.keySet());
        Collections.sort(keys);
        List<JavaFileObject> units = new ArrayList<>();
        for (String key : keys) {
            units.add(new SandboxClassLoader.SourceJavaFileObject(key, contentByKey.get(key)));
        }

        DiagnosticCollector<JavaFileObject> diagnostics = new DiagnosticCollector<>();
        try (StandardJavaFileManager fm = compiler.getStandardFileManager(diagnostics, null, StandardCharsets.UTF_8)) {
            JavaCompiler.CompilationTask task = compiler.getTask(
                null, fm, diagnostics,
                Arrays.asList("-proc:none", "-Xlint:none", "--release", "21"),
                null, units
            );
            if (!(task instanceof JavacTask javacTask)) {
                return failure("ANALYZER_FAILURE: compiler task is not a JavacTask");
            }
            Iterable<? extends CompilationUnitTree> parsed;
            try {
                parsed = javacTask.parse();
            } catch (Throwable t) {
                return failure("ANALYSIS_PARSE_FAILED: " + describe(t));
            }
            List<String> parseErrors = collectErrors(diagnostics, pathByKey);
            if (!parseErrors.isEmpty()) {
                return parseFailure(parseErrors);
            }
            try {
                javacTask.analyze();
            } catch (Throwable ignored) {
                // Semantic/unresolved-symbol errors leave a usable AST; only syntax failures are fatal.
            }
            Trees trees = null;
            try {
                trees = Trees.instance(javacTask);
            } catch (Throwable ignored) {}
            Types types = null;
            Elements elements = null;
            try {
                types = javacTask.getTypes();
                elements = javacTask.getElements();
            } catch (Throwable ignored) {}
            Set<String> productionTypes = new HashSet<>();
            Map<String, String> productionTypeKinds = new HashMap<>();
            collectProductionTypes(parsed, pathByKey, trees, productionTypes, productionTypeKinds);
            List<TestQualityFinding> findings = new ArrayList<>();
            for (CompilationUnitTree unit : parsed) {
                String key = sourceKey(unit);
                if (key == null) continue;
                String path = pathByKey.get(key);
                String content = contentByKey.getOrDefault(key, "");
                if (path == null) continue;
                findings.addAll(TestQualityAstScanner.scan(
                    unit, path, content, trees, types, elements, productionTypes, productionTypeKinds));
            }
            findings.sort(Comparator
                .comparing((TestQualityFinding f) -> f.file)
                .thenComparingLong(f -> f.lineNumber)
                .thenComparingLong(f -> f.column)
                .thenComparing(f -> f.rule));
            return success(findings);
        } catch (Throwable t) {
            return failure("ANALYZER_FAILURE: " + describe(t));
        }
    }

    private static void collectProductionTypes(
        Iterable<? extends CompilationUnitTree> parsed, Map<String, String> pathByKey, Trees trees,
        Set<String> productionTypes, Map<String, String> productionTypeKinds
    ) {
        if (trees == null) return;
        for (CompilationUnitTree unit : parsed) {
            String key = sourceKey(unit);
            if (key == null) continue;
            String path = pathByKey.get(key);
            if (path == null || TestQualityAstScanner.isTestUnit(unit, path)) continue;
            try {
                new TreePathScanner<Void, Void>() {
                    @Override
                    public Void visitClass(ClassTree node, Void p) {
                        try {
                            Element el = trees.getElement(getCurrentPath());
                            if (el instanceof TypeElement te) {
                                String qn = te.getQualifiedName().toString();
                                String simple = te.getSimpleName().toString();
                                String kind = te.getKind().name();
                                productionTypes.add(qn);
                                productionTypes.add(simple);
                                productionTypeKinds.put(qn, kind);
                                productionTypeKinds.putIfAbsent(simple, kind);
                            }
                        } catch (Throwable ignored) {}
                        return super.visitClass(node, p);
                    }
                }.scan(unit, null);
            } catch (Throwable ignored) {}
        }
    }

    private static List<String> collectErrors(
        DiagnosticCollector<JavaFileObject> diagnostics, Map<String, String> pathByKey
    ) {
        List<String> errors = new ArrayList<>();
        for (Diagnostic<? extends JavaFileObject> diag : diagnostics.getDiagnostics()) {
            if (diag.getKind() != Diagnostic.Kind.ERROR) continue;
            String file = resolveDiagnosticPath(diag.getSource(), pathByKey);
            long line = Math.max(1, diag.getLineNumber());
            String message = diag.getMessage(null) != null ? diag.getMessage(null) : "Syntax error";
            errors.add("{\"file\":\"" + SandboxJsonCodec.escapeJson(file) + "\",\"lineNumber\":" + line
                + ",\"message\":\"" + SandboxJsonCodec.escapeJson(message) + "\"}");
        }
        return errors;
    }

    private static String resolveDiagnosticPath(JavaFileObject source, Map<String, String> pathByKey) {
        if (source == null) return "";
        String key = null;
        if (source instanceof SandboxClassLoader.SourceJavaFileObject src) {
            key = src.getClassName();
        } else {
            try {
                String p = source.toUri() != null ? source.toUri().getPath() : source.getName();
                if (p != null) {
                    while (p.startsWith("/")) p = p.substring(1);
                    if (p.endsWith(".java")) p = p.substring(0, p.length() - 5);
                    key = p.replace('/', '.');
                }
            } catch (Throwable ignored) {}
        }
        if (key != null && pathByKey.containsKey(key)) return pathByKey.get(key);
        if (key != null) return key;
        return source.getName() != null ? source.getName() : "";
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
        } catch (Throwable ignored) {}
        if (path == null || path.isBlank()) path = sourceFile.getName();
        if (path == null || path.isBlank()) return null;
        path = path.replace('\\', '/');
        while (path.startsWith("/")) path = path.substring(1);
        if (path.startsWith("src/")) {
            int marker = path.indexOf("/java/");
            if (marker >= 0) path = path.substring(marker + 6);
        }
        if (path.endsWith(".java")) path = path.substring(0, path.length() - 5);
        return path.isEmpty() ? null : path.replace('/', '.');
    }

    private static String success(List<TestQualityFinding> findings) {
        StringBuilder sb = new StringBuilder();
        sb.append("{\"ok\":true,\"parseErrors\":[],\"findings\":[");
        for (int i = 0; i < findings.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append(findings.get(i).toJson());
        }
        return sb.append("]}").toString();
    }

    private static String parseFailure(List<String> parseErrors) {
        return "{\"ok\":false,\"error\":\"ANALYSIS_PARSE_FAILED\",\"findings\":[],\"parseErrors\":["
            + String.join(",", parseErrors) + "]}";
    }

    private static String failure(String error) {
        return "{\"ok\":false,\"error\":\"" + SandboxJsonCodec.escapeJson(error)
            + "\",\"findings\":[],\"parseErrors\":[]}";
    }

    private static String describe(Throwable t) {
        String msg = t.getMessage();
        return t.getClass().getSimpleName() + (msg != null && !msg.isBlank() ? ": " + msg : "");
    }
}
