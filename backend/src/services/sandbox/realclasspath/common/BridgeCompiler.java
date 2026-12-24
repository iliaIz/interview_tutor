package com.assessment.sandbox.realclasspath.common;

import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.stream.Stream;
import javax.tools.Diagnostic;
import javax.tools.DiagnosticCollector;
import javax.tools.JavaCompiler;
import javax.tools.JavaFileObject;
import javax.tools.SimpleJavaFileObject;
import javax.tools.StandardJavaFileManager;
import javax.tools.ToolProvider;

/** In-memory source compilation to a disposable classes directory against pinned jars (shared). */
public final class BridgeCompiler {
    private BridgeCompiler() {}

    public static final class SourceFile {
        public final String path;
        public final String content;

        public SourceFile(String path, String content) {
            this.path = path;
            this.content = content;
        }
    }

    public static final class CompileOutcome {
        public boolean compilable;
        public long compileMs;
        public final List<String> syntaxErrors = new ArrayList<>();
        public final List<String> classNames = new ArrayList<>();
    }

    private static final class StringSource extends SimpleJavaFileObject {
        private final String code;

        StringSource(String path, String code) {
            super(toUri(path), Kind.SOURCE);
            this.code = code;
        }

        private static URI toUri(String path) {
            String normalized = path.replace('\\', '/').replace(" ", "%20");
            return URI.create("string:///" + normalized);
        }

        @Override
        public CharSequence getCharContent(boolean ignoreEncodingErrors) {
            return code;
        }
    }

    public static CompileOutcome compile(List<SourceFile> files, Path classesDir, String classpath) {
        CompileOutcome outcome = new CompileOutcome();
        long start = System.currentTimeMillis();
        JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
        if (compiler == null) {
            outcome.syntaxErrors.add("{\"lineNumber\":1,\"errorMessage\":\"JDK compiler not found. Ensure running on a JDK, not JRE.\"}");
            outcome.compileMs = System.currentTimeMillis() - start;
            return outcome;
        }
        try {
            Files.createDirectories(classesDir);
        } catch (IOException e) {
            outcome.syntaxErrors.add("{\"lineNumber\":1,\"errorMessage\":\"" + BridgeJson.escape("Cannot create classes dir: " + e.getMessage()) + "\"}");
            outcome.compileMs = System.currentTimeMillis() - start;
            return outcome;
        }
        DiagnosticCollector<JavaFileObject> diagnostics = new DiagnosticCollector<>();
        StandardJavaFileManager fileManager = compiler.getStandardFileManager(diagnostics, null, StandardCharsets.UTF_8);
        List<JavaFileObject> units = new ArrayList<>();
        for (SourceFile file : files) {
            units.add(new StringSource(file.path, file.content));
        }
        List<String> options = List.of(
            "-parameters", "-Xlint:none", "--release", "21", "-proc:none",
            "-d", classesDir.toString(),
            "-classpath", classpath
        );
        boolean success;
        try {
            JavaCompiler.CompilationTask task = compiler.getTask(null, fileManager, diagnostics, options, null, units);
            success = Boolean.TRUE.equals(task.call());
        } catch (Throwable t) {
            success = false;
            outcome.syntaxErrors.add("{\"lineNumber\":1,\"errorMessage\":\""
                + BridgeJson.escape(t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName()) + "\"}");
        } finally {
            try {
                fileManager.close();
            } catch (IOException ignored) {
                // best effort
            }
        }
        for (Diagnostic<? extends JavaFileObject> diag : diagnostics.getDiagnostics()) {
            if (diag.getKind() == Diagnostic.Kind.ERROR) {
                success = false;
                String msg = BridgeJson.escape(diag.getMessage(null));
                outcome.syntaxErrors.add("{\"lineNumber\":" + diag.getLineNumber() + ",\"errorMessage\":\"" + msg + "\"}");
            }
        }
        if (!success && outcome.syntaxErrors.isEmpty()) {
            outcome.syntaxErrors.add("{\"lineNumber\":1,\"errorMessage\":\"Compilation aborted due to syntax error\"}");
        }
        outcome.compilable = success;
        outcome.compileMs = System.currentTimeMillis() - start;
        if (success) {
            outcome.classNames.addAll(discoverTopLevelClassNames(classesDir));
        }
        return outcome;
    }

    static List<String> discoverTopLevelClassNames(Path classesDir) {
        List<String> names = new ArrayList<>();
        if (!Files.isDirectory(classesDir)) return names;
        try (Stream<Path> stream = Files.walk(classesDir)) {
            stream.filter(Files::isRegularFile).forEach(file -> {
                String relative = classesDir.relativize(file).toString().replace('\\', '/');
                if (!relative.endsWith(".class")) return;
                String fileName = file.getFileName().toString();
                if (fileName.contains("$") || fileName.equals("module-info.class") || fileName.equals("package-info.class")) {
                    return;
                }
                names.add(relative.substring(0, relative.length() - ".class".length()).replace('/', '.'));
            });
        } catch (IOException ignored) {
            // discovery failure surfaces as zero tests discovered
        }
        Collections.sort(names);
        return names;
    }
}
