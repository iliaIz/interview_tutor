package org.assertj.core.api;

import java.util.function.Consumer;

public class StringAssert extends AbstractAssert<StringAssert, String> {
    public StringAssert(String actual) {
        super(actual);
    }

    StringAssert(String actual, Consumer<String> failureSink) {
        super(actual, failureSink);
    }

    public StringAssert contains(CharSequence... values) {
        if (!requireNotNull()) {
            return myself();
        }
        for (CharSequence value : values) {
            if (!actual.contains(value)) {
                failWithMessage("expected string to contain <%s> but was: <%s>", value, actual);
            }
        }
        return myself();
    }

    public StringAssert containsIgnoringCase(CharSequence value) {
        if (!requireNotNull()) {
            return myself();
        }
        if (!actual.toLowerCase().contains(value.toString().toLowerCase())) {
            failWithMessage("expected string to contain ignoring case <%s> but was: <%s>", value, actual);
        }
        return myself();
    }

    public StringAssert doesNotContain(CharSequence... values) {
        if (!requireNotNull()) {
            return myself();
        }
        for (CharSequence value : values) {
            if (actual.contains(value)) {
                failWithMessage("expected string not to contain <%s>", value);
            }
        }
        return myself();
    }

    public StringAssert startsWith(CharSequence prefix) {
        if (!requireNotNull()) {
            return myself();
        }
        if (!actual.startsWith(prefix.toString())) {
            failWithMessage("expected string to start with <%s> but was: <%s>", prefix, actual);
        }
        return myself();
    }

    public StringAssert endsWith(CharSequence suffix) {
        if (!requireNotNull()) {
            return myself();
        }
        if (!actual.endsWith(suffix.toString())) {
            failWithMessage("expected string to end with <%s> but was: <%s>", suffix, actual);
        }
        return myself();
    }

    public StringAssert doesNotStartWith(CharSequence prefix) {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual.startsWith(prefix.toString())) {
            failWithMessage("expected string not to start with <%s> but was: <%s>", prefix, actual);
        }
        return myself();
    }

    public StringAssert doesNotEndWith(CharSequence suffix) {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual.endsWith(suffix.toString())) {
            failWithMessage("expected string not to end with <%s> but was: <%s>", suffix, actual);
        }
        return myself();
    }

    public StringAssert isEmpty() {
        if (!requireNotNull()) {
            return myself();
        }
        if (!actual.isEmpty()) {
            failWithMessage("expected string to be empty");
        }
        return myself();
    }

    public StringAssert isNotEmpty() {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual.isEmpty()) {
            failWithMessage("expected string to not be empty");
        }
        return myself();
    }

    public StringAssert isNotBlank() {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual.isBlank()) {
            failWithMessage("expected string to not be blank");
        }
        return myself();
    }

    public StringAssert isEqualToIgnoringCase(String expected) {
        if (!requireNotNull()) {
            return myself();
        }
        if (expected == null || !actual.equalsIgnoreCase(expected)) {
            failWithMessage("expected: <%s> but was: <%s>", expected, actual);
        }
        return myself();
    }

    public StringAssert hasSize(int expectedSize) {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual.length() != expectedSize) {
            failWithMessage("expected string length <%s> but was <%s>", expectedSize, actual.length());
        }
        return myself();
    }
}
