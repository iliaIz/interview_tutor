package com.assessment.sandbox;

import java.lang.management.ManagementFactory;
import java.lang.management.ThreadMXBean;
import java.lang.reflect.InvocationTargetException;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Bounded concurrency execution guard and self-orchestration detector.
 * Prevents 100-thread outer blast explosion on ExecutorService/CyclicBarrier tests
 * and reaps hung or deadlocked virtual/platform test tasks via Future.cancel(true).
 */
final class ConcurrencyHarnessGuard {

    private static final int BLAST_THREADS = 100;
    private static final long BLAST_TIMEOUT_MS = 2000L;
    private static final long REAP_GRACE_MS = 50L;
    private static final List<String> SELF_ORCHESTRATION_TOKENS = List.of(
        "ExecutorService", "Executors.", "CyclicBarrier",
        "CountDownLatch", "Thread.ofVirtual(", "StructuredTaskScope"
    );

    private ConcurrencyHarnessGuard() {}

    static final class ExecutionOutcome {
        final boolean completed;
        final boolean timedOut;
        final Throwable error;

        private ExecutionOutcome(boolean completed, boolean timedOut, Throwable error) {
            this.completed = completed;
            this.timedOut = timedOut;
            this.error = error;
        }

        static ExecutionOutcome passed() { return new ExecutionOutcome(true, false, null); }
        static ExecutionOutcome failed(Throwable error) { return new ExecutionOutcome(false, false, error); }
        static ExecutionOutcome timedOut() { return new ExecutionOutcome(false, true, null); }
    }

    static boolean isConcurrencyMethodName(String methodName) {
        if (methodName == null) return false;
        String lower = methodName.toLowerCase();
        return lower.contains("concurrent") || lower.contains("stress") || lower.contains("parallel")
            || (lower.contains("race") && !lower.contains("grace") && !lower.contains("trace"))
            || lower.contains("multithread") || lower.contains("highload") || lower.contains("throughput");
    }

    static boolean isSelfOrchestratedConcurrency(String testSource, String methodName) {
        if (testSource == null || testSource.isEmpty()) return false;
        String stripped = stripCommentsAndStrings(testSource);
        String methodSlice = extractMethodBody(stripped, methodName);
        return containsOrchestrationToken(methodSlice) || containsOrchestrationToken(stripped);
    }

    static String stripCommentsAndStrings(String source) {
        StringBuilder sb = new StringBuilder(source.length());
        int len = source.length();
        for (int i = 0; i < len; i++) {
            char c = source.charAt(i);
            if (c == '/' && i + 1 < len && source.charAt(i + 1) == '/') {
                i += 2;
                while (i < len && source.charAt(i) != '\n') i++;
                sb.append('\n');
                continue;
            }
            if (c == '/' && i + 1 < len && source.charAt(i + 1) == '*') {
                i += 2;
                while (i + 1 < len && !(source.charAt(i) == '*' && source.charAt(i + 1) == '/')) i++;
                i++;
                sb.append(' ');
                continue;
            }
            if (c == '"' || c == '\'') {
                char quote = c;
                for (i++; i < len; i++) {
                    if (source.charAt(i) == '\\') { i++; continue; }
                    if (source.charAt(i) == quote) break;
                }
                sb.append(' ');
                continue;
            }
            sb.append(c);
        }
        return sb.toString();
    }

    private static boolean containsOrchestrationToken(String source) {
        if (source == null || source.isEmpty()) return false;
        for (String token : SELF_ORCHESTRATION_TOKENS) {
            if (source.contains(token)) return true;
        }
        return false;
    }

    private static String extractMethodBody(String source, String methodName) {
        if (methodName == null || methodName.isEmpty()) return null;
        int idx = source.indexOf(methodName + "(");
        if (idx == -1) return null;
        int openBrace = source.indexOf('{', idx);
        if (openBrace == -1) return null;

        int depth = 0;
        for (int i = openBrace; i < source.length(); i++) {
            char c = source.charAt(i);
            if (c == '{') depth++;
            else if (c == '}') {
                depth--;
                if (depth == 0) return source.substring(openBrace, i + 1);
            }
        }
        return null;
    }

    static ExecutionOutcome executeBounded(
        ThrowingRunnable task,
        long timeoutMs,
        AtomicBoolean deadlockDetected
    ) {
        // Intentionally avoid try-with-resources close() so uninterruptible loops do not block reap.
        ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor();
        Future<Throwable> future = executor.submit(() -> {
            try {
                task.run();
                return null;
            } catch (Throwable t) {
                return unwrap(t);
            }
        });

        try {
            Throwable err = future.get(timeoutMs, TimeUnit.MILLISECONDS);
            return err == null ? ExecutionOutcome.passed() : ExecutionOutcome.failed(err);
        } catch (TimeoutException te) {
            detectDeadlock(deadlockDetected);
            future.cancel(true);
            executor.shutdownNow();
            awaitTerminationQuietly(executor);
            return ExecutionOutcome.timedOut();
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
            future.cancel(true);
            executor.shutdownNow();
            return ExecutionOutcome.failed(ie);
        } catch (Throwable t) {
            return ExecutionOutcome.failed(unwrap(t));
        } finally {
            executor.shutdownNow();
        }
    }

    static void runConcurrencyBlast(
        ThrowingRunnable beforeEachAndTest,
        Runnable afterEachTeardown,
        AtomicBoolean deadlockDetected,
        AtomicBoolean raceConditionDetected,
        AtomicInteger concurrentThreadsRan
    ) {
        concurrentThreadsRan.set(BLAST_THREADS);
        ExecutorService executor = Executors.newFixedThreadPool(BLAST_THREADS);
        CountDownLatch startGate = new CountDownLatch(1);
        CountDownLatch endGate = new CountDownLatch(BLAST_THREADS);
        AtomicInteger errors = new AtomicInteger(0);

        for (int i = 0; i < BLAST_THREADS; i++) {
            executor.submit(() -> {
                try {
                    startGate.await();
                    beforeEachAndTest.run();
                } catch (Throwable t) {
                    errors.incrementAndGet();
                } finally {
                    try { afterEachTeardown.run(); } catch (Throwable ignored) {}
                    endGate.countDown();
                }
            });
        }

        startGate.countDown();
        try {
            if (!endGate.await(BLAST_TIMEOUT_MS, TimeUnit.MILLISECONDS)) {
                detectDeadlock(deadlockDetected);
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } finally {
            executor.shutdownNow();
            awaitTerminationQuietly(executor);
        }

        if (errors.get() > 0) raceConditionDetected.set(true);
    }

    private static Throwable unwrap(Throwable t) {
        Throwable cur = t;
        while ((cur instanceof InvocationTargetException || cur instanceof ExecutionException)
            && cur.getCause() != null) {
            cur = cur.getCause();
        }
        return cur;
    }

    private static void detectDeadlock(AtomicBoolean deadlockDetected) {
        try {
            ThreadMXBean threadBean = ManagementFactory.getThreadMXBean();
            long[] deadlocked = threadBean.findDeadlockedThreads();
            if (deadlocked != null && deadlocked.length > 0) deadlockDetected.set(true);
        } catch (Throwable ignored) {}
    }

    private static void awaitTerminationQuietly(ExecutorService executor) {
        try {
            executor.awaitTermination(REAP_GRACE_MS, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    @FunctionalInterface
    interface ThrowingRunnable {
        void run() throws Throwable;
    }
}
