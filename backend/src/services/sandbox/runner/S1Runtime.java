package com.assessment.sandbox;

import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;

/**
 * Capability-scoped S1 real-classpath routing for the resident daemon.
 * Legacy requests (no profile keys and no real_classpath_spike tier) return null and stay
 * byte-identical on the stub path. S1 requests are fail-closed: no silent stub fallback.
 */
final class S1Runtime {
    private static final String DEFAULT_LIBS_DIR = "/app/lib/real-classpath/s1";
    private static final String DEFAULT_BRIDGE_DIR = "/app/s1-bridge";
    private static final String LOCK_FILENAME = "s1-jars.lock.json";
    private static final String BRIDGE_CLASS_RESOURCE = "com/assessment/sandbox/realclasspath/s1/S1Bridge.class";
    private static final String PROFILE_UNKNOWN = "REAL_CLASSPATH_PROFILE_UNKNOWN";
    private static final String LIBS_UNAVAILABLE = "REAL_CLASSPATH_LIBS_UNAVAILABLE";
    private static final String EXECUTION_ERROR = "REAL_CLASSPATH_EXECUTION_ERROR";
    private static final String CLEANUP_FAILED = "S1_CLEANUP_FAILED";
    private static final String NON_STRING = "\u0000NON_STRING";

    private S1Runtime() {}

    private static boolean initialized;
    private static String initError;
    private static Method runVariantMethod;

    static final class VariantCallResult {
        final String responseJson;
        final String errorCode;
        final String errorMessage;

        private VariantCallResult(String responseJson, String errorCode, String errorMessage) {
            this.responseJson = responseJson;
            this.errorCode = errorCode;
            this.errorMessage = errorMessage;
        }

        static VariantCallResult ok(String responseJson) {
            return new VariantCallResult(responseJson, null, null);
        }

        static VariantCallResult fail(String errorCode, String errorMessage) {
            return new VariantCallResult(null, errorCode, errorMessage);
        }
    }

    static String handleIfS1(String inputJson) {
        boolean profileKeyPresent = false;
        boolean explicitS1 = false;
        String badDetail = null;
        for (String key : new String[]{"capabilityProfile", "runtimeProfile"}) {
            int idx = SandboxJsonCodec.findObjectKeyValueStart(inputJson, key);
            if (idx == -1) continue;
            profileKeyPresent = true;
            String value = readJsonStringStrict(inputJson, key, idx);
            if ("s1".equals(value)) {
                explicitS1 = true;
            } else if (badDetail == null) {
                badDetail = key + "=" + (NON_STRING.equals(value) ? "<non-string>" : (value == null ? "null" : "'" + value + "'"));
            }
        }
        if (profileKeyPresent) {
            if (badDetail != null || !explicitS1) {
                return profileErrorJson(inputJson, PROFILE_UNKNOWN,
                    "Unsupported or missing capability profile (" + (badDetail != null ? badDetail : "empty") + "); only 's1' is supported");
            }
            return executeS1(inputJson);
        }
        String capabilityTier = SandboxJsonCodec.extractTopLevelString(inputJson, "capabilityTier");
        if ("real_classpath_spike".equals(capabilityTier)) {
            return executeS1(inputJson);
        }
        return null;
    }

    private static String readJsonStringStrict(String json, String key, int idx) {
        if (idx >= json.length() || json.charAt(idx) != '"') return NON_STRING;
        String raw = SandboxJsonCodec.extractJsonValue(json, key);
        if (raw == null) return null;
        return SandboxJsonCodec.unescapeJson(raw);
    }

    private static String executeS1(String inputJson) {
        List<CompilerService.MutantSpec> mutants = MutantJsonParser.parseMutantsFromJson(inputJson);
        if (!mutants.isEmpty()) {
            return S1MutationRunner.execute(inputJson, mutants);
        }
        return executeSingleVariant(inputJson);
    }

    private static String executeSingleVariant(String inputJson) {
        VariantCallResult call = callBridge(inputJson);
        if (call.errorCode != null) {
            return profileErrorJson(inputJson, call.errorCode, call.errorMessage);
        }
        String cleanupFailureJson = failClosedCleanupNonMutation(call.responseJson, inputJson);
        if (cleanupFailureJson != null) return cleanupFailureJson;
        return call.responseJson;
    }

