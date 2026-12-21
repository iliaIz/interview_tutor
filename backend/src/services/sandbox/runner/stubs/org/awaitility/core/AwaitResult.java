package org.awaitility.core;

/**
 * Immutable result of an {@code untilOrTimeout} await statement.
 * Instead of throwing {@link ConditionTimeoutException} on timeout, the failed result
 * carries the timeout exception returned by {@link #getCause()}.
 *
 * @param <T> type of the observed value
 */
public final class AwaitResult<T> {

    private final T value;
    private final ConditionTimeoutException cause;

    private AwaitResult(T value, ConditionTimeoutException cause) {
        this.value = value;
        this.cause = cause;
    }

    static <T> AwaitResult<T> success(T value) {
        return new AwaitResult<>(value, null);
    }

    static <T> AwaitResult<T> failure(T lastValue, ConditionTimeoutException cause) {
        if (cause == null) {
            throw new IllegalArgumentException("A failed result must have a cause (was null).");
        }
        return new AwaitResult<>(lastValue, cause);
    }

    /** Returns {@code true} when the condition was fulfilled in time. */
    public boolean isSuccess() {
        return cause == null;
    }

    /** Returns the fulfilling value on success, or the last observed value on failure. */
    public T getValue() {
        return value;
    }

    /** Returns the timeout exception that {@code until} would have thrown, or {@code null} on success. */
    public ConditionTimeoutException getCause() {
        return cause;
    }

    /** Returns the value on success, otherwise throws the timeout exception carried by this result. */
    public T orElseThrow() {
        if (cause != null) {
            throw cause;
        }
        return value;
    }

    @Override
    public String toString() {
        return isSuccess()
                ? "AwaitResult[success, value=" + value + "]"
                : "AwaitResult[failure, lastValue=" + value + ", cause=" + cause.getMessage() + "]";
    }
}
