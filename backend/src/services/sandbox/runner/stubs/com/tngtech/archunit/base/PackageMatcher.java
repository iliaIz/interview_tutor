package com.tngtech.archunit.base;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Translates ArchUnit package identifiers into regular expressions.
 * Supports the canonical placeholders: ".." (any number of packages),
 * "(*)" (exactly one package part) and "(..)" (one or more package parts).
 * Leading, trailing and middle ".." all match zero or more package segments.
 */
public final class PackageMatcher {

    private final Pattern pattern;

    private PackageMatcher(Pattern pattern) {
        this.pattern = pattern;
    }

    public static PackageMatcher of(String packageIdentifier) {
        return new PackageMatcher(Pattern.compile(translate(packageIdentifier != null ? packageIdentifier : "")));
    }

    public boolean matches(String packageName) {
        return packageName != null && pattern.matcher(packageName).matches();
    }

    /**
     * Returns the slice name built from all captured groups, or null when the package does not match.
     */
    public String sliceName(String packageName) {
        if (packageName == null) return null;
        Matcher m = pattern.matcher(packageName);
        if (!m.matches()) return null;
        StringBuilder slice = new StringBuilder();
        for (int g = 1; g <= m.groupCount(); g++) {
            String part = m.group(g);
            if (part == null || part.isEmpty()) continue;
            if (slice.length() > 0) slice.append('.');
            slice.append(part);
        }
        return slice.length() > 0 ? slice.toString() : m.group();
    }

    private static String translate(String identifier) {
        StringBuilder regex = new StringBuilder();
        int len = identifier.length();
        int i = 0;
        while (i < len) {
            if (identifier.startsWith("(*)", i)) {
                regex.append("([^.]+)");
                i += 3;
            } else if (identifier.startsWith("(..)", i)) {
                regex.append("((?:[^.]+)(?:\\.[^.]+)*)");
                i += 4;
            } else if (identifier.startsWith("..", i)) {
                boolean leading = i == 0;
                boolean trailing = i + 2 == len;
                if (leading && trailing) {
                    regex.append("(?:[^.]+(?:\\.[^.]+)*)?");
                } else if (leading) {
                    regex.append("(?:[^.]+\\.)*");
                } else if (trailing) {
                    regex.append("(?:\\.[^.]+)*");
                } else {
                    regex.append("(?:\\.[^.]+)*\\.");
                }
                i += 2;
            } else if (identifier.charAt(i) == '.') {
                regex.append("\\.");
                i++;
            } else {
                regex.append(Pattern.quote(String.valueOf(identifier.charAt(i))));
                i++;
            }
        }
        return regex.toString();
    }
}
