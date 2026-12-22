package org.assertj.core.api;

import java.util.function.Consumer;

public class IntegerAssert extends AbstractAssert<IntegerAssert, Integer> {
    public IntegerAssert(Integer actual) {
        super(actual);
    }

    IntegerAssert(Integer actual, Consumer<String> failureSink) {
        super(actual, failureSink);
    }

    public IntegerAssert isGreaterThanOrEqualTo(int value) {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual < value) {
            failWithMessage("expected >= %s but was: %s", value, actual);
        }
        return myself();
    }

    public IntegerAssert isGreaterThan(int value) {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual <= value) {
            failWithMessage("expected > %s but was: %s", value, actual);
        }
        return myself();
    }

    public IntegerAssert isLessThan(int value) {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual >= value) {
            failWithMessage("expected < %s but was: %s", value, actual);
        }
        return myself();
    }

    public IntegerAssert isZero() {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual != 0) {
            failWithMessage("expected 0 but was: %s", actual);
        }
        return myself();
    }
}
