package com.assessment.sandbox.realclasspath.common;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.engine.JupiterTestEngine;
import org.junit.platform.engine.CancellationToken;
import org.junit.platform.engine.TestExecutionResult;
import org.junit.platform.engine.discovery.DiscoverySelectors;
import org.junit.platform.launcher.Launcher;
import org.junit.platform.launcher.LauncherDiscoveryRequest;
import org.junit.platform.launcher.LauncherExecutionRequest;
import org.junit.platform.launcher.TestExecutionListener;
import org.junit.platform.launcher.TestIdentifier;
import org.junit.platform.launcher.core.LauncherConfig;
import org.junit.platform.launcher.core.LauncherDiscoveryRequestBuilder;
import org.junit.platform.launcher.core.LauncherExecutionRequestBuilder;
import org.junit.platform.launcher.core.LauncherFactory;

/**
 * S1 real JUnit Platform launcher: auto-registration disabled, explicit Jupiter engine,
 * direct selectClass discovery, CancellationToken wired to a 2500ms watchdog and fail-fast,
 * junit.platform.execution.memory.cleanup.enabled=true.
 */
public final class BridgeJUnitRunner implements AutoCloseable {

    public static final long DEFAULT_TIMEOUT_MS = 2500L;
    public static final String TIMEOUT_MESSAGE =
        "Превышен лимит времени выполнения (2500ms) / Execution timeout (2500ms)";
    public static final String TIMEOUT_TYPE = "TIMEOUT";

    public static final class Outcome {
        public String uniqueId;
        public String testName;
        public String status;
        public String failureReason;
        public String failureType;
        public long durationMs;
    }

    public static final class RunResult {
        public final List<Outcome> outcomes = new ArrayList<>();
        public int skippedCount;
        public boolean timedOut;

        int passedCount() {
            int n = 0;
            for (Outcome o : outcomes) if ("PASSED".equals(o.status)) n++;
            return n;
        }

        int failedCount() {
            int n = 0;
            for (Outcome o : outcomes) if ("FAILED".equals(o.status)) n++;
            return n;
        }

        int abortedCount() {
            int n = 0;
            for (Outcome o : outcomes) if ("ABORTED".equals(o.status)) n++;
            return n;
        }
    }

    private final Launcher launcher;
    private final ScheduledThreadPoolExecutor watchdogExecutor;
    private final long timeoutMs;
    private final String timeoutLabel;

    public BridgeJUnitRunner(long timeoutMs, String watchdogThreadName, String timeoutLabel) {
        this.timeoutMs = timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;
        this.timeoutLabel = timeoutLabel != null ? timeoutLabel : "TIMEOUT";
        LauncherConfig config = LauncherConfig.builder()
            .enableTestEngineAutoRegistration(false)
            .enableLauncherSessionListenerAutoRegistration(false)
            .enableLauncherDiscoveryListenerAutoRegistration(false)
            .enablePostDiscoveryFilterAutoRegistration(false)
            .enableTestExecutionListenerAutoRegistration(false)
            .addTestEngines(new JupiterTestEngine())
            .build();
        this.launcher = LauncherFactory.create(config);
        ScheduledThreadPoolExecutor executor = new ScheduledThreadPoolExecutor(1, r -> {
            Thread t = new Thread(r, watchdogThreadName);
            t.setDaemon(true);
            return t;
        });
        executor.setRemoveOnCancelPolicy(true);
        executor.setExecuteExistingDelayedTasksAfterShutdownPolicy(false);
        this.watchdogExecutor = executor;
    }

    public RunResult run(List<Class<?>> testClasses) {
        RunResult aggregate = new RunResult();
        for (Class<?> cls : testClasses) {
            if (aggregate.failedCount() > 0) break;
            RunResult one = runSingle(cls);
            aggregate.outcomes.addAll(one.outcomes);
            aggregate.skippedCount += one.skippedCount;
            aggregate.timedOut = aggregate.timedOut || one.timedOut;
        }
        return aggregate;
    }

