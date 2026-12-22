package org.springframework.boot.test.json;

import org.assertj.core.api.Assertions;
import org.assertj.core.api.BigDecimalAssert;
import org.assertj.core.api.StringAssert;
import java.math.BigDecimal;
import java.util.Map;

public class JsonContent<T> {
    private final String json;
    private final Map<String, Object> values;

    public JsonContent(String json, Map<String, Object> values) {
        this.json = json;
        this.values = values;
    }

    public String getJson() {
        return json;
    }

    public StringAssert extractingJsonPathStringValue(String jsonPath) {
        Object val = values.get(key(jsonPath));
        return Assertions.assertThat(val != null ? String.valueOf(val) : null);
    }

    public BigDecimalAssert extractingJsonPathNumberValue(String jsonPath) {
        Object val = values.get(key(jsonPath));
        return Assertions.assertThat(val != null ? new BigDecimal(String.valueOf(val)) : null);
    }

    public JsonContent<T> hasEmptyJsonPathValue(String jsonPath) {
        Object val = values.get(key(jsonPath));
        if (val != null) {
            throw new AssertionError("Expected empty JSON path <" + jsonPath + "> but was: <" + val + ">");
        }
        return this;
    }

    private static String key(String jsonPath) {
        return jsonPath.startsWith("$.") ? jsonPath.substring(2) : jsonPath;
    }
}
