package com.assessment.sandbox.realclasspath.s3;

import java.io.IOException;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

/**
 * S3 runtime controls (ADR-0009): single Jackson 2.22.1 generation, no Unified EL,
 * Hibernate Validator ParameterMessageInterpolator, standalone MockMvc only,
 * forbidden child bytecode tokens, and Spring/Jackson/Introspector cache cleanup.
 */
final class S3Controls {
    private static final String REQUIRED_JACKSON_JAR = "jackson-databind-2.22.1.jar";
    private static final List<String> FORBIDDEN_BYTECODE_TOKENS = List.of(
        "org/springframework/context/", "ApplicationContext", "webAppContextSetup",
        "SpringApplication", "org/springframework/boot/", "java/net/", "javax/net/",
        "com/sun/net/", "ServerSocket", "HttpServer", "openConnection", "java/net/Socket");

    private S3Controls() {}

    static void validateStartup(ClassLoader loader) {
        List<String> violations = new ArrayList<>();
        boolean jackson2 = classPresent("com.fasterxml.jackson.databind.ObjectMapper", loader);
        boolean jackson3 = classPresent("tools.jackson.databind.ObjectMapper", loader);
        if (!jackson2 || jackson3) {
            violations.add("expected single Jackson generation 2.22.1 (gen2=" + jackson2 + ", gen3=" + jackson3 + ")");
        } else {
            String jar = codeSourceFileName("com.fasterxml.jackson.databind.ObjectMapper", loader);
            if (jar == null || !jar.endsWith(REQUIRED_JACKSON_JAR)) {
                violations.add("unexpected jackson-databind code source: " + jar);
            }
        }
        if (!classPresent("org.hibernate.validator.messageinterpolation.ParameterMessageInterpolator", loader)
                || !classPresent("jakarta.validation.Validator", loader)) {
            violations.add("Hibernate Validator ParameterMessageInterpolator is missing");
        }
        if (classPresent("jakarta.el.ExpressionFactory", loader)) {
            violations.add("Unified EL (jakarta.el.ExpressionFactory) must be absent");
        }
        if (!classPresent("org.springframework.test.web.servlet.setup.MockMvcBuilders", loader)) {
            violations.add("Spring WebMvc standalone MockMvc support is missing");
        }
        if (!classPresent("com.networknt.schema.SchemaRegistry", loader)) {
            violations.add("networknt json-schema-validator is missing");
        }
        if (!classPresent("org.skyscreamer.jsonassert.JSONAssert", loader)) {
            violations.add("JSONAssert is missing");
        }
        if (!classPresent("com.jayway.jsonpath.JsonPath", loader)) {
            violations.add("json-path is missing");
        }
        if (!violations.isEmpty()) {
            throw new IllegalStateException(String.join("; ", violations));
        }
    }

    private static boolean classPresent(String className, ClassLoader loader) {
        try {
            Class.forName(className, false, loader);
            return true;
        } catch (ClassNotFoundException | LinkageError e) {
            return false;
        }
    }

    private static String codeSourceFileName(String className, ClassLoader loader) {
        try {
            Class<?> type = Class.forName(className, false, loader);
            if (type.getProtectionDomain() == null || type.getProtectionDomain().getCodeSource() == null) {
                return null;
            }
            Path path = Path.of(type.getProtectionDomain().getCodeSource().getLocation().toURI());
            Path fileName = path.getFileName();
            return fileName == null ? null : fileName.toString();
        } catch (Throwable t) {
            return null;
        }
    }

    static List<String> scanChildBytecode(Path classesDir) throws IOException {
        List<String> violations = new ArrayList<>();
        List<Path> classFiles;
        try (Stream<Path> stream = Files.walk(classesDir)) {
            classFiles = stream.filter(p -> p.toString().endsWith(".class")).sorted().toList();
        }
        for (Path classFile : classFiles) {
            String text = new String(Files.readAllBytes(classFile), StandardCharsets.ISO_8859_1);
            for (String token : FORBIDDEN_BYTECODE_TOKENS) {
                if (text.contains(token)) {
                    String entry = classesDir.relativize(classFile).toString().replace('\\', '/')
                        + " contains forbidden token '" + token + "'";
                    if (!violations.contains(entry)) violations.add(entry);
                }
            }
        }
        return violations;
    }

    /** Clears Spring/Jackson/Introspector caches keyed on child classes; returns failure codes. */
    static List<String> clearCaches(ClassLoader loader) {
        List<String> failures = new ArrayList<>();
        invokeClearClassLoader(failures, loader, "org.springframework.beans.CachedIntrospectionResults");
        invokeClear(failures, loader, "org.springframework.core.ResolvableType");
        invokeClear(failures, loader, "org.springframework.core.annotation.AnnotationUtils");
        invokeClear(failures, loader, "org.springframework.util.ReflectionUtils");
        try {
            java.beans.Introspector.flushCaches();
        } catch (Throwable t) {
            failures.add("introspector-flush: " + messageOf(t));
        }
        return failures;
    }

    private static void invokeClearClassLoader(List<String> failures, ClassLoader loader, String className) {
        try {
            Class<?> type = Class.forName(className, false, loader);
            Method method = type.getMethod("clearClassLoader", ClassLoader.class);
            method.invoke(null, loader);
        } catch (Throwable t) {
            failures.add("cache-clear:" + className + ": " + messageOf(t));
        }
    }

    private static void invokeClear(List<String> failures, ClassLoader loader, String className) {
        try {
            Class<?> type = Class.forName(className, false, loader);
            Method method = type.getMethod("clearCache");
            method.invoke(null);
        } catch (Throwable t) {
            failures.add("cache-clear:" + className + ": " + messageOf(t));
        }
    }

    private static String messageOf(Throwable t) {
        Throwable cause = t.getCause() != null ? t.getCause() : t;
        String msg = cause.getMessage();
        return msg != null ? msg : cause.getClass().getSimpleName();
    }
}
