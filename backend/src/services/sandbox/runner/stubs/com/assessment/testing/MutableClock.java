package com.assessment.testing;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Objects;

/**
 * Deterministic, manually driven {@link Clock} for sandbox tests.
 *
 * <p>Time only moves when a caller invokes {@link #advance(Duration)}, {@link #advanceMillis(long)},
 * or {@link #setInstant(Instant)}. There is no system clock fallback and no background thread.
 * The current instant is held in a volatile state object shared by clocks produced through
 * {@link #withZone(ZoneId)}, so advancing one handle is immediately visible through every handle
 * and to other threads holding the same injected clock.</p>
 */
public final class MutableClock extends Clock {

    private final State state;
    private final ZoneId zone;

    public MutableClock(Instant initialInstant, ZoneId zone) {
        this(new State(Objects.requireNonNull(initialInstant, "initialInstant")),
                Objects.requireNonNull(zone, "zone"));
    }

    public MutableClock(Instant initialInstant) {
        this(initialInstant, ZoneOffset.UTC);
    }

    private MutableClock(State state, ZoneId zone) {
        this.state = state;
        this.zone = zone;
    }

    public static MutableClock of(Instant initialInstant, ZoneId zone) {
        return new MutableClock(initialInstant, zone);
    }

    public static MutableClock of(Instant initialInstant) {
        return new MutableClock(initialInstant);
    }

    public static MutableClock atEpoch(ZoneId zone) {
        return new MutableClock(Instant.EPOCH, zone);
    }

    public static MutableClock atEpoch() {
        return new MutableClock(Instant.EPOCH);
    }

    @Override
    public ZoneId getZone() {
        return zone;
    }

    /**
     * Returns a clock in the requested zone that shares the same mutable instant state.
     */
    @Override
    public MutableClock withZone(ZoneId newZone) {
        Objects.requireNonNull(newZone, "zone");
        if (newZone.equals(this.zone)) {
            return this;
        }
        return new MutableClock(state, newZone);
    }

    @Override
    public Instant instant() {
        return state.instant;
    }

    @Override
    public long millis() {
        return state.instant.toEpochMilli();
    }

    /**
     * Advances the virtual instant by the given non-negative duration.
     *
     * @throws IllegalArgumentException when {@code duration} is negative
     */
    public MutableClock advance(Duration duration) {
        Objects.requireNonNull(duration, "duration");
        if (duration.isNegative()) {
            throw new IllegalArgumentException("Cannot advance MutableClock by a negative duration: " + duration);
        }
        synchronized (state) {
            state.instant = state.instant.plus(duration);
        }
        return this;
    }

    /**
     * Advances the virtual instant by the given non-negative millisecond count.
     *
     * @throws IllegalArgumentException when {@code millis} is negative
     */
    public MutableClock advanceMillis(long millis) {
        if (millis < 0) {
            throw new IllegalArgumentException("Cannot advance MutableClock by a negative millis value: " + millis);
        }
        return advance(Duration.ofMillis(millis));
    }

    /**
     * Sets the virtual instant absolutely. Setting an earlier instant is permitted; only negative
     * advances are rejected.
     */
    public MutableClock setInstant(Instant newInstant) {
        Objects.requireNonNull(newInstant, "instant");
        synchronized (state) {
            state.instant = newInstant;
        }
        return this;
    }

    @Override
    public String toString() {
        return "MutableClock[" + state.instant + "," + zone + "]";
    }

    private static final class State {
        private volatile Instant instant;

        private State(Instant initialInstant) {
            this.instant = initialInstant;
        }
    }
}
