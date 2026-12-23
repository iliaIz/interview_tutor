package com.assessment.sandbox;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;

/**
 * Spec 77 T10 (Expand): pure, fail-closed line-hunk v1 mutant patch decoder.
 * Mirrors backend/src/services/sandbox/MutantPatchDecoder.ts byte-for-byte.
 * No anchor search, fuzzy matching, regex rewriting, or substring replacement.
 */
final class MutantPatchDecoder {

    static final String PATCH_FORMAT_INVALID = "PATCH_FORMAT_INVALID";
    static final String PATCH_BASE_SHA_MISMATCH = "PATCH_BASE_SHA_MISMATCH";
    static final String PATCH_RANGE_OUT_OF_BOUNDS = "PATCH_RANGE_OUT_OF_BOUNDS";
    static final String PATCH_CONTEXT_MISMATCH = "PATCH_CONTEXT_MISMATCH";

    private MutantPatchDecoder() {}

    static final class Patch {
        Long start;
        List<String> removed;
        List<String> added;
        String baseSha;
        String parseError;
    }

    static final class Result {
        final boolean ok;
        final String content;
        final String error;
        final String detail;

        private Result(boolean ok, String content, String error, String detail) {
            this.ok = ok;
            this.content = content;
            this.error = error;
            this.detail = detail;
        }

        static Result ok(String content) {
            return new Result(true, content, null, null);
        }

        static Result fail(String error, String detail) {
            return new Result(false, null, error, detail);
        }

        String message() {
            return error + ": " + detail;
        }
    }

    static String sha256Base16(String base) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest((base != null ? base : "").getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(16);
            for (int i = 0; i < 8; i++) {
                int value = hash[i] & 0xFF;
                if (value < 16) sb.append('0');
                sb.append(Integer.toHexString(value));
            }
            return sb.toString();
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    static boolean isValidBaseSha(String sha) {
        if (sha == null || sha.length() != 16) return false;
        for (int i = 0; i < sha.length(); i++) {
            char c = sha.charAt(i);
            boolean digit = c >= '0' && c <= '9';
            boolean lowerHex = c >= 'a' && c <= 'f';
            if (!digit && !lowerHex) return false;
        }
        return true;
    }

    static Result apply(String base, Patch patch) {
        if (base == null) {
            return Result.fail(PATCH_FORMAT_INVALID, "base must be a string");
        }
        if (patch == null) {
            return Result.fail(PATCH_FORMAT_INVALID, "patch is missing");
        }
        if (patch.parseError != null) {
            return Result.fail(PATCH_FORMAT_INVALID, patch.parseError);
        }
        if (patch.start == null || patch.start < 0) {
            return Result.fail(PATCH_FORMAT_INVALID, "patch.start must be an integer >= 0");
        }
        if (patch.removed == null) {
            return Result.fail(PATCH_FORMAT_INVALID, "patch.removed must be an array of strings");
        }
        if (patch.added == null) {
            return Result.fail(PATCH_FORMAT_INVALID, "patch.added must be an array of strings");
        }
        for (String line : patch.removed) {
            if (line == null) {
                return Result.fail(PATCH_FORMAT_INVALID, "patch.removed must be an array of strings");
            }
        }
        for (String line : patch.added) {
            if (line == null) {
                return Result.fail(PATCH_FORMAT_INVALID, "patch.added must be an array of strings");
            }
        }
        if (!isValidBaseSha(patch.baseSha)) {
            return Result.fail(PATCH_FORMAT_INVALID, "patch.baseSha must match ^[0-9a-f]{16}$");
        }

        if (!sha256Base16(base).equals(patch.baseSha)) {
            return Result.fail(PATCH_BASE_SHA_MISMATCH, "base hash does not equal patch.baseSha");
        }

        String[] baseLines = base.split("\n", -1);
        long end = patch.start + (long) patch.removed.size();
        if (patch.start < 0 || end > baseLines.length) {
            return Result.fail(PATCH_RANGE_OUT_OF_BOUNDS,
                "range [" + patch.start + ", " + end + ") exceeds " + baseLines.length + " lines");
        }
        int startIdx = patch.start.intValue();
        for (int i = 0; i < patch.removed.size(); i++) {
            if (!baseLines[startIdx + i].equals(patch.removed.get(i))) {
                return Result.fail(PATCH_CONTEXT_MISMATCH,
                    "removed line " + i + " does not equal base line " + (startIdx + i));
            }
        }

        List<String> out = new ArrayList<>(baseLines.length + patch.added.size());
        for (int i = 0; i < startIdx; i++) out.add(baseLines[i]);
        out.addAll(patch.added);
        for (int i = (int) end; i < baseLines.length; i++) out.add(baseLines[i]);
        return Result.ok(String.join("\n", out));
    }

    static String executeDecodeOperation(String inputJson) {
        int baseIdx = SandboxJsonCodec.findObjectKeyValueStart(inputJson, "base");
        String baseRaw = SandboxJsonCodec.extractJsonValue(inputJson, "base");
        if (baseIdx == -1 || baseRaw == null || inputJson.charAt(baseIdx) != '"') {
            return "{\"ok\":false,\"error\":\"" + PATCH_FORMAT_INVALID
                + "\",\"detail\":\"base must be a string\"}";
        }
        String patchObj = MutantJsonParser.extractJsonObject(inputJson, "patch");
        if (patchObj == null) {
            return "{\"ok\":false,\"error\":\"" + PATCH_FORMAT_INVALID
                + "\",\"detail\":\"patch must be an object\"}";
        }
        String base = SandboxJsonCodec.unescapeJson(baseRaw);
        Patch patch = MutantJsonParser.parsePatchObject(patchObj);
        Result result = apply(base, patch);
        if (result.ok) {
            return "{\"ok\":true,\"content\":\"" + SandboxJsonCodec.escapeJson(result.content) + "\"}";
        }
        return "{\"ok\":false,\"error\":\"" + result.error
            + "\",\"detail\":\"" + SandboxJsonCodec.escapeJson(result.detail) + "\"}";
    }
}
