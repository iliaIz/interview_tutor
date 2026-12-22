package org.assertj.core.groups;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Objects;

/**
 * Immutable tuple used by multi-extractor assertions, matching AssertJ's org.assertj.core.groups.Tuple.
 */
public final class Tuple {
    private final List<Object> values;

    private Tuple(Object... values) {
        Object[] copy = values == null ? new Object[0] : values.clone();
        this.values = Collections.unmodifiableList(Arrays.asList(copy));
    }

    public static Tuple tuple(Object... values) {
        return new Tuple(values);
    }

    public List<Object> toList() {
        return values;
    }

    public Object get(int index) {
        return values.get(index);
    }

    public int size() {
        return values.size();
    }

    @Override
    public boolean equals(Object other) {
        if (this == other) {
            return true;
        }
        if (!(other instanceof Tuple tuple)) {
            return false;
        }
        return Objects.equals(values, tuple.values);
    }

    @Override
    public int hashCode() {
        return Objects.hash(values);
    }

    @Override
    public String toString() {
        return values.toString();
    }
}
