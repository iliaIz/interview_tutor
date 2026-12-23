package com.assessment.sandbox;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * Virtual-thread mutation testing orchestrator.
 * Runs baseline pass first, then evaluates each mutant with bounded javac concurrency
 * and explicit isMutationPipeline propagation (zero ThreadLocal).
 * Outcomes are attributed honestly: explicit assertion kills (1.0), crash-only kills (0.5),
 * timeouts/aborts/survivals (0.0); a timeout never becomes a kill.
 */
final class MutationPipelineRunner {

    private MutationPipelineRunner() {}

    private static final Set<String> EXPLICIT_KILL_TYPES = Set.of(
        "AssertionError", "AssertionFailedError", "MultipleFailuresError", "MockitoAssertionError"
    );

    private static final class EvaluatedMutant {
        final int index;
        final CompilerService.MutantSpec spec;
        boolean killed;
        boolean stillborn;
        boolean timedOut;
        boolean aborted;
        String killAttribution;
        double killWeight;
        String killedBy;
        String failureReason;
        String stillbornReason;
        final Set<String> failedTestNames = new LinkedHashSet<>();

        EvaluatedMutant(int index, CompilerService.MutantSpec spec) {
            this.index = index;
            this.spec = spec;
        }
    }

    static String execute(
        Map<String, String> sources,
        List<CompilerService.MutantSpec> mutants,
        String challengeMode
    ) {
        long startTime = System.currentTimeMillis();
        CompilerService.ExecutionResult baseline =
            CompilerService.runCompilationAndTests(sources, true, challengeMode, null);

        // Legacy contract historically treated assumption-aborted tests as baseline failures
        // (before aborted tests got their own status). Keep fail-closed parity; semantic_v2
        // reports this explicitly through the ABORTED_TESTS_PRESENT hard gate.
        boolean legacyAbortedBaseline = !"semantic_v2".equals(challengeMode) && baseline.abortedCount > 0;
        if (!baseline.isCompilable || baseline.failedCount > 0 || legacyAbortedBaseline) {
            String err;
            if (baseline.staticSeamError != null) {
                err = baseline.staticSeamError;
            } else if (!baseline.isCompilable) {
                err = "Compilation error: " + String.join(" | ", baseline.syntaxErrors);
            } else if (legacyAbortedBaseline) {
                err = "Tests aborted on baseline code: " + baseline.testResults.stream()
                    .filter(t -> "ABORTED".equals(t.get("status")))
                    .findFirst().map(Object::toString).orElse("assumption aborted");
            } else {
                err = "Tests failed on baseline code: " + baseline.testResults.stream()
                    .filter(t -> "FAILED".equals(t.get("status")))
                    .findFirst().map(Object::toString).orElse("unknown failure");
            }
            return String.format(Locale.US,
                "{\"isMutationRun\":true,\"baselinePassed\":false,\"error\":\"%s\",\"totalMutants\":%d,"
                    + "\"killedCount\":0,\"survivedCount\":%d,\"stillbornCount\":0,\"explicitKills\":0,"
                    + "\"crashKills\":0,\"timedOutCount\":0,\"abortedCount\":0,\"mutationScore\":0.0,"
                    + "\"baselineExecutedTestCount\":%d,\"baselineSkippedCount\":%d,\"baselineAbortedCount\":%d,"
                    + "\"killMatrix\":{},\"executionTimeMs\":%d,\"mutantResults\":[]}",
                SandboxJsonCodec.escapeJson(err), mutants.size(), mutants.size(),
                baseline.executedTestCount, baseline.skippedCount, baseline.abortedCount,
                (System.currentTimeMillis() - startTime));
        }

        List<EvaluatedMutant> evaluatedList = evaluateAllMutants(sources, mutants, challengeMode);
        evaluatedList.sort(Comparator.comparingInt(a -> a.index));
        return formatResultJson(mutants.size(), evaluatedList, System.currentTimeMillis() - startTime, baseline);
    }

