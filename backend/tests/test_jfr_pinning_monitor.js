/**
 * Focused verification for issues #259/#261: session-scoped JFR recording lifecycle in
 * VirtualThreadPinningMonitor, exercised through the real JVM sandbox seam
 * (JvmExecutionService -> ResidentSandboxDaemon -> MemoryClassLoader sessions).
 *
 * 1. Pinned virtual thread (synchronized + blocking hold) reports >= 1.
 * 2. Clean ReentrantLock scenario reports 0.
 * 3. 20/20 consecutive runs are deterministic (no flake).
 * 4. getPinnedEventCount() p99 <= 300 ms over 20 measured dumps.
 * 5. 100 startSession/close cycles leave zero live recordings and zero
 *    `jfr-pin-*.jfr` temp files behind.
 *
 * The daemon must be running the session-scoped monitor classes:
 *   node tests/test_jfr_pinning_monitor.js (from backend/)
 */

const { JvmExecutionService } = require('../dist/services/sandbox/JvmExecutionService');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const PINNED_TEST = `package com.acme;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
public class PinningDetectTest {
    private final Object lock = new Object();
    @Test void detectsSynchronizedPinning() throws Exception {
        java.util.concurrent.CountDownLatch done = new java.util.concurrent.CountDownLatch(1);
        Thread vt = Thread.ofVirtual().start(() -> {
            synchronized (lock) {
                try { Thread.sleep(25); } catch (InterruptedException ignored) {}
            }
            done.countDown();
        });
        done.await();
        long pinned = com.assessment.sandbox.VirtualThreadPinningMonitor.getPinnedEventCount();
        assertTrue(pinned >= 1, "Expected JFR jdk.VirtualThreadPinned >= 1, got " + pinned);
    }
}`;

const CLEAN_TEST = `package com.acme;
import org.junit.jupiter.api.Test;
import java.util.concurrent.locks.ReentrantLock;
import static org.junit.jupiter.api.Assertions.*;
public class CleanLoomTest {
    private final ReentrantLock lock = new ReentrantLock();
    @Test void verifiesReentrantLockHasZeroPinning() throws Exception {
        java.util.concurrent.CountDownLatch done = new java.util.concurrent.CountDownLatch(1);
        Thread vt = Thread.ofVirtual().start(() -> {
            lock.lock();
            try { Thread.sleep(25); } catch (InterruptedException ignored) {}
            finally { lock.unlock(); done.countDown(); }
        });
        done.await();
        long pinned = com.assessment.sandbox.VirtualThreadPinningMonitor.getPinnedEventCount();
        assertEquals(0L, pinned, "Expected 0 pinning events in isolated session, got " + pinned);
    }
}`;

/**
 * Latency probe: exactly 20 measured dumps across four @Test methods (5 each) so no
 * single method can approach the 2.5 s per-test cap. Methods are executed in
 * alphabetical order (NestedTestExecutor sorts by name), so `batch01Warmup` runs
 * first and `verifyP99WithinBudget` last. A pinned event is produced before every
 * dump and every sample asserts pinned >= 1, proving the dump really read this
 * session's recording instead of short-circuiting on 0. (A diskless Recording.dump()
 * drains the in-memory events, so each sample needs a fresh pin episode.)
 */
const PINNING_LATENCY_PROBE = `package com.acme;
import org.junit.jupiter.api.Test;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

public class JfrPinningLatencyProbe {
    private static final List<Long> SAMPLES_MS = new ArrayList<>();

    private static void createPinnedEvent() throws Exception {
        Object lock = new Object();
        java.util.concurrent.CountDownLatch done = new java.util.concurrent.CountDownLatch(1);
        Thread.ofVirtual().start(() -> {
            synchronized (lock) {
                try { Thread.sleep(25); } catch (InterruptedException ignored) {}
            }
            done.countDown();
        });
        done.await();
    }

    private static void sampleDump() throws Exception {
        createPinnedEvent();
        long start = System.nanoTime();
        long pinned = com.assessment.sandbox.VirtualThreadPinningMonitor.getPinnedEventCount();
        long elapsedMs = (System.nanoTime() - start) / 1_000_000L;
        assertTrue(pinned >= 1, "Session must attribute the pinned event, got " + pinned);
        SAMPLES_MS.add(elapsedMs);
    }

    @Test void batch01Warmup() throws Exception {
        createPinnedEvent();
        long pinned = com.assessment.sandbox.VirtualThreadPinningMonitor.getPinnedEventCount();
        assertTrue(pinned >= 1, "Warm-up dump must attribute the pinned event, got " + pinned);
    }

    @Test void batch02Samples() throws Exception { for (int i = 0; i < 5; i++) sampleDump(); }
    @Test void batch03Samples() throws Exception { for (int i = 0; i < 5; i++) sampleDump(); }
    @Test void batch04Samples() throws Exception { for (int i = 0; i < 5; i++) sampleDump(); }
    @Test void batch05Samples() throws Exception { for (int i = 0; i < 5; i++) sampleDump(); }

    @Test void verifyP99WithinBudget() {
        assertEquals(20, SAMPLES_MS.size(), "Expected 20 measured dumps, got " + SAMPLES_MS.size());
        List<Long> sorted = new ArrayList<>(SAMPLES_MS);
        Collections.sort(sorted);
        long p99 = sorted.get((int) Math.ceil(0.99 * sorted.size()) - 1);
        assertTrue(p99 <= 300, "getPinnedEventCount p99=" + p99 + "ms exceeds the 300ms budget; samples=" + sorted);
    }
}`;

