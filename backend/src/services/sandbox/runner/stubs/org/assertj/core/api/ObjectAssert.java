package org.assertj.core.api;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;
import java.util.function.Function;
import org.assertj.core.groups.Tuple;

/** Assertions on arbitrary objects, including single and tuple extraction. */
public class ObjectAssert<T> extends AbstractAssert<ObjectAssert<T>, T> {
    public ObjectAssert(T actual) {
        super(actual);
    }

    ObjectAssert(T actual, Consumer<String> failureSink) {
        super(actual, failureSink);
    }

    public <R> ObjectAssert<R> extracting(Function<? super T, R> extractor) {
        if (!requireNotNull()) {
            return new ObjectAssert<>(null, failureSink());
        }
        return new ObjectAssert<>(extractor.apply(actual), failureSink());
    }

    public ObjectAssert<Object> extracting(String propertyOrField) {
        if (!requireNotNull()) {
            return new ObjectAssert<>(null, failureSink());
        }
        try {
            return new ObjectAssert<>(PropertyExtractor.extract(actual, propertyOrField), failureSink());
        } catch (RuntimeException error) {
            failWithMessage("failed to extract property <%s>: %s", propertyOrField, error.getMessage());
            return new ObjectAssert<>(null, failureSink());
        }
    }

    @SafeVarargs
    public final CollectionAssert<Tuple> extracting(Function<? super T, ?>... extractors) {
        if (!requireNotNull()) {
            return new CollectionAssert<>(new ArrayList<>(), failureSink());
        }
        Object[] values = new Object[extractors.length];
        for (int i = 0; i < extractors.length; i++) {
            values[i] = extractors[i].apply(actual);
        }
        List<Tuple> tuples = new ArrayList<>();
        tuples.add(Tuple.tuple(values));
        return new CollectionAssert<>(tuples, failureSink());
    }

    public CollectionAssert<Tuple> extracting(String... properties) {
        if (!requireNotNull()) {
            return new CollectionAssert<>(new ArrayList<>(), failureSink());
        }
        Object[] values = new Object[properties.length];
        for (int i = 0; i < properties.length; i++) {
            try {
                values[i] = PropertyExtractor.extract(actual, properties[i]);
            } catch (RuntimeException error) {
                failWithMessage("failed to extract property <%s>: %s", properties[i], error.getMessage());
            }
        }
        List<Tuple> tuples = new ArrayList<>();
        tuples.add(Tuple.tuple(values));
        return new CollectionAssert<>(tuples, failureSink());
    }
}
