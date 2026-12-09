package com.assessment.sandbox;

import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.tree.IdentifierTree;
import com.sun.source.tree.MethodInvocationTree;
import com.sun.source.tree.NewClassTree;
import com.sun.source.tree.Tree;
import com.sun.source.util.JavacTask;
import com.sun.source.util.SourcePositions;
import com.sun.source.util.TreePathScanner;
import com.sun.source.util.Trees;
import java.util.ArrayList;
import java.util.List;

/**
 * In-compiler JavacTask AST security validator.
 * Strictly blocks dangerous APIs in all candidate code while exempting only the
 * platform-supplied mutated unit during write_the_tests governance katas.
 */
final class SandboxAstValidator {

    private SandboxAstValidator() {}

    static List<String> scanSecurityViolations(
        JavacTask javacTask,
        Iterable<? extends CompilationUnitTree> asts,
        boolean isMutationPipeline,
        String challengeMode,
        String exemptFileKey
    ) {
        Trees trees = Trees.instance(javacTask);
        SourcePositions sp = trees.getSourcePositions();
        List<String> securityViolations = new ArrayList<>();
        boolean allowExemptMutant = isMutationPipeline
            && "write_the_tests".equals(challengeMode)
            && exemptFileKey != null;

        for (CompilationUnitTree cut : asts) {
            if (allowExemptMutant && isExemptUnit(cut, exemptFileKey)) {
                continue;
            }

            TreePathScanner<Void, Void> scanner = new TreePathScanner<>() {
                @Override
                public Void visitMethodInvocation(MethodInvocationTree node, Void p) {
                    String select = node.getMethodSelect().toString();
                    if (select.equals("System.exit") || select.endsWith(".System.exit") || select.startsWith("System.exit")) {
                        reportViolation("NO_SYSTEM_EXIT", "Вызов System.exit() строго запрещен политикой безопасности.", cut, node, sp, securityViolations);
                    } else if (select.contains("Runtime.getRuntime().exec") || select.contains("ProcessBuilder") || select.contains("ProcessHandle")) {
                        reportViolation("NO_PROCESS_EXEC", "Запуск внешних процессов ОС запрещен.", cut, node, sp, securityViolations);
                    } else if (select.contains("setAccessible")) {
                        reportViolation("NO_REFLECTION_ACCESS_BYPASS", "Рефлексивный обход инкапсуляции (.setAccessible(true)) запрещен.", cut, node, sp, securityViolations);
                    } else if (select.startsWith("System.load") || select.contains(".loadLibrary")) {
                        reportViolation("NO_NATIVE_LIBRARY_LOAD", "Загрузка нативных библиотек запрещена.", cut, node, sp, securityViolations);
                    } else if (select.equals("Class.forName") || select.endsWith(".Class.forName") || select.contains("MethodHandles") || select.contains("VarHandle")) {
                        reportViolation("NO_DYNAMIC_REFLECTION", "Динамическая рефлексия (Class.forName, MethodHandles) запрещена в песочнице.", cut, node, sp, securityViolations);
                    } else if (select.endsWith(".getMethod") || select.endsWith(".getDeclaredMethod") || select.endsWith(".getDeclaredConstructor") || select.endsWith(".invoke")) {
                        reportViolation("NO_DYNAMIC_REFLECTION", "Динамический вызов методов через рефлексию (.invoke/.getMethod) запрещен.", cut, node, sp, securityViolations);
                    }
                    return super.visitMethodInvocation(node, p);
                }

                @Override
                public Void visitNewClass(NewClassTree node, Void p) {
                    String ident = node.getIdentifier().toString();
                    if (ident.equals("Socket") || ident.endsWith(".Socket") || ident.equals("ServerSocket") || ident.endsWith(".ServerSocket") || ident.contains("HttpClient")) {
                        reportViolation("NO_NETWORK_SOCKETS", "Создание сетевых сокетов и HTTP соединений запрещено.", cut, node, sp, securityViolations);
                    } else if (ident.contains("ProcessBuilder")) {
                        reportViolation("NO_PROCESS_EXEC", "Создание ProcessBuilder запрещено.", cut, node, sp, securityViolations);
                    } else if (ident.equals("Thread") || ident.endsWith(".Thread")) {
                        reportViolation("NO_THREAD_BOMB", "Прямое создание неуправляемых системных потоков (new Thread()) запрещено. Используйте пулы потоков ExecutorService.", cut, node, sp, securityViolations);
                    } else if (ident.equals("FileOutputStream") || ident.endsWith(".FileOutputStream")
                        || ident.equals("FileWriter") || ident.endsWith(".FileWriter")
                        || ident.equals("RandomAccessFile") || ident.endsWith(".RandomAccessFile")) {
                        reportViolation("NO_FILESYSTEM_WRITES", "Запись на физический диск запрещена. Используйте in-memory структуры данных.", cut, node, sp, securityViolations);
                    }
                    return super.visitNewClass(node, p);
                }

                @Override
                public Void visitIdentifier(IdentifierTree node, Void p) {
                    String name = node.getName().toString();
                    if ("Unsafe".equals(name) || "MethodHandles".equals(name) || "VarHandle".equals(name)) {
                        reportViolation("NO_UNSAFE_REFLECTION", "Использование низкоуровневых API рефлексии (" + name + ") запрещено.", cut, node, sp, securityViolations);
                    }
                    return super.visitIdentifier(node, p);
                }
            };
            scanner.scan(cut, null);
        }

        return securityViolations;
    }

    private static boolean isExemptUnit(CompilationUnitTree cut, String exemptFileKey) {
        if (cut == null || cut.getSourceFile() == null || exemptFileKey == null) return false;
        if (cut.getSourceFile() instanceof SandboxClassLoader.SourceJavaFileObject src) {
            return exemptFileKey.equals(src.getClassName());
        }
        java.net.URI uri = cut.getSourceFile().toUri();
        if (uri == null) return false;
        String relPath = exemptFileKey.replace('.', '/') + ".java";
        return ("string:///" + relPath).equals(uri.toString()) || ("/" + relPath).equals(uri.getPath());
    }

    private static void reportViolation(
        String rule,
        String msg,
        CompilationUnitTree cut,
        Tree node,
        SourcePositions sp,
        List<String> violations
    ) {
        long line = 1;
        try {
            if (cut != null && cut.getLineMap() != null && sp != null) {
                long pos = sp.getStartPosition(cut, node);
                if (pos >= 0) {
                    line = cut.getLineMap().getLineNumber(pos);
                }
            }
        } catch (Exception ignored) {}
        String json = String.format(
            "{\"lineNumber\":%d,\"errorMessage\":\"[SECURITY_VIOLATION][%s] %s\"}",
            line, rule, SandboxJsonCodec.escapeJson(msg)
        );
        violations.add(json);
    }
}