/** One sandbox request = exactly one CompilerService startSession/close cycle. */
const SESSION_CYCLE_TEST = `package com.acme;
import org.junit.jupiter.api.Test;

public class JfrSessionCycleProbe {
    @Test void dumpsAndReleasesItsSession() {
        com.assessment.sandbox.VirtualThreadPinningMonitor.getPinnedEventCount();
    }
}`;

/**
 * Runs in its own session after the 100 cycles: exactly one live recording named
 * `sandbox-vt-pinning` (this sentinel's own) proves every previous session was closed,
 * and an empty `jfr-pin-*.jfr` temp set proves every dump was deleted in `finally`.
 */
const LIFECYCLE_SENTINEL = `package com.acme;
import org.junit.jupiter.api.Test;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import jdk.jfr.FlightRecorder;
import jdk.jfr.Recording;
import static org.junit.jupiter.api.Assertions.*;

public class JfrLifecycleLeakSentinel {
    @Test void noLeftoverDumpFilesOrLiveRecordings() throws IOException {
        Path tmpDir = Path.of(System.getProperty("java.io.tmpdir"));
        List<String> leftovers = new ArrayList<>();
        try (Stream<Path> entries = Files.list(tmpDir)) {
            leftovers = entries.map(p -> p.getFileName().toString())
                .filter(name -> name.startsWith("jfr-pin-") && name.endsWith(".jfr"))
                .collect(Collectors.toList());
        }
        assertEquals(List.of(), leftovers, "Leftover JFR dump temp files survived a run: " + leftovers);

        long liveSessions = 0;
        for (Recording recording : FlightRecorder.getFlightRecorder().getRecordings()) {
            if ("sandbox-vt-pinning".equals(recording.getName())) liveSessions++;
        }
        assertEquals(1L, liveSessions, "Expected exactly the sentinel's own live JFR session, found " + liveSessions);
    }
}`;

async function runPinnedScenario() {
  const res = await JvmExecutionService.execute({
    files: [{ path: 'src/test/java/com/acme/PinningDetectTest.java', content: PINNED_TEST }]
  });
  assert(res.success, `Pinned synchronized scenario failed: ${JSON.stringify(res.testResults)}`);
}

async function runCleanScenario() {
  const res = await JvmExecutionService.execute({
    files: [{ path: 'src/test/java/com/acme/CleanLoomTest.java', content: CLEAN_TEST }]
  });
  assert(res.success, `Clean ReentrantLock scenario failed: ${JSON.stringify(res.testResults)}`);
}

async function runLatencyProbe() {
  const res = await JvmExecutionService.execute({
    files: [{ path: 'src/test/java/com/acme/JfrPinningLatencyProbe.java', content: PINNING_LATENCY_PROBE }]
  });
  assert(res.success, `JFR pinning p99 latency probe failed: ${JSON.stringify(res.testResults)}`);
}

async function runSessionCycles(cycles) {
  for (let i = 1; i <= cycles; i++) {
    const res = await JvmExecutionService.execute({
      files: [{ path: 'src/test/java/com/acme/JfrSessionCycleProbe.java', content: SESSION_CYCLE_TEST }]
    });
    assert(res.success, `JFR session cycle ${i}/${cycles} failed: ${JSON.stringify(res.testResults)}`);
    if (i % 20 === 0) console.log(`  ${i}/${cycles} sessions started and closed`);
  }
}

async function runLeakSentinel() {
  const res = await JvmExecutionService.execute({
    files: [{ path: 'src/test/java/com/acme/JfrLifecycleLeakSentinel.java', content: LIFECYCLE_SENTINEL }]
  });
  assert(res.success, `JFR lifecycle leak sentinel failed: ${JSON.stringify(res.testResults)}`);
}

async function runTests() {
  console.log('=== JFR pinning monitor (#259): pinned synchronized scenario ===');
  await runPinnedScenario();

  console.log('=== JFR pinning monitor (#259): clean ReentrantLock scenario ===');
  await runCleanScenario();

  console.log('=== JFR pinning monitor (#259): 20/20 determinism (pinned >= 1, clean == 0) ===');
  for (let i = 1; i <= 20; i++) {
    await runPinnedScenario();
    await runCleanScenario();
    console.log(`  run ${i}/20 deterministic`);
  }

  console.log('=== JFR pinning monitor (#261): getPinnedEventCount p99 <= 300ms over 20 dumps ===');
  await runLatencyProbe();

  console.log('=== JFR pinning monitor (#261): 100 session start/close cycles ===');
  await runSessionCycles(100);

  console.log('=== JFR pinning monitor (#261): leak sentinel (no live recordings, no temp dumps) ===');
  await runLeakSentinel();

  console.log('\n🎉 JFR PINNING MONITOR (SESSION-SCOPED) TESTS PASSED!');
}

runTests().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
