/**
 * Spec 75 4.3 / 6.3 (T17): real compilation/execution fidelity cases for Mockito
 * strictness, void stubbing chains, argument assertions, InOrder calls(n) and spies.
 * Invoked from mutation_stub_fidelity.js so test:mutation:stubs remains the blocking gate.
 */

async function runMockitoStubFidelitySuite(harness) {
  console.log('  --- Mockito parity (Spec 75 4.3) ---');

  await harness('Mockito strictness: unused stub, mismatch, leniency, thread isolation', [{
    path: 'src/test/java/com/stubs/MockitoStrictnessFidelityTest.java',
    content: `package com.stubs;

import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.mockito.exceptions.misusing.PotentialStubbingProblem;
import org.mockito.exceptions.verification.UnnecessaryStubbingException;
import org.mockito.quality.Strictness;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicBoolean;
import static org.junit.jupiter.api.Assertions.*;

public class MockitoStrictnessFidelityTest {
    public interface Collaborator { String fetch(String key); }

    private Collaborator strictMock() {
        return Mockito.mock(Collaborator.class,
            Mockito.withSettings().strictness(Strictness.STRICT_STUBS));
    }

    @Test
    public void unusedStrictStubbingThrowsUnnecessaryStubbingException() {
        Collaborator c = strictMock();
        Mockito.when(c.fetch("unused")).thenReturn("x");
        boolean threw = false;
        try {
            Mockito.finishSession();
        } catch (UnnecessaryStubbingException ex) {
            threw = ex.getMessage() != null && ex.getMessage().contains("fetch")
                && ex.getMessage().contains("unused");
        }
        assertTrue(threw, "unused strict stub must throw UnnecessaryStubbingException");
    }

    @Test
    public void strictArgumentMismatchThrowsPotentialStubbingProblemWithArgs() {
        Collaborator c = strictMock();
        Mockito.when(c.fetch("alpha")).thenReturn("A");
        boolean threw = false;
        try {
            c.fetch("beta");
        } catch (PotentialStubbingProblem ex) {
            String msg = ex.getMessage();
            threw = msg != null && msg.contains("fetch")
                && msg.contains("alpha") && msg.contains("beta");
        }
        assertTrue(threw, "mismatched strict invocation must reveal expected/actual args");
        assertEquals("A", c.fetch("alpha"));
    }

    @Test
    public void lenientSuppressesUnusedAndMismatchFailures() {
        Collaborator c = Mockito.mock(Collaborator.class,
            Mockito.withSettings().strictness(Strictness.LENIENT));
        Mockito.when(c.fetch("alpha")).thenReturn("A");
        assertNull(c.fetch("beta"), "LENIENT must not throw PotentialStubbingProblem");
        Mockito.finishSession();
    }

    @Test
    public void stubLevelLenientSuppressesOnlyThatStubbing() {
        Collaborator c = strictMock();
        Mockito.when(c.fetch("used")).thenReturn("U");
        Mockito.lenient().doReturn("L").when(c).fetch("lazy");
        assertEquals("U", c.fetch("used"));
        Mockito.finishSession();
    }

    @Test
    public void strictnessIsScopedPerThreadAndNeverBleedsGlobally() throws Exception {
        Collaborator lenientMain = Mockito.mock(Collaborator.class,
            Mockito.withSettings().strictness(Strictness.LENIENT));
        Mockito.when(lenientMain.fetch("a")).thenReturn("A");

        ExecutorService pool = Executors.newSingleThreadExecutor();
        AtomicBoolean siblingThrew = new AtomicBoolean(false);
        Future<?> sibling = pool.submit(() -> {
            Collaborator strictSibling = strictMock();
            Mockito.when(strictSibling.fetch("s")).thenReturn("S");
            try {
                Mockito.finishSession();
            } catch (UnnecessaryStubbingException expected) {
                siblingThrew.set(true);
            }
        });
        sibling.get();
        pool.shutdown();

        assertTrue(siblingThrew.get(), "sibling thread strict session must fail on unused stub");
        Mockito.finishSession();
    }
}`
  }]);

  await harness('MockitoSettings on MockitoExtension and per-mock strictness overrides', [{
    path: 'src/test/java/com/stubs/MockitoSettingsExtensionFidelityTest.java',
    content: `package com.stubs;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.Mockito;
import org.mockito.exceptions.verification.UnnecessaryStubbingException;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import static org.junit.jupiter.api.Assertions.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.STRICT_STUBS)
public class MockitoSettingsExtensionFidelityTest {
    public interface Collaborator { String fetch(String key); }

    @Mock
    private Collaborator strictMock;

    @Mock(strictness = Mock.Strictness.LENIENT)
    private Collaborator lenientMock;

    @Test
    public void extensionAppliesStrictSessionAndPerMockLenientOverride() {
        Mockito.when(strictMock.fetch("v")).thenReturn("Y");
        Mockito.when(lenientMock.fetch("u")).thenReturn("X");

        boolean threw = false;
        String message = "";
        try {
            Mockito.finishSession();
        } catch (UnnecessaryStubbingException ex) {
            threw = true;
            message = ex.getMessage();
        }
        assertTrue(threw, "strict session must reject unused inherited-strict stub");
        assertTrue(message.contains("fetch(v)"), message);
        assertFalse(message.contains("fetch(u)"), "lenient per-mock stub must be ignored: " + message);
    }
}`
  }]);

  await harness('Mockito void stubbing chains, Answers and InvocationOnMock', [{
    path: 'src/test/java/com/stubs/MockitoVoidStubbingFidelityTest.java',
    content: `package com.stubs;

import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import java.util.ArrayList;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

public class MockitoVoidStubbingFidelityTest {
    public interface Notifier { void send(String to, String body); }

    public static class RealNotifier implements Notifier {
        final List<String> sent = new ArrayList<>();
        public void send(String to, String body) { sent.add(to + ":" + body); }
    }

    @Test
    public void doAnswerExposesArgumentsMockAndRawArguments() {
        Notifier n = Mockito.mock(Notifier.class);
        List<String> captured = new ArrayList<>();
        Mockito.doAnswer(inv -> {
            Object[] raw = inv.getRawArguments();
            captured.add(inv.getArgument(0) + ":" + inv.getArgument(1) + ":"
                + inv.getArguments().length + ":" + raw.length + ":" + (inv.getMock() == n));
            return null;
        }).when(n).send("bob", "hi");

        n.send("bob", "hi");
        assertEquals("bob:hi:2:2:true", captured.get(0));
    }

    @Test
    public void doThrowDoNothingDoThrowChainExecutesInOrder() {
        Notifier n = Mockito.mock(Notifier.class);
        Mockito.doThrow(new IllegalStateException("boom"))
            .doNothing()
            .doThrow(new IllegalArgumentException("again"))
            .when(n).send("x", "y");

        assertThrows(IllegalStateException.class, () -> n.send("x", "y"));
        n.send("x", "y");
        assertThrows(IllegalArgumentException.class, () -> n.send("x", "y"));
    }

    @Test
    public void doAnswerCallRealMethodAndDoNothingOnSpy() {
        RealNotifier real = new RealNotifier();
        Notifier spy = Mockito.spy(real);

        Mockito.doAnswer(inv -> inv.callRealMethod())
            .doNothing()
            .when(spy).send("first", "body");

        spy.send("first", "body");
        assertEquals(1, real.sent.size());
        assertEquals("first:body", real.sent.get(0));

        spy.send("first", "body");
        assertEquals(1, real.sent.size(), "second chained doNothing must not hit real method");

        Mockito.doCallRealMethod().when(spy).send("direct", "now");
        spy.send("direct", "now");
        assertEquals(2, real.sent.size());
        assertEquals("direct:now", real.sent.get(1));
    }

    @Test
    public void doThrowClassChainSupportsRepeatedVoidCalls() {
        Notifier n = Mockito.mock(Notifier.class);
        Mockito.doThrow(IllegalStateException.class).doNothing().when(n).send("c", "d");
        assertThrows(IllegalStateException.class, () -> n.send("c", "d"));
        n.send("c", "d");
    }
}`
  }]);
}

module.exports = { runMockitoStubFidelitySuite };