    private static List<EvaluatedMutant> evaluateAllMutants(
        Map<String, String> sources,
        List<CompilerService.MutantSpec> mutants,
        String challengeMode
    ) {
        int parallelism = Math.max(2, Math.min(Runtime.getRuntime().availableProcessors() * 2, 8));
        Semaphore compilerThrottle = new Semaphore(parallelism);
        List<Future<EvaluatedMutant>> futures = new ArrayList<>();
        List<EvaluatedMutant> evaluatedList = new ArrayList<>();

        ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor();
        try {
            for (int i = 0; i < mutants.size(); i++) {
                final int idx = i;
                final CompilerService.MutantSpec m = mutants.get(i);
                futures.add(pool.submit(() -> evaluateSingleMutant(idx, m, sources, challengeMode, compilerThrottle)));
            }

            for (int i = 0; i < futures.size(); i++) {
                Future<EvaluatedMutant> f = futures.get(i);
                try {
                    evaluatedList.add(f.get(4500, TimeUnit.MILLISECONDS));
                } catch (TimeoutException te) {
                    f.cancel(true);
                    EvaluatedMutant em = new EvaluatedMutant(i, mutants.get(i));
                    em.timedOut = true;
                    em.killWeight = 0.0;
                    em.failureReason = "Мутант превысил лимит времени выполнения (timeout)";
                    evaluatedList.add(em);
                } catch (Exception ex) {
                    EvaluatedMutant em = new EvaluatedMutant(i, mutants.get(i));
                    em.stillborn = true;
                    em.stillbornReason = "EVALUATION_ERROR";
                    em.failureReason = "Ошибка оценки мутанта: " + ex.getMessage();
                    evaluatedList.add(em);
                }
            }
        } finally {
            pool.shutdownNow();
        }
        return evaluatedList;
    }

    private static boolean isExplicitAssertionFailure(Object failureType) {
        if (failureType == null) return false;
        String type = String.valueOf(failureType);
        if (EXPLICIT_KILL_TYPES.contains(type)) return true;
        return type.endsWith("AssertionError") || type.endsWith("AssertionFailedError")
            || type.endsWith("MultipleFailuresError") || type.endsWith("MockitoAssertionError");
    }

    private static String extractStillbornReason(String message, String fallback) {
        if (message == null || message.isBlank()) return fallback;
        int colon = message.indexOf(':');
        String head = colon > 0 ? message.substring(0, colon).trim() : message.trim();
        if (head.matches("[A-Z][A-Z_]+")) return head;
        if (message.contains("STATIC_SEAM_UNRESOLVED")) return "STATIC_SEAM_UNRESOLVED";
        if (message.contains("STATIC_SEAM_AMBIGUOUS")) return "STATIC_SEAM_AMBIGUOUS";
        if (message.contains("AMBIGUOUS_TARGET")) return "AMBIGUOUS_TARGET";
        if (message.contains("TARGET_FILE_UNMAPPED")) return "TARGET_FILE_UNMAPPED";
        if (message.contains("LINE_PATCH_OUT_OF_RANGE")) return "LINE_PATCH_OUT_OF_RANGE";
        if (message.contains("PATCH_FORMAT_INVALID")) return "PATCH_FORMAT_INVALID";
        if (message.contains("PATCH_BASE_SHA_MISMATCH")) return "PATCH_BASE_SHA_MISMATCH";
        if (message.contains("PATCH_RANGE_OUT_OF_BOUNDS")) return "PATCH_RANGE_OUT_OF_BOUNDS";
        if (message.contains("PATCH_CONTEXT_MISMATCH")) return "PATCH_CONTEXT_MISMATCH";
        return fallback;
    }

