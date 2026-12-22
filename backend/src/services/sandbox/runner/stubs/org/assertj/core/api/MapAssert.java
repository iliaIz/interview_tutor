package org.assertj.core.api;

import java.util.Map;
import java.util.Objects;
import java.util.function.Consumer;

public class MapAssert<K, V> extends AbstractAssert<MapAssert<K, V>, Map<K, V>> {
    public MapAssert(Map<K, V> actual) {
        super(actual);
    }

    MapAssert(Map<K, V> actual, Consumer<String> failureSink) {
        super(actual, failureSink);
    }

    public MapAssert<K, V> hasSize(int expectedSize) {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual.size() != expectedSize) {
            failWithMessage("expected map size <%s> but was: <%s>", expectedSize, actual.size());
        }
        return myself();
    }

    public MapAssert<K, V> containsKey(K key) {
        if (!requireNotNull()) {
            return myself();
        }
        if (!actual.containsKey(key)) {
            failWithMessage("expected map to contain key: <%s>", key);
        }
        return myself();
    }

    public MapAssert<K, V> containsEntry(K key, V value) {
        if (!requireNotNull()) {
            return myself();
        }
        if (!actual.containsKey(key) || !Objects.equals(actual.get(key), value)) {
            failWithMessage("expected map to contain entry <%s=%s> but was: <%s>", key, value, actual.get(key));
        }
        return myself();
    }

    public MapAssert<K, V> isEmpty() {
        if (!requireNotNull()) {
            return myself();
        }
        if (!actual.isEmpty()) {
            failWithMessage("expected map to be empty");
        }
        return myself();
    }

    public MapAssert<K, V> isNotEmpty() {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual.isEmpty()) {
            failWithMessage("expected map not to be empty");
        }
        return myself();
    }
}
