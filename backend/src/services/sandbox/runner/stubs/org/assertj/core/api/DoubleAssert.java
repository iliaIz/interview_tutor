package org.assertj.core.api;

import java.util.function.Consumer;
import org.assertj.core.data.Offset;

public class DoubleAssert extends AbstractAssert<DoubleAssert, Double> {
    public DoubleAssert(Double actual) {
        super(actual);
    }

    DoubleAssert(Double actual, Consumer<String> failureSink) {
        super(actual, failureSink);
    }

    public DoubleAssert isPositive() {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual <= 0.0) {
            failWithMessage("expected %s to be positive", actual);
        }
        return myself();
    }

    public DoubleAssert isNegative() {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual >= 0.0) {
            failWithMessage("expected %s to be negative", actual);
        }
        return myself();
    }

    public DoubleAssert isCloseTo(double expected, Offset<Double> offset) {
        if (!requireNotNull()) {
            return myself();
        }
        if (Math.abs(actual - expected) > offset.getValue()) {
            failWithMessage("expected %s to be close to %s within offset %s",
                actual, expected, offset.getValue());
        }
        return myself();
    }
}
