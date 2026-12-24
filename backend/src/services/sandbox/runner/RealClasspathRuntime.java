package com.assessment.sandbox;

import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Profile-aware real-classpath routing for the resident daemon (Spec 79 T52).
 * Profiles s1/s3 own disjoint lazy resident loaders over their pinned jars + bridge.
 * Legacy requests (no profile keys and no real_classpath_spike tier) return null and stay
 * byte-identical on the stub path. Real-classpath requests are fail-closed: no silent stub fallback.
 */
final class RealClasspathRuntime {
    private static final String PROFILE_UNKNOWN = "REAL_CLASSPATH_PROFILE_UNKNOWN";
    private static final String LIBS_UNAVAILABLE = "REAL_CLASSPATH_LIBS_UNAVAILABLE";
    private static final String EXECUTION_ERROR = "REAL_CLASSPATH_EXECUTION_ERROR";
    private static final String NON_STRING = "\u0000NON_STRING";
    private static final String S1 = "s1";
    private static final String S3 = "s3";

    private RealClasspathRuntime() {}

    private static final class Profile {
        final String id;
        final String label;
        final String envLibs;
        final String envBridge;
        final String defaultLibs;
        final String defaultBridge;
        final String lockFilename;
        final String bridgeClassResource;
        final String bridgeClassName;
        final String cleanupFailedCode;
        final String manifestSha256;
        final int jarCount;
        boolean initialized;
        String initError;
        Method runVariantMethod;

        Profile(
            String id, String label, String envLibs, String envBridge,
            String defaultLibs, String defaultBridge, String lockFilename,
            String bridgeClassResource, String bridgeClassName, String cleanupFailedCode,
            String manifestSha256, int jarCount
        ) {
            this.id = id;
            this.label = label;
            this.envLibs = envLibs;
            this.envBridge = envBridge;
            this.defaultLibs = defaultLibs;
            this.defaultBridge = defaultBridge;
            this.lockFilename = lockFilename;
            this.bridgeClassResource = bridgeClassResource;
            this.bridgeClassName = bridgeClassName;
            this.cleanupFailedCode = cleanupFailedCode;
            this.manifestSha256 = manifestSha256;
            this.jarCount = jarCount;
        }
    }

    private static final Profile PROFILE_S1 = new Profile(
        S1, "S1",
        "SANDBOX_S1_LIBS_DIR", "SANDBOX_S1_BRIDGE_DIR",
        "/app/lib/real-classpath/s1", "/app/s1-bridge",
        "s1-jars.lock.json",
        "com/assessment/sandbox/realclasspath/s1/S1Bridge.class",
        "com.assessment.sandbox.realclasspath.s1.S1Bridge",
        "S1_CLEANUP_FAILED",
        S1PinnedManifest.MANIFEST_SHA256, S1PinnedManifest.JAR_COUNT
    );

    private static final Profile PROFILE_S3 = new Profile(
        S3, "S3",
        "SANDBOX_S3_LIBS_DIR", "SANDBOX_S3_BRIDGE_DIR",
        "/app/lib/real-classpath/s3", "/app/s3-bridge",
        "s3-jars.lock.json",
        "com/assessment/sandbox/realclasspath/s3/S3Bridge.class",
        "com.assessment.sandbox.realclasspath.s3.S3Bridge",
        "S3_CLEANUP_FAILED",
        S3PinnedManifest.MANIFEST_SHA256, S3PinnedManifest.JAR_COUNT
    );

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

    private static Profile profileOrDefault(String profileId) {
        return S3.equals(profileId) ? PROFILE_S3 : PROFILE_S1;
    }

    static String handleIfRealClasspath(String inputJson) {
        boolean profileKeyPresent = false;
        String resolved = null;
        String badDetail = null;
        for (String key : new String[]{"capabilityProfile", "runtimeProfile"}) {
            int idx = SandboxJsonCodec.findObjectKeyValueStart(inputJson, key);
            if (idx == -1) continue;
            profileKeyPresent = true;
            String value = readJsonStringStrict(inputJson, key, idx);
            if (S1.equals(value) || S3.equals(value)) {
                if (resolved == null) {
                    resolved = value;
                } else if (!resolved.equals(value) && badDetail == null) {
                    badDetail = key + "='" + value + "' conflicts with other profile key";
                }
            } else if (badDetail == null) {
                badDetail = key + "=" + (NON_STRING.equals(value) ? "<non-string>" : (value == null ? "null" : "'" + value + "'"));
            }
        }
        if (profileKeyPresent) {
            if (badDetail != null || resolved == null) {
                return profileErrorJson(S1, inputJson, PROFILE_UNKNOWN,
                    "Unsupported or missing capability profile (" + (badDetail != null ? badDetail : "empty") + "); only 's1' is supported");
            }
            return execute(resolved, inputJson);
        }
        String capabilityTier = SandboxJsonCodec.extractTopLevelString(inputJson, "capabilityTier");
        if ("real_classpath_spike".equals(capabilityTier)) {
            String archetype = SandboxJsonCodec.extractTopLevelString(inputJson, "archetype");
            if ("boundary_slices".equals(archetype)) {
                return execute(S3, inputJson);
            }
            if (archetype != null && !archetype.isBlank() && !"junit_platform_suites".equals(archetype)) {
                return profileErrorJson(S1, inputJson, PROFILE_UNKNOWN,
                    "Unsupported or missing capability profile (archetype='" + archetype + "'); only 's1' is supported");
            }
            return execute(S1, inputJson);
        }
        return null;
    }

