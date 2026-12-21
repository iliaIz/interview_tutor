package com.assessment.testing;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Comparator;
import java.util.Objects;
import java.util.PriorityQueue;

/**
 * Deterministic single-threaded virtual scheduler.
 *
 * <p>No threads are created and {@link Thread#sleep(long)} is never used: all tasks execute on the
 * calling thread when {@link #advanceBy(Duration)} or {@link #runUntilIdle()} drains the queue.</p>
 *
 * <p>Ordering is strictly {@code (scheduledNanos, sequence)}: tasks due at the same virtual instant
 * run in FIFO registration order. A task scheduled during a drain for the current virtual instant
 * is executed in that same drain before the surrounding {@code advanceBy} returns.</p>
 *
 * <p>Recurring semantics:</p>
 * <ul>
 *   <li>fixed-rate: the next run is scheduled at {@code previousScheduled + period}; if that instant
 *       is already behind the current virtual time (for example after a re-entrant advance), the
 *       overdue run is clamped to the current virtual time. Wall-clock time never influences
 *       scheduling, so there is no drift.</li>
 *   <li>fixed-delay: the next run is scheduled at {@code currentVirtualTime + delay} after the task
 *       completes.</li>
 *   <li>If a task throws, the exception propagates out of {@code advanceBy}/{@code runUntilIdle};
 *       the throwing recurring task is not rescheduled, remaining queued tasks keep their order and
 *       due times, and virtual time stays at the throwing task's scheduled instant.</li>
 * </ul>
 *
 * <p>{@link #runUntilIdle()} drains until the queue has no pending tasks (one-shot tasks always
 * terminate; recurring tasks must be cancelled first).</p>
 */
public final class VirtualScheduler {

    /** Cancellation handle returned by every scheduling method. */
    public interface Cancellable {
        void cancel();

        boolean isCancelled();
    }

    private enum Kind {
        ONCE,
        FIXED_RATE,
        FIXED_DELAY
    }

    private static final class Task implements Cancellable {
        private final long sequence;
        private final Runnable action;
        private final Kind kind;
        private final long recurringNanos;
        private long scheduledNanos;
        private volatile boolean cancelled;

        private Task(long sequence, Runnable action, Kind kind, long recurringNanos, long scheduledNanos) {
            this.sequence = sequence;
            this.action = action;
            this.kind = kind;
            this.recurringNanos = recurringNanos;
            this.scheduledNanos = scheduledNanos;
        }

        @Override
        public void cancel() {
            cancelled = true;
        }

        @Override
        public boolean isCancelled() {
            return cancelled;
        }
    }

    private static final Comparator<Task> ORDER = Comparator
            .comparingLong((Task task) -> task.scheduledNanos)
            .thenComparingLong(task -> task.sequence);

    private final MutableClock clock;
    private final Instant startInstant;
    private final PriorityQueue<Task> queue = new PriorityQueue<>(ORDER);
    private long currentNanos;
    private long nextSequence;

    public VirtualScheduler() {
        this(Instant.EPOCH);
    }

    public VirtualScheduler(Instant initialInstant) {
        this(new MutableClock(initialInstant, ZoneOffset.UTC));
    }

    public VirtualScheduler(Instant initialInstant, ZoneId zone) {
        this(new MutableClock(initialInstant, zone));
    }

    /**
     * Creates a scheduler driven by the given clock. The scheduler advances that clock as virtual
     * time moves, so code holding the injected clock observes the scheduled virtual time.
     */
    public VirtualScheduler(MutableClock clock) {
        this.clock = Objects.requireNonNull(clock, "clock");
        this.startInstant = clock.instant();
    }

    public MutableClock clock() {
        return clock;
    }

    public synchronized Instant currentTime() {
        return startInstant.plusNanos(currentNanos);
    }

    public synchronized Instant now() {
        return currentTime();
    }

    /** Schedules a one-shot task after {@code delay} of virtual time. */
    public synchronized Cancellable schedule(Runnable task, Duration delay) {
        return enqueue(task, Kind.ONCE, nonNegativeNanos(delay, "delay"), 0L);
    }

    public Cancellable schedule(Runnable task, long delayMillis) {
        return schedule(task, Duration.ofMillis(delayMillis));
    }

    /** Schedules a one-shot task at an absolute virtual instant that is not before {@link #currentTime()}. */
    public synchronized Cancellable scheduleAt(Runnable task, Instant runAt) {
        Objects.requireNonNull(runAt, "runAt");
        Duration delay = Duration.between(currentTime(), runAt);
        if (delay.isNegative()) {
            throw new IllegalArgumentException("runAt " + runAt + " is before current virtual time " + currentTime());
        }
        return schedule(task, delay);
    }

