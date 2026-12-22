package org.junit.jupiter.api;

/**
 * Cooperative deadline shared between the sandbox runner loop and JUnit stubs.
 * Deadlines live in a ThreadLocal on the existing per-test worker thread; no extra
 * timer or per-test thread is created.
 */
public final class TimeoutSupport {

    private static final ThreadLocal<Long> DEADLINE_NANOS = new ThreadLocal<>();

    private TimeoutSupport() {}

    public static void setDeadlineNanos(long deadlineNanos) {
        DEADLINE_NANOS.set(deadlineNanos);
    }

    public static void clear() {
        DEADLINE_NANOS.remove();
    }

    public static boolean isExpired() {
        Long deadline = DEADLINE_NANOS.get();
        return deadline != null && System.nanoTime() - deadline >= 0L;
    }

    public static void check() {
        if (isExpired()) {
            throw new CooperativeTimeoutException();
        }
    }

    public static boolean isCooperativeTimeout(Throwable error) {
        Throwable cur = error;
        int guard = 0;
        while (cur != null && guard++ < 16) {
            if (cur instanceof CooperativeTimeoutException) {
                return true;
            }
            cur = cur.getCause();
        }
        return false;
    }

    public static final class CooperativeTimeoutException extends RuntimeException {
        public CooperativeTimeoutException() {
            super("Cooperative @Timeout deadline exceeded");
        }
    }
}
