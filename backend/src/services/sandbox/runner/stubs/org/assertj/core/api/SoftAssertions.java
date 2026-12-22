package org.assertj.core.api;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Consumer;
import org.springframework.boot.test.json.JsonContent;

/**
 * Pure-Java soft assertion collector (no ByteBuddy/proxy generation). Every failure is stored in
 * encounter order and reported in one AssertionError by assertAll()/assertSoftly().
 */
public class SoftAssertions {
    private final List<String> errors = new ArrayList<>();

    public static void assertSoftly(Consumer<SoftAssertions> softly) {
        SoftAssertions assertions = new SoftAssertions();
        softly.accept(assertions);
        assertions.assertAll();
    }

    public <T> ObjectAssert<T> assertThat(T actual) {
        return new ObjectAssert<>(actual, this::collectFailure);
    }

    public BigDecimalAssert assertThat(BigDecimal actual) {
        return new BigDecimalAssert(actual, this::collectFailure);
    }

    public BooleanAssert assertThat(Boolean actual) {
        return new BooleanAssert(actual, this::collectFailure);
    }

    public LongAssert assertThat(Long actual) {
        return new LongAssert(actual, this::collectFailure);
    }

    public LongAssert assertThat(long actual) {
        return new LongAssert(actual, this::collectFailure);
    }

    public DoubleAssert assertThat(Double actual) {
        return new DoubleAssert(actual, this::collectFailure);
    }

    public DoubleAssert assertThat(double actual) {
        return new DoubleAssert(actual, this::collectFailure);
    }

    public IntegerAssert assertThat(Integer actual) {
        return new IntegerAssert(actual, this::collectFailure);
    }

    public IntegerAssert assertThat(int actual) {
        return new IntegerAssert(actual, this::collectFailure);
    }

    public StringAssert assertThat(String actual) {
        return new StringAssert(actual, this::collectFailure);
    }

    public <E> CollectionAssert<E> assertThat(Collection<E> actual) {
        return new CollectionAssert<>(actual, this::collectFailure);
    }

    public <E> CollectionAssert<E> assertThat(List<E> actual) {
        return new CollectionAssert<>(actual, this::collectFailure);
    }

    public <K, V> MapAssert<K, V> assertThat(Map<K, V> actual) {
        return new MapAssert<>(actual, this::collectFailure);
    }

    public ThrowableAssert assertThat(Throwable actual) {
        return new ThrowableAssert(actual, this::collectFailure);
    }

    public <T> OptionalAssert<T> assertThat(Optional<T> actual) {
        return new OptionalAssert<>(actual, this::collectFailure);
    }

    public <T> JsonContentAssert<T> assertThat(JsonContent<T> actual) {
        return new JsonContentAssert<>(actual, this::collectFailure);
    }

    public ThrowableAssert assertThatThrownBy(Assertions.ThrowingCallable shouldRaiseThrowable) {
        try {
            shouldRaiseThrowable.run();
        } catch (Throwable thrown) {
            return new ThrowableAssert(thrown, this::collectFailure);
        }
        collectFailure("Expecting code to raise a throwable.");
        return new ThrowableAssert(null, this::collectFailure, true);
    }

    public ThrowableAssert assertThatCode(Assertions.ThrowingCallable shouldNotRaiseThrowable) {
        try {
            shouldNotRaiseThrowable.run();
            return new ThrowableAssert(null, this::collectFailure);
        } catch (Throwable thrown) {
            return new ThrowableAssert(thrown, this::collectFailure);
        }
    }

    public void assertAll() {
        if (errors.isEmpty()) {
            return;
        }
        String plural = errors.size() == 1 ? " failure)" : " failures)";
        StringBuilder message = new StringBuilder("Multiple Failures (").append(errors.size()).append(plural);
        for (String error : errors) {
            message.append(System.lineSeparator()).append("  ").append(error);
        }
        throw new AssertionError(message.toString());
    }

    public int errorCount() {
        return errors.size();
    }

    public List<String> errorsCollected() {
        return List.copyOf(errors);
    }

    private void collectFailure(String message) {
        errors.add(message);
    }
}
