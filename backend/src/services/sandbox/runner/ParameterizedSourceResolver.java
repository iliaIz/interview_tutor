package com.assessment.sandbox;

import java.lang.annotation.Annotation;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * Extracts and converts JUnit 5 @ParameterizedTest arguments from
 * @ValueSource, @CsvSource, and @MethodSource providers.
 */
final class ParameterizedSourceResolver {

    private ParameterizedSourceResolver() {}

    static List<Object[]> extractParameterSets(Method method, List<Class<?>> classChain) {
        List<Object[]> paramSets = new ArrayList<>();
        Class<?>[] paramTypes = method.getParameterTypes();
        if (paramTypes.length == 0) return paramSets;
        for (Annotation ann : method.getAnnotations()) {
            String annName = ann.annotationType().getSimpleName();
            if ("ValueSource".equals(annName)) extractValueSource(ann, paramTypes[0], paramSets);
            else if ("CsvSource".equals(annName)) extractCsvSource(ann, paramTypes, paramSets);
            else if ("MethodSource".equals(annName)) extractMethodSource(ann, method, classChain, paramTypes.length, paramSets);
        }
        return paramSets;
    }

    private static void extractValueSource(Annotation ann, Class<?> targetType, List<Object[]> paramSets) {
        try {
            String[] strings = (String[]) ann.annotationType().getMethod("strings").invoke(ann);
            if (strings != null) for (String s : strings) paramSets.add(new Object[]{ convertArg(s, targetType) });
            int[] ints = (int[]) ann.annotationType().getMethod("ints").invoke(ann);
            if (ints != null) for (int i : ints) paramSets.add(new Object[]{ i });
            double[] doubles = (double[]) ann.annotationType().getMethod("doubles").invoke(ann);
            if (doubles != null) for (double d : doubles) paramSets.add(new Object[]{ d });
            long[] longs = (long[]) ann.annotationType().getMethod("longs").invoke(ann);
            if (longs != null) for (long l : longs) paramSets.add(new Object[]{ l });
            boolean[] booleans = (boolean[]) ann.annotationType().getMethod("booleans").invoke(ann);
            if (booleans != null) for (boolean b : booleans) paramSets.add(new Object[]{ b });
        } catch (Throwable ignored) {}
    }

    private static void extractCsvSource(Annotation ann, Class<?>[] paramTypes, List<Object[]> paramSets) {
        try {
            String[] rows = (String[]) ann.annotationType().getMethod("value").invoke(ann);
            char delim = (char) ann.annotationType().getMethod("delimiter").invoke(ann);
            String delimRegex = Pattern.quote(String.valueOf(delim));
            if (rows == null) return;
            for (String row : rows) {
                String[] tokens = row.split(delimRegex);
                Object[] args = new Object[paramTypes.length];
                for (int i = 0; i < paramTypes.length; i++) {
                    String tok = i < tokens.length ? tokens[i].trim().replaceAll("^['\"]|['\"]$", "") : "";
                    args[i] = convertArg(tok, paramTypes[i]);
                }
                paramSets.add(args);
            }
        } catch (Throwable ignored) {}
    }

    private static void extractMethodSource(
        Annotation ann, Method testMethod, List<Class<?>> classChain, int paramCount, List<Object[]> paramSets
    ) {
        try {
            String[] names = (String[]) ann.annotationType().getMethod("value").invoke(ann);
            String factoryName = (names != null && names.length > 0 && !names[0].isBlank())
                ? names[0] : testMethod.getName();
            Method provider = findProviderMethod(classChain, factoryName);
            if (provider == null) return;
            provider.setAccessible(true);
            Object raw = provider.invoke(null);
            Collection<?> items = null;
            if (raw instanceof Stream<?> s) items = s.toList();
            else if (raw instanceof Collection<?> c) items = c;
            else if (raw instanceof Iterable<?> it) {
                List<Object> tmp = new ArrayList<>();
                for (Object item : it) tmp.add(item);
                items = tmp;
            }
            if (items == null) return;
            for (Object item : items) {
                if (paramCount == 1 && !(item instanceof Object[])) paramSets.add(new Object[]{ item });
                else if (item instanceof Object[] arr) paramSets.add(arr);
            }
        } catch (Throwable ignored) {}
    }

    private static Method findProviderMethod(List<Class<?>> classChain, String factoryName) {
        for (int i = classChain.size() - 1; i >= 0; i--) {
            try {
                return classChain.get(i).getDeclaredMethod(factoryName);
            } catch (NoSuchMethodException ignored) {}
        }
        return null;
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private static Object convertArg(String val, Class<?> targetType) {
        if (targetType == String.class) return val;
        if (targetType == int.class || targetType == Integer.class) {
            try { return Integer.parseInt(val); } catch (Exception e) { return 0; }
        }
        if (targetType == long.class || targetType == Long.class) {
            try { return Long.parseLong(val); } catch (Exception e) { return 0L; }
        }
        if (targetType == double.class || targetType == Double.class) {
            try { return Double.parseDouble(val); } catch (Exception e) { return 0.0; }
        }
        if (targetType == float.class || targetType == Float.class) {
            try { return Float.parseFloat(val); } catch (Exception e) { return 0.0f; }
        }
        if (targetType == boolean.class || targetType == Boolean.class) return Boolean.parseBoolean(val);
        if ("java.math.BigDecimal".equals(targetType.getName())) {
            try { return new java.math.BigDecimal(val); } catch (Exception e) { return java.math.BigDecimal.ZERO; }
        }
        if (targetType.isEnum()) {
            try { return Enum.valueOf((Class<Enum>) targetType, val); } catch (Exception ignored) {}
        }
        return val;
    }
}
