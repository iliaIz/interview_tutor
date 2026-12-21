package org.mockito.junit.jupiter;

import org.mockito.quality.Strictness;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

@Target({ElementType.TYPE, ElementType.METHOD})
@Retention(RetentionPolicy.RUNTIME)
public @interface MockitoSettings {
    Strictness strictness() default Strictness.STRICT_STUBS;
}
