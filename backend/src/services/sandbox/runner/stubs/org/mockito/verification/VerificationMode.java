package org.mockito.verification;

public interface VerificationMode {
    int getTimes();

    default boolean isNonGreedy() {
        return false;
    }
}
