package com.assessment.sandbox;

/**
 * One reviewed allowlist entry for explicit AST static-seam rewriting (Spec 72 §4.7).
 * Keyed by (owner, method, descriptor); matching invocations are rewritten to
 * target.targetMethod.
 */
record StaticSeamRule(
    String owner,
    String method,
    String descriptor,
    String target,
    String targetMethod
) {
    StaticSeamRule {
        if (isBlank(owner) || isBlank(method) || isBlank(descriptor)
            || isBlank(target) || isBlank(targetMethod)) {
            throw new IllegalArgumentException("StaticSeamRule fields must be non-blank");
        }
        if (parameterCount(descriptor) < 0) {
            throw new IllegalArgumentException("Invalid JVM method descriptor: " + descriptor);
        }
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }

    String key() {
        return owner + "#" + method + descriptor;
    }

    String simpleOwnerName() {
        int dot = owner.lastIndexOf('.');
        return dot >= 0 ? owner.substring(dot + 1) : owner;
    }

    int parameterCount() {
        return parameterCount(descriptor);
    }

    private static int parameterCount(String descriptor) {
        int open = descriptor.indexOf('(');
        int close = descriptor.indexOf(')');
        if (open < 0 || close <= open) return -1;
        int count = 0;
        int i = open + 1;
        while (i < close) {
            char c = descriptor.charAt(i);
            if (c == '[') {
                i++;
                continue;
            }
            if (c == 'L') {
                int semi = descriptor.indexOf(';', i);
                if (semi < 0 || semi > close) return -1;
                i = semi + 1;
            } else if ("BCDFIJSZ".indexOf(c) >= 0) {
                i++;
            } else {
                return -1;
            }
            count++;
        }
        return i == close ? count : -1;
    }
}
