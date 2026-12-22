package org.assertj.core.api;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Objects;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.function.Predicate;
import org.assertj.core.groups.Tuple;

public class CollectionAssert<E> extends AbstractAssert<CollectionAssert<E>, Collection<E>> {
    public CollectionAssert(Collection<E> actual) {
        super(actual);
    }

    CollectionAssert(Collection<E> actual, Consumer<String> failureSink) {
        super(actual, failureSink);
    }

    public CollectionAssert<E> hasSize(int expectedSize) {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual.size() != expectedSize) {
            failWithMessage("expected size <%s> but was: <%s>", expectedSize, actual.size());
        }
        return myself();
    }

    public CollectionAssert<E> contains(Object... elements) {
        if (!requireNotNull()) {
            return myself();
        }
        for (Object element : elements) {
            if (!actual.contains(element)) {
                failWithMessage("expected collection to contain: <%s> but was: <%s>", element, actual);
            }
        }
        return myself();
    }

    public CollectionAssert<E> containsAll(Collection<? extends E> elements) {
        if (!requireNotNull()) {
            return myself();
        }
        for (Object element : elements) {
            if (!actual.contains(element)) {
                failWithMessage("expected collection to contain: <%s> but was: <%s>", element, actual);
            }
        }
        return myself();
    }

    public CollectionAssert<E> doesNotContain(Object... elements) {
        if (!requireNotNull()) {
            return myself();
        }
        for (Object element : elements) {
            if (actual.contains(element)) {
                failWithMessage("expected collection not to contain: <%s>", element);
            }
        }
        return myself();
    }

    public CollectionAssert<E> isEmpty() {
        if (!requireNotNull()) {
            return myself();
        }
        if (!actual.isEmpty()) {
            failWithMessage("expected collection to be empty but was: <%s>", actual);
        }
        return myself();
    }

    public CollectionAssert<E> isNotEmpty() {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual.isEmpty()) {
            failWithMessage("expected collection to not be empty");
        }
        return myself();
    }

    public CollectionAssert<E> containsExactly(Object... elements) {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual.size() != elements.length) {
            failWithMessage("expected size <%s> but was: <%s>", elements.length, actual.size());
            return myself();
        }
        int index = 0;
        for (E item : actual) {
            if (!Objects.equals(item, elements[index])) {
                failWithMessage("at index %s expected <%s> but was <%s>", index, elements[index], item);
                return myself();
            }
            index++;
        }
        return myself();
    }

    public CollectionAssert<E> containsExactlyInAnyOrder(Object... elements) {
        if (!requireNotNull()) {
            return myself();
        }
        if (actual.size() != elements.length) {
            failWithMessage("expected size <%s> but was: <%s>", elements.length, actual.size());
            return myself();
        }
        List<Object> remaining = new ArrayList<>(Arrays.asList(elements));
        for (E item : actual) {
            if (!remaining.remove(item)) {
                failWithMessage("expected exactly elements in any order: <%s> but could not match element <%s>",
                    Arrays.toString(elements), item);
                return myself();
            }
        }
        return myself();
    }

    public <R> CollectionAssert<R> extracting(Function<? super E, R> extractor) {
        if (!requireNotNull()) {
            return new CollectionAssert<>(new ArrayList<>(), failureSink());
        }
        List<R> extracted = new ArrayList<>();
        for (E item : actual) {
            extracted.add(extractor.apply(item));
        }
        return new CollectionAssert<>(extracted, failureSink());
    }

    @SafeVarargs
    public final CollectionAssert<Tuple> extracting(Function<? super E, ?>... extractors) {
        if (!requireNotNull()) {
            return new CollectionAssert<>(new ArrayList<>(), failureSink());
        }
        List<Tuple> extracted = new ArrayList<>();
        for (E item : actual) {
            Object[] values = new Object[extractors.length];
            for (int i = 0; i < extractors.length; i++) {
                values[i] = extractors[i].apply(item);
            }
            extracted.add(Tuple.tuple(values));
        }
        return new CollectionAssert<>(extracted, failureSink());
    }

    public CollectionAssert<Object> extracting(String propertyOrField) {
        if (!requireNotNull()) {
            return new CollectionAssert<>(new ArrayList<>(), failureSink());
        }
        List<Object> extracted = new ArrayList<>();
        for (E item : actual) {
            try {
                extracted.add(PropertyExtractor.extract(item, propertyOrField));
            } catch (RuntimeException error) {
                failWithMessage("failed to extract property <%s>: %s", propertyOrField, error.getMessage());
                extracted.add(null);
            }
        }
        return new CollectionAssert<>(extracted, failureSink());
    }

    public CollectionAssert<Tuple> extracting(String... properties) {
        if (!requireNotNull()) {
            return new CollectionAssert<>(new ArrayList<>(), failureSink());
        }
        List<Tuple> extracted = new ArrayList<>();
        for (E item : actual) {
            Object[] values = new Object[properties.length];
            for (int i = 0; i < properties.length; i++) {
                try {
                    values[i] = PropertyExtractor.extract(item, properties[i]);
                } catch (RuntimeException error) {
                    failWithMessage("failed to extract property <%s>: %s", properties[i], error.getMessage());
                }
            }
            extracted.add(Tuple.tuple(values));
        }
        return new CollectionAssert<>(extracted, failureSink());
    }

    public CollectionAssert<E> filteredOn(Predicate<? super E> filter) {
        if (!requireNotNull()) {
            return new CollectionAssert<>(new ArrayList<>(), failureSink());
        }
        List<E> filtered = new ArrayList<>();
        for (E item : actual) {
            if (filter.test(item)) {
                filtered.add(item);
            }
        }
        return new CollectionAssert<>(filtered, failureSink());
    }

    public CollectionAssert<E> allMatch(Predicate<? super E> predicate) {
        if (!requireNotNull()) {
            return myself();
        }
        for (E item : actual) {
            if (!predicate.test(item)) {
                failWithMessage("element <%s> does not match predicate", item);
            }
        }
        return myself();
    }

    public CollectionAssert<E> anyMatch(Predicate<? super E> predicate) {
        if (!requireNotNull()) {
            return myself();
        }
        for (E item : actual) {
            if (predicate.test(item)) {
                return myself();
            }
        }
        failWithMessage("no element matches predicate in collection");
        return myself();
    }

    public CollectionAssert<E> noneMatch(Predicate<? super E> predicate) {
        if (!requireNotNull()) {
            return myself();
        }
        for (E item : actual) {
            if (predicate.test(item)) {
                failWithMessage("element <%s> unexpectedly matched predicate", item);
            }
        }
        return myself();
    }

    public CollectionAssert<E> allSatisfy(Consumer<? super E> requirements) {
        if (!requireNotNull()) {
            return myself();
        }
        List<String> failures = new ArrayList<>();
        int index = 0;
        for (E item : actual) {
            try {
                requirements.accept(item);
            } catch (AssertionError error) {
                failures.add("element at index " + index + " <" + item + ">: "
                    + (error.getMessage() != null ? error.getMessage() : error.toString()));
            }
            index++;
        }
        if (!failures.isEmpty()) {
            failWithMessage("all elements must satisfy requirements but some did not:%n%s",
                String.join(System.lineSeparator(), failures));
        }
        return myself();
    }

    public CollectionAssert<E> anySatisfy(Consumer<? super E> requirements) {
        if (!requireNotNull()) {
            return myself();
        }
        for (E item : actual) {
            try {
                requirements.accept(item);
                return myself();
            } catch (AssertionError ignored) {
                // try next element
            }
        }
        failWithMessage("no elements satisfy requirements in collection");
        return myself();
    }

    public CollectionAssert<E> noneSatisfy(Consumer<? super E> requirements) {
        if (!requireNotNull()) {
            return myself();
        }
        for (E item : actual) {
            boolean satisfied;
            try {
                requirements.accept(item);
                satisfied = true;
            } catch (AssertionError ignored) {
                satisfied = false;
            }
            if (satisfied) {
                failWithMessage("element <%s> unexpectedly satisfied requirements", item);
                return myself();
            }
        }
        return myself();
    }
}
