package org.awaitility.core;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.Callable;
import java.util.concurrent.TimeUnit;

/**
 * Single-threaded Awaitility stub configuration and fluent API (Spec 75 4.2).
 *
 * <h2>Defaults &amp; caps</h2>
 * <ul>
 *   <li>Requested {@code atMost} defaults to 1500 ms and is hard-clamped to {@code <= 1500 ms}
 *       ({@link #MAX_AT_MOST}); the effective timeout never exceeds that cap.</li>
 *   <li>{@code during} is unset by default and hard-clamped to {@code <= 300 ms} ({@link #MAX_DURING})
 *       when requested; a larger request never exceeds that cap.</li>
 *   <li>{@code pollInterval} defaults to 50 ms (floored to 1 ms to avoid busy spinning);
 *       {@code pollDelay} defaults to 0 ms; {@code atLeast} defaults to 0 ms.</li>
 *   <li>Configuration is per-instance only: no shared mutable polling state exists across tests
 *       and no global uncaught-exception handler is read or mutated.</li>
 * </ul>
 *
 * <h2>Waiting &amp; exception semantics</h2>
 * <p>Polling runs on the calling thread in {@link ConditionAwaiter} using bounded
 * {@link java.util.concurrent.locks.LockSupport#parkNanos(long) park} waits; no background thread is
 * created and no sleep-loop API is used. By default {@link AssertionError}s and any non-ignored
 * {@code Throwable} from {@code until}/{@code untilOrTimeout} propagate immediately, while
 * {@code untilAsserted} retries {@link AssertionError} as its "not yet" signal and propagates
 * non-assertion throwables immediately. Only exceptions opted into through
 * {@link #ignoreExceptions()} / {@link #ignoreException(Class)} are retried; timeouts throw
 * {@link ConditionTimeoutException} (or return a failed {@link AwaitResult} for
 * {@code untilOrTimeout}). {@code failFast()} forces even ignored exceptions to propagate
 * immediately. See {@link ConditionAwaiter} for the polling loop.</p>
 */
public class ConditionFactory {

    /** Hard cap for the effective {@code atMost} timeout: 1500 ms. */
    public static final Duration MAX_AT_MOST = Duration.ofMillis(1500);
    /** Hard cap for the effective {@code during} hold window: 300 ms. */
    public static final Duration MAX_DURING = Duration.ofMillis(300);

    static final long MAX_AT_MOST_NANOS = MAX_AT_MOST.toNanos();
    static final long MAX_DURING_NANOS = MAX_DURING.toNanos();
    static final long DEFAULT_AT_MOST_NANOS = Duration.ofMillis(1500).toNanos();
    static final long DEFAULT_POLL_INTERVAL_NANOS = Duration.ofMillis(50).toNanos();

    private String alias;
    private long atMostNanos = DEFAULT_AT_MOST_NANOS;
    private long pollIntervalNanos = DEFAULT_POLL_INTERVAL_NANOS;
    private long pollDelayNanos = 0L;
    private long atLeastNanos = 0L;
    private long duringNanos = -1L;
    private boolean failFast;
    private boolean ignoreAllExceptions;
    private final List<Class<? extends Throwable>> ignoredExceptions = new ArrayList<>();
    private Runnable onTimeout;

    public ConditionFactory() {
    }

    public ConditionFactory(String alias) {
        this.alias = alias;
    }

    /** Restores this factory to documented defaults. */
    public ConditionFactory reset() {
        alias = null;
        atMostNanos = DEFAULT_AT_MOST_NANOS;
        pollIntervalNanos = DEFAULT_POLL_INTERVAL_NANOS;
        pollDelayNanos = 0L;
        atLeastNanos = 0L;
        duringNanos = -1L;
        failFast = false;
        ignoreAllExceptions = false;
        ignoredExceptions.clear();
        onTimeout = null;
        return this;
    }

    public ConditionFactory alias(String alias) {
        this.alias = alias;
        return this;
    }

    /** Requests max wait time; effective timeout is clamped to {@code <= 1500 ms}. */
    public ConditionFactory atMost(Duration timeout) {
        this.atMostNanos = nonNegativeNanos(timeout, "timeout");
        return this;
    }

    public ConditionFactory atMost(long timeout, TimeUnit unit) {
        return atMost(toDuration(timeout, unit));
    }

    public ConditionFactory timeout(Duration timeout) {
        return atMost(timeout);
    }

    public ConditionFactory timeout(long timeout, TimeUnit unit) {
        return atMost(timeout, unit);
    }

    /** Requests minimum wait before success; bounded by the effective atMost timeout. */
    public ConditionFactory atLeast(Duration timeout) {
        this.atLeastNanos = nonNegativeNanos(timeout, "timeout");
        return this;
    }

    public ConditionFactory atLeast(long timeout, TimeUnit unit) {
        return atLeast(toDuration(timeout, unit));
    }

    public ConditionFactory pollInterval(Duration interval) {
        this.pollIntervalNanos = nonNegativeNanos(interval, "pollInterval");
        return this;
    }

    public ConditionFactory pollInterval(long interval, TimeUnit unit) {
        return pollInterval(toDuration(interval, unit));
    }

    public ConditionFactory pollDelay(Duration delay) {
        this.pollDelayNanos = nonNegativeNanos(delay, "pollDelay");
        return this;
    }

    public ConditionFactory pollDelay(long delay, TimeUnit unit) {
        return pollDelay(toDuration(delay, unit));
    }

    /** Requests continuous hold window; effective duration is clamped to {@code <= 300 ms}. */
    public ConditionFactory during(Duration duration) {
        this.duringNanos = nonNegativeNanos(duration, "during");
        return this;
    }

