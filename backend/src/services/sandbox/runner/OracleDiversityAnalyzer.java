package com.assessment.sandbox;

import com.sun.source.tree.ClassTree;
import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.util.JavacTask;
import com.sun.source.util.TreePathScanner;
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
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Compiler-grade oracle dimension analyzer (Spec 72 §4.4 / §6.2).
 * Derives AST-applicable dimensions from production sources and AST-exercised
 * dimensions from test sources. Optional manifest override may only narrow the
 * applicable set; unknown or non-applicable declared dimensions are reported in
 * invalidDeclared for fail-closed ORACLE_DIMENSIONS_INVALID handling.
 */
final class OracleDiversityAnalyzer {

    static final List<String> DIMENSIONS = List.of(
        "VALUE_STATE_EQUALITY", "TYPED_NEGATIVE_EXCEPTION",
        "BOUNDARY_PARAMETERIZED_INPUT", "SELECTIVE_NON_STUBBED_INTERACTION");

    private OracleDiversityAnalyzer() {}

    static String analyze(String inputJson) {
        try {
            return analyzeInternal(inputJson);
        } catch (Throwable t) {
            return failure("ORACLE_ANALYZER_FAILURE: " + t.getClass().getSimpleName());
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
            return successJson(List.of(), List.of(), List.of());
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
                return failure("ANALYSIS_PARSE_FAILED: " + t.getClass().getSimpleName());
            }
            for (Diagnostic<? extends JavaFileObject> diag : diagnostics.getDiagnostics()) {
                if (diag.getKind() == Diagnostic.Kind.ERROR) {
                    return failure("ANALYSIS_PARSE_FAILED: syntax error");
                }
            }
            try {
                javacTask.analyze();
            } catch (Throwable ignored) {}
            return analyzeParsed(parsed, pathByKey, inputJson);
        } catch (Throwable t) {
            return failure("ORACLE_ANALYZER_FAILURE: " + t.getClass().getSimpleName());
        }
    }

    private static String analyzeParsed(
        Iterable<? extends CompilationUnitTree> parsed,
        Map<String, String> pathByKey,
        String inputJson
    ) {
        Set<String> workspaceTypes = new HashSet<>();
        Set<String> interfaceTypes = new HashSet<>();
        for (CompilationUnitTree unit : parsed) {
            String path = pathFor(unit, pathByKey);
            if (path == null || TestQualityAstScanner.isTestUnit(unit, path)) continue;
            new TreePathScanner<Void, Void>() {
                @Override
                public Void visitClass(ClassTree node, Void p) {
                    String name = node.getSimpleName().toString();
                    if (!name.isEmpty()) {
                        workspaceTypes.add(name);
                        if (node.getKind() == com.sun.source.tree.Tree.Kind.INTERFACE) {
                            interfaceTypes.add(name);
                        }
                    }
                    return super.visitClass(node, p);
                }
            }.scan(unit, null);
        }

        OracleDiversityAstScanner.Flags flags = new OracleDiversityAstScanner.Flags();
        for (CompilationUnitTree unit : parsed) {
            String path = pathFor(unit, pathByKey);
            if (path == null || TestQualityAstScanner.isTestUnit(unit, path)) continue;
            OracleDiversityAstScanner.scanProductionUnit(unit, workspaceTypes, interfaceTypes, flags);
        }
        for (CompilationUnitTree unit : parsed) {
            String path = pathFor(unit, pathByKey);
            if (path == null || !TestQualityAstScanner.isTestUnit(unit, path)) continue;
            OracleDiversityAstScanner.scanTestUnit(unit, flags);
        }

        LinkedHashSet<String> astApplicable = new LinkedHashSet<>();
        if (flags.valueApplicable) astApplicable.add("VALUE_STATE_EQUALITY");
        if (flags.negativeApplicable) astApplicable.add("TYPED_NEGATIVE_EXCEPTION");
        if (flags.boundaryApplicable) astApplicable.add("BOUNDARY_PARAMETERIZED_INPUT");
        if (flags.interactionApplicable) astApplicable.add("SELECTIVE_NON_STUBBED_INTERACTION");

        LinkedHashSet<String> rawExercised = new LinkedHashSet<>();
        if (flags.valueExercised) rawExercised.add("VALUE_STATE_EQUALITY");
        if (flags.typedExceptionExercised) rawExercised.add("TYPED_NEGATIVE_EXCEPTION");
        if (flags.boundaryExercised) rawExercised.add("BOUNDARY_PARAMETERIZED_INPUT");
        if (flags.interactionExercised) rawExercised.add("SELECTIVE_NON_STUBBED_INTERACTION");

        List<String> declared = parseStringArray(inputJson, "oracleDimensions");
        List<String> invalidDeclared = new ArrayList<>();
        LinkedHashSet<String> declaredSet = new LinkedHashSet<>(declared);
        List<String> applicable = new ArrayList<>();
        if (!declared.isEmpty()) {
            for (String d : declared) {
                if (!DIMENSIONS.contains(d) || !astApplicable.contains(d)) invalidDeclared.add(d);
            }
            for (String d : DIMENSIONS) {
                if (declaredSet.contains(d) && astApplicable.contains(d)) applicable.add(d);
            }
        } else {
            for (String d : DIMENSIONS) {
                if (astApplicable.contains(d)) applicable.add(d);
            }
        }
        List<String> exercised = new ArrayList<>();
        for (String d : applicable) {
            if (rawExercised.contains(d)) exercised.add(d);
        }
        return successJson(applicable, exercised, invalidDeclared);
    }

    private static String pathFor(CompilationUnitTree unit, Map<String, String> pathByKey) {
        String key = sourceKey(unit);
        return key != null ? pathByKey.get(key) : null;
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

    private static List<String> parseStringArray(String json, String key) {
        List<String> values = new ArrayList<>();
        if (json == null || key == null) return values;
        int depth = 0;
        int arrayStart = -1;
        for (int i = 0; i < json.length(); i++) {
            char c = json.charAt(i);
            if (c == '{' || c == '[') {
                depth++;
            } else if (c == '}' || c == ']') {
                depth--;
            } else if (c == '"' && depth == 1) {
                int end = stringEnd(json, i);
                if (end < 0) break;
                String found = SandboxJsonCodec.unescapeJson(json.substring(i + 1, end));
                int j = end + 1;
                while (j < json.length() && Character.isWhitespace(json.charAt(j))) j++;
                if (j < json.length() && json.charAt(j) == ':') {
                    j++;
                    while (j < json.length() && Character.isWhitespace(json.charAt(j))) j++;
                    if (key.equals(found) && j < json.length() && json.charAt(j) == '[') {
                        arrayStart = j;
                        break;
                    }
                }
                i = end;
            }
        }
        if (arrayStart < 0) return values;
        boolean inString = false;
        boolean escaped = false;
        StringBuilder current = null;
        for (int i = arrayStart + 1; i < json.length(); i++) {
            char c = json.charAt(i);
            if (inString) {
                if (escaped) {
                    current.append('\\').append(c);
                    escaped = false;
                } else if (c == '\\') {
                    escaped = true;
                } else if (c == '"') {
                    values.add(SandboxJsonCodec.unescapeJson(current.toString()));
                    inString = false;
                    current = null;
                } else {
                    current.append(c);
                }
            } else if (c == '"') {
                inString = true;
                current = new StringBuilder();
            } else if (c == ']' || c == '}') {
                break;
            }
        }
        return values;
    }

    private static int stringEnd(String json, int openQuote) {
        boolean escaped = false;
        for (int i = openQuote + 1; i < json.length(); i++) {
            char c = json.charAt(i);
            if (escaped) {
                escaped = false;
            } else if (c == '\\') {
                escaped = true;
            } else if (c == '"') {
                return i;
            }
        }
        return -1;
    }

    private static String successJson(List<String> applicable, List<String> exercised, List<String> invalidDeclared) {
        StringBuilder sb = new StringBuilder("{\"ok\":true,\"applicable\":");
        appendArray(sb, applicable);
        sb.append(",\"exercised\":");
        appendArray(sb, exercised);
        sb.append(",\"invalidDeclared\":");
        appendArray(sb, invalidDeclared);
        sb.append(",\"error\":\"\"}");
        return sb.toString();
    }

    private static void appendArray(StringBuilder sb, List<String> items) {
        sb.append("[");
        for (int i = 0; i < items.size(); i++) {
            if (i > 0) sb.append(",");
            sb.append("\"").append(SandboxJsonCodec.escapeJson(items.get(i))).append("\"");
        }
        sb.append("]");
    }

    private static String failure(String error) {
        return "{\"ok\":false,\"applicable\":[],\"exercised\":[],\"invalidDeclared\":[],\"error\":\""
            + SandboxJsonCodec.escapeJson(error) + "\"}";
    }
}
