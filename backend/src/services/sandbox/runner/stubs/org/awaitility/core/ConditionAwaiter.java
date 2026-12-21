package org.awaitility.core;

import java.util.concurrent.locks.LockSupport;

/**
 * Single-threaded polling engine backing {@link ConditionFactory} (Spec 75 4.2).
 *
 * <p>Waiting is performed with bounded {@link LockSupport#parkNanos(long)} calls on the calling
 * thread: no background thread is created, no sleep-loop API is used, and no global
 * uncaught-exception handler is read or mutated. Effective timeout is clamped to
 * {@code <= 1500 ms} and effective hold window to {@code <= 300 ms}.</p>
 */
final class ConditionAwaiter {

    private static final long MIN_POLL_INTERVAL_NANOS = 1_000_000L;
    private static final long HOLD_STEP_NANOS = 5_000_000L;

    private ConditionAwaiter() {
    }

    @FunctionalInterface
    interface Probe {
        Boolean evaluate() throws Throwable;
    }

    private static final class Attempt {
        private boolean success;
        private Boolean lastValue;
        private Throwable lastThrowable;
    }

    static void until(ConditionFactory factory, Probe probe) {
        Attempt attempt = poll(factory, probe, false);
        if (!attempt.success) {
            throw finishTimeout(factory, attempt);
        }
    }

    static void untilAsserted(ConditionFactory factory, ConditionFactory.ThrowingRunnable assertion) {
        Attempt attempt = poll(factory, () -> {
            assertion.run();
            return Boolean.TRUE;
        }, true);
        if (!attempt.success) {
            throw finishTimeout(factory, attempt);
        }
    }

    static AwaitResult<Boolean> untilOrTimeout(ConditionFactory factory, Probe probe) {
        Attempt attempt = poll(factory, probe, false);
        return attempt.success
                ? AwaitResult.<Boolean>success(Boolean.TRUE)
                : AwaitResult.<Boolean>failure(attempt.lastValue, finishTimeout(factory, attempt));
    }

    static AwaitResult<Boolean> untilAssertedOrTimeout(
            ConditionFactory factory, ConditionFactory.ThrowingRunnable assertion) {
        Attempt attempt = poll(factory, () -> {
            assertion.run();
            return Boolean.TRUE;
        }, true);
        return attempt.success
                ? AwaitResult.<Boolean>success(Boolean.TRUE)
                : AwaitResult.<Boolean>failure(Boolean.FALSE, finishTimeout(factory, attempt));
    }

    private static Attempt poll(ConditionFactory factory, Probe probe, boolean assertionMode) {
        long timeoutNanos = Math.min(factory.atMostNanos(), ConditionFactory.MAX_AT_MOST_NANOS);
        long intervalNanos = Math.max(factory.pollIntervalNanos(), MIN_POLL_INTERVAL_NANOS);
        long delayNanos = Math.min(factory.pollDelayNanos(), timeoutNanos);
        long atLeastNanos = Math.min(factory.atLeastNanos(), timeoutNanos);
        long duringNanos = factory.duringNanos() < 0
                ? 0L
                : Math.min(factory.duringNanos(), ConditionFactory.MAX_DURING_NANOS);

        long start = System.nanoTime();
        long deadline = start + timeoutNanos;
        if (delayNanos > 0L) {
            parkUntil(start + delayNanos);
        }

        Attempt attempt = new Attempt();
        long holdStart = -1L;
        while (true) {
            attempt.lastValue = null;
            attempt.lastThrowable = null;
            try {
                Boolean result = probe.evaluate();
                attempt.lastValue = result;
                if (Boolean.TRUE.equals(result)) {
                    long now = System.nanoTime();
                    if (now - start < atLeastNanos) {
                        // Too early for atLeast: keep polling until the window opens.
                    } else if (duringNanos <= 0L) {
                        attempt.success = true;
                        return attempt;
                    } else if (holdStart < 0L) {
                        holdStart = now;
                    } else if (now - holdStart >= duringNanos) {
                        attempt.success = true;
                        return attempt;
                    }
                } else {
                    holdStart = -1L;
                }
            } catch (Throwable throwable) {
                if (!shouldRetry(factory, throwable, assertionMode)) {
                    throw propagate(throwable);
                }
                holdStart = -1L;
                attempt.lastThrowable = throwable;
            }

            long now = System.nanoTime();
            if (now >= deadline) {
                attempt.success = false;
                return attempt;
            }
            long stepNanos = holdStart >= 0L
                    ? Math.min(intervalNanos, HOLD_STEP_NANOS)
                    : intervalNanos;
            parkUntil(Math.min(now + Math.max(stepNanos, 1L), deadline));
            if (Thread.currentThread().isInterrupted()) {
                Thread.interrupted();
                attempt.success = false;
                attempt.lastThrowable = new InterruptedException("Awaitility wait interrupted");
                return attempt;
            }
        }
    }

    private static boolean shouldRetry(ConditionFactory factory, Throwable throwable, boolean assertionMode) {
        if (isIgnored(factory, throwable)) {
            return !factory.failFastEnabled();
        }
        return assertionMode && throwable instanceof AssertionError;
    }

    private static boolean isIgnored(ConditionFactory factory, Throwable throwable) {
        if (factory.ignoreAllExceptions()) {
            return true;
        }
        for (Class<? extends Throwable> ignored : factory.ignoredExceptions()) {
            if (ignored.isInstance(throwable)) {
                return true;
            }
        }
        return false;
    }

    private static RuntimeException propagate(Throwable throwable) {
        if (throwable instanceof RuntimeException) {
            return (RuntimeException) throwable;
        }
        if (throwable instanceof Error) {
            throw (Error) throwable;
        }
        return new RuntimeException(throwable);
    }

    private static void parkUntil(long targetNanos) {
        while (true) {
            long remaining = targetNanos - System.nanoTime();
            if (remaining <= 0L) {
                return;
            }
            LockSupport.parkNanos(remaining);
            if (Thread.interrupted()) {
                Thread.currentThread().interrupt();
                return;
            }
        }
    }

    private static ConditionTimeoutException finishTimeout(ConditionFactory factory, Attempt attempt) {
        long effectiveAtMostMs = Math.min(factory.atMostNanos(), ConditionFactory.MAX_AT_MOST_NANOS) / 1_000_000L;
        StringBuilder message = new StringBuilder("Condition not fulfilled within ")
                .append(effectiveAtMostMs).append(" ms");
        if (factory.duringNanos() >= 0) {
            long effectiveDuringMs = Math.min(factory.duringNanos(), ConditionFactory.MAX_DURING_NANOS) / 1_000_000L;
            message.append(" (during ").append(effectiveDuringMs).append(" ms)");
        }
        if (factory.aliasValue() != null) {
            message.append(" for ").append(factory.aliasValue());
        }
        Throwable cause = attempt.lastThrowable;
        if (cause != null) {
            message.append("; last failure: ").append(cause);
        }
        Runnable callback = factory.onTimeoutCallback();
        if (callback == null) {
            return new ConditionTimeoutException(message.toString(), cause);
        }
        try {
            callback.run();
        } catch (Throwable callbackFailure) {
            ConditionTimeoutException timeout = new ConditionTimeoutException(message.toString(), cause);
            timeout.addSuppressed(callbackFailure);
            return timeout;
        }
        return new ConditionTimeoutException(message.toString(), cause);
    }
}
