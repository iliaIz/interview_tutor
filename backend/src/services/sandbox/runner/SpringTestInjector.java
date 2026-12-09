package com.assessment.sandbox;

import java.lang.annotation.Annotation;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;

/**
 * Reflection injector for Mockito, JacksonTester, and Spring MockMvc test fields.
 */
final class SpringTestInjector {

    private SpringTestInjector() {}

    static void injectLifecycleHelpers(Object testInstance, Class<?> testClass, ClassLoader classLoader) {
        if (testInstance == null) return;
        try {
            org.mockito.junit.jupiter.MockitoExtension.initMocks(testInstance);
        } catch (Throwable ignored) {}
        try {
            org.springframework.boot.test.json.JacksonTester.initFields(testInstance, null);
        } catch (Throwable ignored) {}
        injectMockMvcIfPresent(testInstance, testClass, classLoader);
    }

    private static void injectMockMvcIfPresent(Object testInstance, Class<?> testClass, ClassLoader classLoader) {
        try {
            Field mockMvcField = null;
            for (Field f : testClass.getDeclaredFields()) {
                if ("MockMvc".equals(f.getType().getSimpleName())) {
                    mockMvcField = f;
                    break;
                }
            }
            if (mockMvcField == null) return;

            Class<?> controllerClass = resolveControllerClass(testClass);
            if (controllerClass == null) return;

            Object adviceInstance = resolveAdviceInstance(classLoader);
            Object controllerInst = instantiateController(controllerClass, testClass, testInstance);
            if (controllerInst != null) {
                org.springframework.test.web.servlet.MockMvc mockMvc =
                    new org.springframework.test.web.servlet.MockMvc(controllerInst, adviceInstance);
                mockMvcField.setAccessible(true);
                mockMvcField.set(testInstance, mockMvc);
            }
        } catch (Throwable ignored) {}
    }

    private static Class<?> resolveControllerClass(Class<?> testClass) {
        for (Annotation a : testClass.getAnnotations()) {
            if ("WebMvcTest".equals(a.annotationType().getSimpleName())) {
                try {
                    Class<?>[] ctrls = (Class<?>[]) a.annotationType().getMethod("controllers").invoke(a);
                    if (ctrls.length > 0) return ctrls[0];
                } catch (Exception ignored) {}
            }
        }
        for (Field f : testClass.getDeclaredFields()) {
            if (f.getName().toLowerCase().contains("controller") && !"MockMvc".equals(f.getType().getSimpleName())) {
                return f.getType();
            }
        }
        return null;
    }

    private static Object resolveAdviceInstance(ClassLoader classLoader) {
        String[] candidates = {
            "com.enterprise.web.controller.GlobalProblemDetailsExceptionHandler",
            "com.enterprise.web.exception.CustomerExceptionHandler",
            "com.enterprise.web.exception.GlobalExceptionHandler"
        };
        for (String advName : candidates) {
            try {
                return classLoader.loadClass(advName).getDeclaredConstructor().newInstance();
            } catch (Throwable ignored) {}
        }
        if (classLoader instanceof SandboxClassLoader.MemoryClassLoader mcl) {
            for (String cName : mcl.getByteCodes().keySet()) {
                if (cName.endsWith("ExceptionHandler") || cName.endsWith("Advice") || cName.contains("ProblemDetail")) {
                    try {
                        Class<?> advCls = classLoader.loadClass(cName);
                        if (TestMethodSupport.hasAnnotation(advCls, "RestControllerAdvice")
                            || TestMethodSupport.hasAnnotation(advCls, "ControllerAdvice")) {
                            return advCls.getDeclaredConstructor().newInstance();
                        }
                    } catch (Throwable ignored) {}
                }
            }
        }
        return null;
    }

    private static Object instantiateController(Class<?> controllerClass, Class<?> testClass, Object testInstance)
        throws Exception {
        for (Constructor<?> c : controllerClass.getDeclaredConstructors()) {
            c.setAccessible(true);
            Class<?>[] pTypes = c.getParameterTypes();
            Object[] cArgs = new Object[pTypes.length];
            for (int i = 0; i < pTypes.length; i++) {
                for (Field tf : testClass.getDeclaredFields()) {
                    tf.setAccessible(true);
                    Object val = tf.get(testInstance);
                    if (val != null && pTypes[i].isAssignableFrom(val.getClass())) {
                        cArgs[i] = val;
                        break;
                    }
                }
            }
            try {
                return c.newInstance(cArgs);
            } catch (Exception ignored) {}
        }
        return null;
    }
}
