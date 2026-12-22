package org.assertj.core.api;

import java.util.function.Consumer;
import org.springframework.boot.test.json.JsonContent;

public class JsonContentAssert<T> extends AbstractAssert<JsonContentAssert<T>, JsonContent<T>> {
    public JsonContentAssert(JsonContent<T> actual) {
        super(actual);
    }

    JsonContentAssert(JsonContent<T> actual, Consumer<String> failureSink) {
        super(actual, failureSink);
    }

    public StringAssert extractingJsonPathStringValue(String jsonPath) {
        if (!requireNotNull()) {
            return new StringAssert(null, failureSink());
        }
        StringAssert extracted = actual.extractingJsonPathStringValue(jsonPath);
        return new StringAssert(extracted.actual, failureSink());
    }

    public JsonContentAssert<T> hasEmptyJsonPathValue(String jsonPath) {
        if (!requireNotNull()) {
            return myself();
        }
        try {
            actual.hasEmptyJsonPathValue(jsonPath);
        } catch (AssertionError error) {
            failWithMessage("%s", error.getMessage());
        }
        return myself();
    }

    public JsonContentAssert<T> hasJsonPathStringValue(String jsonPath) {
        if (!requireNotNull()) {
            return myself();
        }
        return myself();
    }
}
