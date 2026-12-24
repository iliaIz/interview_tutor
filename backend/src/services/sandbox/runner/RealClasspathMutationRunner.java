package com.assessment.sandbox;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Profile-aware real-classpath mutation pipeline (Spec 79 T52):
 * baseline + every mutant run sequentially in fresh disposable child loaders through the
 * selected profile bridge (s1/s3). Attribution and JSON contracts mirror MutationPipelineRunner.
 */
final class RealClasspathMutationRunner {
    private static final String S1_CLEAN_AUDIT =
        "{\"classloaderReleased\":true,\"tcclRestored\":true,\"leakedThreads\":[],\"cleanupFailures\":[],\"assertjCleaned\":true}";
    private static final String S3_CLEAN_AUDIT =
        "{\"classloaderReleased\":true,\"tcclRestored\":true,\"leakedThreads\":[],\"cleanupFailures\":[],\"cachesCleared\":true}";
    private static final String PATCH_FORMAT_INVALID = "PATCH_FORMAT_INVALID";

    private RealClasspathMutationRunner() {}

    private static String cleanAudit(String profileId) {
        return "s3".equals(profileId) ? S3_CLEAN_AUDIT : S1_CLEAN_AUDIT;
    }

    private static String cleanupCode(String profileId) {
        return "s3".equals(profileId) ? "S3_CLEANUP_FAILED" : "S1_CLEANUP_FAILED";
    }

