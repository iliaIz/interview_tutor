package com.tngtech.archunit.lang.syntax;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaMethodCall;
import com.tngtech.archunit.core.importer.DescriptorTypes;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Shared evidence formatting and call matching helpers for ArchUnit rule DSLs. */
final class RuleSupport {
    private RuleSupport() {}

    static boolean isSkippedTestClass(JavaClass jc) {
        String name = jc.getName();
        return name.endsWith("Test") || name.endsWith("Tests") || name.contains("ArchTest");
    }

    static String packageOf(String className) {
        int dot = className != null ? className.lastIndexOf('.') : -1;
        return dot > 0 ? className.substring(0, dot) : "";
    }

    static String simpleNameOf(String className) {
        int dot = className != null ? className.lastIndexOf('.') : -1;
        String simple = dot >= 0 ? className.substring(dot + 1) : (className != null ? className : "");
        int dollar = simple.lastIndexOf('$');
        return dollar >= 0 ? simple.substring(dollar + 1) : simple;
    }

    static String suffix(String because, String description) {
        StringBuilder sb = new StringBuilder();
        if (because != null && !because.isEmpty()) {
            sb.append(" because ").append(because);
        }
        if (description != null && !description.isEmpty()) {
            sb.append(" [").append(description).append(']');
        }
        return sb.toString();
    }

    static void fail(String ruleTitle, List<String> failures, String because, String description) {
        if (failures == null || failures.isEmpty()) {
            return;
        }
        List<String> sorted = new ArrayList<>(failures);
        Collections.sort(sorted);
        StringBuilder message = new StringBuilder(ruleTitle).append(suffix(because, description));
        message.append(": ").append(sorted.size()).append(" violation(s)");
        for (String failure : sorted) {
            message.append("\n  - ").append(failure);
        }
        throw new AssertionError(message.toString());
    }

    static List<JavaMethodCall> findCalls(JavaClass jc, String ownerName, String methodName,
                                          Class<?>[] expectedParams, boolean constructor) {
        List<JavaMethodCall> found = new ArrayList<>();
        if (ownerName == null || methodName == null) {
            return found;
        }
        Class<?>[] params = expectedParams != null ? expectedParams : new Class<?>[0];
        for (JavaMethodCall call : jc.getMethodCallsFromSelf()) {
            if (!ownerName.equals(call.getTargetOwnerName())) {
                continue;
            }
            if (constructor) {
                if (!"<init>".equals(call.getName())) continue;
            } else if (!methodName.equals(call.getName())) {
                continue;
            }
            if (DescriptorTypes.parametersMatch(call.getDescriptor(), params)) {
                found.add(call);
            }
        }
        found.sort((a, b) -> {
            int cmp = Integer.compare(a.getLineNumber(), b.getLineNumber());
            if (cmp != 0) return cmp;
            cmp = a.getOriginMethodName().compareTo(b.getOriginMethodName());
            if (cmp != 0) return cmp;
            return a.getDescriptor().compareTo(b.getDescriptor());
        });
        return found;
    }

    static String describeCallRequirement(String operator, String ownerName, String methodName,
                                          Class<?>[] expectedParams, boolean constructor) {
        StringBuilder sb = new StringBuilder(operator).append(' ');
        sb.append(ownerName).append('.').append(constructor ? "<init>" : methodName).append('(');
        if (expectedParams != null) {
            for (int i = 0; i < expectedParams.length; i++) {
                if (i > 0) sb.append(", ");
                sb.append(expectedParams[i] != null ? expectedParams[i].getName() : "?");
            }
        }
        return sb.append(')').toString();
    }

    static String annotate(JavaClass jc, String detail) {
        return "Class <" + jc.getName() + "> " + detail;
    }
}
