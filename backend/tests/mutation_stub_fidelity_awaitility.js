/**
 * Spec 75 4.2 / 6.2 (T16): real compilation/execution fidelity cases for the hardened
 * org.awaitility.core.ConditionFactory stub. Invoked from mutation_stub_fidelity.js so
 * test:mutation:stubs remains the blocking gate.
 */

async function runAwaitilityStubFidelitySuite(harness) {
  console.log('  --- Awaitility hardening (Spec 75 4.2) ---');

  await harness('Awaitility caps, defaults, reset, atLeast and pollDelay', [{
    path: 'src/test/java/com/stubs/AwaitilityCapsTest.java',
    content: `package com.stubs;

import org.awaitility.Awaitility;
import org.awaitility.core.ConditionFactory;
import org.awaitility.core.ConditionTimeoutException;
import org.junit.jupiter.api.Test;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicInteger;
import static org.awaitility.Awaitility.await;
import static org.junit.jupiter.api.Assertions.*;

public class AwaitilityCapsTest {
    @Test
    public void documentsDefaultsAndClampsCaps() {
        ConditionFactory factory = new ConditionFactory();
        assertEquals(Duration.ofMillis(1500), factory.effectiveAtMost());
        assertNull(factory.effectiveDuring());

        ConditionFactory huge = new ConditionFactory()
            .atMost(Duration.ofSeconds(30))
            .during(Duration.ofSeconds(5));
        assertEquals(Duration.ofMillis(1500), huge.effectiveAtMost());
        assertEquals(Duration.ofMillis(300), huge.effectiveDuring());

        ConditionFactory reset = huge.alias("x")
            .atMost(Duration.ofMillis(20))
            .during(Duration.ofMillis(20))
            .reset();
        assertEquals(Duration.ofMillis(1500), reset.effectiveAtMost());
        assertNull(reset.effectiveDuring());

        assertThrows(IllegalArgumentException.class, () -> new ConditionFactory().atMost(Duration.ofMillis(-1)));
        assertThrows(IllegalArgumentException.class, () -> new ConditionFactory().during(Duration.ofMillis(-1)));
        assertThrows(IllegalArgumentException.class, () -> new ConditionFactory().pollInterval(Duration.ofMillis(-1)));
    }

    @Test
    public void requestedTenSecondTimeoutIsClampedTo1500Ms() {
        long start = System.nanoTime();
        ConditionTimeoutException ex = assertThrows(ConditionTimeoutException.class, () ->
            await("clamped-timeout")
                .atMost(Duration.ofSeconds(10))
                .pollInterval(Duration.ofMillis(20))
                .until(() -> false));
        long elapsedMs = (System.nanoTime() - start) / 1_000_000L;
        assertTrue(elapsedMs >= 1200, "must honour effective timeout: elapsed=" + elapsedMs);
        assertTrue(elapsedMs < 2300, "must clamp to 1500ms: elapsed=" + elapsedMs);
        assertTrue(ex.getMessage().contains("1500 ms"), ex.getMessage());
        assertTrue(ex.getMessage().contains("clamped-timeout"), ex.getMessage());
    }

    @Test
    public void requestedFiveSecondDuringIsClampedTo300Ms() {
        long start = System.nanoTime();
        await("clamped-during")
            .atMost(Duration.ofSeconds(10))
            .during(Duration.ofSeconds(5))
            .pollInterval(Duration.ofMillis(20))
            .until(() -> true);
        long elapsedMs = (System.nanoTime() - start) / 1_000_000L;
        assertTrue(elapsedMs >= 250, "must hold for effective during: elapsed=" + elapsedMs);
        assertTrue(elapsedMs < 900, "must clamp during to 300ms: elapsed=" + elapsedMs);
    }

    @Test
    public void atLeastDelaysSuccessAndPollDelayDelaysFirstEvaluation() {
        long start = System.nanoTime();
        await().atLeast(Duration.ofMillis(40)).atMost(Duration.ofMillis(500))
            .pollInterval(Duration.ofMillis(5)).until(() -> true);
        long atLeastMs = (System.nanoTime() - start) / 1_000_000L;
        assertTrue(atLeastMs >= 35, "atLeast must defer success: elapsed=" + atLeastMs);
        assertTrue(atLeastMs < 400, "atLeast must stay bounded: elapsed=" + atLeastMs);

        AtomicInteger probes = new AtomicInteger();
        long delayStart = System.nanoTime();
        await().pollDelay(Duration.ofMillis(25)).atMost(Duration.ofMillis(300))
            .pollInterval(Duration.ofMillis(5))
            .until(() -> {
                probes.incrementAndGet();
                return true;
            });
        long delayMs = (System.nanoTime() - delayStart) / 1_000_000L;
        assertEquals(1, probes.get());
        assertTrue(delayMs >= 20, "pollDelay must defer first evaluation: elapsed=" + delayMs);
    }
}`
  }]);

  await harness('Awaitility exception propagation, untilAsserted retry and ignoreExceptions', [{
    path: 'src/test/java/com/stubs/AwaitilityExceptionTest.java',
    content: `package com.stubs;

import org.awaitility.core.ConditionTimeoutException;
import org.junit.jupiter.api.Test;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicInteger;
import static org.awaitility.Awaitility.await;
import static org.junit.jupiter.api.Assertions.*;

public class AwaitilityExceptionTest {
    private static long elapsedMs(long startNanos) {
        return (System.nanoTime() - startNanos) / 1_000_000L;
    }

    @Test
    public void untilPropagatesNonIgnoredThrowablesAndAssertionErrorsImmediately() {
        long start = System.nanoTime();
        IllegalStateException ex = assertThrows(IllegalStateException.class, () ->
            await().atMost(Duration.ofSeconds(1)).pollInterval(Duration.ofMillis(10))
                .until(() -> { throw new IllegalStateException("boom"); }));
        assertEquals("boom", ex.getMessage());
        assertTrue(elapsedMs(start) < 700, "non-ignored throwable must not wait: elapsed=" + elapsedMs(start));

        long assertStart = System.nanoTime();
        AssertionError error = assertThrows(AssertionError.class, () ->
            await().atMost(Duration.ofSeconds(1)).pollInterval(Duration.ofMillis(10))
                .until(() -> { throw new AssertionError("assert-boom"); }));
        assertEquals("assert-boom", error.getMessage());
        assertTrue(elapsedMs(assertStart) < 700, "assertion error must propagate by default: elapsed=" + elapsedMs(assertStart));
    }

    @Test
    public void untilAssertedRetriesAssertionErrorButPropagatesOtherThrowablesImmediately() {
        AtomicInteger attempts = new AtomicInteger();
        await().atMost(Duration.ofMillis(400)).pollInterval(Duration.ofMillis(5))
            .untilAsserted(() -> {
                if (attempts.incrementAndGet() < 3) {
                    assertTrue(false, "not yet");
                }
            });
        assertEquals(3, attempts.get());

        long start = System.nanoTime();
        IllegalStateException ex = assertThrows(IllegalStateException.class, () ->
            await().atMost(Duration.ofSeconds(1)).pollInterval(Duration.ofMillis(10))
                .untilAsserted(() -> { throw new IllegalStateException("exec-error"); }));
        assertEquals("exec-error", ex.getMessage());
        assertTrue(elapsedMs(start) < 700, "non-assertion throwable must not wait: elapsed=" + elapsedMs(start));
    }

    @Test
    public void ignoreExceptionsAndSpecificIgnoreRetryUntilSuccess() {
        AtomicInteger all = new AtomicInteger();
        await().atMost(Duration.ofMillis(300)).pollInterval(Duration.ofMillis(5))
            .ignoreExceptions()
            .until(() -> {
                if (all.incrementAndGet() < 3) {
                    throw new IllegalStateException("temporary");
                }
                return true;
            });
        assertEquals(3, all.get());

        AtomicInteger typed = new AtomicInteger();
        await().atMost(Duration.ofMillis(300)).pollInterval(Duration.ofMillis(5))
            .ignoreException(IllegalArgumentException.class)
            .until(() -> {
                if (typed.incrementAndGet() < 2) {
                    throw new IllegalArgumentException("transient");
                }
                return true;
            });
        assertEquals(2, typed.get());
    }

    @Test
    public void nonMatchingThrowablePropagatesWhenSpecificExceptionIgnored() {
        long start = System.nanoTime();
        AssertionError error = assertThrows(AssertionError.class, () ->
            await().atMost(Duration.ofSeconds(1)).pollInterval(Duration.ofMillis(10))
                .ignoreException(IllegalArgumentException.class)
                .until(() -> { throw new AssertionError("not ignored"); }));
        assertEquals("not ignored", error.getMessage());
        assertTrue(elapsedMs(start) < 700, "non-matching throwable must propagate: elapsed=" + elapsedMs(start));
    }

    @Test
    public void failingAssertionDuringWaitThrowsConditionTimeoutWithCause() {
        ConditionTimeoutException ex = assertThrows(ConditionTimeoutException.class, () ->
            await("assert-timeout")
                .atMost(Duration.ofMillis(70))
                .pollInterval(Duration.ofMillis(5))
                .untilAsserted(() -> assertTrue(false, "never ready")));
        assertTrue(ex.getCause() instanceof AssertionError, "cause=" + ex.getCause());
        assertTrue(ex.getMessage().contains("assert-timeout"), ex.getMessage());
        assertTrue(ex.getMessage().contains("70"), ex.getMessage());
    }

    @Test
    public void timeoutIsCatchableAsAssertionErrorForLegacyKatas() {
        AssertionError caught = assertThrows(AssertionError.class, () ->
            await().atMost(Duration.ofMillis(50)).pollInterval(Duration.ofMillis(5))
                .until(() -> false));
        assertTrue(caught instanceof ConditionTimeoutException, "type=" + caught.getClass());
    }
}`
  }]);

  await harness('Awaitility ignore timeout, failFast, onTimeout, untilOrTimeout, handler & isolation', [{
    path: 'src/test/java/com/stubs/AwaitilityTimeoutResultTest.java',
    content: `package com.stubs;

import org.awaitility.Awaitility;
import org.awaitility.core.AwaitResult;
import org.awaitility.core.ConditionFactory;
import org.awaitility.core.ConditionTimeoutException;
import org.junit.jupiter.api.Test;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import static org.awaitility.Awaitility.await;
import static org.junit.jupiter.api.Assertions.*;

public class AwaitilityTimeoutResultTest {
    private static long elapsedMs(long startNanos) {
        return (System.nanoTime() - startNanos) / 1_000_000L;
    }

    @Test
    public void ignoredTimeoutThrowsConditionTimeoutAndRunsOnTimeoutCallback() {
        AtomicBoolean callbackRan = new AtomicBoolean();
        ConditionTimeoutException ex = assertThrows(ConditionTimeoutException.class, () ->
            await("ignored-always")
                .atMost(Duration.ofMillis(80))
                .pollInterval(Duration.ofMillis(5))
                .ignoreExceptions()
                .onTimeout(() -> callbackRan.set(true))
                .until(() -> { throw new IllegalStateException("still broken"); }));
        assertTrue(callbackRan.get());
        assertTrue(ex.getCause() instanceof IllegalStateException, "cause=" + ex.getCause());
        assertEquals("still broken", ex.getCause().getMessage());
        assertTrue(ex.getMessage().contains("ignored-always"), ex.getMessage());
    }

    @Test
    public void failFastForcesIgnoredExceptionToPropagateImmediately() {
        long start = System.nanoTime();
        IllegalStateException ex = assertThrows(IllegalStateException.class, () ->
            await().atMost(Duration.ofSeconds(1)).pollInterval(Duration.ofMillis(10))
                .ignoreExceptions()
                .failFast()
                .until(() -> { throw new IllegalStateException("fast-fail"); }));
        assertEquals("fast-fail", ex.getMessage());
        assertTrue(elapsedMs(start) < 700, "failFast must not wait: elapsed=" + elapsedMs(start));
    }

    @Test
    public void untilOrTimeoutReturnsFailedResultAndSucceedsWhenFulfilled() {
        AtomicInteger attempts = new AtomicInteger();
        AwaitResult<Boolean> failed = await().atMost(Duration.ofMillis(60)).pollInterval(Duration.ofMillis(5))
            .untilOrTimeout(() -> attempts.incrementAndGet() > 100);
        assertFalse(failed.isSuccess());
        assertNotNull(failed.getCause());
        assertTrue(failed.getCause() instanceof ConditionTimeoutException);
        assertTrue(attempts.get() > 1);
        assertEquals(Boolean.FALSE, failed.getValue());
        assertThrows(ConditionTimeoutException.class, () -> failed.orElseThrow());

        AwaitResult<Boolean> ok = await().atMost(Duration.ofMillis(200)).pollInterval(Duration.ofMillis(5))
            .untilOrTimeout(() -> true);
        assertTrue(ok.isSuccess());
        assertEquals(Boolean.TRUE, ok.getValue());
        assertNull(ok.getCause());
        assertTrue(ok.orElseThrow());
    }

    @Test
    public void uncaughtExceptionHandlerIsUnchangedAndConfigIsNotShared() {
        Thread.UncaughtExceptionHandler original = Thread.getDefaultUncaughtExceptionHandler();
        await().atMost(Duration.ofMillis(200)).pollInterval(Duration.ofMillis(5))
            .pollInSameThread()
            .doNotCatchUncaughtExceptionsByDefault()
            .until(() -> true);
        Awaitility.doNotCatchUncaughtExceptionsByDefault();
        Awaitility.reset();
        Awaitility.await("alias-await").atMost(Duration.ofMillis(100)).until(() -> true);
        Awaitility.until("alias-until").atMost(Duration.ofMillis(100)).until(() -> true);
        assertSame(original, Thread.getDefaultUncaughtExceptionHandler());

        ConditionFactory first = new ConditionFactory().atMost(Duration.ofMillis(40));
        ConditionFactory second = new ConditionFactory().atMost(Duration.ofMillis(90));
        first.reset();
        assertEquals(Duration.ofMillis(1500), first.effectiveAtMost());
        assertEquals(Duration.ofMillis(90), second.effectiveAtMost());
    }
}`
  }]);
}

module.exports = { runAwaitilityStubFidelitySuite };
