package com.assessment.sandbox;

import java.util.ArrayList;
import java.util.List;

/**
 * Spec 77: union-aware mutant parser extracted from SandboxJsonCodec (Rule 8 file hygiene).
 * Fail-closed: malformed representation/version/patch shape sets MutantSpec.formatError.
 */
final class MutantJsonParser {

    private MutantJsonParser() {}

    static List<CompilerService.MutantSpec> parseMutantsFromJson(String json) {
        List<CompilerService.MutantSpec> list = new ArrayList<>();
        List<String> mutantObjects = SandboxJsonCodec.extractJsonArrayObjects(json, "mutants");

        for (String obj : mutantObjects) {
            CompilerService.MutantSpec m = new CompilerService.MutantSpec();
            String rawId = SandboxJsonCodec.extractJsonValue(obj, "id");
            String rawName = SandboxJsonCodec.extractJsonValue(obj, "name");
            String rawFile = SandboxJsonCodec.extractJsonValue(obj, "file");
            m.id = rawId != null ? SandboxJsonCodec.unescapeJson(rawId) : null;
            m.name = rawName != null ? SandboxJsonCodec.unescapeJson(rawName) : null;
            m.file = rawFile != null ? SandboxJsonCodec.unescapeJson(rawFile) : null;

            String lineStr = SandboxJsonCodec.extractJsonValue(obj, "line");
            if (lineStr != null) {
                try { m.line = Integer.parseInt(lineStr); } catch (Exception ignored) {}
            }

            if (m.id != null) {
                parseMutantRepresentation(obj, m);
                list.add(m);
            }
        }
        return list;
    }

    private static void parseMutantRepresentation(String obj, CompilerService.MutantSpec m) {
        int contentIdx = SandboxJsonCodec.findObjectKeyValueStart(obj, "mutatedContent");
        int patchIdx = SandboxJsonCodec.findObjectKeyValueStart(obj, "patch");
        boolean hasContent = contentIdx != -1;
        boolean hasPatch = patchIdx != -1;
        if (hasContent == hasPatch) {
            m.formatError = MutantPatchDecoder.PATCH_FORMAT_INVALID + ": mutant must declare exactly one of "
                + "mutatedContent or patch (" + (hasContent ? "both present" : "neither present") + ")";
            return;
        }

        Integer formatVersion = parseFormatVersion(obj);
        if (formatVersion != null && formatVersion < 0) {
            m.formatError = MutantPatchDecoder.PATCH_FORMAT_INVALID + ": formatVersion must be 1 or 2";
            return;
        }

        if (hasContent) {
            if (formatVersion != null && formatVersion != 1) {
                m.formatError = MutantPatchDecoder.PATCH_FORMAT_INVALID + ": formatVersion 2 requires patch";
                return;
            }
            String rawContent = SandboxJsonCodec.extractJsonValue(obj, "mutatedContent");
            if (contentIdx >= obj.length() || obj.charAt(contentIdx) != '"' || rawContent == null) {
                m.formatError = MutantPatchDecoder.PATCH_FORMAT_INVALID + ": mutatedContent must be a string";
                return;
            }
            m.mutatedContent = SandboxJsonCodec.unescapeJson(rawContent);
            m.formatVersion = formatVersion != null ? formatVersion : 1;
            return;
        }

        if (formatVersion != null && formatVersion != 2) {
            m.formatError = MutantPatchDecoder.PATCH_FORMAT_INVALID + ": formatVersion 1 requires mutatedContent";
            return;
        }
        String patchObj = extractJsonObject(obj, "patch");
        if (patchObj == null) {
            m.formatError = MutantPatchDecoder.PATCH_FORMAT_INVALID + ": patch must be an object";
            return;
        }
        MutantPatchDecoder.Patch patch = parsePatchObject(patchObj);
        m.patch = patch;
        m.formatVersion = formatVersion != null ? formatVersion : 2;
        if (patch.parseError != null) {
            m.formatError = MutantPatchDecoder.PATCH_FORMAT_INVALID + ": " + patch.parseError;
        }
    }