    private static String readJsonStringStrict(String json, String key, int idx) {
        if (idx >= json.length() || json.charAt(idx) != '"') return NON_STRING;
        String raw = SandboxJsonCodec.extractJsonValue(json, key);
        if (raw == null) return null;
        return SandboxJsonCodec.unescapeJson(raw);
    }

    private static String execute(String profileId, String inputJson) {
        List<CompilerService.MutantSpec> mutants = MutantJsonParser.parseMutantsFromJson(inputJson);
        if (!mutants.isEmpty()) {
            return RealClasspathMutationRunner.execute(profileId, inputJson, mutants);
        }
        return executeSingleVariant(profileId, inputJson);
    }

    private static String executeSingleVariant(String profileId, String inputJson) {
        VariantCallResult call = callBridge(profileId, inputJson);
        if (call.errorCode != null) {
            return profileErrorJson(profileId, inputJson, call.errorCode, call.errorMessage);
        }
        String cleanupFailureJson = failClosedCleanupNonMutation(profileId, call.responseJson, inputJson);
        if (cleanupFailureJson != null) return cleanupFailureJson;
        return call.responseJson;
    }

    static synchronized VariantCallResult callBridge(String profileId, String requestJson) {
        Profile profile = profileOrDefault(profileId);
        ensureInitialized(profile);
        if (profile.initError != null) {
            return VariantCallResult.fail(LIBS_UNAVAILABLE, profile.initError);
        }
        try {
            Object result = profile.runVariantMethod.invoke(null, requestJson);
            if (!(result instanceof String json)) {
                return VariantCallResult.fail(EXECUTION_ERROR, profile.label + " bridge returned non-string response");
            }
            return VariantCallResult.ok(json);
        } catch (InvocationTargetException e) {
            Throwable cause = e.getCause() != null ? e.getCause() : e;
            return VariantCallResult.fail(EXECUTION_ERROR, messageOf(cause));
        } catch (Throwable t) {
            return VariantCallResult.fail(EXECUTION_ERROR, messageOf(t));
        }
    }

