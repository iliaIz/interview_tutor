package org.mockito;

/**
 * Allows creating customized argument matchers.
 */
public interface ArgumentMatcher<T> {
    boolean matches(T argument);

    default Class<?> type() {
        return Void.class;
    }
}