    static String execute(String profileId, String inputJson, List<CompilerService.MutantSpec> mutants) {
        long startTime = System.currentTimeMillis();
        String cleanAudit = cleanAudit(profileId);
        String cleanupCode = cleanupCode(profileId);
        for (CompilerService.MutantSpec mutant : mutants) {
            if (mutant.formatError != null) {
                return patchFormatErrorJson(profileId, cleanAudit, mutant.formatError, mutants.size());
            }
        }
        Map<String, String> sources = SandboxJsonCodec.parseSourcesFromJson(inputJson);
        Map<String, String> resources = SandboxJsonCodec.parseResourcesFromJson(inputJson);
        String challengeMode = SandboxJsonCodec.extractTopLevelString(inputJson, "challengeMode");
        String baselineRequest = buildVariantRequest(profileId, sources, resources);

        RealClasspathRuntime.VariantCallResult baselineCall =
            RealClasspathRuntime.callBridge(profileId, baselineRequest);
        if (baselineCall.errorCode != null) {
            return RealClasspathRuntime.profileErrorJson(
                profileId, inputJson, baselineCall.errorCode, baselineCall.errorMessage);
        }
        String baselineResponse = baselineCall.responseJson;
        String baselineAudit = RealClasspathRuntime.extractAuditJson(baselineResponse);
        List<String> baselineCleanup = RealClasspathRuntime.extractCleanupFailures(baselineResponse);
        if (!baselineCleanup.isEmpty()) {
            return RealClasspathRuntime.cleanupFailedMutationJson(
                profileId, mutants.size(), cleanupCode + ": " + String.join("; ", baselineCleanup),
                baselineAudit, null, System.currentTimeMillis() - startTime);
        }

        ParsedVariant baseline = ParsedVariant.parse(baselineResponse);
        boolean legacyAbortedBaseline = !"semantic_v2".equals(challengeMode) && baseline.abortedCount > 0;
        if (!baseline.compilable || baseline.failedCount > 0 || legacyAbortedBaseline) {
            String err;
            if (!baseline.compilable) {
                err = "Compilation error: " + String.join(" | ", baseline.syntaxErrors);
            } else if (legacyAbortedBaseline) {
                err = "Tests aborted on baseline code: " + baseline.firstSummary("ABORTED");
            } else {
                err = "Tests failed on baseline code: " + baseline.firstSummary("FAILED");
            }
            return String.format(Locale.US,
                "{\"isMutationRun\":true,\"baselinePassed\":false,\"error\":\"%s\",\"totalMutants\":%d,"
                    + "\"killedCount\":0,\"survivedCount\":%d,\"stillbornCount\":0,\"explicitKills\":0,"
                    + "\"crashKills\":0,\"timedOutCount\":0,\"abortedCount\":0,\"mutationScore\":0.0,"
                    + "\"baselineExecutedTestCount\":%d,\"baselineSkippedCount\":%d,\"baselineAbortedCount\":%d,"
                    + "\"killMatrix\":{},\"executionTimeMs\":%d,\"mutantResults\":[],"
                    + "\"runtimeProfile\":\"%s\",\"cleanupAudit\":%s}",
                SandboxJsonCodec.escapeJson(err), mutants.size(), mutants.size(),
                baseline.executedTestCount, baseline.skippedCount, baseline.abortedCount,
                System.currentTimeMillis() - startTime, profileId,
                baselineAudit != null ? baselineAudit : cleanAudit);
        }

        List<MutationPipelineRunner.EvaluatedMutant> evaluated = new ArrayList<>();
        for (int i = 0; i < mutants.size(); i++) {
            CompilerService.MutantSpec spec = mutants.get(i);
            MutationPipelineRunner.EvaluatedMutant em = new MutationPipelineRunner.EvaluatedMutant(i, spec);
            MutantTargetResolver.AppliedMutant applied = MutantTargetResolver.applyMutant(sources, spec);
            if (applied.stillbornError != null) {
                em.stillborn = true;
                em.failureReason = applied.stillbornError;
                em.stillbornReason = MutationPipelineRunner.extractStillbornReason(applied.stillbornError, "STILLBORN");
                evaluated.add(em);
                continue;
            }
            String mutantRequest = buildVariantRequest(profileId, applied.mutatedSources, resources);
            RealClasspathRuntime.VariantCallResult call =
                RealClasspathRuntime.callBridge(profileId, mutantRequest);
            if (call.errorCode != null) {
                return RealClasspathRuntime.profileErrorJson(
                    profileId, inputJson, call.errorCode, call.errorMessage);
            }
            String mutantAudit = RealClasspathRuntime.extractAuditJson(call.responseJson);
            List<String> cleanup = RealClasspathRuntime.extractCleanupFailures(call.responseJson);
            if (!cleanup.isEmpty()) {
                return RealClasspathRuntime.cleanupFailedMutationJson(
                    profileId, mutants.size(), cleanupCode + ": " + String.join("; ", cleanup),
                    mutantAudit, null, System.currentTimeMillis() - startTime);
            }
            ParsedVariant mutantRun = ParsedVariant.parse(call.responseJson);
            if (!mutantRun.compilable) {
                em.stillborn = true;
                em.failureReason = "Мутация привела к синтаксической ошибке компиляции (Stillborn Mutant)"
                    + (!mutantRun.syntaxErrors.isEmpty() ? ": " + String.join("; ", mutantRun.syntaxErrors) : "");
                em.stillbornReason = "COMPILATION_ERROR";
                evaluated.add(em);
                continue;
            }
            List<ParsedTest> timeoutFailures = new ArrayList<>();
            List<ParsedTest> realFailures = new ArrayList<>();
            List<ParsedTest> abortedResults = new ArrayList<>();
            for (ParsedTest tr : mutantRun.testResults) {
                if ("FAILED".equals(tr.status) || "ERROR".equals(tr.status)) {
                    if ("TIMEOUT".equals(tr.failureType)) timeoutFailures.add(tr);
                    else realFailures.add(tr);
                } else if ("ABORTED".equals(tr.status)) {
                    abortedResults.add(tr);
                }
            }
            if (!realFailures.isEmpty()) {
                boolean explicit = false;
                for (ParsedTest tr : realFailures) {
                    if (MutationPipelineRunner.isExplicitAssertionFailure(tr.failureType)) {
                        explicit = true;
                        break;
                    }
                }
                ParsedTest primary = realFailures.get(0);
                em.killed = true;
                em.killAttribution = explicit ? "EXPLICIT" : "CRASH";
                em.killWeight = explicit ? 1.0 : 0.5;
                em.killedBy = primary.testName;
                em.failureReason = primary.failureReason;
                for (ParsedTest tr : realFailures) em.failedTestNames.add(tr.testName);
            } else if (!timeoutFailures.isEmpty()) {
                em.timedOut = true;
                em.killWeight = 0.0;
                em.failureReason = timeoutFailures.get(0).failureReason;
            } else if (!abortedResults.isEmpty()) {
                em.aborted = true;
                em.killWeight = 0.0;
                em.failureReason = abortedResults.get(0).failureReason;
            }
            evaluated.add(em);
        }

        CompilerService.ExecutionResult baselineForFormat = new CompilerService.ExecutionResult();
        baselineForFormat.executedTestCount = baseline.executedTestCount;
        baselineForFormat.skippedCount = baseline.skippedCount;
        baselineForFormat.abortedCount = baseline.abortedCount;
        String resultJson = MutationPipelineRunner.formatResultJson(
            mutants.size(), evaluated, System.currentTimeMillis() - startTime, baselineForFormat);
        return resultJson.substring(0, resultJson.length() - 1)
            + ",\"runtimeProfile\":\"" + profileId + "\",\"cleanupAudit\":"
            + (baselineAudit != null ? baselineAudit : cleanAudit) + "}";
    }

