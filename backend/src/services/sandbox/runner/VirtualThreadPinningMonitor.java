package com.assessment.sandbox;

import jdk.jfr.FlightRecorder;
import jdk.jfr.Recording;
import jdk.jfr.consumer.RecordedEvent;
import jdk.jfr.consumer.RecordingFile;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Scoped JDK 21 JFR monitor for {@code jdk.VirtualThreadPinned} events.
 *
 * <p>Every {@link Session} owns a private in-memory {@link Recording}. The session is stored in an
 * {@link InheritableThreadLocal} because the sandbox executes candidate tests on virtual threads:
 * a virtual thread inherits {@code InheritableThreadLocal} values at creation but not plain
 * {@link ThreadLocal} values. {@link #getPinnedEventCount()} dumps only the calling thread's
 * recording, counts events with {@code startTime >= session.startTime} (strict boundary, no
 * clock-skew grace) and deletes the temporary dump in a {@code finally} block.
 *
 * <p>The {@code jdk.VirtualThreadPinned} event carries no stack trace in this JVM, so events are
 * attributed purely by the session timeline; no class-loader or stack-trace heuristic is used.
 *
 * <p><b>Overlap limitation:</b> JFR records at JVM level. If two sessions are active at the same
 * time, each recording may contain the other session's events, and JFR eviction
 * ({@code maxAge} 15 s / {@code maxSize} 512 KB) may drop genuine events. Pin assertions must
 * therefore run serialized, with no other sandbox session active in the same JVM.
 */
public final class VirtualThreadPinningMonitor {

    private static final String EVENT_NAME = "jdk.VirtualThreadPinned";
    private static final InheritableThreadLocal<Session> CURRENT_SESSION = new InheritableThreadLocal<>();

    private VirtualThreadPinningMonitor() {}

    /**
     * Pinned events attributed to the calling thread's active session.
     *
     * @return the event count, or {@code 0} when JFR is unavailable, no session is active, or the
     *         dump/parse fails. This method never throws.
     */
    public static long getPinnedEventCount() {
        Session session = CURRENT_SESSION.get();
        return session != null ? session.countPinnedEvents() : 0L;
    }

    /**
     * Starts a fresh JFR recording owned by the returned session and installs it for this thread
     * (and for threads created from it).
     *
     * @param classLoaderName diagnostic label of the sandbox class loader; never used to attribute
     *                        events (the JFR event has no stack trace to match against)
     */
    static Session startSession(String classLoaderName) {
        Session previous = CURRENT_SESSION.get();
        if (previous != null) {
            // Defensive: an unclosed previous session would otherwise leak its recording forever.
            previous.close();
        }
        Session session = Session.start(classLoaderName);
        CURRENT_SESSION.set(session);
        return session;
    }

    /**
     * One JFR recording lifetime. Closing is idempotent and releases the recording; after close,
     * queries on this session return {@code 0}.
     */
    static final class Session implements AutoCloseable {

        private final String classLoaderName;
        private final Instant startTime;
        private final Recording recording;
        private final AtomicBoolean closed = new AtomicBoolean(false);

        private Session(String classLoaderName, Instant startTime, Recording recording) {
            this.classLoaderName = classLoaderName;
            this.startTime = startTime;
            this.recording = recording;
        }

        private static Session start(String classLoaderName) {
            Instant startTime = Instant.now();
            Recording recording = null;
            try {
                if (FlightRecorder.isAvailable()) {
                    Recording rec = new Recording();
                    rec.setName("sandbox-vt-pinning");
                    rec.setToDisk(false);
                    rec.setMaxAge(Duration.ofSeconds(15));
                    rec.setMaxSize(512 * 1024);
                    rec.enable(EVENT_NAME).withThreshold(Duration.ofMillis(1));
                    rec.start();
                    recording = rec;
                }
            } catch (Throwable ignored) {
                closeQuietly(recording);
                recording = null;
            }
            return new Session(classLoaderName, startTime, recording);
        }

        long countPinnedEvents() {
            if (closed.get() || recording == null) return 0L;
            Path dumpFile = null;
            try {
                dumpFile = Files.createTempFile("jfr-pin-", ".jfr");
                synchronized (this) {
                    if (closed.get()) return 0L;
                    recording.dump(dumpFile);
                }
                long count = 0L;
                for (RecordedEvent event : RecordingFile.readAllEvents(dumpFile)) {
                    if (!EVENT_NAME.equals(event.getEventType().getName())) continue;
                    if (event.getStartTime().isBefore(startTime)) continue;
                    count++;
                }
                return count;
            } catch (Throwable ignored) {
                return 0L;
            } finally {
                if (dumpFile != null) {
                    try {
                        Files.deleteIfExists(dumpFile);
                    } catch (Throwable ignored) {}
                }
            }
        }

        @Override
        public void close() {
            if (!closed.compareAndSet(false, true)) return;
            if (CURRENT_SESSION.get() == this) {
                CURRENT_SESSION.remove();
            }
            synchronized (this) {
                if (recording == null) return;
                try {
                    recording.stop();
                } catch (Throwable ignored) {}
                try {
                    recording.close();
                } catch (Throwable ignored) {}
            }
        }

        @Override
        public String toString() {
            return "VirtualThreadPinningMonitor.Session[" + classLoaderName + ", start=" + startTime + "]";
        }

        private static void closeQuietly(Recording recording) {
            if (recording == null) return;
            try {
                recording.close();
            } catch (Throwable ignored) {}
        }
    }
}
