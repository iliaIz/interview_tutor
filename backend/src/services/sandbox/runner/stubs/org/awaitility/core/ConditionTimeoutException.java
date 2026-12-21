package org.awaitility.core;

/**
 * Thrown when an Awaitility condition is not fulfilled within the effective timeout
 * (or when a condition becomes true too early to satisfy {@code atLeast}).
 *
 * <p>Extends {@link AssertionError} for source compatibility with existing katas whose
 * golden tests catch {@code AssertionError} around an {@code await()} timeout, while still
 * allowing callers and fidelity tests to catch {@code ConditionTimeoutException} specifically.</p>
 */
public class ConditionTimeoutException extends AssertionError {

    public ConditionTimeoutException(String message) {
        super(message);
    }

    public ConditionTimeoutException(String message, Throwable throwable) {
        super(message, throwable);
    }
}