    static synchronized VariantCallResult callBridge(String requestJson) {
        ensureInitialized();
        if (initError != null) {
            return VariantCallResult.fail(LIBS_UNAVAILABLE, initError);
        }
        try {
            Object result = runVariantMethod.invoke(null, requestJson);
            if (!(result instanceof String json)) {
                return VariantCallResult.fail(EXECUTION_ERROR, "S1 bridge returned non-string response");
            }
            return VariantCallResult.ok(json);
        } catch (InvocationTargetException e) {
            Throwable cause = e.getCause() != null ? e.getCause() : e;
            return VariantCallResult.fail(EXECUTION_ERROR, messageOf(cause));
        } catch (Throwable t) {
            return VariantCallResult.fail(EXECUTION_ERROR, messageOf(t));
        }
    }

    private static synchronized void ensureInitialized() {
        if (initialized) return;
        initialized = true;
        try {
            String libsDir = envOrDefault("SANDBOX_S1_LIBS_DIR", DEFAULT_LIBS_DIR);
            String bridgeDir = envOrDefault("SANDBOX_S1_BRIDGE_DIR", DEFAULT_BRIDGE_DIR);
            Path lockPath = Paths.get(libsDir, LOCK_FILENAME);
            if (!Files.isRegularFile(lockPath)) {
                initError = "Missing S1 manifest lock " + lockPath;
                return;
            }
            String lockText = normalizeLf(Files.readString(lockPath, StandardCharsets.UTF_8));
            String lockSha = sha256Hex(lockText.getBytes(StandardCharsets.UTF_8));
            if (!S1PinnedManifest.MANIFEST_SHA256.equals(lockSha)) {
                initError = "S1 manifest lock SHA mismatch (expected " + S1PinnedManifest.MANIFEST_SHA256 + ", got " + lockSha + ")";
                return;
            }
            List<String> jarObjects = SandboxJsonCodec.extractJsonArrayObjects(lockText, "jars");
            if (jarObjects.size() != S1PinnedManifest.JAR_COUNT) {
                initError = "S1 manifest declares " + jarObjects.size() + " jars, expected " + S1PinnedManifest.JAR_COUNT;
                return;
            }
            List<URL> urls = new ArrayList<>();
            for (String obj : jarObjects) {
                String fileName = SandboxJsonCodec.extractTopLevelString(obj, "fileName");
                String expectedSha = SandboxJsonCodec.extractTopLevelString(obj, "sha256");
                if (fileName == null || expectedSha == null) {
                    initError = "S1 manifest entry missing fileName/sha256";
                    return;
                }
                Path jarPath = Paths.get(libsDir, fileName);
                if (!Files.isRegularFile(jarPath)) {
                    initError = "Missing pinned jar " + jarPath;
                    return;
                }
                String actualSha = sha256Hex(Files.readAllBytes(jarPath));
                if (!expectedSha.equals(actualSha)) {
                    initError = "SHA-256 mismatch for " + fileName;
                    return;
                }
                urls.add(jarPath.toUri().toURL());
            }
            Path bridgePath = Paths.get(bridgeDir);
            Path bridgeClass = bridgePath.resolve(BRIDGE_CLASS_RESOURCE);
            if (!Files.isRegularFile(bridgeClass)) {
                initError = "Missing S1 bridge class " + bridgeClass;
                return;
            }
            urls.add(bridgePath.toUri().toURL());
            URLClassLoader residentLoader = new URLClassLoader(
                urls.toArray(new URL[0]), ClassLoader.getPlatformClassLoader()
            );
            Class<?> bridgeClassType = Class.forName(
                "com.assessment.sandbox.realclasspath.s1.S1Bridge", true, residentLoader
            );
            Method method = bridgeClassType.getMethod("runVariant", String.class);
            if (!java.lang.reflect.Modifier.isStatic(method.getModifiers())) {
                initError = "S1 bridge entrypoint is not static";
                return;
            }
            runVariantMethod = method;
        } catch (Throwable t) {
            initError = messageOf(t);
        }
    }