    private RunResult runSingle(Class<?> testClass) {
        RunResult result = new RunResult();
        CancellationToken token = CancellationToken.create();
        AtomicBoolean watchdogFired = new AtomicBoolean(false);
        AtomicReference<String> runningUniqueId = new AtomicReference<>();
        AtomicReference<String> runningDisplayName = new AtomicReference<>();
        AtomicReference<String> timedOutUniqueId = new AtomicReference<>();
        AtomicReference<String> timedOutDisplayName = new AtomicReference<>();
        Map<String, Long> startNanos = new ConcurrentHashMap<>();
        List<Outcome> outcomes = Collections.synchronizedList(new ArrayList<>());
        List<Outcome> containerFailures = Collections.synchronizedList(new ArrayList<>());
        AtomicInteger skipped = new AtomicInteger();

        TestExecutionListener listener = new TestExecutionListener() {
            @Override
            public void executionStarted(TestIdentifier identifier) {
                if (!identifier.isTest()) return;
                startNanos.put(identifier.getUniqueId(), System.nanoTime());
                runningUniqueId.set(identifier.getUniqueId());
                runningDisplayName.set(identifier.getDisplayName());
            }

            @Override
            public void executionFinished(TestIdentifier identifier, TestExecutionResult testResult) {
                if (!identifier.isTest()) {
                    if (testResult.getStatus() == TestExecutionResult.Status.FAILED) {
                        Throwable error = testResult.getThrowable().orElse(null);
                        if (error != null && !isCancellationMessage(error)) {
                            Outcome container = new Outcome();
                            container.uniqueId = identifier.getUniqueId();
                            container.testName = identifier.getDisplayName();
                            fillFailure(container, error);
                            containerFailures.add(container);
                        }
                    }
                    return;
                }
                String uid = identifier.getUniqueId();
                Long start = startNanos.remove(uid);
                long duration = start != null ? Math.max(0L, (System.nanoTime() - start) / 1_000_000L) : 0L;
                runningUniqueId.compareAndSet(uid, null);
                runningDisplayName.compareAndSet(identifier.getDisplayName(), null);

                Outcome outcome = new Outcome();
                outcome.uniqueId = uid;
                outcome.testName = identifier.getDisplayName();
                outcome.durationMs = duration;
                TestExecutionResult.Status status = testResult.getStatus();
                if (status == TestExecutionResult.Status.SUCCESSFUL) {
                    outcome.status = "PASSED";
                } else if (status == TestExecutionResult.Status.ABORTED) {
                    mapAborted(outcome, testResult.getThrowable().orElse(null));
                } else {
                    Throwable error = testResult.getThrowable().orElse(null);
                    if (isAssumptionAborted(error)) {
                        mapAborted(outcome, error);
                    } else {
                        fillFailure(outcome, error);
                        token.cancel();
                    }
                }
                outcomes.add(outcome);
            }

            @Override
            public void executionSkipped(TestIdentifier identifier, String reason) {
                if (identifier.isTest()) skipped.incrementAndGet();
            }
        };

        LauncherDiscoveryRequest discovery = LauncherDiscoveryRequestBuilder.request()
            .selectors(DiscoverySelectors.selectClass(testClass))
            .configurationParameter("junit.platform.execution.memory.cleanup.enabled", "true")
            .build();
        LauncherExecutionRequest execution = LauncherExecutionRequestBuilder
            .executionRequest(discovery)
            .cancellationToken(token)
            .listeners(listener)
            .build();

        ScheduledFuture<?> watchdog = watchdogExecutor.schedule(() -> {
            if (watchdogFired.compareAndSet(false, true)) {
                timedOutUniqueId.set(runningUniqueId.get());
                timedOutDisplayName.set(runningDisplayName.get());
                token.cancel();
            }
        }, timeoutMs, TimeUnit.MILLISECONDS);
        try {
            launcher.execute(execution);
        } finally {
            watchdog.cancel(false);
        }

        String timeoutId = timedOutUniqueId.get();
        boolean attributed = false;
        if (timeoutId != null) {
            synchronized (outcomes) {
                for (Outcome outcome : outcomes) {
                    if (timeoutId.equals(outcome.uniqueId) && "PASSED".equals(outcome.status)) {
                        outcome.status = "FAILED";
                        outcome.failureType = TIMEOUT_TYPE;
                        outcome.failureReason = TIMEOUT_MESSAGE;
                        attributed = true;
                    } else if (timeoutId.equals(outcome.uniqueId)) {
                        attributed = true;
                    }
                }
            }
        }
        if (timeoutId != null && !attributed) {
            Outcome synthetic = new Outcome();
            synthetic.testName = timedOutDisplayName.get() != null ? timedOutDisplayName.get() : timeoutLabel;
            synthetic.status = "FAILED";
            synthetic.failureType = TIMEOUT_TYPE;
            synthetic.failureReason = TIMEOUT_MESSAGE;
            synthetic.durationMs = timeoutMs;
            outcomes.add(synthetic);
            attributed = true;
        }
        if (watchdogFired.get() && !attributed && outcomes.isEmpty() && skipped.get() > 0) {
            Outcome synthetic = new Outcome();
            synthetic.testName = timeoutLabel;
            synthetic.status = "FAILED";
            synthetic.failureType = TIMEOUT_TYPE;
            synthetic.failureReason = TIMEOUT_MESSAGE;
            synthetic.durationMs = timeoutMs;
            outcomes.add(synthetic);
        }
        if (attributed) result.timedOut = true;

        boolean anyFailed = false;
        synchronized (outcomes) {
            for (Outcome outcome : outcomes) {
                if ("FAILED".equals(outcome.status)) anyFailed = true;
            }
            result.outcomes.addAll(outcomes);
        }
        if (!anyFailed) {
            synchronized (containerFailures) {
                if (!containerFailures.isEmpty()) {
                    Outcome container = containerFailures.get(0);
                    if (result.outcomes.isEmpty() && container.testName != null) {
                        container.status = "FAILED";
                        result.outcomes.add(container);
                    } else {
                        for (Outcome outcome : result.outcomes) {
                            if ("PASSED".equals(outcome.status)) {
                                outcome.status = "FAILED";
                                outcome.failureType = container.failureType;
                                outcome.failureReason = container.failureReason;
                                break;
                            }
                        }
                        if (result.outcomes.stream().noneMatch(o -> "FAILED".equals(o.status))) {
                            container.status = "FAILED";
                            result.outcomes.add(container);
                        }
                    }
                }
            }
        }
        result.skippedCount = skipped.get();
        return result;
    }

