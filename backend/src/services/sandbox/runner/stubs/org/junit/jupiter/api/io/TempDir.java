package org.junit.jupiter.api.io;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * Sandbox stub of JUnit Jupiter {@code @TempDir} for method parameters and fields.
 * Directories are created under /tmp (tmpfs in the sandbox container) and are always
 * removed in the runner's finally block, including on failure, abort, and timeout.
 */
@Target({ ElementType.FIELD, ElementType.PARAMETER, ElementType.ANNOTATION_TYPE })
@Retention(RetentionPolicy.RUNTIME)
public @interface TempDir {

    CleanupMode cleanup() default CleanupMode.ALWAYS;
}
