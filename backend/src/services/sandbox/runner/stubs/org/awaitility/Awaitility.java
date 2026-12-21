package org.awaitility;

import org.awaitility.core.ConditionFactory;

/**
 * Entry point for the sandbox Awaitility stub (Spec 75 4.2).
 *
 * <p>Awaitility has no shared mutable polling configuration in this stub: every
 * {@code await()} call returns a fresh per-instance {@link ConditionFactory}.
 * {@link #doNotCatchUncaughtExceptionsByDefault()} and {@link #reset()} exist for source
 * compatibility and only affect a thread-local flag; neither ever reads or mutates
 * {@code Thread.getDefaultUncaughtExceptionHandler()}.</p>
 */
public class Awaitility {

    private static final ThreadLocal<Boolean> CATCH_UNCAUGHT_DEFAULT = new ThreadLocal<>();

    public static ConditionFactory await() {
        return new ConditionFactory();
    }

    public static ConditionFactory await(String alias) {
        return new ConditionFactory(alias);
    }

    /** Alias for {@link #await()}; keeps the fluent entry point source-compatible. */
    public static ConditionFactory until() {
        return new ConditionFactory();
    }

    /** Alias for {@link #await(String)}. */
    public static ConditionFactory until(String alias) {
        return new ConditionFactory(alias);
    }

    /**
     * Records per-thread that uncaught exceptions from other threads should not be caught.
     * The stub is single-threaded and never mutates the global uncaught-exception handler.
     */
    public static void doNotCatchUncaughtExceptionsByDefault() {
        CATCH_UNCAUGHT_DEFAULT.set(Boolean.FALSE);
    }

    /** Resets this thread's stub defaults (and the per-thread uncaught flag) to their initial values. */
    public static void reset() {
        CATCH_UNCAUGHT_DEFAULT.remove();
    }
}
