package com.assessment.sandbox;

import jdk.jfr.FlightRecorder;
import jdk.jfr.Recording;
import jdk.jfr.consumer.RecordedEvent;
import jdk.jfr.consumer.RecordingFile;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Scoped JDK 21 JFR monitor for {@code jdk.VirtualThreadPinned} events.
 *
 * <p><b>Why one shared recording:</b> the mutation pipeline evaluates mutants of one kata in
 * parallel, so several sandbox sessions are active in the same daemon JVM at the same time. Two
 * concurrent in-memory JFR recordings interfere on {@link Recording#dump(Path)}: a snapshot of
 * one recording can observe an empty in-memory buffer while another recording is being dumped.
 * A surviving pin mutant was traced to exactly this race (dumped file with zero events).
 *
 * <p>To remove the overlap, every active session shares a single in-memory recording named
 * {@code sandbox-vt-pinning}, reference-counted so it starts with the first session and is
 * stopped/closed with the last one. Dumping a memory recording drains its buffer, therefore each
 * dump is harvested under one JVM-wide lock into a bounded central deque of sequenced event times.
 * A session keeps its own watermark and counts only events harvested after its previous query
 * (preserving the original drain-per-dump semantics, so each {@link #getPinnedEventCount()} call
 * reports fresh pinning only). All JFR lifecycle and dump operations are serialized by that lock.
 *
 * <p>The session is stored in an {@link InheritableThreadLocal} because tests run candidate code
 * on virtual threads and inherit the value at creation. The {@code jdk.VirtualThreadPinned} event
 * carries no stack trace in this JVM, so events are attributed purely by session timeline;
 * sessions that overlap share the event stream and their pin assertions must be serialized.
 */
public final class VirtualThreadPinningMonitor {

    private static final String EVENT_NAME = "jdk.VirtualThreadPinned";
    private static final String RECORDING_NAME = "sandbox-vt-pinning";
    private static final InheritableThreadLocal<Session> CURRENT_SESSION = new InheritableThreadLocal<>();
    private static final Object JFR_LOCK = new Object();
    private static final Deque<HarvestedEvent> PINNED_EVENTS = new ArrayDeque<>();
    private static final int MAX_STORED_EVENTS = 50_000;

    private static int activeSessions = 0;
    private static Recording sharedRecording = null;
    private static long lastSequence = 0L;

    private VirtualThreadPinningMonitor() {}

    /**
     * Pinned events attributed to the calling thread's active session since its previous query.
     *
     * @return the event count, or {@code 0} when JFR is unavailable, no session is active, or the
     *         dump/parse fails. This method never throws.
     */
    public static long getPinnedEventCount() {
        Session session = CURRENT_SESSION.get();
        return session != null ? session.countPinnedEvents() : 0L;
    }

    /**
     * Registers a new session with the shared JFR recording and installs it for this thread (and
     * for threads created from it).
     *
     * @param classLoaderName diagnostic label of the sandbox class loader; never used to attribute
     *                        events (the JFR event has no stack trace to match against)
     */
    static Session startSession(String classLoaderName) {
        Session previous = CURRENT_SESSION.get();
        if (previous != null) {
            // Defensive: an unclosed previous session would otherwise keep the refcount elevated.
            previous.close();
        }
        Session session;
        synchronized (JFR_LOCK) {
            session = new Session(classLoaderName, Instant.now(), lastSequence);
            activeSessions++;
            ensureRecordingLocked();
        }
        CURRENT_SESSION.set(session);
        return session;
    }

    private static void ensureRecordingLocked() {
        if (sharedRecording != null) return;
        Recording started = null;
        try {
            if (!FlightRecorder.isAvailable()) return;
            Recording rec = new Recording();
            rec.setName(RECORDING_NAME);
            rec.setToDisk(false);
            rec.setMaxAge(Duration.ofMinutes(10));
            rec.setMaxSize(8 * 1024 * 1024);
            rec.enable(EVENT_NAME).withThreshold(Duration.ofMillis(1));
            rec.start();
            started = rec;
        } catch (Throwable ignored) {
            closeQuietly(started);
            started = null;
        } finally {
            sharedRecording = started;
        }
    }

    private static void stopRecordingLocked() {
        PINNED_EVENTS.clear();
        lastSequence = 0L;
        Recording rec = sharedRecording;
        sharedRecording = null;
        if (rec == null) return;
        try {
            rec.stop();
        } catch (Throwable ignored) {}
        closeQuietly(rec);
    }

    private static void closeQuietly(Recording rec) {
        if (rec == null) return;
        try {
            rec.close();
        } catch (Throwable ignored) {}
    }

    /** Drains the shared in-memory recording into the central deque; caller holds {@link #JFR_LOCK}. */
    private static void harvestLocked() {
        Recording rec = sharedRecording;
        if (rec == null) return;
        Path dumpFile = null;
        try {
            dumpFile = Files.createTempFile("jfr-pin-", ".jfr");
            rec.dump(dumpFile);
            for (RecordedEvent event : RecordingFile.readAllEvents(dumpFile)) {
                if (!EVENT_NAME.equals(event.getEventType().getName())) continue;
                PINNED_EVENTS.addLast(new HarvestedEvent(++lastSequence, event.getStartTime()));
            }
            while (PINNED_EVENTS.size() > MAX_STORED_EVENTS) {
                PINNED_EVENTS.removeFirst();
            }
        } catch (Throwable ignored) {
            // Keep previously harvested timestamps; a failed dump never fabricates events.
        } finally {
            if (dumpFile != null) {
                try {
                    Files.deleteIfExists(dumpFile);
                } catch (Throwable ignored) {}
            }
        }
    }

    /** One harvested {@code jdk.VirtualThreadPinned} event with its global harvest sequence. */
    private static final class HarvestedEvent {
        final long sequence;
        final Instant startTime;

        HarvestedEvent(long sequence, Instant startTime) {
            this.sequence = sequence;
            this.startTime = startTime;
        }
    }

    /**
     * One session lifetime. Closing is idempotent and releases the session reference; after close,
     * queries on this session return {@code 0}.
     */
    static final class Session implements AutoCloseable {

        private final String classLoaderName;
        private final Instant startTime;
        private final AtomicBoolean closed = new AtomicBoolean(false);
        private final AtomicBoolean released = new AtomicBoolean(false);
        private long lastSeenSequence;

        private Session(String classLoaderName, Instant startTime, long baselineSequence) {
            this.classLoaderName = classLoaderName;
            this.startTime = startTime;
            this.lastSeenSequence = baselineSequence;
        }

        long countPinnedEvents() {
            if (closed.get()) return 0L;
            synchronized (JFR_LOCK) {
                if (closed.get() || sharedRecording == null) return 0L;
                harvestLocked();
                long count = 0L;
                for (HarvestedEvent event : PINNED_EVENTS) {
                    if (event.sequence <= lastSeenSequence) continue;
                    if (event.startTime.isBefore(startTime)) continue;
                    count++;
                }
                lastSeenSequence = lastSequence;
                return count;
            }
        }

        @Override
        public void close() {
            if (!closed.compareAndSet(false, true)) return;
            if (CURRENT_SESSION.get() == this) {
                CURRENT_SESSION.remove();
            }
            if (!released.compareAndSet(false, true)) return;
            synchronized (JFR_LOCK) {
                if (activeSessions > 0) activeSessions--;
                if (activeSessions == 0) {
                    stopRecordingLocked();
                }
            }
        }

        @Override
        public String toString() {
            return "VirtualThreadPinningMonitor.Session[" + classLoaderName + ", start=" + startTime + "]";
        }
    }
}
