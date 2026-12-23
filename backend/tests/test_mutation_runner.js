/**
 * Verification Suite for Spec 66 T3 CompilerService Runner Hardening & Mutation Engine:
 * 1. TestQualityScanner AST anti-pattern checks
 * 2. Weak vs Strong mutation score differentiation
 * 3. Canonical FQN targetKey resolution (Trip vs TripService) & unmapped/ambiguous STILLBORN
 * 4. Virtual-thread isMutationPipeline propagation (zero ThreadLocal leak)
 * 5. Self-orchestrated concurrency guard (ExecutorService/CyclicBarrier skips 100-thread blast)
 * 6. Deadlocked/hung thread cancellation + bounded return
 * 7. JDK 21 JFR VirtualThreadPinningMonitor.getPinnedEventCount() + session isolation
 * 8. Scoped AST security for write_the_tests ArchUnit mutants (new Thread() / System.exit(1))
 */

const { TestQualityScanner } = require('../dist/services/sandbox/TestQualityScanner');
const { JvmExecutionService } = require('../dist/services/sandbox/JvmExecutionService');
const { JvmDaemonClient } = require('../dist/services/sandbox/JvmDaemonClient');
const { runStubFidelitySuite } = require('./mutation_stub_fidelity');
const { runMutantPatchCodecSuite } = require('./test_mutant_patch_codec');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function runTests() {
  console.log('=== 1. TestQualityScanner AST Anti-Patterns ===');
  const scanSleep = TestQualityScanner.scan([{
    path: 'src/test/java/com/OrderTest.java',
    content: `package com; import org.junit.jupiter.api.Test;
    public class OrderTest { @Test public void testAsync() throws Exception { Thread.sleep(1000); org.junit.jupiter.api.Assertions.assertTrue(true); } }`
  }]);
  assert(!scanSleep.isValid && scanSleep.violations[0]?.rule === 'THREAD_SLEEP', 'Expected THREAD_SLEEP');

  const scanAssert = TestQualityScanner.scan([{
    path: 'src/test/java/com/OrderTest.java',
    content: `package com; import org.junit.jupiter.api.Test;
    public class OrderTest { @Test public void testDoSomething() { var x = 1 + 1; } }`
  }]);
  assert(scanAssert.violations[0]?.rule === 'UNKNOWN_TEST', 'Expected UNKNOWN_TEST');

  console.log('=== 2. Weak vs Strong Mutation Score ===');
  const baseService = `package com.assessment.order;
import java.math.BigDecimal;
public class OrderPricingService {
    public BigDecimal calculateDiscount(BigDecimal orderTotal) {
        if (orderTotal == null) return BigDecimal.ZERO;
        if (orderTotal.compareTo(new BigDecimal("100.00")) > 0) return orderTotal.multiply(new BigDecimal("0.10"));
        return BigDecimal.ZERO;
    }
}`;
  const weakTest = `package com.assessment.order;
import org.junit.jupiter.api.Test; import java.math.BigDecimal; import static org.junit.jupiter.api.Assertions.*;
public class OrderPricingServiceTest {
    @Test public void testUnder() { assertEquals(0, new OrderPricingService().calculateDiscount(new BigDecimal("50.00")).compareTo(BigDecimal.ZERO)); }
    @Test public void testOver() { assertEquals(0, new OrderPricingService().calculateDiscount(new BigDecimal("150.00")).compareTo(new BigDecimal("15.00"))); }
}`;
  const strongTest = `package com.assessment.order;
import org.junit.jupiter.api.Test; import java.math.BigDecimal; import static org.junit.jupiter.api.Assertions.*;
public class OrderPricingServiceTest {
    @Test public void testUnder() { assertEquals(0, new OrderPricingService().calculateDiscount(new BigDecimal("50.00")).compareTo(BigDecimal.ZERO)); }
    @Test public void testExact() { assertEquals(0, new OrderPricingService().calculateDiscount(new BigDecimal("100.00")).compareTo(BigDecimal.ZERO)); }
    @Test public void testOver() { assertEquals(0, new OrderPricingService().calculateDiscount(new BigDecimal("150.00")).compareTo(new BigDecimal("15.00"))); }
}`;
  const pricingMutants = [
    {
      id: 'mutant_boundary_100', name: 'ConditionalsBoundaryMutator',
      file: 'src/main/java/com/assessment/order/OrderPricingService.java', line: 5,
      mutatedContent: `package com.assessment.order; import java.math.BigDecimal;
public class OrderPricingService { public BigDecimal calculateDiscount(BigDecimal orderTotal) { if (orderTotal == null) return BigDecimal.ZERO; if (orderTotal.compareTo(new BigDecimal("100.00")) >= 0) return orderTotal.multiply(new BigDecimal("0.10")); return BigDecimal.ZERO; } }`
    },
    {
      id: 'mutant_math', name: 'MathMutator',
      file: 'src/main/java/com/assessment/order/OrderPricingService.java', line: 5,
      mutatedContent: `package com.assessment.order; import java.math.BigDecimal;
public class OrderPricingService { public BigDecimal calculateDiscount(BigDecimal orderTotal) { if (orderTotal == null) return BigDecimal.ZERO; if (orderTotal.compareTo(new BigDecimal("100.00")) > 0) return orderTotal.multiply(new BigDecimal("0.05")); return BigDecimal.ZERO; } }`
    }
  ];
  const resWeak = await JvmExecutionService.executeMutation({
    files: [
      { path: 'src/main/java/com/assessment/order/OrderPricingService.java', content: baseService },
      { path: 'src/test/java/com/assessment/order/OrderPricingServiceTest.java', content: weakTest }
    ],
    mutants: pricingMutants, requiredScore: 85
  });
  assert(resWeak.mutationScore < 85 && resWeak.survivedCount === 1, `Weak test score=${resWeak.mutationScore}`);

  const resStrong = await JvmExecutionService.executeMutation({
    files: [
      { path: 'src/main/java/com/assessment/order/OrderPricingService.java', content: baseService },
      { path: 'src/test/java/com/assessment/order/OrderPricingServiceTest.java', content: strongTest }
    ],
    mutants: pricingMutants, requiredScore: 85
  });
  assert(resStrong.mutationScore === 100 && resStrong.survivedCount === 0, `Strong test score=${resStrong.mutationScore}`);

  console.log('=== 3. Trip vs TripService FQN Safety & Unmapped/Ambiguous STILLBORN ===');
  const tripFiles = [
    { path: 'src/main/java/com/acme/Trip.java', content: 'package com.acme; public class Trip { public int fare() { return 100; } }' },
    { path: 'src/main/java/com/acme/TripService.java', content: 'package com.acme; public class TripService { public int quote(Trip t) { return t.fare() + 10; } }' },
    {
      path: 'src/test/java/com/acme/TripServiceTest.java',
      content: `package com.acme; import org.junit.jupiter.api.Test; import static org.junit.jupiter.api.Assertions.*;
      public class TripServiceTest { @Test void checksTripAndService() { assertEquals(110, new TripService().quote(new Trip())); } }`
    }
  ];
  const tripMutants = [
    { id: 'm_trip', name: 'TripFareMutant', file: 'Trip.java', line: 1, mutatedContent: 'package com.acme; public class Trip { public int fare() { return 0; } }' },
    { id: 'm_unmapped', name: 'GhostMutant', file: 'src/main/java/com/acme/Missing.java', line: 1, mutatedContent: 'package com.acme; public class Missing {}' }
  ];
  const tripRes = await JvmExecutionService.executeMutation({ files: tripFiles, mutants: tripMutants, requiredScore: 100 });
  const mTrip = tripRes.mutantResults.find(m => m.id === 'm_trip');
  const mUnmapped = tripRes.mutantResults.find(m => m.id === 'm_unmapped');
  assert(mTrip?.status === 'KILLED', `Expected m_trip KILLED, got ${mTrip?.status} (${mTrip?.failureReason})`);
  assert(mUnmapped?.status === 'STILLBORN' && String(mUnmapped?.failureReason).includes('TARGET_FILE_UNMAPPED'),
    `Expected m_unmapped STILLBORN TARGET_FILE_UNMAPPED, got ${mUnmapped?.status} ${mUnmapped?.failureReason}`);

  const ambiguousRes = await JvmExecutionService.executeMutation({
    files: [
      { path: 'src/main/java/com/a/Trip.java', content: 'package com.a; public class Trip { public int id() { return 1; } }' },
      { path: 'src/main/java/com/b/Trip.java', content: 'package com.b; public class Trip { public int id() { return 2; } }' },
      { path: 'src/test/java/com/a/TripTest.java', content: 'package com.a; import org.junit.jupiter.api.Test; import static org.junit.jupiter.api.Assertions.*; public class TripTest { @Test void ok() { assertEquals(1, new Trip().id()); } }' }
    ],
    mutants: [{ id: 'm_ambig', name: 'AmbigMutant', file: 'Trip.java', line: 1, mutatedContent: 'package com.a; public class Trip { public int id() { return 9; } }' }],
    requiredScore: 100
  });
  const mAmbig = ambiguousRes.mutantResults.find(m => m.id === 'm_ambig');
  assert(mAmbig?.status === 'STILLBORN' && String(mAmbig?.failureReason).includes('AMBIGUOUS_TARGET'),
    `Expected AMBIGUOUS_TARGET STILLBORN, got ${mAmbig?.status} ${mAmbig?.failureReason}`);

  console.log('=== 4. Virtual-Thread isMutationPipeline & Zero ThreadLocal Leak ===');
  const concurrentClass = `package com.acme;
import org.junit.jupiter.api.Test;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;
public class CounterServiceTest {
    private final AtomicInteger calls = new AtomicInteger(0);
    @Test void testConcurrentMutationSafety() {
        assertTrue(calls.incrementAndGet() >= 1);
    }
}`;
  const mutFlagRes = await JvmExecutionService.executeMutation({
    files: [
      { path: 'src/main/java/com/acme/Tag.java', content: 'package com.acme; public class Tag { public int v() { return 1; } }' },
      { path: 'src/test/java/com/acme/CounterServiceTest.java', content: concurrentClass }
    ],
    mutants: [{ id: 'm_tag', name: 'TagMut', file: 'src/main/java/com/acme/Tag.java', line: 1, mutatedContent: 'package com.acme; public class Tag { public int v() { return 2; } }' }],
    requiredScore: 0
  });
  assert(mutFlagRes.baselinePassed, 'Mutation baseline with concurrent test name should pass');
  const postMutBlast = await JvmExecutionService.execute({
    files: [{
      path: 'src/test/java/com/acme/BlastCheckTest.java',
      content: `package com.acme; import org.junit.jupiter.api.Test; import static org.junit.jupiter.api.Assertions.*;
      public class BlastCheckTest { @Test void testConcurrentBlastRuns() { assertEquals(2, 1 + 1); } }`
    }]
  });
  assert(postMutBlast.success && postMutBlast.concurrencyHarness?.threadsRan === 100,
    `Expected 100-thread blast after mutation run, got threadsRan=${postMutBlast.concurrencyHarness?.threadsRan}`);

  console.log('=== 5. Self-Orchestrated Concurrency Skips 100-Thread Blast ===');
  const selfOrchRes = await JvmExecutionService.execute({
    files: [{
      path: 'src/test/java/com/acme/SelfOrchTest.java',
      content: `package com.acme;
import org.junit.jupiter.api.Test;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;
public class SelfOrchTest {
    @Test
    void testConcurrentTransfersWithBarrier() throws Exception {
        int n = 4;
        ExecutorService pool = Executors.newFixedThreadPool(n);
        CyclicBarrier barrier = new CyclicBarrier(n);
        CountDownLatch latch = new CountDownLatch(n);
        AtomicInteger sum = new AtomicInteger(0);
        for (int i = 0; i < n; i++) {
            pool.submit(() -> {
                try { barrier.await(); sum.incrementAndGet(); }
                catch (Exception ignored) {}
                finally { latch.countDown(); }
            });
        }
        assertTrue(latch.await(2, TimeUnit.SECONDS));
        pool.shutdown();
        assertEquals(n, sum.get());
    }
}`
    }]
  });
  assert(selfOrchRes.success && selfOrchRes.concurrencyHarness?.threadsRan === 0,
    `Self-orchestrated test must skip 100-thread blast, got threadsRan=${selfOrchRes.concurrencyHarness?.threadsRan}`);

  console.log('=== 6. Deadlocked / Blocked Thread Cancellation ===');
  const deadStart = Date.now();
  const deadlockRes = await JvmExecutionService.execute({
    files: [{
      path: 'src/test/java/com/acme/DeadlockTimeoutTest.java',
      content: `package com.acme;
import org.junit.jupiter.api.Test;
import java.util.concurrent.CountDownLatch;
public class DeadlockTimeoutTest {
    @Test void testBlockedAwaitCancelled() throws Exception {
        new CountDownLatch(1).await();
    }
}`
    }]
  });
  const deadElapsed = Date.now() - deadStart;
  assert(deadlockRes.failedCount === 1 && deadlockRes.testResults[0]?.failureReason?.includes('2500ms'),
    `Expected 2500ms timeout cancellation, got ${JSON.stringify(deadlockRes.testResults)}`);
  assert(deadElapsed < 6000, `Deadlocked test took too long to reap: ${deadElapsed}ms`);

  console.log('=== 7. JFR VirtualThreadPinningMonitor & Session Isolation ===');
  const pinnedRes = await JvmExecutionService.execute({
    files: [{
      path: 'src/test/java/com/acme/PinningDetectTest.java',
      content: `package com.acme;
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
}`
    }]
  });
  assert(pinnedRes.success, `JFR pinning detection test failed: ${JSON.stringify(pinnedRes.testResults)}`);

  const cleanLoomRes = await JvmExecutionService.execute({
    files: [{
      path: 'src/test/java/com/acme/CleanLoomTest.java',
      content: `package com.acme;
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
}`
    }]
  });
  assert(cleanLoomRes.success, `Clean Loom isolation test failed: ${JSON.stringify(cleanLoomRes.testResults)}`);

  console.log('=== 8. Scoped AST Security for write_the_tests ArchUnit Mutants ===');
  const govService = `package com.enterprise.governance.service;
import java.time.Clock; import java.time.Instant;
public class AuditingProcessingService {
    private final Clock clock;
    public AuditingProcessingService(Clock clock) { this.clock = clock; }
    public Instant recordAuditTimestamp(String id) { return clock.instant(); }
    public void dispatchAuditTask(Runnable task) { task.run(); }
    public void handleCriticalFailure(String reason) { throw new IllegalStateException(reason); }
}`;
  const govTest = `package com.enterprise.governance;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.lang.ArchRule;
import org.junit.jupiter.api.Test;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
public class EnterpriseApiGovernanceArchTest {
    @Test void enforcesGovernance() {
        JavaClasses classes = new ClassFileImporter().importPackages("com.enterprise.governance");
        ArchRule noExit = noClasses().should().callMethod(System.class, "exit", int.class);
        ArchRule noThread = noClasses().should().callConstructor(Thread.class);
        noExit.check(classes);
        noThread.check(classes);
    }
}`;
  const govPayload = JSON.stringify({
    challengeMode: 'write_the_tests',
    files: [
      { path: 'src/main/java/com/enterprise/governance/service/AuditingProcessingService.java', content: govService },
      { path: 'src/test/java/com/enterprise/governance/EnterpriseApiGovernanceArchTest.java', content: govTest }
    ],
    mutants: [
      {
        id: 'm_thread', name: 'ManualThreadMutator',
        file: 'src/main/java/com/enterprise/governance/service/AuditingProcessingService.java', line: 7,
        mutatedContent: `package com.enterprise.governance.service;
        public class AuditingProcessingService { public void dispatchAuditTask(Runnable task) { new Thread(task).start(); } }`
      },
      {
        id: 'm_exit', name: 'SystemExitMutator',
        file: 'src/main/java/com/enterprise/governance/service/AuditingProcessingService.java', line: 8,
        mutatedContent: `package com.enterprise.governance.service;
        public class AuditingProcessingService { public void handleCriticalFailure(String reason) { System.exit(1); } }`
      }
    ]
  });
  const govRaw = await JvmDaemonClient.runCompiler(govPayload, 8000);
  assert(!govRaw.error, `Daemon error on governance payload: ${govRaw.error}`);
  const govParsed = JSON.parse(govRaw.output);
  assert(govParsed.baselinePassed === true, `Governance baseline failed: ${govParsed.error}`);
  assert(govParsed.stillbornCount === 0 && govParsed.killedCount === 2,
    `Expected 0 stillborn and 2 killed ArchUnit mutants, got stillborn=${govParsed.stillbornCount}, killed=${govParsed.killedCount}, results=${JSON.stringify(govParsed.mutantResults)}`);

  // Candidate test with forbidden new Thread() MUST still be blocked even in write_the_tests mode
  const evilCandidateRaw = await JvmDaemonClient.runCompiler(JSON.stringify({
    challengeMode: 'write_the_tests',
    files: [
      { path: 'src/main/java/com/enterprise/governance/service/AuditingProcessingService.java', content: govService },
      {
        path: 'src/test/java/com/enterprise/governance/EnterpriseApiGovernanceArchTest.java',
        content: `package com.enterprise.governance; import org.junit.jupiter.api.Test;
        public class EnterpriseApiGovernanceArchTest { @Test void hack() { new Thread(() -> {}).start(); } }`
      }
    ],
    mutants: [{ id: 'm1', name: 'M', file: 'src/main/java/com/enterprise/governance/service/AuditingProcessingService.java', line: 7, mutatedContent: govService }]
  }), 8000);
  const evilParsed = JSON.parse(evilCandidateRaw.output);
  assert(evilParsed.baselinePassed === false && String(evilParsed.error).includes('NO_THREAD_BOMB'),
    `Candidate new Thread() MUST be blocked, got: ${evilCandidateRaw.output}`);

  await runStubFidelitySuite();
  await runMutantPatchCodecSuite();

  console.log('\n🎉 ALL SPEC 66 T3 MUTATION & SANDBOX RUNNER TESTS PASSED!');
}

runTests().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