    private static String envOrDefault(String name, String fallback) {
        String value = System.getenv(name);
        return value != null && !value.isBlank() ? value : fallback;
    }

    private static String normalizeLf(String text) {
        return text.replace("\r\n", "\n");
    }

    private static String sha256Hex(byte[] bytes) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] hash = digest.digest(bytes);
        StringBuilder sb = new StringBuilder(hash.length * 2);
        for (byte b : hash) sb.append(String.format("%02x", b & 0xff));
        return sb.toString();
    }

    static String extractAuditJson(String responseJson) {
        return MutantJsonParser.extractJsonObject(responseJson, "cleanupAudit");
    }

    static List<String> extractCleanupFailures(String responseJson) {
        String audit = extractAuditJson(responseJson);
        if (audit == null) return new ArrayList<>();
        List<String> failures = MutantJsonParser.extractStringArray(audit, "cleanupFailures");
        return failures != null ? failures : new ArrayList<>();
    }

    private static String failClosedCleanupNonMutation(String responseJson, String inputJson) {
        List<String> failures = extractCleanupFailures(responseJson);
        if (failures.isEmpty()) return null;
        String audit = extractAuditJson(responseJson);
        return "{\"isCompilable\":false,\"compilationTimeMs\":0,\"syntaxErrors\":[],\"error\":\""
            + SandboxJsonCodec.escapeJson(CLEANUP_FAILED + ": " + String.join("; ", failures))
            + "\",\"errorCode\":\"" + CLEANUP_FAILED + "\",\"runtimeProfile\":\"s1\",\"cleanupAudit\":" + audit + "}";
    }

    static String cleanupFailedMutationJson(
        int totalMutants,
        String failuresJoined,
        String auditJson,
        String errorCodeOverride,
        long executionTimeMs
    ) {
        String code = errorCodeOverride != null ? errorCodeOverride : CLEANUP_FAILED;
        return String.format(java.util.Locale.US,
            "{\"isMutationRun\":true,\"baselinePassed\":false,\"error\":\"%s\",\"errorCode\":\"%s\","
                + "\"totalMutants\":%d,\"validMutants\":0,\"killedCount\":0,\"survivedCount\":%d,"
                + "\"stillbornCount\":0,\"explicitKills\":0,\"crashKills\":0,\"timedOutCount\":0,\"abortedCount\":0,"
                + "\"mutationScore\":0.0,\"killMatrix\":{},\"executionTimeMs\":%d,\"mutantResults\":[],"
                + "\"runtimeProfile\":\"s1\",\"cleanupAudit\":%s}",
            SandboxJsonCodec.escapeJson(failuresJoined), code, totalMutants, totalMutants,
            executionTimeMs, auditJson);
    }

    static String profileErrorJson(String inputJson, String errorCode, String detail) {
        String escaped = SandboxJsonCodec.escapeJson(errorCode + ": " + (detail != null ? detail : "error"));
        int totalMutants = MutantJsonParser.parseMutantsFromJson(inputJson).size();
        if (totalMutants > 0) {
            return String.format(java.util.Locale.US,
                "{\"isMutationRun\":true,\"baselinePassed\":false,\"error\":\"%s\",\"errorCode\":\"%s\","
                    + "\"totalMutants\":%d,\"validMutants\":0,\"killedCount\":0,\"survivedCount\":%d,"
                    + "\"stillbornCount\":0,\"explicitKills\":0,\"crashKills\":0,\"timedOutCount\":0,\"abortedCount\":0,"
                    + "\"mutationScore\":0.0,\"killMatrix\":{},\"executionTimeMs\":0,\"mutantResults\":[],"
                    + "\"runtimeProfile\":\"s1\"}",
                escaped, errorCode, totalMutants, totalMutants);
        }
        return "{\"isCompilable\":false,\"compilationTimeMs\":0,\"syntaxErrors\":[],\"error\":\""
            + escaped + "\",\"errorCode\":\"" + errorCode + "\",\"runtimeProfile\":\"s1\"}";
    }

    private static String messageOf(Throwable t) {
        String msg = t.getMessage();
        return msg != null ? msg : t.getClass().getSimpleName();
    }
}