    /** Schedules a fixed-rate task: runs at {@code initialDelay}, then every {@code period}. */
    public synchronized Cancellable scheduleAtFixedRate(Runnable task, Duration initialDelay, Duration period) {
        long initial = nonNegativeNanos(initialDelay, "initialDelay");
        long periodNanos = positiveNanos(period, "period");
        return enqueue(task, Kind.FIXED_RATE, initial, periodNanos);
    }

    public Cancellable scheduleAtFixedRate(Runnable task, long initialDelayMillis, long periodMillis) {
        return scheduleAtFixedRate(task, Duration.ofMillis(initialDelayMillis), Duration.ofMillis(periodMillis));
    }

    /** Schedules a fixed-delay task: runs after {@code initialDelay}, then {@code delay} after each completion. */
    public synchronized Cancellable scheduleWithFixedDelay(Runnable task, Duration initialDelay, Duration delay) {
        long initial = nonNegativeNanos(initialDelay, "initialDelay");
        long delayNanos = positiveNanos(delay, "delay");
        return enqueue(task, Kind.FIXED_DELAY, initial, delayNanos);
    }

    public Cancellable scheduleWithFixedDelay(Runnable task, long initialDelayMillis, long delayMillis) {
        return scheduleWithFixedDelay(task, Duration.ofMillis(initialDelayMillis), Duration.ofMillis(delayMillis));
    }

    /**
     * Advances virtual time by exactly {@code duration}, executing all tasks due up to and
     * including the target virtual instant in {@code (scheduledNanos, sequence)} order.
     */
    public synchronized void advanceBy(Duration duration) {
        Objects.requireNonNull(duration, "duration");
        if (duration.isNegative()) {
            throw new IllegalArgumentException("Cannot advance VirtualScheduler by a negative duration: " + duration);
        }
        long targetNanos = addNanos(currentNanos, toNanos(duration, "duration"));
        while (true) {
            Task head = queue.peek();
            if (head == null || head.scheduledNanos > targetNanos) {
                break;
            }
            executeHead();
        }
        if (targetNanos > currentNanos) {
            currentNanos = targetNanos;
            syncClock();
        }
    }

    public synchronized void advanceBy(long millis) {
        advanceBy(Duration.ofMillis(millis));
    }

    /**
     * Executes queued tasks in order, advancing virtual time to each task's scheduled instant until
     * the queue is empty.
     */
    public synchronized void runUntilIdle() {
        while (!queue.isEmpty()) {
            executeHead();
        }
    }

    private Cancellable enqueue(Runnable task, Kind kind, long initialDelayNanos, long recurringNanos) {
        Objects.requireNonNull(task, "task");
        long dueNanos = addNanos(currentNanos, initialDelayNanos);
        Task entry = new Task(nextSequence++, task, kind, recurringNanos, dueNanos);
        queue.add(entry);
        return entry;
    }

    private void executeHead() {
        Task task = queue.poll();
        if (task == null || task.cancelled) {
            return;
        }
        if (task.scheduledNanos > currentNanos) {
            currentNanos = task.scheduledNanos;
            syncClock();
        }
        task.action.run();
        if (task.kind != Kind.ONCE && !task.cancelled) {
            long next;
            if (task.kind == Kind.FIXED_RATE) {
                next = addNanos(task.scheduledNanos, task.recurringNanos);
            } else {
                next = addNanos(currentNanos, task.recurringNanos);
            }
            if (next < currentNanos) {
                next = currentNanos;
            }
            task.scheduledNanos = next;
            queue.add(task);
        }
    }

    private void syncClock() {
        clock.setInstant(startInstant.plusNanos(currentNanos));
    }

    private static long nonNegativeNanos(Duration duration, String label) {
        Objects.requireNonNull(duration, label);
        if (duration.isNegative()) {
            throw new IllegalArgumentException(label + " must not be negative: " + duration);
        }
        return toNanos(duration, label);
    }

    private static long positiveNanos(Duration duration, String label) {
        Objects.requireNonNull(duration, label);
        if (duration.isZero() || duration.isNegative()) {
            throw new IllegalArgumentException(label + " must be positive: " + duration);
        }
        return toNanos(duration, label);
    }

    private static long toNanos(Duration duration, String label) {
        try {
            return duration.toNanos();
        } catch (ArithmeticException ex) {
            throw new IllegalArgumentException(label + " exceeds supported nanosecond range: " + duration, ex);
        }
    }

    private static long addNanos(long left, long right) {
        try {
            return Math.addExact(left, right);
        } catch (ArithmeticException ex) {
            throw new IllegalArgumentException("Virtual time exceeds supported nanosecond range", ex);
        }
    }
}