    private static Integer parseFormatVersion(String obj) {
        int idx = SandboxJsonCodec.findObjectKeyValueStart(obj, "formatVersion");
        if (idx == -1) return null;
        if (idx >= obj.length()) return -1;
        char first = obj.charAt(idx);
        if (first == '"' || first == '{' || first == '[' || first == 'n' || first == 't' || first == 'f') {
            return -1;
        }
        String raw = SandboxJsonCodec.extractJsonValue(obj, "formatVersion");
        if (raw == null) return -1;
        try {
            double d = Double.parseDouble(raw);
            if (d == 1.0) return 1;
            if (d == 2.0) return 2;
        } catch (Exception ignored) {}
        return -1;
    }

    static MutantPatchDecoder.Patch parsePatchObject(String patchObj) {
        MutantPatchDecoder.Patch p = new MutantPatchDecoder.Patch();
        int startIdx = SandboxJsonCodec.findObjectKeyValueStart(patchObj, "start");
        String startRaw = SandboxJsonCodec.extractJsonValue(patchObj, "start");
        if (startIdx == -1 || startIdx >= patchObj.length()
            || patchObj.charAt(startIdx) == '"' || startRaw == null) {
            p.parseError = "patch.start must be an integer >= 0";
            return p;
        }
        try {
            long parsed = Long.parseLong(startRaw);
            if (parsed < 0) {
                p.parseError = "patch.start must be an integer >= 0";
                return p;
            }
            p.start = parsed;
        } catch (Exception e) {
            p.parseError = "patch.start must be an integer >= 0";
            return p;
        }
        p.removed = extractStringArray(patchObj, "removed");
        if (p.removed == null) {
            p.parseError = "patch.removed must be an array of strings";
            return p;
        }
        p.added = extractStringArray(patchObj, "added");
        if (p.added == null) {
            p.parseError = "patch.added must be an array of strings";
            return p;
        }
        int shaIdx = SandboxJsonCodec.findObjectKeyValueStart(patchObj, "baseSha");
        String shaRaw = SandboxJsonCodec.extractJsonValue(patchObj, "baseSha");
        if (shaIdx == -1 || shaIdx >= patchObj.length()
            || patchObj.charAt(shaIdx) != '"' || shaRaw == null) {
            p.parseError = "patch.baseSha must match ^[0-9a-f]{16}$";
            return p;
        }
        String sha = SandboxJsonCodec.unescapeJson(shaRaw);
        if (!MutantPatchDecoder.isValidBaseSha(sha)) {
            p.parseError = "patch.baseSha must match ^[0-9a-f]{16}$";
            return p;
        }
        p.baseSha = sha;
        return p;
    }

    static String extractJsonObject(String json, String key) {
        if (json == null || key == null) return null;
        int start = SandboxJsonCodec.findObjectKeyValueStart(json, key);
        if (start == -1 || start >= json.length() || json.charAt(start) != '{') return null;
        int depth = 0;
        boolean inString = false;
        boolean escaped = false;
        for (int i = start; i < json.length(); i++) {
            char c = json.charAt(i);
            if (escaped) {
                escaped = false;
                continue;
            }
            if (inString) {
                if (c == '\\') escaped = true;
                else if (c == '"') inString = false;
                continue;
            }
            if (c == '"') {
                inString = true;
            } else if (c == '{') {
                depth++;
            } else if (c == '}') {
                depth--;
                if (depth == 0) return json.substring(start, i + 1);
            }
        }
        return null;
    }

    static List<String> extractStringArray(String json, String key) {
        int start = SandboxJsonCodec.findObjectKeyValueStart(json, key);
        if (start == -1 || start >= json.length() || json.charAt(start) != '[') return null;
        List<String> out = new ArrayList<>();
        int i = SandboxJsonCodec.skipWhitespace(json, start + 1);
        if (i < json.length() && json.charAt(i) == ']') return out;
        while (i < json.length()) {
            i = SandboxJsonCodec.skipWhitespace(json, i);
            if (i >= json.length() || json.charAt(i) != '"') return null;
            int end = SandboxJsonCodec.findStringEnd(json, i);
            if (end == -1) return null;
            out.add(SandboxJsonCodec.unescapeJson(json.substring(i + 1, end)));
            i = SandboxJsonCodec.skipWhitespace(json, end + 1);
            if (i >= json.length()) return null;
            char c = json.charAt(i);
            if (c == ',') {
                i++;
                continue;
            }
            if (c == ']') return out;
            return null;
        }
        return null;
    }
}
