package com.assessment.sandbox;

import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.tree.ExpressionTree;
import com.sun.source.tree.IdentifierTree;
import com.sun.source.tree.MemberSelectTree;
import com.sun.source.tree.MethodInvocationTree;
import com.sun.source.util.JavacTask;
import com.sun.source.util.SourcePositions;
import com.sun.source.util.TreePathScanner;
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
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Explicit reviewed AST static-seam transform (Spec 72 §4.7 / §6.4).
 * Parses every source with jdk.compiler and rewrites matching static invocations
 * by splicing the AST method-select span from Trees SourcePositions. No substring
 * matching is used anywhere; baseline and every mutant run through the identical
 * allowlist.
 */
final class StaticSeamTransform {

    static final List<StaticSeamRule> ALLOWLIST = List.of(
        new StaticSeamRule(
            "java.time.Instant",
            "now",
            "()Ljava/time/Instant;",
            "org.mockito.internal.MockableInstant",
            "now"
        ),
        new StaticSeamRule(
            "java.util.UUID",
            "randomUUID",
            "()Ljava/util/UUID;",
            "org.mockito.internal.MockableUUID",
            "randomUUID"
        )
    );

    private StaticSeamTransform() {}

    static final class Result {
        final Map<String, String> sources;
        final String error;

        private Result(Map<String, String> sources, String error) {
            this.sources = sources;
            this.error = error;
        }

        boolean hasError() {
            return error != null;
        }
    }

    private static final class SeamEdit {
        final long start;
        final long end;
        final String replacement;

        SeamEdit(long start, long end, String replacement) {
            this.start = start;
            this.end = end;
            this.replacement = replacement;
        }
    }

    static Result apply(Map<String, String> sources) {
        if (sources == null || sources.isEmpty()) return new Result(sources, null);
        JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
        if (compiler == null) return new Result(sources, null);

        List<String> keys = new ArrayList<>(sources.keySet());
        Collections.sort(keys);
        List<SandboxClassLoader.SourceJavaFileObject> units = new ArrayList<>();
        for (String key : keys) {
            String content = sources.get(key);
            if (content != null) {
                units.add(new SandboxClassLoader.SourceJavaFileObject(key, content));
            }
        }
        if (units.isEmpty()) return new Result(sources, null);

        DiagnosticCollector<JavaFileObject> diagnostics = new DiagnosticCollector<>();
        try (StandardJavaFileManager fm = compiler.getStandardFileManager(diagnostics, null, StandardCharsets.UTF_8)) {
            JavaCompiler.CompilationTask task = compiler.getTask(
                null, fm, diagnostics, Arrays.asList("-proc:none", "-Xlint:none", "--release", "21"), null, units
            );
            if (!(task instanceof JavacTask javacTask)) return new Result(sources, null);
            Iterable<? extends CompilationUnitTree> asts = javacTask.parse();
            for (Diagnostic<? extends JavaFileObject> diag : diagnostics.getDiagnostics()) {
                if (diag.getKind() == Diagnostic.Kind.ERROR) {
                    // Let the real compilation pass report syntax errors unchanged.
                    return new Result(sources, null);
                }
            }
            Trees trees = Trees.instance(javacTask);
            SourcePositions positions = trees.getSourcePositions();
            Map<String, Map<String, String>> packageTypes = indexDeclaredTypes(sources);
            Map<String, String> transformed = new LinkedHashMap<>(sources);

            for (CompilationUnitTree unit : asts) {
                String key = sourceKey(unit);
                if (key == null || !sources.containsKey(key)) continue;
                StaticSeamResolver.UnitContext context =
                    StaticSeamResolver.UnitContext.from(unit, key, packageTypes);
                List<SeamEdit> edits = new ArrayList<>();
                String[] error = new String[1];
                new SeamScanner(unit, context, positions, edits, error).scan(unit, null);
                if (error[0] != null) return new Result(sources, error[0]);
                if (!edits.isEmpty()) transformed.put(key, applyEdits(sources.get(key), edits));
            }
            return new Result(transformed, null);
        } catch (Exception failure) {
            return new Result(
                sources,
                "STATIC_SEAM_UNRESOLVED: static seam transform failed: "
                    + failure.getClass().getSimpleName() + ": " + failure.getMessage()
            );
        }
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
        if (path.startsWith("src/")) {
            int marker = path.indexOf("/java/");
            if (marker >= 0) path = path.substring(marker + 6);
        }
        if (path.endsWith(".java")) path = path.substring(0, path.length() - 5);
        return path.isEmpty() ? null : path.replace('/', '.');
    }