    private static void mapAborted(Outcome outcome, Throwable error) {
        outcome.status = "ABORTED";
        String msg = error != null
            ? (error.getMessage() != null ? error.getMessage() : simpleName(error))
            : "aborted";
        outcome.failureReason = sanitize(msg);
    }

    private static void fillFailure(Outcome outcome, Throwable error) {
        outcome.status = "FAILED";
        if (error == null) {
            outcome.failureType = "UNKNOWN";
            outcome.failureReason = "Unknown failure";
            return;
        }
        outcome.failureType = simpleName(error);
        String msg = error.getMessage() != null ? error.getMessage() : simpleName(error);
        outcome.failureReason = sanitize(msg);
    }

    private static boolean isAssumptionAborted(Throwable error) {
        Throwable cur = error;
        int guard = 0;
        while (cur != null && guard++ < 32) {
            String name = cur.getClass().getSimpleName();
            if ("TestAbortedException".equals(name) || "AssumptionViolatedException".equals(name)) return true;
            cur = cur.getCause();
        }
        return false;
    }

    private static boolean isCancellationMessage(Throwable error) {
        String msg = error.getMessage();
        return msg != null && msg.toLowerCase().contains("cancelled");
    }

    private static String simpleName(Throwable error) {
        String name = error.getClass().getSimpleName();
        return name == null || name.isBlank() ? error.getClass().getName() : name;
    }

    public static String sanitize(String msg) {
        return msg.replace("\"", "'").replace("\n", " ").replace("\r", " ");
    }

    /** Stops the watchdog executor; returns a cleanup failure code or null on clean shutdown. */
    public String shutdownWithAudit() {
        watchdogExecutor.shutdownNow();
        try {
            if (!watchdogExecutor.awaitTermination(5, TimeUnit.SECONDS)) {
                return "watchdog-shutdown: executor did not terminate";
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return "watchdog-shutdown: interrupted";
        }
        return null;
    }

    @Override
    public void close() {
        shutdownWithAudit();
    }
}
