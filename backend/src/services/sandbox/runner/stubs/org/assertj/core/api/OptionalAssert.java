package org.assertj.core.api;

import java.util.Objects;
import java.util.Optional;
import java.util.function.Consumer;

public class OptionalAssert<T> extends AbstractAssert<OptionalAssert<T>, Optional<T>> {
    public OptionalAssert(Optional<T> actual) {
        super(actual);
    }

    OptionalAssert(Optional<T> actual, Consumer<String> failureSink) {
        super(actual, failureSink);
    }

    public OptionalAssert<T> isPresent() {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual.isEmpty()) {
            failWithMessage("expected Optional to be present but was empty");
        }
        return myself();
    }

    public OptionalAssert<T> isNotEmpty() {
        return isPresent();
    }

    public OptionalAssert<T> isEmpty() {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual.isPresent()) {
            failWithMessage("expected Optional to be empty but was: <%s>", actual.get());
        }
        return myself();
    }

    public OptionalAssert<T> contains(T expected) {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual.isEmpty()) {
            failWithMessage("expected Optional to contain <%s> but was empty", expected);
        } else if (!Objects.equals(actual.get(), expected)) {
            failWithMessage("expected Optional to contain <%s> but contained <%s>", expected, actual.get());
        }
        return myself();
    }

    public OptionalAssert<T> hasValue(T expected) {
        return contains(expected);
    }

    public OptionalAssert<T> containsInstanceOf(Class<?> type) {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual.isEmpty()) {
            failWithMessage("expected Optional to contain instance of %s but was empty", type.getName());
        } else if (!type.isInstance(actual.get())) {
            failWithMessage("expected Optional to contain instance of %s but contained <%s>",
                type.getName(), actual.get().getClass().getName());
        }
        return myself();
    }

    public T get() {
        return actual != null ? actual.orElse(null) : null;
    }
}
