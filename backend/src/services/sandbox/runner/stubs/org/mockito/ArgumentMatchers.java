package org.mockito;

import java.util.function.Consumer;
import java.util.function.Predicate;

public class ArgumentMatchers {
    public static <T> T any() {
        Mockito.registerMatcher(new AnyMatcher(Object.class, "any()"));
        return null;
    }

    public static <T> T any(Class<T> type) {
        Mockito.registerMatcher(new AnyMatcher(type, "any(" + type.getSimpleName() + ")"));
        return null;
    }

    public static <T> T isA(Class<T> type) {
        Mockito.registerMatcher(new AnyMatcher(type, "isA(" + type.getSimpleName() + ")"));
        return null;
    }

    public static String anyString() {
        Mockito.registerMatcher(new AnyMatcher(String.class, "anyString()"));
        return "";
    }

    public static int anyInt() {
        Mockito.registerMatcher(new AnyMatcher(Integer.class, "anyInt()"));
        return 0;
    }

    public static long anyLong() {
        Mockito.registerMatcher(new AnyMatcher(Long.class, "anyLong()"));
        return 0L;
    }

    public static boolean anyBoolean() {
        Mockito.registerMatcher(new AnyMatcher(Boolean.class, "anyBoolean()"));
        return false;
    }

    public static double anyDouble() {
        Mockito.registerMatcher(new AnyMatcher(Double.class, "anyDouble()"));
        return 0.0d;
    }

    public static float anyFloat() {
        Mockito.registerMatcher(new AnyMatcher(Float.class, "anyFloat()"));
        return 0.0f;
    }

    public static <T> T eq(T value) {
        Mockito.registerMatcher(new EqMatcher(value));
        return value;
    }

    public static <T> T isNull() {
        Mockito.registerMatcher(new NullMatcher());
        return null;
    }

    public static <T> T isNotNull() {
        Mockito.registerMatcher(new NotNullMatcher());
        return null;
    }

    public static <T> T argThat(ArgumentMatcher<T> matcher) {
        Mockito.registerMatcher(new ArgumentMatcherAdapter(matcher, "argThat(...)"));
        return null;
    }

    public static <T> T assertArg(Consumer<T> consumer) {
        Mockito.registerMatcher(new AssertArgMatcher<>(consumer));
        return null;
    }

    public static <T> T assertArg(ThrowingConsumer<T> consumer) {
        Mockito.registerMatcher(new AssertArgMatcher<>(consumer));
        return null;
    }

    public static <T> T assertArgMatches(Predicate<T> predicate) {
        return assertArgMatches(predicate, "assertArgMatches(...)");
    }

    public static <T> T assertArgMatches(Predicate<T> predicate, String description) {
        final Predicate<T> check = predicate;
        Mockito.registerMatcher(new ArgumentMatcherAdapter<T>(
            (T argument) -> check.test(argument),
            description != null ? description : "assertArgMatches(...)"));
        return null;
    }

    @SuppressWarnings("unchecked")
    public static <T> T assertArgMatches(ArgumentMatcher<T> matcher, String... ignored) {
        return argThat(matcher);
    }

    public static char charThat(ArgumentMatcher<Character> matcher) {
        Mockito.registerMatcher(new ArgumentMatcherAdapter<>(matcher, "charThat(...)"));
        return 0;
    }

    public static boolean booleanThat(ArgumentMatcher<Boolean> matcher) {
        Mockito.registerMatcher(new ArgumentMatcherAdapter<>(matcher, "booleanThat(...)"));
        return false;
    }

    public static byte byteThat(ArgumentMatcher<Byte> matcher) {
        Mockito.registerMatcher(new ArgumentMatcherAdapter<>(matcher, "byteThat(...)"));
        return 0;
    }

    public static short shortThat(ArgumentMatcher<Short> matcher) {
        Mockito.registerMatcher(new ArgumentMatcherAdapter<>(matcher, "shortThat(...)"));
        return 0;
    }

    public static int intThat(ArgumentMatcher<Integer> matcher) {
        Mockito.registerMatcher(new ArgumentMatcherAdapter<>(matcher, "intThat(...)"));
        return 0;
    }

    public static long longThat(ArgumentMatcher<Long> matcher) {
        Mockito.registerMatcher(new ArgumentMatcherAdapter<>(matcher, "longThat(...)"));
        return 0L;
    }

    public static float floatThat(ArgumentMatcher<Float> matcher) {
        Mockito.registerMatcher(new ArgumentMatcherAdapter<>(matcher, "floatThat(...)"));
        return 0.0f;
    }

    public static double doubleThat(ArgumentMatcher<Double> matcher) {
        Mockito.registerMatcher(new ArgumentMatcherAdapter<>(matcher, "doubleThat(...)"));
        return 0.0d;
    }

    public interface Matcher {
        boolean matches(Object actual);

        default String describe() {
            return String.valueOf(this);
        }
    }

    public static class AnyMatcher implements Matcher {
        private final Class<?> type;
        private final String description;

        public AnyMatcher(Class<?> type) {
            this(type, "any(" + type.getSimpleName() + ")");
        }

        public AnyMatcher(Class<?> type, String description) {
            this.type = type;
            this.description = description;
        }

        public boolean matches(Object actual) {
            if (actual == null) return true;
            return type.isInstance(actual);
        }

        public String describe() {
            return description;
        }
    }

    public static class EqMatcher implements Matcher {
        private final Object expected;

        public EqMatcher(Object expected) {
            this.expected = expected;
        }

        public boolean matches(Object actual) {
            return java.util.Objects.equals(expected, actual);
        }

        public String describe() {
            return "eq(" + expected + ")";
        }
    }

    public static class NullMatcher implements Matcher {
        public boolean matches(Object actual) {
            return actual == null;
        }

        public String describe() {
            return "isNull()";
        }
    }

    public static class NotNullMatcher implements Matcher {
        public boolean matches(Object actual) {
            return actual != null;
        }

        public String describe() {
            return "notNull()";
        }
    }

    public static class AssertArgMatcher<T> implements Matcher {
        private final Consumer<T> consumer;

        public AssertArgMatcher(Consumer<T> consumer) {
            this.consumer = consumer;
        }

        @SuppressWarnings("unchecked")
        public boolean matches(Object actual) {
            consumer.accept((T) actual);
            return true;
        }

        public String describe() {
            return "assertArg(...)";
        }
    }

    public static class ArgumentMatcherAdapter<T> implements Matcher {
        private final ArgumentMatcher<T> matcher;
        private final String description;

        public ArgumentMatcherAdapter(ArgumentMatcher<T> matcher, String description) {
            this.matcher = matcher;
            this.description = description;
        }

        @SuppressWarnings("unchecked")
        public boolean matches(Object actual) {
            try {
                return matcher.matches((T) actual);
            } catch (ClassCastException e) {
                return false;
            }
        }

        public String describe() {
            return description;
        }
    }
}
