package org.assertj.core.api;

import java.util.function.Consumer;

public class BooleanAssert extends AbstractAssert<BooleanAssert, Boolean> {
    public BooleanAssert(Boolean actual) {
        super(actual);
    }

    BooleanAssert(Boolean actual, Consumer<String> failureSink) {
        super(actual, failureSink);
    }

    public BooleanAssert isTrue() {
        if (!requireNotNull()) {
            return myself();
        }
        if (!Boolean.TRUE.equals(actual)) {
            failWithMessage("expected true");
        }
        return myself();
    }

    public BooleanAssert isFalse() {
        if (!requireNotNull()) {
            return myself();
        }
        if (!Boolean.FALSE.equals(actual)) {
            failWithMessage("expected false");
        }
        return myself();
    }
}
