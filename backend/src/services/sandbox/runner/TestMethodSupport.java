package com.assessment.sandbox;

import java.lang.annotation.Annotation;
import java.lang.reflect.AnnotatedElement;
import java.lang.reflect.Constructor;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Stream;

/**
 * Reflection helpers for test execution contexts, @Nested scope instantiation,
 * dynamic test factories, and outer-to-inner @BeforeEach/@AfterEach lifecycle execution.
 */
final class TestMethodSupport {

    private TestMethodSupport() {}

    static final class RunContext {
        final Map<String, String> sources;
        final ClassLoader classLoader;
        final boolean isMutationPipeline;
        final CompilerService.ExecutionResult res;
        final AtomicBoolean deadlockDetected;
        final AtomicBoolean raceConditionDetected;
        final AtomicInteger concurrentThreadsRan;

        RunContext(
            Map<String, String> sources, ClassLoader classLoader, boolean isMutationPipeline,
            CompilerService.ExecutionResult res, AtomicBoolean deadlockDetected,
            AtomicBoolean raceConditionDetected, AtomicInteger concurrentThreadsRan
        ) {
            this.sources = sources;
            this.classLoader = classLoader;
            this.isMutationPipeline = isMutationPipeline;
            this.res = res;
            this.deadlockDetected = deadlockDetected;
            this.raceConditionDetected = raceConditionDetected;
            this.concurrentThreadsRan = concurrentThreadsRan;
        }
    }

    static final class LifecycleScope {
        final Class<?> testClass;
        final Object instance;
        final List<Method> beforeEachMethods;
        final List<Method> afterEachMethods;

        LifecycleScope(Class<?> testClass, Object instance, List<Method> beforeEach, List<Method> afterEach) {
            this.testClass = testClass;
            this.instance = instance;
            this.beforeEachMethods = beforeEach;
            this.afterEachMethods = afterEach;
        }
    }

    static boolean hasAnnotation(AnnotatedElement el, String simpleName) {
        for (Annotation ann : el.getAnnotations()) {
            if (simpleName.equals(ann.annotationType().getSimpleName())) return true;
        }
        return false;
    }

    static String getDisplayName(AnnotatedElement el) {
        for (Annotation ann : el.getAnnotations()) {
            if ("DisplayName".equals(ann.annotationType().getSimpleName())) {
                try {
                    Object val = ann.annotationType().getMethod("value").invoke(ann);
                    if (val instanceof String s && !s.isBlank()) return s;
                } catch (Throwable ignored) {}
            }
        }
        return null;
    }

    static int getRepeatedCount(Method method) {
        for (Annotation ann : method.getAnnotations()) {
            if ("RepeatedTest".equals(ann.annotationType().getSimpleName())) {
                try {
                    Object val = ann.annotationType().getMethod("value").invoke(ann);
                    if (val instanceof Integer count && count > 0) return count;
                } catch (Throwable ignored) {}
                return 1;
            }
        }
        return 0;
    }

    static List<Method> collectLifecycleMethods(Class<?> cls, String primaryAnn, String legacyAnn) {
        Method[] declared = cls.getDeclaredMethods();
        Arrays.sort(declared, Comparator.comparing(Method::getName));
        List<Method> methods = new ArrayList<>();
        for (Method m : declared) {
            if (hasAnnotation(m, primaryAnn) || hasAnnotation(m, legacyAnn)) {
                m.setAccessible(true);
                methods.add(m);
            }
        }
        return methods;
    }

    static List<LifecycleScope> instantiateScopeChain(List<Class<?>> classChain) throws Throwable {
        List<LifecycleScope> scopes = new ArrayList<>(classChain.size());
        Object parentInst = null;
        Class<?> parentClass = null;

        for (Class<?> cls : classChain) {
            Object instance = instantiateSingle(cls, parentClass, parentInst);
            List<Method> beforeEach = collectLifecycleMethods(cls, "BeforeEach", "Before");
            List<Method> afterEach = collectLifecycleMethods(cls, "AfterEach", "After");
            scopes.add(new LifecycleScope(cls, instance, beforeEach, afterEach));
            parentInst = instance;
            parentClass = cls;
        }
        return scopes;
    }

    private static Object instantiateSingle(Class<?> cls, Class<?> parentClass, Object parentInst) throws Throwable {
        try {
            if (parentInst == null || Modifier.isStatic(cls.getModifiers())) {
                Constructor<?> ctor = cls.getDeclaredConstructor();
                ctor.setAccessible(true);
                return ctor.newInstance();
            }
            try {
                Constructor<?> ctor = cls.getDeclaredConstructor(parentClass);
                ctor.setAccessible(true);
                return ctor.newInstance(parentInst);
            } catch (NoSuchMethodException e) {
                for (Constructor<?> c : cls.getDeclaredConstructors()) {
                    Class<?>[] params = c.getParameterTypes();
                    if (params.length == 1 && params[0].isAssignableFrom(parentClass)) {
                        c.setAccessible(true);
                        return c.newInstance(parentInst);
                    }
                }
                throw e;
            }
        } catch (InvocationTargetException ite) {
            throw ite.getCause() != null ? ite.getCause() : ite;
        }
    }