    private static EvaluatedMutant evaluateSingleMutant(
        int idx,
        CompilerService.MutantSpec m,
        Map<String, String> sources,
        String challengeMode,
        Semaphore compilerThrottle
    ) throws InterruptedException {
        compilerThrottle.acquire();
        try {
            EvaluatedMutant em = new EvaluatedMutant(idx, m);
            MutantTargetResolver.AppliedMutant applied = MutantTargetResolver.applyMutant(sources, m);
            if (applied.stillbornError != null) {
                em.stillborn = true;
                em.failureReason = applied.stillbornError;
                em.stillbornReason = extractStillbornReason(applied.stillbornError, "STILLBORN");
                return em;
            }

            CompilerService.ExecutionResult mutantRun = CompilerService.runCompilationAndTests(
                applied.mutatedSources, true, challengeMode, applied.targetKey
            );
            if (!mutantRun.isCompilable) {
                em.stillborn = true;
                if (mutantRun.staticSeamError != null) {
                    em.failureReason = mutantRun.staticSeamError;
                    em.stillbornReason = extractStillbornReason(mutantRun.staticSeamError, "STATIC_SEAM_UNRESOLVED");
                } else {
                    em.failureReason = "Мутация привела к синтаксической ошибке компиляции (Stillborn Mutant)"
                        + (!mutantRun.syntaxErrors.isEmpty() ? ": " + String.join("; ", mutantRun.syntaxErrors) : "");
                    em.stillbornReason = "COMPILATION_ERROR";
                }
                return em;
            }

            List<Map<String, Object>> timeoutFailures = new ArrayList<>();
            List<Map<String, Object>> realFailures = new ArrayList<>();
            List<Map<String, Object>> abortedResults = new ArrayList<>();
            for (Map<String, Object> tr : mutantRun.testResults) {
                Object status = tr.get("status");
                if ("FAILED".equals(status) || "ERROR".equals(status)) {
                    if ("TIMEOUT".equals(tr.get("failureType"))) {
                        timeoutFailures.add(tr);
                    } else {
                        realFailures.add(tr);
                    }
                } else if ("ABORTED".equals(status)) {
                    abortedResults.add(tr);
                }
            }

            if (!realFailures.isEmpty()) {
                boolean explicit = false;
                for (Map<String, Object> tr : realFailures) {
                    if (isExplicitAssertionFailure(tr.get("failureType"))) {
                        explicit = true;
                        break;
                    }
                }
                Map<String, Object> primary = realFailures.get(0);
                em.killed = true;
                em.killAttribution = explicit ? "EXPLICIT" : "CRASH";
                em.killWeight = explicit ? 1.0 : 0.5;
                em.killedBy = String.valueOf(primary.get("testName"));
                em.failureReason = String.valueOf(primary.get("failureReason"));
                for (Map<String, Object> tr : realFailures) {
                    em.failedTestNames.add(String.valueOf(tr.get("testName")));
                }
            } else if (!timeoutFailures.isEmpty()) {
                em.timedOut = true;
                em.killWeight = 0.0;
                em.failureReason = String.valueOf(timeoutFailures.get(0).get("failureReason"));
            } else if (!abortedResults.isEmpty()) {
                em.aborted = true;
                em.killWeight = 0.0;
                em.failureReason = String.valueOf(abortedResults.get(0).get("failureReason"));
            }
            return em;
        } finally {
            compilerThrottle.release();
        }
    }

    private static String mutantIdOf(EvaluatedMutant em, int position) {
        return em.spec.id != null ? em.spec.id : ("m" + (position + 1));
    }

