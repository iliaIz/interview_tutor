package org.junit.jupiter.api;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import java.util.concurrent.TimeUnit;

/**
 * Sandbox stub of JUnit Jupiter {@code @Timeout}.
 * Timeout is cooperative and enforced by the runner on the existing per-test worker thread;
 * no additional timeout timer thread is spawned.
 */
@Target({ ElementType.TYPE, ElementType.METHOD, ElementType.ANNOTATION_TYPE })
@Retention(RetentionPolicy.RUNTIME)
public @interface Timeout {

    long value();

    TimeUnit unit() default TimeUnit.SECONDS;

    ThreadMode threadMode() default ThreadMode.INFERRED;

    enum ThreadMode {
        INFERRED,
        SAME_THREAD,
        SEPARATE_THREAD
    }
}
