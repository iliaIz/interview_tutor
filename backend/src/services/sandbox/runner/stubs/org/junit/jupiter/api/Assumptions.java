package org.junit.jupiter.api;

import java.util.function.BooleanSupplier;
import java.util.function.Supplier;
import org.junit.jupiter.api.function.Executable;
import org.opentest4j.TestAbortedException;

/**
 * Minimal sandbox stub of JUnit Jupiter Assumptions: failed assumptions abort the test
 * by throwing TestAbortedException (which the runner classifies as ABORTED, not FAILED).
 */
public final class Assumptions {

    private Assumptions() {}

    public static void assumeTrue(boolean assumption) {
        assumeTrue(assumption, "Assumption failed");
    }

    public static void assumeTrue(boolean assumption, String message) {
        if (!assumption) {
            throw new TestAbortedException(message);
        }
    }

    public static void assumeTrue(boolean assumption, Supplier<String> messageSupplier) {
        assumeTrue(assumption, messageSupplier != null ? messageSupplier.get() : "Assumption failed");
    }

    public static void assumeTrue(BooleanSupplier assumptionSupplier) {
        assumeTrue(assumptionSupplier.getAsBoolean());
    }

    public static void assumeTrue(BooleanSupplier assumptionSupplier, String message) {
        assumeTrue(assumptionSupplier.getAsBoolean(), message);
    }

    public static void assumeTrue(BooleanSupplier assumptionSupplier, Supplier<String> messageSupplier) {
        assumeTrue(assumptionSupplier.getAsBoolean(), messageSupplier);
    }

    public static void assumeFalse(boolean assumption) {
        assumeFalse(assumption, "Assumption failed");
    }

    public static void assumeFalse(boolean assumption, String message) {
        if (assumption) {
            throw new TestAbortedException(message);
        }
    }

    public static void assumeFalse(boolean assumption, Supplier<String> messageSupplier) {
        assumeFalse(assumption, messageSupplier != null ? messageSupplier.get() : "Assumption failed");
    }

    public static void assumeFalse(BooleanSupplier assumptionSupplier) {
        assumeFalse(assumptionSupplier.getAsBoolean());
    }

    public static void assumeFalse(BooleanSupplier assumptionSupplier, String message) {
        assumeFalse(assumptionSupplier.getAsBoolean(), message);
    }

    public static void assumeFalse(BooleanSupplier assumptionSupplier, Supplier<String> messageSupplier) {
        assumeFalse(assumptionSupplier.getAsBoolean(), messageSupplier);
    }

    public static void assumingThat(boolean assumption, Executable executable) {
        if (!assumption) {
            return;
        }
        try {
            executable.execute();
        } catch (RuntimeException | Error t) {
            throw t;
        } catch (Throwable t) {
            throw new RuntimeException(t);
        }
    }

    public static void assumingThat(BooleanSupplier assumptionSupplier, Executable executable) {
        assumingThat(assumptionSupplier.getAsBoolean(), executable);
    }

    public static <V> V abort() {
        throw new TestAbortedException();
    }

    public static <V> V abort(String message) {
        throw new TestAbortedException(message);
    }

    public static <V> V abort(Supplier<String> messageSupplier) {
        throw new TestAbortedException(messageSupplier != null ? messageSupplier.get() : null);
    }
}
