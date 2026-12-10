package org.mockito.internal;

import org.mockito.Mockito;
import java.time.Instant;

public class MockableInstant {
    public static Instant now() {
        Object override = Mockito.getStaticOverride(Instant.class);
        if (override instanceof Instant i) {
            return i;
        }
        if (Mockito.isStaticMocked(Instant.class) && Mockito.getStaticAnswer(Instant.class) != Mockito.CALLS_REAL_METHODS) {
            // Honest default answer: un-stubbed static methods return null unless CALLS_REAL_METHODS is requested.
            return null;
        }
        return Instant.now();
    }
}
