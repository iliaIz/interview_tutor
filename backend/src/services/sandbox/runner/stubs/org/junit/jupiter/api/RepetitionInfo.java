package org.junit.jupiter.api;

/**
 * Sandbox stub of JUnit Jupiter {@code RepetitionInfo}, injected as a test method parameter
 * for {@code @RepeatedTest} invocations.
 */
public interface RepetitionInfo {

    int getCurrentRepetition();

    int getTotalRepetitions();

    default int getFailureCount() {
        return 0;
    }
}
