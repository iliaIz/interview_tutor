package com.assessment.sandbox;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Deterministic canonical FQN mutant target resolver.
 * Eliminates prefix collisions (e.g. Trip vs TripService) and silent HashMap fallbacks.
 */
final class MutantTargetResolver {

    private MutantTargetResolver() {}

    static final class Resolution {
        final String targetKey;
        final String error;

        private Resolution(String targetKey, String error) {
            this.targetKey = targetKey;
            this.error = error;
        }

        static Resolution ok(String targetKey) {
            return new Resolution(targetKey, null);
        }

        static Resolution fail(String error) {
            return new Resolution(null, error);
        }

        boolean isResolved() {
            return targetKey != null;
        }
    }

    static final class AppliedMutant {
        final Map<String, String> mutatedSources;
        final String targetKey;
        final String stillbornError;

        private AppliedMutant(Map<String, String> mutatedSources, String targetKey, String stillbornError) {
            this.mutatedSources = mutatedSources;
            this.targetKey = targetKey;
            this.stillbornError = stillbornError;
        }

        static AppliedMutant ok(Map<String, String> mutatedSources, String targetKey) {
            return new AppliedMutant(mutatedSources, targetKey, null);
        }

        static AppliedMutant stillborn(String error) {
            return new AppliedMutant(null, null, error);
        }
    }

    static String pathToClassName(String path) {
        if (path == null) return "";
        String normalized = path.replace('\\', '/').trim();
        int mainIdx = normalized.indexOf("src/main/java/");
        if (mainIdx != -1) {
            normalized = normalized.substring(mainIdx + "src/main/java/".length());
        } else {
            int testIdx = normalized.indexOf("src/test/java/");
            if (testIdx != -1) {
                normalized = normalized.substring(testIdx + "src/test/java/".length());
            } else {
                int javaIdx = normalized.indexOf("java/");
                if (javaIdx != -1) {
                    normalized = normalized.substring(javaIdx + 5);
                }
            }
        }
        while (normalized.startsWith("/")) {
            normalized = normalized.substring(1);
        }
        if (normalized.endsWith(".java")) {
            normalized = normalized.substring(0, normalized.length() - 5);
        }
        return normalized.replace('/', '.');
    }

    static Resolution resolveTargetKey(Map<String, String> sources, String mutantFile) {
        if (sources == null || sources.isEmpty()) {
            return Resolution.fail("TARGET_FILE_UNMAPPED: empty sources map");
        }
        if (mutantFile == null || mutantFile.isBlank()) {
            return Resolution.fail("TARGET_FILE_UNMAPPED: <missing file>");
        }

        String expectedFqn = pathToClassName(mutantFile);
        if (expectedFqn.isEmpty()) {
            return Resolution.fail("TARGET_FILE_UNMAPPED: " + mutantFile);
        }
        if (sources.containsKey(expectedFqn)) {
            return Resolution.ok(expectedFqn);
        }
        return resolveUniqueBySimpleName(sources, mutantFile, expectedFqn);
    }

    private static Resolution resolveUniqueBySimpleName(
        Map<String, String> sources,
        String rawFile,
        String expectedFqn
    ) {
        int lastDot = expectedFqn.lastIndexOf('.');
        String simpleName = lastDot >= 0 ? expectedFqn.substring(lastDot + 1) : expectedFqn;

        List<String> matches = new ArrayList<>();
        for (String key : sources.keySet()) {
            if (key.equals(simpleName) || key.endsWith("." + simpleName)) {
                matches.add(key);
            }
        }

        if (matches.size() == 1) {
            return Resolution.ok(matches.get(0));
        }
        if (matches.size() > 1) {
            return Resolution.fail("AMBIGUOUS_TARGET: " + rawFile + " -> " + expectedFqn + " matched " + matches);
        }
        return Resolution.fail("TARGET_FILE_UNMAPPED: " + rawFile + " -> " + expectedFqn);
    }

    static AppliedMutant applyMutant(Map<String, String> baseSources, CompilerService.MutantSpec mutant) {
        if (mutant == null) {
            return AppliedMutant.stillborn("TARGET_FILE_UNMAPPED: null mutant spec");
        }
        Resolution resolution = resolveTargetKey(baseSources, mutant.file);
        if (!resolution.isResolved()) {
            return AppliedMutant.stillborn(resolution.error);
        }

        String targetKey = resolution.targetKey;
        if (mutant.formatError != null) {
            return AppliedMutant.stillborn(mutant.formatError);
        }
        boolean hasPatch = mutant.patch != null;
        boolean hasContent = mutant.mutatedContent != null;
        if (hasPatch && hasContent) {
            return AppliedMutant.stillborn("PATCH_FORMAT_INVALID: both mutatedContent and patch present");
        }
        if (!hasPatch && !hasContent) {
            return AppliedMutant.stillborn("PATCH_FORMAT_INVALID: neither mutatedContent nor patch present");
        }

        Map<String, String> mutatedSources = new HashMap<>(baseSources);
        if (hasPatch) {
            String baseSource = baseSources.get(targetKey);
            if (baseSource == null) {
                return AppliedMutant.stillborn("PATCH_BASE_SHA_MISMATCH: base source missing for " + targetKey);
            }
            MutantPatchDecoder.Result decoded = MutantPatchDecoder.apply(baseSource, mutant.patch);
            if (!decoded.ok) {
                return AppliedMutant.stillborn(decoded.message());
            }
            mutatedSources.put(targetKey, decoded.content);
            return AppliedMutant.ok(mutatedSources, targetKey);
        }
        String mutContent = mutant.mutatedContent;

        boolean isFullUnit = mutContent.contains("class ")
            || mutContent.contains("interface ")
            || mutContent.contains("record ")
            || mutContent.contains("enum ");

        if (isFullUnit) {
            mutatedSources.put(targetKey, mutContent);
            return AppliedMutant.ok(mutatedSources, targetKey);
        }

        String origSource = mutatedSources.get(targetKey);
        if (origSource == null || mutant.line <= 0) {
            return AppliedMutant.stillborn("LINE_PATCH_OUT_OF_RANGE: " + targetKey + ":" + mutant.line);
        }
        String[] srcLines = origSource.split("\r?\n", -1);
        int targetLineIdx = mutant.line - 1;
        if (targetLineIdx < 0 || targetLineIdx >= srcLines.length) {
            return AppliedMutant.stillborn("LINE_PATCH_OUT_OF_RANGE: " + targetKey + ":" + mutant.line);
        }
        srcLines[targetLineIdx] = mutContent;
        mutatedSources.put(targetKey, String.join("\n", srcLines));
        return AppliedMutant.ok(mutatedSources, targetKey);
    }
}
