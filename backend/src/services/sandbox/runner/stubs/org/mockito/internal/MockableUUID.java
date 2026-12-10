package org.mockito.internal;

import org.mockito.Mockito;
import java.util.UUID;

public class MockableUUID {
    public static UUID randomUUID() {
        Object override = Mockito.getStaticOverride(UUID.class);
        if (override instanceof UUID u) {
            return u;
        }
        if (Mockito.isStaticMocked(UUID.class) && Mockito.getStaticAnswer(UUID.class) != Mockito.CALLS_REAL_METHODS) {
            // Honest default answer: un-stubbed static methods return null unless CALLS_REAL_METHODS is requested.
            return null;
        }
        return UUID.randomUUID();
    }
}