    private static Map<String, Map<String, String>> indexDeclaredTypes(Map<String, String> sources) {
        Map<String, Map<String, String>> index = new LinkedHashMap<>();
        for (String key : sources.keySet()) {
            int lastDot = key.lastIndexOf('.');
            String pkg = lastDot >= 0 ? key.substring(0, lastDot) : "";
            String simple = lastDot >= 0 ? key.substring(lastDot + 1) : key;
            index.computeIfAbsent(pkg, k -> new LinkedHashMap<>()).putIfAbsent(simple, key);
        }
        return index;
    }

    private static String applyEdits(String original, List<SeamEdit> edits) {
        edits.sort(Comparator.comparingLong((SeamEdit e) -> e.start).reversed());
        StringBuilder builder = new StringBuilder(original);
        for (SeamEdit edit : edits) {
            if (edit.start < 0 || edit.end > builder.length() || edit.start >= edit.end) continue;
            builder.replace((int) edit.start, (int) edit.end, edit.replacement);
        }
        return builder.toString();
    }

    private static final class SeamScanner extends TreePathScanner<Void, Void> {
        private final CompilationUnitTree unit;
        private final StaticSeamResolver.UnitContext context;
        private final SourcePositions positions;
        private final List<SeamEdit> edits;
        private final String[] error;

        SeamScanner(
            CompilationUnitTree unit,
            StaticSeamResolver.UnitContext context,
            SourcePositions positions,
            List<SeamEdit> edits,
            String[] error
        ) {
            this.unit = unit;
            this.context = context;
            this.positions = positions;
            this.edits = edits;
            this.error = error;
        }

        @Override
        public Void visitMethodInvocation(MethodInvocationTree node, Void p) {
            if (error[0] != null) return null;
            ExpressionTree select = node.getMethodSelect();
            String methodName;
            ExpressionTree ownerExpr = null;
            if (select instanceof IdentifierTree id) {
                methodName = id.getName().toString();
            } else if (select instanceof MemberSelectTree memberSelect) {
                methodName = memberSelect.getIdentifier().toString();
                ownerExpr = memberSelect.getExpression();
            } else {
                return super.visitMethodInvocation(node, p);
            }

            StaticSeamResolver.Resolution resolution = StaticSeamResolver.resolve(
                ALLOWLIST, context, methodName, ownerExpr, node.getArguments().size()
            );
            if (resolution.isError()) {
                fail(resolution.errorCode, resolution.errorDetail, node);
            } else if (resolution.isMatch()) {
                addEdit(node, resolution.rule);
            }
            return super.visitMethodInvocation(node, p);
        }

        private void addEdit(MethodInvocationTree node, StaticSeamRule rule) {
            ExpressionTree select = node.getMethodSelect();
            long start = positions.getStartPosition(unit, select);
            long end = positions.getEndPosition(unit, select);
            if (start < 0 || end <= start) {
                fail(
                    "STATIC_SEAM_UNRESOLVED",
                    "Unable to locate source span for seam invocation " + rule.key(),
                    node
                );
                return;
            }
            edits.add(new SeamEdit(start, end, rule.target() + "." + rule.targetMethod()));
        }

        private void fail(String code, String detail, MethodInvocationTree node) {
            if (error[0] != null) return;
            long position = positions.getStartPosition(unit, node);
            long line = 1;
            try {
                if (unit.getLineMap() != null && position >= 0) {
                    line = unit.getLineMap().getLineNumber(position);
                }
            } catch (Exception ignored) {}
            error[0] = code + ": " + context.key + ":" + line + " " + detail;
        }
    }
}
