package com.assessment.sandbox;

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Discovers and executes top-level JUnit 5 test classes and recursive @Nested hierarchies.
 * Instantiates fresh outer-to-inner class chains per test and propagates @BeforeEach/@AfterEach hooks.
 */
final class NestedTestExecutor {

    private static final long TEST_TIMEOUT_MS = 2500L;

    private NestedTestExecutor() {}

    static void executeAllTestClasses(Map<String, byte[]> byteCodes, TestMethodSupport.RunContext ctx) {
        List<String> sortedClasses = new ArrayList<>(byteCodes.keySet());
        Collections.sort(sortedClasses);

        for (String className : sortedClasses) {
            Class<?> cls;
            try {
                cls = ctx.classLoader.loadClass(className);
            } catch (Throwable ignored) {
                continue;
            }
            if (cls.isSynthetic() || cls.isAnonymousClass() || cls.isLocalClass()
                || cls.getEnclosingClass() != null) {
                continue;
            }
            if (!isTopLevelTestClass(className, cls)) {
                continue;
            }
            if (TestMethodSupport.hasAnnotation(cls, "Disabled")) {
                ctx.res.skippedCount += countTestMethods(cls);
                continue;
            }

            long classStart = System.currentTimeMillis();
            String testSource = ctx.sources.get(className);
            try {
                TestMethodSupport.invokeBeforeOrAfterAll(cls, "BeforeAll");
                try {
                    executeClassHierarchy(Collections.singletonList(cls), testSource, "", ctx);
                } finally {
                    TestMethodSupport.invokeBeforeOrAfterAll(cls, "AfterAll");
                }
            } catch (Throwable t) {
                TestMethodSupport.recordFailure(cls.getSimpleName(), TestMethodSupport.unwrapInvocation(t), ctx.res, classStart);
            }
        }
    }

    private static boolean isTopLevelTestClass(String className, Class<?> cls) {
        if (className.endsWith("Test") || className.contains("Test")) return true;
        for (Method m : cls.getDeclaredMethods()) {
            if (TestMethodSupport.hasAnnotation(m, "Test")
                || TestMethodSupport.hasAnnotation(m, "ParameterizedTest")
                || TestMethodSupport.hasAnnotation(m, "RepeatedTest")
                || TestMethodSupport.hasAnnotation(m, "TestFactory")) {
                return true;
            }
        }
        for (Class<?> nested : cls.getDeclaredClasses()) {
            if (TestMethodSupport.hasAnnotation(nested, "Nested")) return true;
        }
        return false;
    }

    private static boolean isTestMethodCandidate(Method method) {
        if (method.isSynthetic() || method.isBridge()) return false;
        if (TestMethodSupport.hasAnnotation(method, "Test")
            || TestMethodSupport.hasAnnotation(method, "ParameterizedTest")
            || TestMethodSupport.hasAnnotation(method, "RepeatedTest")
            || TestMethodSupport.hasAnnotation(method, "TestFactory")) {
            return true;
        }
        return method.getParameterCount() == 0
            && (method.getName().startsWith("test") || method.getName().endsWith("Test"));
    }

    private static int countTestMethods(Class<?> cls) {
        int count = 0;
        for (Method method : cls.getDeclaredMethods()) {
            if (isTestMethodCandidate(method)) {
                int repeated = TestMethodSupport.getRepeatedCount(method);
                count += repeated > 0 ? repeated : 1;
            }
        }
        for (Class<?> nested : cls.getDeclaredClasses()) {
            if (!nested.isSynthetic() && !nested.isAnonymousClass() && !nested.isLocalClass()
                && TestMethodSupport.hasAnnotation(nested, "Nested")) {
                count += countTestMethods(nested);
            }
        }
        return count;
    }

