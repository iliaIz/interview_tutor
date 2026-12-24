package com.assessment.sandbox;

import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.util.JavacTask;
import javax.tools.Diagnostic;
import javax.tools.DiagnosticCollector;
import javax.tools.JavaCompiler;
import javax.tools.JavaFileObject;
import javax.tools.StandardJavaFileManager;
import javax.tools.ToolProvider;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * In-Memory Java 21 Sandbox Runner Facade.
 * Coordinates compilation, scoped AST validation, JFR pinning tracking,
 * @Nested test execution, and virtual-thread mutation evaluation.
 */
public class CompilerService {

    public static void main(String[] args) {
        if (args.length == 0) {
            System.out.println("{\"error\":\"No input payload provided\"}");
            return;
        }
        try {
            File f = new File(args[0]);
            String json = (f.exists() && f.isFile())
                ? Files.readString(f.toPath(), StandardCharsets.UTF_8)
                : args[0];
            System.out.println(execute(json));
            System.exit(0);
        } catch (Exception e) {
            String msg = SandboxJsonCodec.escapeJson(e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
            System.out.println("{\"isCompilable\":false,\"error\":\"" + msg + "\"}");
            System.exit(1);
        }
    }

    public static class MutantSpec {
        public String id;
        public String name;
        public String file;
        public int line;
        public String mutatedContent;
        public Integer formatVersion;
        public MutantPatchDecoder.Patch patch;
        public String formatError;
    }

    public static class ExecutionResult {
        public boolean isCompilable;
        public long compilationTimeMs;
        public long executionTimeMs;
        public int passedCount;
        public int failedCount;
        public int executedTestCount;
        public int skippedCount;
        public int abortedCount;
        public List<String> syntaxErrors = new ArrayList<>();
        public List<Map<String, Object>> testResults = new ArrayList<>();
        public boolean deadlockDetected;
        public boolean raceConditionDetected;
        public int concurrentThreadsRan;
        public String staticSeamError;
        public String assertionProbeJson;

        public String toJson() {
            StringBuilder json = new StringBuilder();
            json.append("{\"isCompilable\":").append(isCompilable)
                .append(",\"compilationTimeMs\":").append(compilationTimeMs).append(",");

            if (!isCompilable) {
                json.append("\"syntaxErrors\":[");
                for (int i = 0; i < syntaxErrors.size(); i++) {
                    if (i > 0) json.append(",");
                    json.append(syntaxErrors.get(i));
                }
                json.append("]}");
                return json.toString();
            }

            json.append("\"executionTimeMs\":").append(executionTimeMs)
                .append(",\"totalTests\":").append(passedCount + failedCount)
                .append(",\"passedCount\":").append(passedCount)
                .append(",\"failedCount\":").append(failedCount)
                .append(",\"executedTestCount\":").append(executedTestCount)
                .append(",\"skippedCount\":").append(skippedCount)
                .append(",\"abortedCount\":").append(abortedCount)
                .append(",\"testResults\":[");

            for (int i = 0; i < testResults.size(); i++) {
                if (i > 0) json.append(",");
                Map<String, Object> tr = testResults.get(i);
                json.append("{\"testName\":\"").append(SandboxJsonCodec.escapeJson(String.valueOf(tr.get("testName")))).append("\",")
                    .append("\"status\":\"").append(SandboxJsonCodec.escapeJson(String.valueOf(tr.get("status")))).append("\",")
                    .append("\"durationMs\":").append(tr.get("durationMs"));
                if (tr.containsKey("failureReason")) {
                    json.append(",\"failureReason\":\"")
                        .append(SandboxJsonCodec.escapeJson(String.valueOf(tr.get("failureReason"))))
                        .append("\"");
                }
                if (tr.containsKey("failureType")) {
                    json.append(",\"failureType\":\"")
                        .append(SandboxJsonCodec.escapeJson(String.valueOf(tr.get("failureType"))))
                        .append("\"");
                }
                if (tr.containsKey("tags")) {
                    json.append(",\"tags\":");
                    appendStringList(json, tr.get("tags"));
                }
                if (tr.containsKey("tempDirAudit")) {
                    json.append(",\"tempDirAudit\":");
                    appendAudit(json, tr.get("tempDirAudit"));
                }
                json.append("}");
            }

            json.append("],\"concurrencyDiagnostics\":{\"concurrentThreadsRan\":").append(concurrentThreadsRan)
                .append(",\"deadlockDetected\":").append(deadlockDetected)
                .append(",\"raceConditionDetected\":").append(raceConditionDetected).append("}");
            if (assertionProbeJson != null) {
                json.append(",\"assertionProbe\":").append(assertionProbeJson);
            }
            json.append("}");
            return json.toString();
        }

        private static void appendStringList(StringBuilder json, Object value) {
            json.append("[");
            if (value instanceof List<?> list) {
                boolean first = true;
                for (Object item : list) {
                    if (item == null) continue;
                    if (!first) json.append(",");
                    first = false;
                    json.append("\"").append(SandboxJsonCodec.escapeJson(String.valueOf(item))).append("\"");
                }
            }
            json.append("]");
        }

        private static void appendAudit(StringBuilder json, Object raw) {
            if (!(raw instanceof Map<?, ?> map)) {
                json.append("null");
                return;
            }
            json.append("{\"createdCount\":").append(map.get("createdCount") != null ? map.get("createdCount") : 0)
                .append(",\"cleanedCount\":").append(map.get("cleanedCount") != null ? map.get("cleanedCount") : 0)
                .append(",\"cleanupSucceeded\":").append(Boolean.TRUE.equals(map.get("cleanupSucceeded")))
                .append(",\"cleanupErrors\":");
            appendStringList(json, map.get("cleanupErrors"));
            json.append(",\"openDescriptorCount\":")
                .append(map.get("openDescriptorCount") != null ? map.get("openDescriptorCount") : 0)
                .append(",\"openDescriptors\":");
            appendStringList(json, map.get("openDescriptors"));
            json.append("}");
        }
    }

    public static String execute(String inputJson) {
        String operation = SandboxJsonCodec.extractTopLevelString(inputJson, "operation");
        if ("analyzeTestQuality".equals(operation)) {
            return TestQualityAnalyzer.analyze(inputJson);
        }
        if ("analyzeOracles".equals(operation)) {
            return OracleDiversityAnalyzer.analyze(inputJson);
        }
        if ("applyMutantPatch".equals(operation)) {
            return MutantPatchDecoder.executeDecodeOperation(inputJson);
        }
        String realClasspathResponse = RealClasspathRuntime.handleIfRealClasspath(inputJson);
        if (realClasspathResponse != null) {
            return realClasspathResponse;
        }
        Map<String, String> sources = SandboxJsonCodec.parseSourcesFromJson(inputJson);
        if (sources.isEmpty()) {
            return "{\"isCompilable\":false,\"error\":\"No source files found in payload\"}";
        }

        String challengeMode = SandboxJsonCodec.extractTopLevelString(inputJson, "challengeMode");
        List<MutantSpec> mutants = MutantJsonParser.parseMutantsFromJson(inputJson);
        for (MutantSpec mutant : mutants) {
            if (mutant.formatError != null) {
                return buildPatchFormatErrorJson(mutant.formatError, mutants.size());
            }
        }
        if (!mutants.isEmpty()) {
            return executeMutationPipeline(sources, mutants, challengeMode);
        }
        return runCompilationAndTests(sources, false, challengeMode, null).toJson();
    }

    public static ExecutionResult runCompilationAndTests(Map<String, String> sources) {
        return runCompilationAndTests(sources, false, null, null);
    }

    public static ExecutionResult runCompilationAndTests(
        Map<String, String> sources,
        boolean isMutationPipeline,
        String challengeMode,
        String exemptFileKey
    ) {
        if (isMutationPipeline || exemptFileKey != null) {
            return runCompilationAndTestsInternal(sources, isMutationPipeline, challengeMode, exemptFileKey, null);
        }
        AssertionProbeInstrumenter.Result probe = AssertionProbeInstrumenter.instrument(sources);
        if (!probe.ok) {
            ExecutionResult original = runCompilationAndTestsInternal(sources, false, challengeMode, null, null);
            if (original.isCompilable) {
                original.assertionProbeJson = AssertionProbeInstrumenter.unavailableJson(probe.error);
            }
            return original;
        }
        ExecutionResult instrumented = runCompilationAndTestsInternal(
            probe.sources, false, challengeMode, null, probe.sites
        );
        if (instrumented.isCompilable) return instrumented;
        ExecutionResult original = runCompilationAndTestsInternal(sources, false, challengeMode, null, null);
        if (original.isCompilable) {
            original.assertionProbeJson = AssertionProbeInstrumenter.unavailableJson("ASSERTION_PROBE_COMPILE_FAILED");
        }
        return original;
    }

    private static ExecutionResult runCompilationAndTestsInternal(
        Map<String, String> sources,
        boolean isMutationPipeline,
        String challengeMode,
        String exemptFileKey,
        List<AssertionProbeInstrumenter.Site> probeSites
    ) {
        ExecutionResult res = new ExecutionResult();
        JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
        if (compiler == null) {
            res.isCompilable = false;
            res.syntaxErrors.add("{\"lineNumber\":1,\"errorMessage\":\"JDK compiler not found. Ensure running on a JDK, not JRE.\"}");
            return res;
        }

        StaticSeamTransform.Result seamResult = StaticSeamTransform.apply(sources);
        if (seamResult.hasError()) {
            res.isCompilable = false;
            res.staticSeamError = seamResult.error;
            res.syntaxErrors.add("{\"lineNumber\":1,\"errorMessage\":\""
                + SandboxJsonCodec.escapeJson(seamResult.error) + "\"}");
            return res;
        }
        Map<String, String> effectiveSources = seamResult.sources;

        DiagnosticCollector<JavaFileObject> diagnostics = new DiagnosticCollector<>();
        StandardJavaFileManager stdFileManager = compiler.getStandardFileManager(diagnostics, null, StandardCharsets.UTF_8);
        Map<String, byte[]> byteCodes = null;
        long compileStart = System.currentTimeMillis();

        try (SandboxClassLoader.MemoryFileManager memoryFileManager = new SandboxClassLoader.MemoryFileManager(stdFileManager)) {
            List<JavaFileObject> compilationUnits = new ArrayList<>();
            for (Map.Entry<String, String> entry : effectiveSources.entrySet()) {
                compilationUnits.add(new SandboxClassLoader.SourceJavaFileObject(entry.getKey(), entry.getValue()));
            }

            List<String> options = Arrays.asList("-parameters", "-Xlint:none", "--release", "21");
            JavaCompiler.CompilationTask task = compiler.getTask(
                null, memoryFileManager, diagnostics, options, null, compilationUnits
            );

            boolean javacFailed = false;
            if (task instanceof JavacTask javacTask) {
                try {
                    Iterable<? extends CompilationUnitTree> asts = javacTask.parse();
                    List<String> securityViolations = SandboxAstValidator.scanSecurityViolations(
                        javacTask, asts, isMutationPipeline, challengeMode, exemptFileKey
                    );
                    if (!securityViolations.isEmpty()) {
                        res.isCompilable = false;
                        res.compilationTimeMs = System.currentTimeMillis() - compileStart;
                        res.syntaxErrors.addAll(securityViolations);
                        return res;
                    }
                    javacTask.analyze();
                    javacTask.generate();
                } catch (Exception e) {
                    javacFailed = true;
                }
            } else {
                task.call();
            }

            boolean success = !javacFailed;
            for (Diagnostic<? extends JavaFileObject> diag : diagnostics.getDiagnostics()) {
                if (diag.getKind() == Diagnostic.Kind.ERROR) {
                    success = false;
                    break;
                }
            }
            res.compilationTimeMs = System.currentTimeMillis() - compileStart;
            res.isCompilable = success;

            if (!success) {
                for (Diagnostic<? extends JavaFileObject> diag : diagnostics.getDiagnostics()) {
                    if (diag.getKind() == Diagnostic.Kind.ERROR) {
                        String msg = SandboxJsonCodec.escapeJson(diag.getMessage(null));
                        res.syntaxErrors.add(String.format("{\"lineNumber\":%d,\"errorMessage\":\"%s\"}",
                            diag.getLineNumber(), msg));
                    }
                }
                if (res.syntaxErrors.isEmpty()) {
                    res.syntaxErrors.add("{\"lineNumber\":1,\"errorMessage\":\"Compilation aborted due to syntax error\"}");
                }
                return res;
            }
            byteCodes = memoryFileManager.getAllByteCodes();
        } catch (Exception ignored) {
            if (byteCodes == null) {
                res.isCompilable = false;
                return res;
            }
        }

        SandboxClassLoader.MemoryClassLoader classLoader = new SandboxClassLoader.MemoryClassLoader(byteCodes);
        com.tngtech.archunit.core.importer.ClassFileImporter.clear();
        for (Map.Entry<String, byte[]> byteCodeEntry : byteCodes.entrySet()) {
            com.tngtech.archunit.core.importer.ClassFileImporter.registerClassBytes(
                byteCodeEntry.getKey(), byteCodeEntry.getValue(), classLoader);
        }

        long testStart = System.currentTimeMillis();
        AtomicBoolean deadlockDetected = new AtomicBoolean(false);
        AtomicBoolean raceConditionDetected = new AtomicBoolean(false);
        AtomicInteger concurrentThreadsRan = new AtomicInteger(0);

        TestMethodSupport.RunContext ctx = new TestMethodSupport.RunContext(
            effectiveSources, classLoader, isMutationPipeline, res,
            deadlockDetected, raceConditionDetected, concurrentThreadsRan
        );
        try (VirtualThreadPinningMonitor.Session ignored =
                 VirtualThreadPinningMonitor.startSession(classLoader.getName())) {
            NestedTestExecutor.executeAllTestClasses(byteCodes, ctx);
        }

        res.executionTimeMs = System.currentTimeMillis() - testStart;
        res.deadlockDetected = deadlockDetected.get();
        res.raceConditionDetected = raceConditionDetected.get();
        res.concurrentThreadsRan = concurrentThreadsRan.get();
        if (probeSites != null) {
            res.assertionProbeJson = AssertionProbeInstrumenter.collectProbeJson(classLoader, probeSites);
        }
        return res;
    }

    private static String buildPatchFormatErrorJson(String formatError, int totalMutants) {
        return "{\"isMutationRun\":true,\"baselinePassed\":false,\"error\":\""
            + SandboxJsonCodec.escapeJson(formatError)
            + "\",\"errorCode\":\"PATCH_FORMAT_INVALID\",\"totalMutants\":" + totalMutants
            + ",\"validMutants\":0,\"killedCount\":0,\"survivedCount\":" + totalMutants
            + ",\"stillbornCount\":0,\"explicitKills\":0,\"crashKills\":0,"
            + "\"timedOutCount\":0,\"abortedCount\":0,\"mutationScore\":0.0,"
            + "\"killMatrix\":{},\"executionTimeMs\":0,\"mutantResults\":[]}";
    }

    public static String executeMutationPipeline(Map<String, String> sources, List<MutantSpec> mutants) {
        return MutationPipelineRunner.execute(sources, mutants, null);
    }

    public static String executeMutationPipeline(
        Map<String, String> sources,
        List<MutantSpec> mutants,
        String challengeMode
    ) {
        return MutationPipelineRunner.execute(sources, mutants, challengeMode);
    }
}
