package org.assertj.core.api;

import java.util.function.Consumer;

public class LongAssert extends AbstractAssert<LongAssert, Long> {
    public LongAssert(Long actual) {
        super(actual);
    }

    LongAssert(Long actual, Consumer<String> failureSink) {
        super(actual, failureSink);
    }

    public LongAssert isGreaterThanOrEqualTo(long value) {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual < value) {
            failWithMessage("expected >= %s but was: %s", value, actual);
        }
        return myself();
    }

    public LongAssert isGreaterThan(long value) {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual <= value) {
            failWithMessage("expected > %s but was: %s", value, actual);
        }
        return myself();
    }

    public LongAssert isLessThan(long value) {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual >= value) {
            failWithMessage("expected < %s but was: %s", value, actual);
        }
        return myself();
    }

    public LongAssert isZero() {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual != 0L) {
            failWithMessage("expected 0 but was: %s", actual);
        }
        return myself();
    }
}
