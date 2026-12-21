/**
 * Spec 75 4.1 / 6.1 (T15): real compilation/execution fidelity cases for the shared
 * com.assessment.testing.MutableClock and VirtualScheduler stubs.
 * Invoked from mutation_stub_fidelity.js so test:mutation:stubs remains the blocking gate.
 */

async function runTimeStubFidelitySuite(harness) {
  console.log('  --- Deterministic time & scheduling stubs (Spec 75 4.1) ---');

  await harness('MutableClock advances exactly, shares state across zones and rejects negative advances', [{
    path: 'src/test/java/com/stubs/MutableClockFidelityTest.java',
    content: `package com.stubs;

import com.assessment.testing.MutableClock;
import org.junit.jupiter.api.Test;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.jupiter.api.Assertions.*;

public class MutableClockFidelityTest {
    @Test
    public void advancesExactlyAndSharesStateAcrossZones() throws Exception {
        Instant start = Instant.parse("2026-03-10T08:15:30.123456789Z");
        MutableClock clock = new MutableClock(start, ZoneOffset.UTC);
        assertEquals(start, clock.instant());
        assertEquals(ZoneOffset.UTC, clock.getZone());
        assertEquals(start.toEpochMilli(), clock.millis());

        Clock tokyo = clock.withZone(ZoneId.of("Asia/Tokyo"));
        assertEquals(ZoneId.of("Asia/Tokyo"), tokyo.getZone());
        assertEquals(start, tokyo.instant());

        clock.advance(Duration.ofSeconds(90));
        assertEquals(start.plusSeconds(90), tokyo.instant(), "withZone must share mutable state");
        clock.advanceMillis(250);
        assertEquals(start.plusSeconds(90).plusMillis(250), clock.instant());
        clock.setInstant(start);
        assertEquals(start, clock.instant());

        CountDownLatch ready = new CountDownLatch(1);
        CountDownLatch go = new CountDownLatch(1);
        AtomicReference<Instant> observed = new AtomicReference<>();
        Thread reader = new Thread(() -> {
            ready.countDown();
            try {
                go.await();
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
            }
            observed.set(clock.instant());
        }, "mutable-clock-reader");
        reader.start();
        ready.await();
        clock.advanceMillis(5);
        go.countDown();
        reader.join(2000);
        assertFalse(reader.isAlive(), "reader thread must terminate");
        assertEquals(start.plusMillis(5), observed.get(), "state changes must be visible across threads");
    }

    @Test
    public void rejectsNegativeAdvancesWhileZeroIsNoOp() {
        Instant start = Instant.parse("2025-01-01T00:00:00Z");
        MutableClock clock = new MutableClock(start, ZoneOffset.UTC);
        assertThrows(IllegalArgumentException.class, () -> clock.advance(Duration.ofNanos(-1)));
        assertThrows(IllegalArgumentException.class, () -> clock.advanceMillis(-1));
        assertThrows(IllegalArgumentException.class, () -> clock.advance(Duration.ofSeconds(-30)));
        assertEquals(start, clock.instant());
        clock.advance(Duration.ZERO).advanceMillis(0);
        assertEquals(start, clock.instant());
        assertEquals(Instant.EPOCH, MutableClock.atEpoch(ZoneId.of("UTC")).instant());
        assertEquals(start, MutableClock.of(start, ZoneOffset.UTC).instant());
    }
}`
  }]);

  await harness('VirtualScheduler ordering, FIFO tie-break, same-time same-drain tasks and runUntilIdle', [{
    path: 'src/test/java/com/stubs/VirtualSchedulerOrderingTest.java',
    content: `package com.stubs;

import com.assessment.testing.MutableClock;
import com.assessment.testing.VirtualScheduler;
import org.junit.jupiter.api.Test;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

public class VirtualSchedulerOrderingTest {
    private static final Instant ORIGIN = Instant.parse("2026-01-01T00:00:00Z");

    private static long tick(VirtualScheduler scheduler) {
        return Duration.between(ORIGIN, scheduler.currentTime()).toMillis();
    }

    @Test
    public void ordersByScheduledTimeThenRegistrationOrderAndDrainsSameTimeScheduling() {
        MutableClock clock = new MutableClock(ORIGIN, ZoneOffset.UTC);
        VirtualScheduler scheduler = new VirtualScheduler(clock);
        List<String> log = new ArrayList<>();

        scheduler.schedule(() -> {
            log.add("t=" + tick(scheduler) + ":outer");
            assertEquals(ORIGIN.plusMillis(10), clock.instant());
            scheduler.schedule(() -> log.add("t=" + tick(scheduler) + ":nested"), Duration.ZERO);
        }, Duration.ofMillis(10));
        scheduler.schedule(() -> log.add("t=" + tick(scheduler) + ":sameA"), Duration.ofMillis(10));
        scheduler.schedule(() -> log.add("t=" + tick(scheduler) + ":sameB"), Duration.ofMillis(10));
        scheduler.schedule(() -> log.add("t=" + tick(scheduler) + ":even"), Duration.ofMillis(20));

        scheduler.advanceBy(Duration.ofMillis(20));

        assertEquals("t=10:outer,t=10:sameA,t=10:sameB,t=10:nested,t=20:even", String.join(",", log));
        assertEquals(ORIGIN.plusMillis(20), scheduler.currentTime());
        assertEquals(scheduler.currentTime(), scheduler.now());
        assertEquals(ORIGIN.plusMillis(20), clock.instant());
        assertTrue(scheduler.clock() == clock, "scheduler must drive the injected clock");
    }

    @Test
    public void runUntilIdleDrainsOneShotTasksIncludingZeroDelayChildren() {
        VirtualScheduler scheduler = new VirtualScheduler(ORIGIN);
        List<String> log = new ArrayList<>();
        scheduler.schedule(() -> {
            log.add("t=" + tick(scheduler) + ":first");
            scheduler.schedule(() -> log.add("t=" + tick(scheduler) + ":sameTimeChild"), Duration.ZERO);
        }, Duration.ofMillis(5));
        scheduler.schedule(() -> log.add("t=" + tick(scheduler) + ":later"), Duration.ofMillis(12));

        scheduler.runUntilIdle();

        assertEquals("t=5:first,t=5:sameTimeChild,t=12:later", String.join(",", log));
        assertEquals(ORIGIN.plusMillis(12), scheduler.currentTime());
    }

    @Test
    public void repeatedIdenticalSchedulesProduceIdenticalOrder() {
        List<String> first = recordRun();
        List<String> second = recordRun();
        assertFalse(first.isEmpty());
        assertEquals(String.join(",", first), String.join(",", second));
    }

    private static List<String> recordRun() {
        VirtualScheduler scheduler = new VirtualScheduler(ORIGIN);
        List<String> log = new ArrayList<>();
        scheduler.schedule(() -> log.add("a@" + tick(scheduler)), Duration.ofMillis(3));
        VirtualScheduler.Cancellable recurring = scheduler.scheduleAtFixedRate(
            () -> log.add("r@" + tick(scheduler)), Duration.ZERO, Duration.ofMillis(5));
        scheduler.schedule(() -> log.add("b@" + tick(scheduler)), Duration.ofMillis(3));
        scheduler.advanceBy(Duration.ofMillis(7));
        recurring.cancel();
        return log;
    }
}`
  }]);

  await harness('VirtualScheduler cancellation, fixed-rate/fixed-delay determinism, overdue clamp & zero threads', [{
    path: 'src/test/java/com/stubs/VirtualSchedulerRecurrenceTest.java',
    content: `package com.stubs;

import com.assessment.testing.VirtualScheduler;
import org.junit.jupiter.api.Test;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import static org.junit.jupiter.api.Assertions.*;

public class VirtualSchedulerRecurrenceTest {
    private static final Instant ORIGIN = Instant.parse("2026-01-01T00:00:00Z");

    private static long tick(VirtualScheduler scheduler) {
        return Duration.between(ORIGIN, scheduler.currentTime()).toMillis();
    }

    private static Set<Long> aliveThreadIds() {
        return Thread.getAllStackTraces().keySet().stream()
            .filter(Thread::isAlive)
            .map(Thread::getId)
            .collect(Collectors.toCollection(HashSet::new));
    }

    @Test
    public void cancellationPreventsOneShotAndRecurringExecution() {
        VirtualScheduler scheduler = new VirtualScheduler(ORIGIN);
        List<String> log = new ArrayList<>();
        VirtualScheduler.Cancellable oneShot = scheduler.schedule(() -> log.add("oneShot"), Duration.ofMillis(10));
        VirtualScheduler.Cancellable recurring = scheduler.scheduleAtFixedRate(
            () -> log.add("rate"), Duration.ofMillis(5), Duration.ofMillis(5));
        oneShot.cancel();
        recurring.cancel();
        assertTrue(oneShot.isCancelled());
        assertTrue(recurring.isCancelled());
        oneShot.cancel();
        scheduler.advanceBy(Duration.ofMillis(100));
        assertTrue(log.isEmpty(), "cancelled tasks must not run: " + log);

        VirtualScheduler selfScheduler = new VirtualScheduler(ORIGIN);
        VirtualScheduler.Cancellable[] self = new VirtualScheduler.Cancellable[1];
        self[0] = selfScheduler.scheduleAtFixedRate(() -> {
            log.add("self@" + tick(selfScheduler));
            if (tick(selfScheduler) >= 30) {
                self[0].cancel();
            }
        }, Duration.ZERO, Duration.ofMillis(10));
        selfScheduler.advanceBy(Duration.ofMillis(100));
        assertEquals("self@0,self@10,self@20,self@30", String.join(",", log));
        assertTrue(self[0].isCancelled());
    }

    @Test
    public void fixedRateAndFixedDelayFollowVirtualTimeWithoutWallClockDrift() {
        VirtualScheduler scheduler = new VirtualScheduler(ORIGIN);
        List<String> log = new ArrayList<>();
        scheduler.scheduleAtFixedRate(() -> log.add("rate@" + tick(scheduler)), Duration.ofMillis(10), Duration.ofMillis(20));
        scheduler.scheduleWithFixedDelay(() -> log.add("delay@" + tick(scheduler)), Duration.ofMillis(15), Duration.ofMillis(25));

        scheduler.advanceBy(Duration.ofMillis(100));
        assertEquals("rate@10,delay@15,rate@30,delay@40,rate@50,delay@65,rate@70,rate@90,delay@90",
            String.join(",", log));
        assertEquals(ORIGIN.plusMillis(100), scheduler.currentTime());

        scheduler.advanceBy(Duration.ofMillis(25));
        assertEquals("rate@10,delay@15,rate@30,delay@40,rate@50,delay@65,rate@70,rate@90,delay@90,rate@110,delay@115",
            String.join(",", log));
    }

    @Test
    public void overdueFixedRateRunClampsToCurrentVirtualTime() {
        VirtualScheduler scheduler = new VirtualScheduler(ORIGIN);
        List<String> log = new ArrayList<>();
        boolean[] jumped = {false};
        scheduler.scheduleAtFixedRate(() -> {
            log.add("r@" + tick(scheduler));
            if (!jumped[0]) {
                jumped[0] = true;
                scheduler.advanceBy(Duration.ofMillis(50));
            }
        }, Duration.ZERO, Duration.ofMillis(10));

        scheduler.advanceBy(Duration.ofMillis(20));
        assertEquals("r@0", String.join(",", log));
        assertEquals(ORIGIN.plusMillis(50), scheduler.currentTime());

        scheduler.advanceBy(Duration.ofMillis(10));
        assertEquals("r@0,r@50,r@60", String.join(",", log));
    }

    @Test
    public void largeAdvancesAreInstantAndCreateNoThreads() {
        VirtualScheduler scheduler = new VirtualScheduler(ORIGIN);
        List<String> log = new ArrayList<>();
        scheduler.schedule(() -> log.add("far@" + Duration.between(ORIGIN, scheduler.currentTime()).toMinutes()),
            Duration.ofHours(6));
        long started = System.nanoTime();
        scheduler.advanceBy(Duration.ofHours(6));
        long elapsedMs = (System.nanoTime() - started) / 1_000_000L;
        assertEquals("far@360", String.join(",", log));
        assertTrue(elapsedMs < 500, "advanceBy(6h) must not sleep on wall clock: elapsedMs=" + elapsedMs);

        Set<Long> before = aliveThreadIds();
        List<Integer> ticks = new ArrayList<>();
        VirtualScheduler recurring = new VirtualScheduler(ORIGIN);
        VirtualScheduler.Cancellable handle = recurring.scheduleAtFixedRate(
            () -> ticks.add(1), Duration.ZERO, Duration.ofMillis(1));
        recurring.advanceBy(Duration.ofMillis(5));
        handle.cancel();
        assertEquals(6, ticks.size());
        Set<Long> after = aliveThreadIds();
        after.removeAll(before);
        assertTrue(after.isEmpty(), "scheduler must not create background threads: new=" + after);
    }
}`
  }]);

  await harness('VirtualScheduler task exceptions propagate without corrupting queue order', [{
    path: 'src/test/java/com/stubs/VirtualSchedulerFailureTest.java',
    content: `package com.stubs;

import com.assessment.testing.VirtualScheduler;
import org.junit.jupiter.api.Test;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

public class VirtualSchedulerFailureTest {
    private static final Instant ORIGIN = Instant.parse("2026-01-01T00:00:00Z");

    private static long tick(VirtualScheduler scheduler) {
        return Duration.between(ORIGIN, scheduler.currentTime()).toMillis();
    }

    @Test
    public void throwingOneShotTaskPropagatesAndLeavesQueueOrderingIntact() {
        VirtualScheduler scheduler = new VirtualScheduler(ORIGIN);
        List<String> log = new ArrayList<>();
        scheduler.schedule(() -> log.add("first@" + tick(scheduler)), Duration.ofMillis(10));
        scheduler.schedule(() -> {
            log.add("boom@" + tick(scheduler));
            throw new IllegalStateException("boom");
        }, Duration.ofMillis(20));
        scheduler.schedule(() -> log.add("after@" + tick(scheduler)), Duration.ofMillis(30));

        IllegalStateException ex = assertThrows(IllegalStateException.class,
            () -> scheduler.advanceBy(Duration.ofMillis(40)));
        assertEquals("boom", ex.getMessage());
        assertEquals("first@10,boom@20", String.join(",", log));
        assertEquals(ORIGIN.plusMillis(20), scheduler.currentTime());

        scheduler.advanceBy(Duration.ofMillis(20));
        assertEquals("first@10,boom@20,after@30", String.join(",", log));
        assertEquals(ORIGIN.plusMillis(40), scheduler.currentTime());
    }

    @Test
    public void throwingFixedRateTaskIsNotRescheduled() {
        VirtualScheduler scheduler = new VirtualScheduler(ORIGIN);
        List<Integer> attempts = new ArrayList<>();
        scheduler.scheduleAtFixedRate(() -> {
            attempts.add(1);
            throw new RuntimeException("fail once");
        }, Duration.ZERO, Duration.ofMillis(5));

        assertThrows(RuntimeException.class, () -> scheduler.advanceBy(Duration.ofMillis(10)));
        assertEquals(1, attempts.size());
        scheduler.advanceBy(Duration.ofMillis(100));
        assertEquals(1, attempts.size());
    }
}`
  }]);
}

module.exports = { runTimeStubFidelitySuite };
