package org.assertj.core.api;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.assertj.core.groups.Tuple;
import org.springframework.boot.test.json.JsonContent;

/**
 * Static AssertJ-compatible entry points backed by pure-Java stubs (no external JAR/ByteBuddy).
 * Specialized assert classes live in this package; nested ThrowableCallable remains for compatibility.
 */
public class Assertions {
    @FunctionalInterface
    public interface ThrowingCallable {
        void run() throws Throwable;
    }

    public static <T> ObjectAssert<T> assertThat(T actual) {
        return new ObjectAssert<>(actual);
    }

    public static BigDecimalAssert assertThat(BigDecimal actual) {
        return new BigDecimalAssert(actual);
    }

    public static BooleanAssert assertThat(Boolean actual) {
        return new BooleanAssert(actual);
    }

    public static LongAssert assertThat(Long actual) {
        return new LongAssert(actual);
    }

    public static LongAssert assertThat(long actual) {
        return new LongAssert(actual);
    }

    public static DoubleAssert assertThat(Double actual) {
        return new DoubleAssert(actual);
    }

    public static DoubleAssert assertThat(double actual) {
        return new DoubleAssert(actual);
    }

    public static IntegerAssert assertThat(Integer actual) {
        return new IntegerAssert(actual);
    }

    public static IntegerAssert assertThat(int actual) {
        return new IntegerAssert(actual);
    }

    public static StringAssert assertThat(String actual) {
        return new StringAssert(actual);
    }

    public static <E> CollectionAssert<E> assertThat(Collection<E> actual) {
        return new CollectionAssert<>(actual);
    }

    public static <E> CollectionAssert<E> assertThat(List<E> actual) {
        return new CollectionAssert<>(actual);
    }

    public static <K, V> MapAssert<K, V> assertThat(Map<K, V> actual) {
        return new MapAssert<>(actual);
    }

    public static ThrowableAssert assertThat(Throwable actual) {
        return new ThrowableAssert(actual);
    }

    public static <T> OptionalAssert<T> assertThat(Optional<T> actual) {
        return new OptionalAssert<>(actual);
    }

    public static <T> JsonContentAssert<T> assertThat(JsonContent<T> actual) {
        return new JsonContentAssert<>(actual);
    }

    public static ThrowableAssert assertThatThrownBy(ThrowingCallable shouldRaiseThrowable) {
        try {
            shouldRaiseThrowable.run();
        } catch (Throwable thrown) {
            return new ThrowableAssert(thrown);
        }
        throw new AssertionError("Expecting code to raise a throwable.");
    }

    public static ThrowableAssert assertThatCode(ThrowingCallable shouldNotRaiseThrowable) {
        try {
            shouldNotRaiseThrowable.run();
            return new ThrowableAssert(null);
        } catch (Throwable thrown) {
            return new ThrowableAssert(thrown);
        }
    }

    public static Tuple tuple(Object... values) {
        return Tuple.tuple(values);
    }
}
