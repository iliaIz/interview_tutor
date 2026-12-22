package spike;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.engine.JupiterTestEngine;
import org.junit.platform.engine.CancellationToken;
import org.junit.platform.engine.TestExecutionResult;
import org.junit.platform.engine.discovery.DiscoverySelectors;
import org.junit.platform.launcher.Launcher;
import org.junit.platform.launcher.LauncherDiscoveryRequest;
import org.junit.platform.launcher.TestExecutionListener;
import org.junit.platform.launcher.TestIdentifier;
import org.junit.platform.launcher.core.LauncherConfig;
import org.junit.platform.launcher.core.LauncherDiscoveryRequestBuilder;
import org.junit.platform.launcher.core.LauncherExecutionRequestBuilder;
import org.junit.platform.launcher.core.LauncherFactory;

/**
 * Real JUnit Platform launcher runner for S1: auto-registration disabled, explicit Jupiter engine,
 * direct selectClass discovery, CancellationToken wired to a 2500ms watchdog and fail-fast listener,
 * junit.platform.execution.memory.cleanup.enabled=true.
 */
final class SpikeJUnitRunner implements AutoCloseable {

    static final class RunResult {
        boolean passed;
        int testsPassed;
        int testsFailed;
        int testsSkipped;
        boolean timedOut;
        final List<Double> testDurationsMs = new ArrayList<>();
        final List<String> failures = new ArrayList<>();
    }

    private final Launcher launcher;
    private final ScheduledThreadPoolExecutor watchdogExecutor;
    private final long timeoutMs;

    SpikeJUnitRunner(long timeoutMs) {
        this.timeoutMs = timeoutMs;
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
            Thread t = new Thread(r, "spike-watchdog");
            t.setDaemon(true);
            return t;
        });
        executor.setRemoveOnCancelPolicy(true);
        executor.setExecuteExistingDelayedTasksAfterShutdownPolicy(false);
        this.watchdogExecutor = executor;
    }

    RunResult run(Class<?> testClass) {
        RunResult result = new RunResult();
        CancellationToken token = CancellationToken.create();
        AtomicBoolean watchdogFired = new AtomicBoolean(false);
        Map<String, Long> starts = new ConcurrentHashMap<>();

        TestExecutionListener listener = new TestExecutionListener() {
            @Override
            public void executionStarted(TestIdentifier identifier) {
                if (identifier.isTest()) {
                    starts.put(identifier.getUniqueId(), System.nanoTime());
                }
            }

            @Override
            public void executionFinished(TestIdentifier identifier, TestExecutionResult testResult) {
                if (!identifier.isTest()) {
                    return;
                }
                long start = starts.getOrDefault(identifier.getUniqueId(), System.nanoTime());
                result.testDurationsMs.add((System.nanoTime() - start) / 1_000_000.0);
                if (testResult.getStatus() == TestExecutionResult.Status.SUCCESSFUL) {
                    result.testsPassed++;
                } else if (testResult.getStatus() == TestExecutionResult.Status.FAILED) {
                    result.testsFailed++;
                    String message = testResult.getThrowable()
                        .map(t -> t.getClass().getSimpleName() + ": " + t.getMessage())
                        .orElse("failed");
                    result.failures.add(identifier.getDisplayName() + " -> " + message);
                    token.cancel();
                } else {
                    result.testsSkipped++;
                }
            }

            @Override
            public void executionSkipped(TestIdentifier identifier, String reason) {
                if (identifier.isTest()) {
                    result.testsSkipped++;
                }
            }
        };

        LauncherDiscoveryRequest discovery = LauncherDiscoveryRequestBuilder.request()
            .selectors(DiscoverySelectors.selectClass(testClass))
            .configurationParameter("junit.platform.execution.memory.cleanup.enabled", "true")
            .build();
        org.junit.platform.launcher.LauncherExecutionRequest execution = LauncherExecutionRequestBuilder
            .executionRequest(discovery)
            .cancellationToken(token)
            .listeners(listener)
            .build();

        ScheduledFuture<?> watchdog = watchdogExecutor.schedule(() -> {
            watchdogFired.set(true);
            token.cancel();
        }, timeoutMs, TimeUnit.MILLISECONDS);
        try {
            launcher.execute(execution);
        } finally {
            watchdog.cancel(false);
        }
        result.timedOut = watchdogFired.get();
        result.passed = result.testsFailed == 0 && !result.timedOut && result.testsPassed > 0;
        return result;
    }

    @Override
    public void close() {
        watchdogExecutor.shutdownNow();
        try {
            watchdogExecutor.awaitTermination(5, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