    private static void executeClassHierarchy(
        List<Class<?>> classChain,
        String topLevelSource,
        String namePrefix,
        TestMethodSupport.RunContext ctx
    ) {
        Class<?> currentClass = classChain.get(classChain.size() - 1);
        if (TestMethodSupport.hasAnnotation(currentClass, "Disabled")) {
            ctx.res.skippedCount += countTestMethods(currentClass);
            return;
        }

        Method[] declaredMethods = currentClass.getDeclaredMethods();
        Arrays.sort(declaredMethods, Comparator.comparing(Method::getName));
        for (Method method : declaredMethods) {
            if (!isTestMethodCandidate(method)) continue;
            if (TestMethodSupport.hasAnnotation(method, "Disabled")) {
                int repeated = TestMethodSupport.getRepeatedCount(method);
                ctx.res.skippedCount += repeated > 0 ? repeated : 1;
                continue;
            }
            executeMethod(classChain, method, topLevelSource, namePrefix, ctx);
        }

        Class<?>[] declaredClasses = currentClass.getDeclaredClasses();
        Arrays.sort(declaredClasses, Comparator.comparing(Class::getName));
        for (Class<?> nested : declaredClasses) {
            if (nested.isSynthetic() || nested.isAnonymousClass() || nested.isLocalClass()) continue;
            if (!TestMethodSupport.hasAnnotation(nested, "Nested")) continue;

            String nestedLabel = TestMethodSupport.getDisplayName(nested);
            if (nestedLabel == null) nestedLabel = nested.getSimpleName();
            String childPrefix = namePrefix.isEmpty() ? nestedLabel : (namePrefix + " > " + nestedLabel);

            List<Class<?>> childChain = new ArrayList<>(classChain);
            childChain.add(nested);
            executeClassHierarchy(childChain, topLevelSource, childPrefix, ctx);
        }
    }

    private static void executeMethod(
        List<Class<?>> classChain,
        Method method,
        String topLevelSource,
        String namePrefix,
        TestMethodSupport.RunContext ctx
    ) {
        boolean isParameterized = TestMethodSupport.hasAnnotation(method, "ParameterizedTest");
        boolean isTestFactory = TestMethodSupport.hasAnnotation(method, "TestFactory");
        int repeatCount = TestMethodSupport.getRepeatedCount(method);
        boolean isAnnotated = TestMethodSupport.hasAnnotation(method, "Test")
            || isParameterized || isTestFactory || repeatCount > 0;
        boolean isNamed = !isAnnotated && method.getParameterCount() == 0
            && (method.getName().startsWith("test") || method.getName().endsWith("Test"));
        if (!isAnnotated && !isNamed) return;

        method.setAccessible(true);
        String displayName = TestMethodSupport.getDisplayName(method);
        String baseLabel = displayName != null ? displayName : method.getName();
        String fullName = namePrefix.isEmpty() ? baseLabel : (namePrefix + " > " + baseLabel);

        if (isTestFactory) {
            TestMethodSupport.executeTestFactoryMethod(classChain, method, fullName, ctx.classLoader, ctx.res, ctx.deadlockDetected);
            return;
        }
        if (isParameterized) {
            List<Object[]> paramSets = ParameterizedSourceResolver.extractParameterSets(method, classChain);
            for (int i = 0; i < paramSets.size(); i++) {
                Object[] pArgs = paramSets.get(i);
                runSingleInvocation(fullName + "[" + (i + 1) + ": " + Arrays.toString(pArgs) + "]",
                    classChain, method, pArgs, 0, 0, ctx);
            }
            return;
        }
        if (repeatCount > 0) {
            for (int rep = 1; rep <= repeatCount; rep++) {
                runSingleInvocation(fullName + " [" + rep + "/" + repeatCount + "]",
                    classChain, method, null, rep, repeatCount, ctx);
            }
            return;
        }

        boolean shouldBlast = !ctx.isMutationPipeline
            && ConcurrencyHarnessGuard.isConcurrencyMethodName(method.getName())
            && !ConcurrencyHarnessGuard.isSelfOrchestratedConcurrency(topLevelSource, method.getName());
        if (shouldBlast) {
            runBlastMethod(fullName, classChain, method, ctx);
            return;
        }
        runSingleInvocation(fullName, classChain, method, null, 0, 0, ctx);
    }