    static void runWithLifecycle(
        List<LifecycleScope> scopes,
        ClassLoader classLoader,
        ConcurrencyHarnessGuard.ThrowingRunnable testBody
    ) throws Throwable {
        runWithLifecycle(scopes, classLoader, null, testBody);
    }

    static void runWithLifecycle(
        List<LifecycleScope> scopes,
        ClassLoader classLoader,
        Method testMethod,
        ConcurrencyHarnessGuard.ThrowingRunnable testBody
    ) throws Throwable {
        Throwable primaryError = null;
        try { org.mockito.Mockito.reset(); } catch (Throwable ignored) {}
        try {
            org.junit.jupiter.api.TimeoutSupport.check();
            try { org.mockito.Mockito.ensureSession(); } catch (Throwable ignored) {}
            for (LifecycleScope scope : scopes) {
                SpringTestInjector.injectLifecycleHelpers(scope.instance, scope.testClass, classLoader);
            }
            org.mockito.junit.jupiter.MockitoSettings methodSettings =
                testMethod != null ? testMethod.getAnnotation(org.mockito.junit.jupiter.MockitoSettings.class) : null;
            if (methodSettings != null) {
                org.mockito.Mockito.beginSession(methodSettings.strictness());
            }
            for (LifecycleScope scope : scopes) {
                for (Method bm : scope.beforeEachMethods) {
                    org.junit.jupiter.api.TimeoutSupport.check();
                    bm.invoke(scope.instance);
                }
            }
            org.junit.jupiter.api.TimeoutSupport.check();
            testBody.run();
            org.junit.jupiter.api.TimeoutSupport.check();
        } catch (Throwable t) {
            primaryError = unwrapInvocation(t);
        } finally {
            for (int i = scopes.size() - 1; i >= 0; i--) {
                LifecycleScope scope = scopes.get(i);
                for (Method am : scope.afterEachMethods) {
                    if (primaryError == null) {
                        try {
                            org.junit.jupiter.api.TimeoutSupport.check();
                        } catch (Throwable timeout) {
                            primaryError = unwrapInvocation(timeout);
                        }
                    }
                    try {
                        am.invoke(scope.instance);
                    } catch (Throwable t) {
                        if (primaryError == null) {
                            primaryError = unwrapInvocation(t);
                        }
                    }
                }
            }
            try {
                org.mockito.Mockito.validateMockitoUsage();
            } catch (Throwable t) {
                if (primaryError == null) {
                    primaryError = unwrapInvocation(t);
                }
            }
            try {
                org.mockito.Mockito.finishSession();
            } catch (Throwable t) {
                if (primaryError == null) {
                    primaryError = unwrapInvocation(t);
                }
            }
            try { org.mockito.Mockito.reset(); } catch (Throwable ignored) {}
        }
        if (primaryError != null) {
            throw primaryError;
        }
    }

    static Throwable unwrapInvocation(Throwable t) {
        Throwable cur = t;
        while (cur instanceof InvocationTargetException && cur.getCause() != null) {
            cur = cur.getCause();
        }
        return cur;
    }

    static void invokeBeforeOrAfterAll(Class<?> testClass, String annotationSimpleName) throws Throwable {
        Method[] declared = testClass.getDeclaredMethods();
        Arrays.sort(declared, Comparator.comparing(Method::getName));
        for (Method m : declared) {
            if (Modifier.isStatic(m.getModifiers()) && hasAnnotation(m, annotationSimpleName)) {
                m.setAccessible(true);
                try {
                    m.invoke(null);
                } catch (InvocationTargetException ite) {
                    throw ite.getCause() != null ? ite.getCause() : ite;
                }
            }
        }
    }

    static void executeTestFactoryMethod(
        List<Class<?>> classChain,
        Method method,
        String testDisplayName,
        ClassLoader classLoader,
        CompilerService.ExecutionResult res,
        AtomicBoolean deadlockDetected
    ) {
        long mStart = System.currentTimeMillis();
        try {
            List<LifecycleScope> scopes = instantiateScopeChain(classChain);
            Object inst = scopes.get(scopes.size() - 1).instance;
            method.setAccessible(true);
            Object result = method.invoke(inst);
            List<org.junit.jupiter.api.DynamicTest> tests = new ArrayList<>();
            collectDynamicTests(result, tests);
            for (org.junit.jupiter.api.DynamicTest dt : tests) {
                Map<String, Object> testRes = new HashMap<>();
                testRes.put("testName", testDisplayName + " -> " + dt.getDisplayName());
                long dtStart = System.currentTimeMillis();
                ConcurrencyHarnessGuard.ExecutionOutcome outcome = ConcurrencyHarnessGuard.executeBounded(
                    () -> runWithLifecycle(scopes, classLoader, method, () -> dt.getExecutable().execute()),
                    2500L, deadlockDetected
                );
                recordOutcome(testRes, outcome, res, dtStart);
            }
        } catch (Throwable t) {
            recordFailure(testDisplayName, unwrapInvocation(t), res, mStart);
        }
    }

