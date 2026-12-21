/**
 * Spec 75 4.3 / 6.3 (T17): Mockito argument assertions, InOrder calls(n) and spy topology
 * fidelity cases. Invoked from mutation_stub_fidelity.js (companion to the strictness/void suite).
 */

async function runMockitoMatcherSpyFidelitySuite(harness) {
  console.log('  --- Mockito matchers, InOrder and spies (Spec 75 4.3) ---');

  await harness('Mockito assertArg, assertArgMatches and *That matcher factories', [{
    path: 'src/test/java/com/stubs/MockitoArgumentAssertionsFidelityTest.java',
    content: `package com.stubs;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentMatcher;
import org.mockito.Mockito;
import java.util.ArrayList;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

public class MockitoArgumentAssertionsFidelityTest {
    public interface Calculator {
        int apply(int value, long total, boolean flag, String label, String note);
    }

    @Test
    public void verifyRunsAssertArgAndAssertArgMatchesConsumers() {
        Calculator c = Mockito.mock(Calculator.class);
        c.apply(5, 10L, true, "alpha-42", "dash-note");

        List<String> seen = new ArrayList<>();
        Mockito.verify(c).apply(
            Mockito.intThat((Integer v) -> v == 5),
            Mockito.eq(10L),
            Mockito.booleanThat((Boolean f) -> f),
            Mockito.assertArg((String s) -> { seen.add(s); }),
            Mockito.assertArgMatches((String s) -> s.startsWith("dash")));
        assertEquals(List.of("alpha-42"), seen);

        ArgumentMatcher<String> typed = s -> s.endsWith("42");
        Mockito.verify(c).apply(
            Mockito.intThat((Integer v) -> v == 5),
            Mockito.longThat((Long t) -> t == 10L),
            Mockito.eq(true),
            Mockito.assertArgMatches(typed),
            Mockito.anyString());
        Mockito.verify(c).apply(
            Mockito.eq(5), Mockito.eq(10L), Mockito.eq(true),
            Mockito.eq("alpha-42"),
            Mockito.assertArgMatches((String s) -> s.contains("-"), "contains dash"));
    }

    @Test
    public void typedMatcherFactoriesStubAndDefaultOnMismatch() {
        Calculator c = Mockito.mock(Calculator.class);
        Mockito.when(c.apply(
                Mockito.intThat((Integer v) -> v > 10),
                Mockito.longThat((Long t) -> t > 100L),
                Mockito.booleanThat((Boolean b) -> b),
                Mockito.eq("go"),
                Mockito.anyString()))
            .thenReturn(99);

        assertEquals(99, c.apply(11, 101L, true, "go", "n1"));
        assertEquals(0, c.apply(5, 101L, true, "go", "n1"));

        Mockito.verify(c).apply(
            Mockito.intThat((Integer v) -> v == 11),
            Mockito.anyLong(),
            Mockito.booleanThat((Boolean b) -> b),
            Mockito.eq("go"),
            Mockito.anyString());
    }
}`
  }]);

  await harness('Mockito InOrder non-greedy calls(n) in declared order', [{
    path: 'src/test/java/com/stubs/MockitoInOrderCallsFidelityTest.java',
    content: `package com.stubs;

import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.mockito.Mockito;
import static org.junit.jupiter.api.Assertions.*;

public class MockitoInOrderCallsFidelityTest {
    public interface Worker { void step(String name); }

    @Test
    public void callsNAcceptsExtraTrailingInvocationsNonGreedily() {
        Worker a = Mockito.mock(Worker.class);
        Worker b = Mockito.mock(Worker.class);
        a.step("init");
        b.step("work");
        b.step("extra");

        InOrder order = Mockito.inOrder(a, b);
        order.verify(a, Mockito.calls(1)).step("init");
        order.verify(b, Mockito.calls(1)).step("work");

        Worker single = Mockito.mock(Worker.class);
        single.step("once");
        single.step("twice");
        InOrder nonGreedy = Mockito.inOrder(single);
        nonGreedy.verify(single, Mockito.calls(1)).step("once");
        boolean extraDetected = false;
        try {
            nonGreedy.verifyNoMoreInteractions();
        } catch (AssertionError expected) {
            extraDetected = true;
        }
        assertTrue(extraDetected, "calls(1) must stay non-greedy and leave extra calls unverified");
    }

    @Test
    public void callsNCountsRepeatedInvocationsAndRejectsOrderViolations() {
        Worker a = Mockito.mock(Worker.class);
        Worker b = Mockito.mock(Worker.class);
        a.step("x");
        a.step("x");
        b.step("y");

        InOrder order = Mockito.inOrder(a, b);
        order.verify(a, Mockito.calls(2)).step("x");
        order.verify(b, Mockito.calls(1)).step("y");
        order.verifyNoMoreInteractions();

        Worker first = Mockito.mock(Worker.class);
        Worker second = Mockito.mock(Worker.class);
        second.step("late");
        first.step("early");
        boolean violated = false;
        try {
            InOrder bad = Mockito.inOrder(first, second);
            bad.verify(first).step("early");
            bad.verify(second).step("late");
        } catch (AssertionError expected) {
            violated = true;
        }
        assertTrue(violated, "out-of-order invocation must fail in-order verification");
    }
}`
  }]);

  await harness('Mockito recursive nested interface spies and multi-interface spies', [{
    path: 'src/test/java/com/stubs/MockitoSpyTopologyFidelityTest.java',
    content: `package com.stubs;

import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import static org.junit.jupiter.api.Assertions.*;

public class MockitoSpyTopologyFidelityTest {
    public interface Leaf { String value(String input); }
    public interface Branch extends Leaf { Leaf child(); String label(); }
    public interface Secondary { String extra(); }

    public static class RealLeaf implements Leaf {
        public String value(String input) { return "leaf:" + input; }
    }

    public static class RealBranch implements Branch {
        public Leaf child() { return new RealLeaf(); }
        public String label() { return "branch-label"; }
        public String value(String input) { return "branch:" + input; }
    }

    public static class MultiImpl implements Branch, Secondary {
        public Leaf child() { return new RealLeaf(); }
        public String label() { return "multi-label"; }
        public String value(String input) { return "multi:" + input; }
        public String extra() { return "extra"; }
    }

    @Test
    public void nestedInterfaceReturnValuesBecomeCachedRecursiveSpies() {
        Branch spy = Mockito.spy(new RealBranch());
        Leaf child = spy.child();
        assertNotNull(child);
        assertEquals("leaf:x", child.value("x"));
        Mockito.when(child.value("stub")).thenReturn("nested-stub");
        assertEquals("nested-stub", child.value("stub"));
        assertSame(child, spy.child(), "nested spy must be cached per call path");
    }

    @Test
    public void multiInterfaceSpyPreservesInheritedAndSecondaryInterfaces() {
        Object spyObj = Mockito.spy(new MultiImpl());
        Branch branch = (Branch) spyObj;
        Leaf leaf = branch;
        Secondary secondary = (Secondary) spyObj;

        assertEquals("multi:x", leaf.value("x"));
        assertEquals("extra", secondary.extra());

        Mockito.when(branch.label()).thenReturn("stubbed-label");
        assertEquals("stubbed-label", branch.label());
        assertEquals("extra", secondary.extra(), "secondary interface must stay live on same spy");
    }
}`
  }]);
}

module.exports = { runMockitoMatcherSpyFidelitySuite };
