package org.junit.jupiter.api;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * Sandbox stub of JUnit Jupiter {@code @RepeatedTest}.
 * The runner executes {@link #value()} deterministic repetitions and injects RepetitionInfo.
 */
@Target({ ElementType.ANNOTATION_TYPE, ElementType.METHOD })
@Retention(RetentionPolicy.RUNTIME)
public @interface RepeatedTest {

    int value() default 10;

    String name() default "[{index}] {displayName}";
}