    static boolean isAssumptionAborted(Throwable error) {
        Throwable cur = error;
        int guard = 0;
        while (cur != null && guard++ < 32) {
            String name = cur.getClass().getSimpleName();
            if ("TestAbortedException".equals(name) || "AssumptionViolatedException".equals(name)) {
                return true;
            }
            cur = cur.getCause();
        }
        return false;
    }

    private static String failureTypeOf(Throwable error) {
        if (error == null) return "UNKNOWN";
        String name = error.getClass().getSimpleName();
        return name == null || name.isBlank() ? error.getClass().getName() : name;
    }

    static void recordFailure(String testName, Throwable error, CompilerService.ExecutionResult res, long startMs) {
        Map<String, Object> testRes = new HashMap<>();
        testRes.put("testName", testName);
        String msg = error != null && error.getMessage() != null
            ? error.getMessage()
            : (error != null ? error.getClass().getSimpleName() : "Unknown failure");
        testRes.put("failureReason", msg.replace("\"", "'").replace("\n", " ").replace("\r", " "));
        if (isAssumptionAborted(error)) {
            testRes.put("status", "ABORTED");
            res.abortedCount++;
        } else {
            testRes.put("status", "FAILED");
            testRes.put("failureType", failureTypeOf(error));
            res.failedCount++;
            res.executedTestCount++;
        }
        testRes.put("durationMs", System.currentTimeMillis() - startMs);
        res.testResults.add(testRes);
    }

    static void recordOutcome(
        Map<String, Object> testRes,
        ConcurrencyHarnessGuard.ExecutionOutcome outcome,
        CompilerService.ExecutionResult res,
        long startMs
    ) {
        recordOutcome(testRes, outcome, res, startMs, 2500L);
    }

    static void recordOutcome(
        Map<String, Object> testRes,
        ConcurrencyHarnessGuard.ExecutionOutcome outcome,
        CompilerService.ExecutionResult res,
        long startMs,
        long timeoutMs
    ) {
        if (outcome.timedOut || org.junit.jupiter.api.TimeoutSupport.isCooperativeTimeout(outcome.error)) {
            testRes.put("status", "FAILED");
            testRes.put("failureType", "TIMEOUT");
            testRes.put("failureReason", timeoutMessage(timeoutMs));
            res.failedCount++;
            res.executedTestCount++;
        } else if (outcome.error != null) {
            String msg = outcome.error.getMessage() != null
                ? outcome.error.getMessage() : outcome.error.getClass().getSimpleName();
            testRes.put("failureReason", msg.replace("\"", "'").replace("\n", " ").replace("\r", " "));
            if (isAssumptionAborted(outcome.error)) {
                testRes.put("status", "ABORTED");
                res.abortedCount++;
            } else {
                testRes.put("status", "FAILED");
                testRes.put("failureType", failureTypeOf(outcome.error));
                res.failedCount++;
                res.executedTestCount++;
            }
        } else if (outcome.completed) {
            testRes.put("status", "PASSED");
            res.passedCount++;
            res.executedTestCount++;
        } else {
            testRes.put("status", "FAILED");
            testRes.put("failureType", "UNKNOWN");
            testRes.put("failureReason", "Тест не завершился успешно.");
            res.failedCount++;
            res.executedTestCount++;
        }
        testRes.put("durationMs", System.currentTimeMillis() - startMs);
        res.testResults.add(testRes);
    }

    private static String timeoutMessage(long timeoutMs) {
        long effective = timeoutMs > 0 ? timeoutMs : 2500L;
        return "Превышен лимит времени выполнения (" + effective + "ms) / Execution timeout (" + effective + "ms)";
    }

    private static void collectDynamicTests(Object obj, List<org.junit.jupiter.api.DynamicTest> list) {
        if (obj == null) return;
        if (obj instanceof org.junit.jupiter.api.DynamicTest dt) list.add(dt);
        else if (obj instanceof org.junit.jupiter.api.DynamicContainer dc) {
            for (org.junit.jupiter.api.DynamicNode child : dc.getChildren()) collectDynamicTests(child, list);
        } else if (obj instanceof Stream<?> s) s.forEach(item -> collectDynamicTests(item, list));
        else if (obj instanceof Iterable<?> iter) {
            for (Object item : iter) collectDynamicTests(item, list);
        }
    }
}
