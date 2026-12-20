package com.assessment.sandbox;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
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
 */
final class MutationPipelineRunner {

    private MutationPipelineRunner() {}

    private static final class EvaluatedMutant {
        final int index;
        final CompilerService.MutantSpec spec;
        boolean killed;
        boolean stillborn;
        String killedBy;
        String failureReason;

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

        if (!baseline.isCompilable || baseline.failedCount > 0) {
            String err;
            if (baseline.staticSeamError != null) {
                err = baseline.staticSeamError;
            } else if (!baseline.isCompilable) {
                err = "Compilation error: " + String.join(" | ", baseline.syntaxErrors);
            } else {
                err = "Tests failed on baseline code: " + baseline.testResults.stream()
                    .filter(t -> "FAILED".equals(t.get("status")))
                    .findFirst().map(Object::toString).orElse("unknown failure");
            }
            return String.format(Locale.US,
                "{\"isMutationRun\":true,\"baselinePassed\":false,\"error\":\"%s\",\"totalMutants\":%d,\"killedCount\":0,\"survivedCount\":%d,\"mutationScore\":0.0,\"executionTimeMs\":%d,\"mutantResults\":[]}",
                SandboxJsonCodec.escapeJson(err), mutants.size(), mutants.size(), (System.currentTimeMillis() - startTime));
        }

        List<EvaluatedMutant> evaluatedList = evaluateAllMutants(sources, mutants, challengeMode);
        evaluatedList.sort(Comparator.comparingInt(a -> a.index));
        return formatResultJson(mutants.size(), evaluatedList, System.currentTimeMillis() - startTime);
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
                    em.killed = true;
                    em.killedBy = "ExecutionTimeout";
                    em.failureReason = "Мутант превысил лимит времени выполнения (timeout)";
                    evaluatedList.add(em);
                } catch (Exception ex) {
                    EvaluatedMutant em = new EvaluatedMutant(i, mutants.get(i));
                    em.stillborn = true;
                    em.failureReason = "Ошибка оценки мутанта: " + ex.getMessage();
                    evaluatedList.add(em);
                }
            }
        } finally {
            pool.shutdownNow();
        }
        return evaluatedList;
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
                return em;
            }

            CompilerService.ExecutionResult mutantRun = CompilerService.runCompilationAndTests(
                applied.mutatedSources, true, challengeMode, applied.targetKey
            );
            if (!mutantRun.isCompilable) {
                em.stillborn = true;
                if (mutantRun.staticSeamError != null) {
                    em.failureReason = mutantRun.staticSeamError;
                } else {
                    em.failureReason = "Мутация привела к синтаксической ошибке компиляции (Stillborn Mutant)"
                        + (!mutantRun.syntaxErrors.isEmpty() ? ": " + String.join("; ", mutantRun.syntaxErrors) : "");
                }
            } else if (mutantRun.failedCount > 0) {
                em.killed = true;
                for (Map<String, Object> tr : mutantRun.testResults) {
                    if ("FAILED".equals(tr.get("status"))) {
                        em.killedBy = String.valueOf(tr.get("testName"));
                        em.failureReason = String.valueOf(tr.get("failureReason"));
                        break;
                    }
                }
            }
            return em;
        } finally {
            compilerThrottle.release();
        }
    }

    private static String formatResultJson(
        int totalMutants,
        List<EvaluatedMutant> evaluatedList,
        long totalTimeMs
    ) {
        int killedCount = 0;
        int stillbornCount = 0;
        StringBuilder mutantResultsJson = new StringBuilder();

        for (int i = 0; i < evaluatedList.size(); i++) {
            EvaluatedMutant em = evaluatedList.get(i);
            if (em.killed) killedCount++;
            else if (em.stillborn) stillbornCount++;

            String status = em.stillborn ? "STILLBORN" : (em.killed ? "KILLED" : "SURVIVED");
            String mutantId = SandboxJsonCodec.escapeJson(em.spec.id != null ? em.spec.id : ("m" + (i + 1)));
            if (i > 0) mutantResultsJson.append(",");
            mutantResultsJson.append("{\"id\":\"").append(mutantId).append("\",")
                .append("\"mutantId\":\"").append(mutantId).append("\",")
                .append("\"name\":\"").append(SandboxJsonCodec.escapeJson(em.spec.name != null ? em.spec.name : "Mutator")).append("\",")
                .append("\"file\":\"").append(SandboxJsonCodec.escapeJson(em.spec.file != null ? em.spec.file.replace('\\', '/') : "")).append("\",")
                .append("\"line\":").append(em.spec.line).append(",")
                .append("\"status\":\"").append(status).append("\"");
            if (em.killedBy != null) {
                mutantResultsJson.append(",\"killedBy\":\"").append(SandboxJsonCodec.escapeJson(em.killedBy)).append("\"");
            }
            if (em.failureReason != null) {
                mutantResultsJson.append(",\"failureReason\":\"").append(SandboxJsonCodec.escapeJson(em.failureReason)).append("\"");
            }
            mutantResultsJson.append("}");
        }

        int validMutants = totalMutants - stillbornCount;
        int survivedCount = Math.max(0, validMutants - killedCount);
        double score = validMutants > 0 ? ((double) killedCount / validMutants) * 100.0 : 0.0;

        return String.format(Locale.US,
            "{\"isMutationRun\":true,\"baselinePassed\":true,\"totalMutants\":%d,\"validMutants\":%d,\"killedCount\":%d,\"survivedCount\":%d,\"stillbornCount\":%d,\"mutationScore\":%.1f,\"executionTimeMs\":%d,\"mutantResults\":[%s]}",
            totalMutants, validMutants, killedCount, survivedCount, stillbornCount, score, totalTimeMs, mutantResultsJson);
    }
}
