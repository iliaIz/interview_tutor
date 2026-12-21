package org.mockito;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

@Target({ElementType.FIELD, ElementType.PARAMETER})
@Retention(RetentionPolicy.RUNTIME)
public @interface Mock {
    Strictness strictness() default Strictness.WARN;

    enum Strictness {
        STRICT_STUBS,
        LENIENT,
        WARN
    }
}