    public ConditionFactory during(long duration, TimeUnit unit) {
        return during(toDuration(duration, unit));
    }

    /** Enables fail-fast: even ignored exceptions propagate immediately. */
    public ConditionFactory failFast() {
        this.failFast = true;
        return this;
    }

    public ConditionFactory failFast(boolean enabled) {
        this.failFast = enabled;
        return this;
    }

    /** Registers a callback invoked once on timeout, just before the timeout outcome is delivered. */
    public ConditionFactory onTimeout(Runnable timeoutCallback) {
        this.onTimeout = Objects.requireNonNull(timeoutCallback, "timeoutCallback");
        return this;
    }

    /** Records that uncaught exceptions from other threads are not caught (single-threaded stub). */
    public ConditionFactory doNotCatchUncaughtExceptionsByDefault() {
        return this;
    }

    /** Polling always runs on the calling thread; provided for API compatibility. */
    public ConditionFactory pollInSameThread() {
        return this;
    }

    /** Treats all throwables during polling as "not yet" until timeout (unless failFast is enabled). */
    public ConditionFactory ignoreExceptions() {
        this.ignoreAllExceptions = true;
        return this;
    }

    /** Treats throwables assignable to any supplied type as "not yet" until timeout. */
    @SafeVarargs
    public final ConditionFactory ignoreExceptions(Class<? extends Throwable>... types) {
        if (types == null || types.length == 0) {
            throw new IllegalArgumentException("exception types cannot be null or empty");
        }
        for (Class<? extends Throwable> type : types) {
            ignoredExceptions.add(Objects.requireNonNull(type, "exceptionType"));
        }
        return this;
    }

    /** Treats throwables assignable to the supplied type as "not yet" until timeout. */
    public ConditionFactory ignoreException(Class<? extends Throwable> type) {
        ignoredExceptions.add(Objects.requireNonNull(type, "exceptionType"));
        return this;
    }

    /** Clears all exception-ignoring configuration. */
    public ConditionFactory ignoreNoExceptions() {
        this.ignoreAllExceptions = false;
        this.ignoredExceptions.clear();
        return this;
    }

    public ConditionFactory await() {
        return this;
    }

    public ConditionFactory await(String alias) {
        return alias(alias);
    }

    public ConditionFactory and() {
        return this;
    }

    public ConditionFactory with() {
        return this;
    }

    public ConditionFactory given() {
        return this;
    }

    public ConditionFactory then() {
        return this;
    }

    /** Effective timeout after clamping requested atMost to {@code <= 1500 ms}. */
    public Duration effectiveAtMost() {
        return Duration.ofNanos(Math.min(atMostNanos, MAX_AT_MOST_NANOS));
    }

    /** Effective hold window after clamping requested during to {@code <= 300 ms}, or {@code null} if unset. */
    public Duration effectiveDuring() {
        return duringNanos < 0 ? null : Duration.ofNanos(Math.min(duringNanos, MAX_DURING_NANOS));
    }

    /** Polls until the callable returns {@code true}; throws {@link ConditionTimeoutException} on timeout. */
    public void until(Callable<Boolean> condition) {
        Objects.requireNonNull(condition, "condition");
        ConditionAwaiter.until(this, condition::call);
    }

    /** Polls until the assertion completes; assertion errors are retried, other throwables propagate. */
    public void untilAsserted(ThrowingRunnable assertion) {
        Objects.requireNonNull(assertion, "assertion");
        ConditionAwaiter.untilAsserted(this, assertion);
    }

    /** Polls until true; a timeout returns a failed {@link AwaitResult} instead of throwing. */
    public AwaitResult<Boolean> untilOrTimeout(Callable<Boolean> condition) {
        Objects.requireNonNull(condition, "condition");
        return ConditionAwaiter.untilOrTimeout(this, condition::call);
    }

    /** Polls an assertion; a timeout returns a failed {@link AwaitResult} instead of throwing. */
    public AwaitResult<Boolean> untilAssertedOrTimeout(ThrowingRunnable assertion) {
        Objects.requireNonNull(assertion, "assertion");
        return ConditionAwaiter.untilAssertedOrTimeout(this, assertion);
    }

    String aliasValue() {
        return alias;
    }

    long atMostNanos() {
        return atMostNanos;
    }

    long pollIntervalNanos() {
        return pollIntervalNanos;
    }

    long pollDelayNanos() {
        return pollDelayNanos;
    }

    long atLeastNanos() {
        return atLeastNanos;
    }

    long duringNanos() {
        return duringNanos;
    }

    boolean failFastEnabled() {
        return failFast;
    }

    boolean ignoreAllExceptions() {
        return ignoreAllExceptions;
    }

    List<Class<? extends Throwable>> ignoredExceptions() {
        return ignoredExceptions;
    }

    Runnable onTimeoutCallback() {
        return onTimeout;
    }

    private static Duration toDuration(long value, TimeUnit unit) {
        Objects.requireNonNull(unit, "unit");
        return Duration.ofNanos(unit.toNanos(value));
    }

    private static long nonNegativeNanos(Duration duration, String label) {
        Objects.requireNonNull(duration, label);
        if (duration.isNegative()) {
            throw new IllegalArgumentException(label + " must not be negative: " + duration);
        }
        try {
            return duration.toNanos();
        } catch (ArithmeticException ex) {
            throw new IllegalArgumentException(label + " exceeds supported nanosecond range: " + duration, ex);
        }
    }

    @FunctionalInterface
    public interface ThrowingRunnable {
        void run() throws Throwable;
    }
}
