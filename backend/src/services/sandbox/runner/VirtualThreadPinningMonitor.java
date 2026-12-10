package com.assessment.sandbox;

import jdk.jfr.FlightRecorder;
import jdk.jfr.Recording;
import jdk.jfr.consumer.RecordedClassLoader;
import jdk.jfr.consumer.RecordedEvent;
import jdk.jfr.consumer.RecordedFrame;
import jdk.jfr.consumer.RecordedStackTrace;
import jdk.jfr.consumer.RecordingFile;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;

/**
 * Scoped JDK 21 JFR monitor for jdk.VirtualThreadPinned events.
 * Uses a single lazy in-memory JFR Recording and only dumps events when
 * getPinnedEventCount() is explicitly queried, adding zero I/O overhead to normal runs.
 */
public final class VirtualThreadPinningMonitor {

    private static final Object MONITOR_LOCK = new Object();
    private static final InheritableThreadLocal<Session> CURRENT_SESSION = new InheritableThreadLocal<>();
    private static Recording activeRecording;

    private VirtualThreadPinningMonitor() {}

    public static long getPinnedEventCount() {
        Session session = CURRENT_SESSION.get();
        return session != null ? countEventsForSession(session) : 0L;
    }

    static Session startSession(String classLoaderName) {
        ensureRecordingStarted();
        Session session = new Session(classLoaderName, Instant.now());
        CURRENT_SESSION.set(session);
        return session;
    }

    private static void ensureRecordingStarted() {
        synchronized (MONITOR_LOCK) {
            if (activeRecording != null) return;
            try {
                if (FlightRecorder.isAvailable()) {
                    Recording rec = new Recording();
                    rec.setName("sandbox-vt-pinning");
                    rec.setToDisk(false);
                    rec.setMaxAge(Duration.ofSeconds(15));
                    rec.setMaxSize(512 * 1024);
                    rec.enable("jdk.VirtualThreadPinned").withThreshold(Duration.ofMillis(1));
                    rec.start();
                    activeRecording = rec;
                }
            } catch (Throwable ignored) {
                activeRecording = null;
            }
        }
    }

    private static long countEventsForSession(Session session) {
        synchronized (MONITOR_LOCK) {
            if (activeRecording == null) return 0L;
            Path dumpFile = null;
            try {
                dumpFile = Files.createTempFile("jfr-pin-", ".jfr");
                activeRecording.dump(dumpFile);
                long count = 0L;
                for (RecordedEvent event : RecordingFile.readAllEvents(dumpFile)) {
                    if ("jdk.VirtualThreadPinned".equals(event.getEventType().getName())
                        && matchesSession(event, session)) {
                        count++;
                    }
                }
                return count;
            } catch (Throwable ignored) {
                return 0L;
            } finally {
                if (dumpFile != null) {
                    try { Files.deleteIfExists(dumpFile); } catch (Throwable ignored) {}
                }
            }
        }
    }

    private static boolean matchesSession(RecordedEvent event, Session session) {
        // Strict attribution: no clock-skew grace, otherwise a fast back-to-back session
        // can inherit the previous session's events.
        if (event.getStartTime().isBefore(session.startTime)) {
            return false;
        }
        if (session.classLoaderName == null) return true;
        RecordedStackTrace st = event.getStackTrace();
        if (st == null || st.getFrames().isEmpty()) {
            // jdk.VirtualThreadPinned carries no stack trace in this JVM, so the strict
            // timeline is the only available evidence for the session boundary.
            return true;
        }
        for (RecordedFrame frame : st.getFrames()) {
            if (frame.getMethod() == null || frame.getMethod().getType() == null) continue;
            RecordedClassLoader cl = frame.getMethod().getType().getClassLoader();
            if (cl != null && session.classLoaderName.equals(cl.getName())) {
                return true;
            }
        }
        // A stack exists but belongs to another loader: do not attribute it to this session.
        return false;
    }

    static final class Session implements AutoCloseable {
        private final String classLoaderName;
        private final Instant startTime;

        Session(String classLoaderName, Instant startTime) {
            this.classLoaderName = classLoaderName;
            this.startTime = startTime;
        }

        @Override
        public void close() {
            CURRENT_SESSION.remove();
        }
    }
}
