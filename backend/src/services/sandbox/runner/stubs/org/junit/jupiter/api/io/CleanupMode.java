package org.junit.jupiter.api.io;

/**
 * Sandbox stub of JUnit Jupiter {@code CleanupMode}.
 * The sandbox runner always guarantees cleanup; NEVER is treated as ALWAYS to protect
 * the resident sandbox tmpfs from exhaustion.
 */
public enum CleanupMode {
    ALWAYS,
    ON_SUCCESS,
    NEVER
}