    private static String formatResultJson(
        int totalMutants,
        List<EvaluatedMutant> evaluatedList,
        long totalTimeMs,
        CompilerService.ExecutionResult baseline
    ) {
        int killedCount = 0;
        int stillbornCount = 0;
        int explicitKills = 0;
        int crashKills = 0;
        int timedOutCount = 0;
        int abortedCount = 0;
        Map<String, List<String>> killMatrix = new TreeMap<>();
        StringBuilder mutantResultsJson = new StringBuilder();

        for (int i = 0; i < evaluatedList.size(); i++) {
            EvaluatedMutant em = evaluatedList.get(i);
            String mutantId = mutantIdOf(em, i);
            String mutantIdEscaped = SandboxJsonCodec.escapeJson(mutantId);
            if (em.stillborn) {
                stillbornCount++;
            } else if (em.killed) {
                killedCount++;
                if ("EXPLICIT".equals(em.killAttribution)) explicitKills++;
                else crashKills++;
                for (String testName : em.failedTestNames) {
                    killMatrix.computeIfAbsent(testName, k -> new ArrayList<>()).add(mutantId);
                }
            }
            if (em.timedOut) timedOutCount++;
            if (em.aborted) abortedCount++;

            String status = em.stillborn ? "STILLBORN" : (em.killed ? "KILLED" : "SURVIVED");
            if (i > 0) mutantResultsJson.append(",");
            mutantResultsJson.append("{\"id\":\"").append(mutantIdEscaped).append("\",")
                .append("\"mutantId\":\"").append(mutantIdEscaped).append("\",")
                .append("\"name\":\"").append(SandboxJsonCodec.escapeJson(em.spec.name != null ? em.spec.name : "Mutator")).append("\",")
                .append("\"file\":\"").append(SandboxJsonCodec.escapeJson(em.spec.file != null ? em.spec.file.replace('\\', '/') : "")).append("\",")
                .append("\"line\":").append(em.spec.line).append(",")
                .append("\"status\":\"").append(status).append("\",")
                .append("\"killWeight\":").append(String.format(Locale.US, "%.1f", em.killWeight));
            if (em.killAttribution != null) {
                mutantResultsJson.append(",\"killAttribution\":\"").append(em.killAttribution).append("\"");
            }
            if (em.killedBy != null) {
                mutantResultsJson.append(",\"killedBy\":\"").append(SandboxJsonCodec.escapeJson(em.killedBy)).append("\"");
            }
            if (em.failureReason != null) {
                mutantResultsJson.append(",\"failureReason\":\"").append(SandboxJsonCodec.escapeJson(em.failureReason)).append("\"");
            }
            if (em.stillbornReason != null) {
                mutantResultsJson.append(",\"stillbornReason\":\"").append(SandboxJsonCodec.escapeJson(em.stillbornReason)).append("\"");
            }
            if (em.timedOut) mutantResultsJson.append(",\"timedOut\":true");
            if (em.aborted) mutantResultsJson.append(",\"aborted\":true");
            mutantResultsJson.append("}");
        }

        StringBuilder killMatrixJson = new StringBuilder("{");
        boolean firstEntry = true;
        for (Map.Entry<String, List<String>> entry : killMatrix.entrySet()) {
            if (!firstEntry) killMatrixJson.append(",");
            firstEntry = false;
            killMatrixJson.append("\"").append(SandboxJsonCodec.escapeJson(entry.getKey())).append("\":[");
            List<String> ids = entry.getValue();
            for (int j = 0; j < ids.size(); j++) {
                if (j > 0) killMatrixJson.append(",");
                killMatrixJson.append("\"").append(SandboxJsonCodec.escapeJson(ids.get(j))).append("\"");
            }
            killMatrixJson.append("]");
        }
        killMatrixJson.append("}");

        int validMutants = totalMutants - stillbornCount;
        int survivedCount = Math.max(0, validMutants - killedCount);
        double score = validMutants > 0 ? ((double) killedCount / validMutants) * 100.0 : 0.0;

        return String.format(Locale.US,
            "{\"isMutationRun\":true,\"baselinePassed\":true,\"totalMutants\":%d,\"validMutants\":%d,"
                + "\"killedCount\":%d,\"survivedCount\":%d,\"stillbornCount\":%d,"
                + "\"explicitKills\":%d,\"crashKills\":%d,\"timedOutCount\":%d,\"abortedCount\":%d,"
                + "\"mutationScore\":%.1f,"
                + "\"baselineExecutedTestCount\":%d,\"baselineSkippedCount\":%d,\"baselineAbortedCount\":%d,"
                + "\"killMatrix\":%s,\"executionTimeMs\":%d,\"mutantResults\":[%s]}",
            totalMutants, validMutants, killedCount, survivedCount, stillbornCount,
            explicitKills, crashKills, timedOutCount, abortedCount,
            score,
            baseline.executedTestCount, baseline.skippedCount, baseline.abortedCount,
            killMatrixJson, totalTimeMs, mutantResultsJson);
    }
}
