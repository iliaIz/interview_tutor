package org.assertj.core.api;

import java.util.Arrays;
import java.util.Objects;
import java.util.function.Consumer;
import java.util.function.Predicate;
import org.assertj.core.data.Offset;

/**
 * Minimal pure-Java AssertJ base supporting custom domain assertions with self-type chaining.
 * A package-private failure sink enables SoftAssertions to collect failures without ByteBuddy.
 */
public abstract class AbstractAssert<SELF extends AbstractAssert<SELF, ACTUAL>, ACTUAL> {
    protected final ACTUAL actual;
    protected String description;
    protected String info;
    private final Consumer<String> failureSink;

    protected AbstractAssert(ACTUAL actual) {
        this(actual, (Consumer<String>) null);
    }

    protected AbstractAssert(ACTUAL actual, Class<?> selfType) {
        this(actual, (Consumer<String>) null);
    }

    AbstractAssert(ACTUAL actual, Consumer<String> failureSink) {
        this.actual = actual;
        this.failureSink = failureSink;
    }

    @SuppressWarnings("unchecked")
    protected SELF myself() {
        return (SELF) this;
    }

    protected Consumer<String> failureSink() {
        return failureSink;
    }

    public SELF as(String description, Object... args) {
        this.description = formatDescription(description, args);
        this.info = this.description;
        return myself();
    }

    public SELF describedAs(String description, Object... args) {
        return as(description, args);
    }

    public SELF isEqualTo(Object expected) {
        boolean equal = Objects.equals(actual, expected);
        if (!equal && actual instanceof Number && expected instanceof Number) {
            equal = ((Number) actual).doubleValue() == ((Number) expected).doubleValue();
        }
        if (!equal) {
            failWithMessage("expected: <%s> but was: <%s>", expected, actual);
        }
        return myself();
    }

    public SELF isNotEqualTo(Object other) {
        if (Objects.equals(actual, other)) {
            failWithMessage("expected not equal to: <%s>", other);
        }
        return myself();
    }

    public SELF isNull() {
        if (actual != null) {
            failWithMessage("expected null, but was: <%s>", actual);
        }
        return myself();
    }

    public SELF isNotNull() {
        if (actual == null) {
            failWithMessage("expected not null");
        }
        return myself();
    }

    public SELF isInstanceOf(Class<?> type) {
        if (!requireNotNull()) {
            return myself();
        }
        if (!type.isInstance(actual)) {
            failWithMessage("expected instance of <%s> but was <%s>", type.getName(), actual.getClass().getName());
        }
        return myself();
    }

    public SELF isNotInstanceOf(Class<?> type) {
        if (actual != null && type.isInstance(actual)) {
            failWithMessage("expected not instance of <%s> but was <%s>", type.getName(), actual.getClass().getName());
        }
        return myself();
    }

    public SELF isSameAs(Object expected) {
        if (actual != expected) {
            failWithMessage("expected same instance: <%s> but was: <%s>", expected, actual);
        }
        return myself();
    }

    public SELF isNotSameAs(Object other) {
        if (actual == other) {
            failWithMessage("expected not same instance: <%s>", other);
        }
        return myself();
    }

    public SELF isIn(Object... values) {
        if (!requireNotNull()) {
            return myself();
        }
        for (Object value : values) {
            if (Objects.equals(actual, value)) {
                return myself();
            }
        }
        failWithMessage("expected <%s> to be in: %s", actual, Arrays.toString(values));
        return myself();
    }

    public SELF isNotIn(Object... values) {
        if (!requireNotNull()) {
            return myself();
        }
        for (Object value : values) {
            if (Objects.equals(actual, value)) {
                failWithMessage("expected <%s> not to be in: %s", actual, Arrays.toString(values));
                return myself();
            }
        }
        return myself();
    }

    public SELF isZero() {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual instanceof Number num) {
            if (num.doubleValue() != 0.0) {
                failWithMessage("expected 0 but was: <%s>", actual);
            }
        } else if (!"0".equals(String.valueOf(actual))) {
            failWithMessage("expected 0 but was: <%s>", actual);
        }
        return myself();
    }

    public SELF isGreaterThanOrEqualTo(long value) {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual instanceof Number num && num.longValue() < value) {
            failWithMessage("expected >= %s but was: %s", value, num);
        }
        return myself();
    }

    public SELF isCloseTo(Double expected, Offset<Double> offset) {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual instanceof Number num) {
            double diff = Math.abs(num.doubleValue() - expected.doubleValue());
            if (diff > offset.getValue()) {
                failWithMessage("expected %s to be close to %s within offset %s",
                    actual, expected, offset.getValue());
            }
        }
        return myself();
    }

    public SELF satisfies(Consumer<? super ACTUAL> requirements) {
        if (!requireNotNull()) {
            return myself();
        }
        try {
            requirements.accept(actual);
        } catch (AssertionError error) {
            if (failureSink != null) {
                recordRaw(error.getMessage() != null ? error.getMessage() : error.toString());
            } else {
                throw error;
            }
        }
        return myself();
    }

    public SELF matches(Predicate<? super ACTUAL> predicate) {
        if (!requireNotNull()) {
            return myself();
        }
        if (!predicate.test(actual)) {
            failWithMessage("expected <%s> to match predicate", actual);
        }
        return myself();
    }

    protected boolean requireNotNull() {
        if (actual == null) {
            failWithMessage("expected not null");
            return false;
        }
        return true;
    }

    protected void failWithMessage(String errorMessage, Object... arguments) {
        String message = errorMessage;
        if (arguments != null && arguments.length > 0) {
            message = String.format(errorMessage, arguments);
        }
        String prefixed = description != null ? "[" + description + "] " + message : message;
        if (failureSink != null) {
            failureSink.accept(prefixed);
        } else {
            throw new AssertionError(prefixed);
        }
    }

    private void recordRaw(String message) {
        String prefixed = description != null ? "[" + description + "] " + message : message;
        failureSink.accept(prefixed);
    }

    private static String formatDescription(String text, Object... args) {
        if (args == null || args.length == 0) {
            return text;
        }
        return String.format(text, args);
    }
}
