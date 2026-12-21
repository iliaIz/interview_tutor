package org.awaitility.core;

/**
 * Thrown when an Awaitility condition is not fulfilled within the effective timeout
 * (or when a condition becomes true too early to satisfy {@code atLeast}).
 */
public class ConditionTimeoutException extends RuntimeException {

    public ConditionTimeoutException(String message) {
        super(message);
    }

    public ConditionTimeoutException(String message, Throwable throwable) {
        super(message, throwable);
    }
}
