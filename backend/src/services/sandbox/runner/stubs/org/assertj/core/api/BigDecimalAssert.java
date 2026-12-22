package org.assertj.core.api;

import java.math.BigDecimal;
import java.util.function.Consumer;

public class BigDecimalAssert extends AbstractAssert<BigDecimalAssert, BigDecimal> {
    public BigDecimalAssert(BigDecimal actual) {
        super(actual);
    }

    BigDecimalAssert(BigDecimal actual, Consumer<String> failureSink) {
        super(actual, failureSink);
    }

    public BigDecimalAssert isEqualByComparingTo(BigDecimal expected) {
        if (!requireNotNull()) {
            return myself();
        }
        if (expected == null || actual.compareTo(expected) != 0) {
            failWithMessage("expected equal by comparing to: <%s> but was: <%s>", expected, actual);
        }
        return myself();
    }

    public BigDecimalAssert isEqualByComparingTo(String expected) {
        return isEqualByComparingTo(new BigDecimal(expected));
    }

    public BigDecimalAssert isGreaterThan(BigDecimal other) {
        if (!requireNotNull()) {
            return myself();
        }
        if (other == null || actual.compareTo(other) <= 0) {
            failWithMessage("expected > <%s> but was: <%s>", other, actual);
        }
        return myself();
    }

    public BigDecimalAssert isGreaterThanOrEqualTo(BigDecimal other) {
        if (!requireNotNull()) {
            return myself();
        }
        if (other == null || actual.compareTo(other) < 0) {
            failWithMessage("expected >= <%s> but was: <%s>", other, actual);
        }
        return myself();
    }

    public BigDecimalAssert isLessThan(BigDecimal other) {
        if (!requireNotNull()) {
            return myself();
        }
        if (other == null || actual.compareTo(other) >= 0) {
            failWithMessage("expected < <%s> but was: <%s>", other, actual);
        }
        return myself();
    }

    public BigDecimalAssert isLessThanOrEqualTo(BigDecimal other) {
        if (!requireNotNull()) {
            return myself();
        }
        if (other == null || actual.compareTo(other) > 0) {
            failWithMessage("expected <= <%s> but was: <%s>", other, actual);
        }
        return myself();
    }
}
