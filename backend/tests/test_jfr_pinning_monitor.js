/**
 * Focused verification for issue #259: session-scoped JFR recording lifecycle in
 * VirtualThreadPinningMonitor, exercised through the real JVM sandbox seam
 * (JvmExecutionService -> ResidentSandboxDaemon -> MemoryClassLoader sessions).
 *
 * 1. Pinned virtual thread (synchronized + blocking hold) reports >= 1.
 * 2. Clean ReentrantLock scenario reports 0.
 * 3. 20/20 consecutive runs are deterministic (no flake).
 *
 * The daemon must have been restarted with the session-scoped monitor classes:
 *   stop the resident daemon, delete backend/bin, then from backend/:
 *   node tests/test_jfr_pinning_monitor.js
 *
 * p99 latency and recording/temp-file leak checks live in the standalone JVM probe
 * (JfrSessionLifecycleProbe), because they need direct access to startSession()/close().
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

  console.log('\n🎉 JFR PINNING MONITOR (SESSION-SCOPED) TESTS PASSED!');
}

runTests().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
