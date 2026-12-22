package com.assessment.sandbox;

import java.lang.annotation.Annotation;
import java.lang.reflect.AnnotatedElement;
import java.lang.reflect.Method;
import java.lang.reflect.Parameter;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.TimeUnit;

/**
 * Reflection helpers for JUnit annotations used by the sandbox runner:
 * @Timeout resolution, @Tag metadata collection, RepetitionInfo and @TempDir injection.
 */
final class JUnitAnnotations {

    private JUnitAnnotations() {}

    static final class RepetitionInfoImpl implements org.junit.jupiter.api.RepetitionInfo {
        private final int current;
        private final int total;

        RepetitionInfoImpl(int current, int total) {
            this.current = current;
            this.total = total;
        }

        @Override
        public int getCurrentRepetition() {
            return current;
        }

        @Override
        public int getTotalRepetitions() {
            return total;
        }

        @Override
        public int getFailureCount() {
            return 0;
        }
    }

    static long resolveTimeoutMs(Method method, List<Class<?>> classChain) {
        Long methodTimeout = extractTimeout(method);
        if (methodTimeout != null) return methodTimeout;
        if (classChain != null) {
            for (int i = classChain.size() - 1; i >= 0; i--) {
                Long classTimeout = extractTimeout(classChain.get(i));
                if (classTimeout != null) return classTimeout;
            }
        }
        return 0L;
    }

    private static Long extractTimeout(AnnotatedElement element) {
        if (element == null) return null;
        for (Annotation ann : element.getAnnotations()) {
            if (!"Timeout".equals(ann.annotationType().getSimpleName())) continue;
            try {
                Object rawValue = ann.annotationType().getMethod("value").invoke(ann);
                Object rawUnit = ann.annotationType().getMethod("unit").invoke(ann);
                long value = rawValue instanceof Number n ? n.longValue() : 0L;
                long millis = value;
                if (rawUnit instanceof TimeUnit unit) {
                    millis = unit.toMillis(value);
                }
                if (value <= 0 || millis <= 0) millis = 1L;
                return millis;
            } catch (Throwable ignored) {
                return 1L;
            }
        }
        return null;
    }

    static List<String> collectTags(Method method, List<Class<?>> classChain) {
        Set<String> tags = new TreeSet<>();
        if (classChain != null) {
            for (Class<?> cls : classChain) collectTagsFrom(cls, tags);
        }
        collectTagsFrom(method, tags);
        return new ArrayList<>(tags);
    }

    private static void collectTagsFrom(AnnotatedElement element, Set<String> out) {
        if (element == null) return;
        for (Annotation ann : element.getAnnotations()) {
            String simple = ann.annotationType().getSimpleName();
            if ("Tag".equals(simple)) {
                readTagValue(ann, out);
            } else if ("Tags".equals(simple)) {
                try {
                    Object raw = ann.annotationType().getMethod("value").invoke(ann);
                    if (raw instanceof Object[] values) {
                        for (Object item : values) {
                            if (item instanceof Annotation nested) readTagValue(nested, out);
                        }
                    }
                } catch (Throwable ignored) {}
            }
        }
    }

    private static void readTagValue(Annotation tagAnnotation, Set<String> out) {
        try {
            Object raw = tagAnnotation.annotationType().getMethod("value").invoke(tagAnnotation);
            if (raw instanceof String text && !text.isBlank()) out.add(text);
        } catch (Throwable ignored) {}
    }

    static boolean isTempDirAnnotated(AnnotatedElement element) {
        if (element == null) return false;
        for (Annotation ann : element.getAnnotations()) {
            if ("TempDir".equals(ann.annotationType().getSimpleName())) return true;
        }
        return false;
    }

    static boolean requiresInjection(Method method) {
        for (Parameter p : method.getParameters()) {
            if (isTempDirAnnotated(p) || isRepetitionInfoType(p.getType())) return true;
        }
        return false;
    }

    static boolean isRepetitionInfoType(Class<?> type) {
        if (type == null) return false;
        return "org.junit.jupiter.api.RepetitionInfo".equals(type.getName())
            || org.junit.jupiter.api.RepetitionInfo.class.isAssignableFrom(type);
    }

    static Object[] resolveArguments(
        Method method,
        Object[] providedArgs,
        int currentRepetition,
        int totalRepetitions,
        TempDirSupport.Invocation tempDirs
    ) {
        if (!requiresInjection(method)) return providedArgs;
        Parameter[] params = method.getParameters();
        Object[] resolved = new Object[params.length];
        int providedIndex = 0;
        for (int i = 0; i < params.length; i++) {
            Parameter p = params[i];
            if (isTempDirAnnotated(p)) {
                if (tempDirs == null) {
                    throw new IllegalStateException("@TempDir parameter requires a prepared temp directory");
                }
                resolved[i] = tempDirs.parameterValue(i, p.getType());
            } else if (isRepetitionInfoType(p.getType())) {
                int total = totalRepetitions > 0 ? totalRepetitions : 1;
                int current = currentRepetition > 0 ? currentRepetition : 1;
                resolved[i] = new RepetitionInfoImpl(current, total);
            } else {
                if (providedArgs == null || providedIndex >= providedArgs.length) {
                    throw new IllegalArgumentException(
                        "Missing argument at parameter index " + i + " for " + method.getName());
                }
                resolved[i] = providedArgs[providedIndex++];
            }
        }
        if (providedArgs != null && providedIndex != providedArgs.length) {
            throw new IllegalArgumentException("Unused test arguments for " + method.getName());
        }
        return resolved;
    }
}