    private static String patchFormatErrorJson(
        String profileId, String cleanAudit, String formatError, int totalMutants
    ) {
        return "{\"isMutationRun\":true,\"baselinePassed\":false,\"error\":\""
            + SandboxJsonCodec.escapeJson(formatError)
            + "\",\"errorCode\":\"" + PATCH_FORMAT_INVALID + "\",\"totalMutants\":" + totalMutants
            + ",\"validMutants\":0,\"killedCount\":0,\"survivedCount\":" + totalMutants
            + ",\"stillbornCount\":0,\"explicitKills\":0,\"crashKills\":0,"
            + "\"timedOutCount\":0,\"abortedCount\":0,\"mutationScore\":0.0,"
            + "\"killMatrix\":{},\"executionTimeMs\":0,\"mutantResults\":[],"
            + "\"runtimeProfile\":\"" + profileId + "\",\"cleanupAudit\":" + cleanAudit + "}";
    }

    private static String buildVariantRequest(
        String profileId, Map<String, String> sources, Map<String, String> resources
    ) {
        StringBuilder sb = new StringBuilder("{\"files\":[");
        boolean first = true;
        for (Map.Entry<String, String> entry : sources.entrySet()) {
            if (!first) sb.append(',');
            first = false;
            String path = "src/main/java/" + entry.getKey().replace('.', '/') + ".java";
            sb.append("{\"path\":\"").append(SandboxJsonCodec.escapeJson(path))
                .append("\",\"content\":\"").append(SandboxJsonCodec.escapeJson(entry.getValue()))
                .append("\"}");
        }
        for (Map.Entry<String, String> entry : resources.entrySet()) {
            if (!first) sb.append(',');
            first = false;
            sb.append("{\"path\":\"").append(SandboxJsonCodec.escapeJson(entry.getKey()))
                .append("\",\"content\":\"").append(SandboxJsonCodec.escapeJson(entry.getValue()))
                .append("\"}");
        }
        sb.append("],\"capabilityProfile\":\"").append(profileId).append("\"}");
        return sb.toString();
    }

    private static final class ParsedTest {
        String testName;
        String status;
        String failureType;
        String failureReason;
        long durationMs;

        String toSummary() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("testName", testName);
            map.put("status", status);
            map.put("failureReason", failureReason);
            map.put("failureType", failureType);
            map.put("durationMs", durationMs);
            return map.toString();
        }
    }

    private static final class ParsedVariant {
        boolean compilable;
        int passedCount;
        int failedCount;
        int abortedCount;
        int skippedCount;
        int executedTestCount;
        final List<String> syntaxErrors = new ArrayList<>();
        final List<ParsedTest> testResults = new ArrayList<>();

        static ParsedVariant parse(String responseJson) {
            ParsedVariant v = new ParsedVariant();
            v.compilable = "true".equals(SandboxJsonCodec.extractJsonValue(responseJson, "isCompilable"));
            v.passedCount = intValue(responseJson, "passedCount");
            v.failedCount = intValue(responseJson, "failedCount");
            v.abortedCount = intValue(responseJson, "abortedCount");
            v.skippedCount = intValue(responseJson, "skippedCount");
            v.executedTestCount = intValue(responseJson, "executedTestCount");
            if (!v.compilable) {
                v.syntaxErrors.addAll(SandboxJsonCodec.extractJsonArrayObjects(responseJson, "syntaxErrors"));
            }
            for (String obj : SandboxJsonCodec.extractJsonArrayObjects(responseJson, "testResults")) {
                ParsedTest test = new ParsedTest();
                test.testName = stringValue(obj, "testName");
                test.status = stringValue(obj, "status");
                test.failureType = stringValue(obj, "failureType");
                test.failureReason = stringValue(obj, "failureReason");
                String dur = SandboxJsonCodec.extractJsonValue(obj, "durationMs");
                try {
                    test.durationMs = dur != null ? Long.parseLong(dur) : 0L;
                } catch (Exception ignored) {
                    test.durationMs = 0L;
                }
                v.testResults.add(test);
            }
            return v;
        }

        private static int intValue(String json, String key) {
            String raw = SandboxJsonCodec.extractJsonValue(json, key);
            if (raw == null) return 0;
            try {
                return Integer.parseInt(raw);
            } catch (Exception ignored) {
                return 0;
            }
        }

        private static String stringValue(String json, String key) {
            String raw = SandboxJsonCodec.extractJsonValue(json, key);
            return raw != null ? SandboxJsonCodec.unescapeJson(raw) : null;
        }

        String firstSummary(String status) {
            for (ParsedTest test : testResults) {
                if (status.equals(test.status)) return test.toSummary();
            }
            return "unknown failure";
        }
    }
}