    private static void ensureInitialized(Profile profile) {
        if (profile.initialized) return;
        profile.initialized = true;
        try {
            String libsDir = envOrDefault(profile.envLibs, profile.defaultLibs);
            String bridgeDir = envOrDefault(profile.envBridge, profile.defaultBridge);
            Path lockPath = Paths.get(libsDir, profile.lockFilename);
            if (!Files.isRegularFile(lockPath)) {
                profile.initError = "Missing " + profile.label + " manifest lock " + lockPath;
                return;
            }
            String lockText = normalizeLf(Files.readString(lockPath, StandardCharsets.UTF_8));
            String lockSha = sha256Hex(lockText.getBytes(StandardCharsets.UTF_8));
            if (!profile.manifestSha256.equals(lockSha)) {
                profile.initError = profile.label + " manifest lock SHA mismatch (expected "
                    + profile.manifestSha256 + ", got " + lockSha + ")";
                return;
            }
            List<String> jarObjects = SandboxJsonCodec.extractJsonArrayObjects(lockText, "jars");
            if (jarObjects.size() != profile.jarCount) {
                profile.initError = profile.label + " manifest declares " + jarObjects.size()
                    + " jars, expected " + profile.jarCount;
                return;
            }
            List<URL> urls = new ArrayList<>();
            for (String obj : jarObjects) {
                String fileName = SandboxJsonCodec.extractTopLevelString(obj, "fileName");
                String expectedSha = SandboxJsonCodec.extractTopLevelString(obj, "sha256");
                if (fileName == null || expectedSha == null) {
                    profile.initError = profile.label + " manifest entry missing fileName/sha256";
                    return;
                }
                Path jarPath = Paths.get(libsDir, fileName);
                if (!Files.isRegularFile(jarPath)) {
                    profile.initError = "Missing pinned jar " + jarPath;
                    return;
                }
                String actualSha = sha256Hex(Files.readAllBytes(jarPath));
                if (!expectedSha.equals(actualSha)) {
                    profile.initError = "SHA-256 mismatch for " + fileName;
                    return;
                }
                urls.add(jarPath.toUri().toURL());
            }
            Path bridgePath = Paths.get(bridgeDir);
            Path bridgeClass = bridgePath.resolve(profile.bridgeClassResource);
            if (!Files.isRegularFile(bridgeClass)) {
                profile.initError = "Missing " + profile.label + " bridge class " + bridgeClass;
                return;
            }
            urls.add(bridgePath.toUri().toURL());
            URLClassLoader residentLoader = new URLClassLoader(
                urls.toArray(new URL[0]), ClassLoader.getPlatformClassLoader()
            );
            Class<?> bridgeClassType = Class.forName(profile.bridgeClassName, true, residentLoader);
            Method method = bridgeClassType.getMethod("runVariant", String.class);
            if (!Modifier.isStatic(method.getModifiers())) {
                profile.initError = profile.label + " bridge entrypoint is not static";
                return;
            }
            profile.runVariantMethod = method;
        } catch (Throwable t) {
            profile.initError = messageOf(t);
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

    private static String failClosedCleanupNonMutation(String profileId, String responseJson, String inputJson) {
        List<String> failures = extractCleanupFailures(responseJson);
        if (failures.isEmpty()) return null;
        String audit = extractAuditJson(responseJson);
        String code = profileOrDefault(profileId).cleanupFailedCode;
        return "{\"isCompilable\":false,\"compilationTimeMs\":0,\"syntaxErrors\":[],\"error\":\""
            + SandboxJsonCodec.escapeJson(code + ": " + String.join("; ", failures))
            + "\",\"errorCode\":\"" + code + "\",\"runtimeProfile\":\"" + profileId
            + "\",\"cleanupAudit\":" + audit + "}";
    }

    static String cleanupFailedMutationJson(
        String profileId,
        int totalMutants,
        String failuresJoined,
        String auditJson,
        String errorCodeOverride,
        long executionTimeMs
    ) {
        String code = errorCodeOverride != null ? errorCodeOverride : profileOrDefault(profileId).cleanupFailedCode;
        return String.format(Locale.US,
            "{\"isMutationRun\":true,\"baselinePassed\":false,\"error\":\"%s\",\"errorCode\":\"%s\","
                + "\"totalMutants\":%d,\"validMutants\":0,\"killedCount\":0,\"survivedCount\":%d,"
                + "\"stillbornCount\":0,\"explicitKills\":0,\"crashKills\":0,\"timedOutCount\":0,\"abortedCount\":0,"
                + "\"mutationScore\":0.0,\"killMatrix\":{},\"executionTimeMs\":%d,\"mutantResults\":[],"
                + "\"runtimeProfile\":\"%s\",\"cleanupAudit\":%s}",
            SandboxJsonCodec.escapeJson(failuresJoined), code, totalMutants, totalMutants,
            executionTimeMs, profileId, auditJson);
    }

    static String profileErrorJson(String profileId, String inputJson, String errorCode, String detail) {
        String escaped = SandboxJsonCodec.escapeJson(errorCode + ": " + (detail != null ? detail : "error"));
        int totalMutants = MutantJsonParser.parseMutantsFromJson(inputJson).size();
        if (totalMutants > 0) {
            return String.format(Locale.US,
                "{\"isMutationRun\":true,\"baselinePassed\":false,\"error\":\"%s\",\"errorCode\":\"%s\","
                    + "\"totalMutants\":%d,\"validMutants\":0,\"killedCount\":0,\"survivedCount\":%d,"
                    + "\"stillbornCount\":0,\"explicitKills\":0,\"crashKills\":0,\"timedOutCount\":0,\"abortedCount\":0,"
                    + "\"mutationScore\":0.0,\"killMatrix\":{},\"executionTimeMs\":0,\"mutantResults\":[],"
                    + "\"runtimeProfile\":\"%s\"}",
                escaped, errorCode, totalMutants, totalMutants, profileId);
        }
        return "{\"isCompilable\":false,\"compilationTimeMs\":0,\"syntaxErrors\":[],\"error\":\""
            + escaped + "\",\"errorCode\":\"" + errorCode + "\",\"runtimeProfile\":\"" + profileId + "\"}";
    }

    private static String messageOf(Throwable t) {
        String msg = t.getMessage();
        return msg != null ? msg : t.getClass().getSimpleName();
    }
}