    private static void runSingleInvocation(
        String testName,
        List<Class<?>> classChain,
        Method method,
        Object[] args,
        int currentRepetition,
        int totalRepetitions,
        TestMethodSupport.RunContext ctx
    ) {
        Map<String, Object> testRes = new HashMap<>();
        testRes.put("testName", testName);
        testRes.put("tags", JUnitAnnotations.collectTags(method, classChain));
        long start = System.currentTimeMillis();
        long annotatedTimeoutMs = JUnitAnnotations.resolveTimeoutMs(method, classChain);
        long effectiveTimeoutMs = annotatedTimeoutMs > 0
            ? Math.min(TEST_TIMEOUT_MS, annotatedTimeoutMs)
            : TEST_TIMEOUT_MS;
        TempDirSupport.Invocation tempDirs;
        try {
            tempDirs = TempDirSupport.prepare(method, classChain);
        } catch (Throwable t) {
            TestMethodSupport.recordFailure(testName, t, ctx.res, start);
            return;
        }
        final TempDirSupport.Invocation preparedTempDirs = tempDirs;
        final long deadlineNanos = System.nanoTime() + effectiveTimeoutMs * 1_000_000L;
        ConcurrencyHarnessGuard.ExecutionOutcome outcome;
        try {
            outcome = ConcurrencyHarnessGuard.executeBounded(
                () -> {
                    org.junit.jupiter.api.TimeoutSupport.setDeadlineNanos(deadlineNanos);
                    try {
                        List<TestMethodSupport.LifecycleScope> scopes =
                            TestMethodSupport.instantiateScopeChain(classChain);
                        TempDirSupport.injectFields(scopes, preparedTempDirs);
                        Object inst = scopes.get(scopes.size() - 1).instance;
                        TestMethodSupport.runWithLifecycle(scopes, ctx.classLoader, method,
                            () -> {
                                Object[] invocationArgs = JUnitAnnotations.resolveArguments(
                                    method, args, currentRepetition, totalRepetitions, preparedTempDirs);
                                if (invocationArgs == null) method.invoke(inst);
                                else method.invoke(inst, invocationArgs);
                            });
                    } finally {
                        org.junit.jupiter.api.TimeoutSupport.clear();
                    }
                },
                effectiveTimeoutMs,
                ctx.deadlockDetected
            );
        } catch (Throwable t) {
            outcome = ConcurrencyHarnessGuard.ExecutionOutcome.failed(TestMethodSupport.unwrapInvocation(t));
        }
        TempDirSupport.Audit audit = TempDirSupport.cleanup(preparedTempDirs);
        if (!preparedTempDirs.allDirs.isEmpty()) {
            testRes.put("tempDirAudit", audit.toMap());
        }
        if (audit.cleanupFailure != null && outcome.completed) {
            outcome = ConcurrencyHarnessGuard.ExecutionOutcome.failed(audit.cleanupFailure);
        }
        TestMethodSupport.recordOutcome(testRes, outcome, ctx.res, start, effectiveTimeoutMs);
    }

    private static void runBlastMethod(
        String fullName,
        List<Class<?>> classChain,
        Method method,
        TestMethodSupport.RunContext ctx
    ) {
        long mStart = System.currentTimeMillis();
        List<TestMethodSupport.LifecycleScope> scopes;
        try {
            scopes = TestMethodSupport.instantiateScopeChain(classChain);
            for (TestMethodSupport.LifecycleScope s : scopes) {
                SpringTestInjector.injectLifecycleHelpers(s.instance, s.testClass, ctx.classLoader);
            }
        } catch (Throwable t) {
            TestMethodSupport.recordFailure(fullName, TestMethodSupport.unwrapInvocation(t), ctx.res, mStart);
            return;
        }

        Object inst = scopes.get(scopes.size() - 1).instance;
        Map<String, Object> testRes = new HashMap<>();
        testRes.put("testName", fullName);
        testRes.put("tags", JUnitAnnotations.collectTags(method, classChain));
        try {
            ConcurrencyHarnessGuard.runConcurrencyBlast(
                () -> {
                    for (TestMethodSupport.LifecycleScope s : scopes) {
                        for (Method bm : s.beforeEachMethods) bm.invoke(s.instance);
                    }
                    method.invoke(inst);
                },
                () -> {
                    for (int i = scopes.size() - 1; i >= 0; i--) {
                        for (Method am : scopes.get(i).afterEachMethods) {
                            try { am.invoke(scopes.get(i).instance); } catch (Throwable ignored) {}
                        }
                    }
                },
                ctx.deadlockDetected,
                ctx.raceConditionDetected,
                ctx.concurrentThreadsRan
            );
        } finally {
            try { org.mockito.Mockito.reset(); } catch (Throwable ignored) {}
        }

        testRes.put("status", ctx.deadlockDetected.get() || ctx.raceConditionDetected.get() ? "FAILED" : "PASSED");
        if (ctx.deadlockDetected.get()) {
            testRes.put("failureReason", "Обнаружен взаимный дедлок (Deadlock) между потоками!");
            ctx.res.failedCount++;
            ctx.res.executedTestCount++;
        } else if (ctx.raceConditionDetected.get()) {
            testRes.put("failureReason", "Обнаружена гонка данных (Race Condition) при 100 параллельных потоках!");
            ctx.res.failedCount++;
            ctx.res.executedTestCount++;
        } else {
            ctx.res.passedCount++;
            ctx.res.executedTestCount++;
        }
        testRes.put("durationMs", System.currentTimeMillis() - mStart);
        ctx.res.testResults.add(testRes);
    }
}
