package org.assertj.core.api;

import java.util.Objects;
import java.util.function.Consumer;

public class ThrowableAssert extends AbstractAssert<ThrowableAssert, Throwable> {
    private final boolean failedBefore;

    public ThrowableAssert(Throwable actual) {
        super(actual);
        this.failedBefore = false;
    }

    ThrowableAssert(Throwable actual, Consumer<String> failureSink) {
        this(actual, failureSink, false);
    }

    ThrowableAssert(Throwable actual, Consumer<String> failureSink, boolean failedBefore) {
        super(actual, failureSink);
        this.failedBefore = failedBefore;
    }

    public ThrowableAssert isInstanceOf(Class<?> type) {
        if (failedBefore) {
            return myself();
        }
        if (actual == null || !type.isInstance(actual)) {
            failWithMessage("Expected instanceof %s but was %s",
                type.getName(), actual == null ? "null" : actual.getClass().getName());
        }
        return myself();
    }

    public ThrowableAssert isExactlyInstanceOf(Class<?> type) {
        if (failedBefore) {
            return myself();
        }
        if (actual == null || actual.getClass() != type) {
            failWithMessage("Expected exactly %s but was %s",
                type.getName(), actual == null ? "null" : actual.getClass().getName());
        }
        return myself();
    }

    public ThrowableAssert hasMessageContaining(String text) {
        if (failedBefore) {
            return myself();
        }
        if (actual == null || actual.getMessage() == null || !actual.getMessage().contains(text)) {
            failWithMessage("Expected message containing '%s' but was '%s'",
                text, actual == null ? "null" : actual.getMessage());
        }
        return myself();
    }

    public ThrowableAssert hasMessage(String message) {
        if (failedBefore) {
            return myself();
        }
        if (actual == null || !Objects.equals(actual.getMessage(), message)) {
            failWithMessage("Expected message '%s' but was '%s'",
                message, actual == null ? "null" : actual.getMessage());
        }
        return myself();
    }

    public ThrowableAssert hasMessageStartingWith(String prefix) {
        if (failedBefore) {
            return myself();
        }
        if (actual == null || actual.getMessage() == null || !actual.getMessage().startsWith(prefix)) {
            failWithMessage("Expected message starting with '%s' but was '%s'",
                prefix, actual == null ? "null" : actual.getMessage());
        }
        return myself();
    }

    public ThrowableAssert hasCauseInstanceOf(Class<?> type) {
        if (failedBefore) {
            return myself();
        }
        Throwable cause = actual == null ? null : actual.getCause();
        if (cause == null || !type.isInstance(cause)) {
            failWithMessage("Expected cause instanceof %s but was %s",
                type.getName(), cause == null ? "null" : cause.getClass().getName());
        }
        return myself();
    }

    public ThrowableAssert doesNotThrowAnyException() {
        if (failedBefore) {
            return myself();
        }
        if (actual != null) {
            failWithMessage("Expected no exception, but caught: %s", actual);
        }
        return myself();
    }
}
