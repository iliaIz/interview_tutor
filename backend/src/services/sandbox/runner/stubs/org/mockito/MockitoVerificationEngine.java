package org.mockito;

import org.mockito.ArgumentMatchers.Matcher;
import org.mockito.MockitoExecutionContext.InOrderState;
import org.mockito.MockitoExecutionContext.Invocation;
import org.mockito.MockitoExecutionContext.MockState;
import org.mockito.MockitoExecutionContext.VerificationContext;
import org.mockito.verification.VerificationMode;
import java.lang.reflect.Method;
import java.util.List;
import java.util.Objects;

/**
 * Verification algorithms for the in-memory Mockito stub (count matching calls,
 * positional captor capture, in-order cursor walking, verifyNoMoreInteractions bookkeeping).
 */
public final class MockitoVerificationEngine {

    private MockitoVerificationEngine() {
    }

    public static void verifyCall(VerificationContext vCtx, MockState state, Method method,
                                  Object[] args, List<Matcher> matchers) {
        int expectedTimes = vCtx.mode != null ? vCtx.mode.getTimes() : 1;
        int matchingInvocations = 0;

        for (Invocation inv : state.invocations) {
            if (!inv.method.getName().equals(method.getName())) continue;
            if (!matches(inv.args, args, matchers)) continue;
            matchingInvocations++;
            state.verifiedInvocations.add(inv);
        }

        if (matchingInvocations != expectedTimes) {
            throw new AssertionError("Wanted " + expectedTimes + " invocation(s) of "
                + method.getName() + " but was " + matchingInvocations);
        }
    }

    public static void verifyInOrderCall(VerificationContext vCtx, Method method, Object[] args,
                                         List<Matcher> matchers) {
        InOrderState ios = vCtx.inOrderState;
        MockitoExecutionContext ctx = MockitoExecutionContext.current();
        MockState state = ctx.mockStates.get(vCtx.mock);
        int expectedTimes = vCtx.mode != null ? vCtx.mode.getTimes() : 1;
        int verifiedTimes = 0;

        while (verifiedTimes < expectedTimes) {
            int idx = ios.currentIndex.get();
            boolean found = false;
            while (idx < ctx.globalInvocations.size()) {
                Invocation inv = ctx.globalInvocations.get(idx);
                idx++;
                if (inv.mock != vCtx.mock || !inv.method.getName().equals(method.getName())) continue;
                if (!matches(inv.args, args, matchers)) continue;
                if (state != null) state.verifiedInvocations.add(inv);
                ios.currentIndex.set(idx);
                verifiedTimes++;
                found = true;
                break;
            }
            if (!found) {
                throw new AssertionError("Wanted " + expectedTimes + " in-order invocation(s) of "
                    + method.getName() + " but found only " + verifiedTimes);
            }
        }
    }

    public static void verifyNoMoreInteractions(Object... mocks) {
        MockitoExecutionContext ctx = MockitoExecutionContext.current();
        for (Object mock : mocks) {
            MockState state = ctx.mockStates.get(mock);
            if (state == null) continue;
            for (Invocation inv : state.invocations) {
                if (!state.verifiedInvocations.contains(inv)) {
                    throw new AssertionError("No interactions wanted with " + mock
                        + " but found: " + inv.method.getName());
                }
            }
        }
    }

    public static InOrder inOrder(Object... mocks) {
        InOrderState inOrderState = new InOrderState(mocks);
        return new InOrder() {
            @Override
            public <T> T verify(T mock) {
                return verify(mock, times(1));
            }

            @Override
            public <T> T verify(T mock, VerificationMode mode) {
                Mockito.validateMatcherStack();
                MockitoExecutionContext.current().verifyContext = new VerificationContext(mock, mode, inOrderState);
                return mock;
            }

            @Override
            public void verifyNoMoreInteractions() {
                MockitoExecutionContext ctx = MockitoExecutionContext.current();
                int idx = inOrderState.currentIndex.get();
                while (idx < ctx.globalInvocations.size()) {
                    Invocation inv = ctx.globalInvocations.get(idx);
                    if (inOrderState.mocks.contains(inv.mock)) {
                        throw new AssertionError("No more interactions wanted on in-order mocks, but found: "
                            + inv.method.getName() + " on " + inv.mock);
                    }
                    idx++;
                }
            }
        };
    }

    private static VerificationMode times(int wanted) {
        return () -> wanted;
    }

    private static boolean matches(Object[] actualArgs, Object[] args, List<Matcher> matchers) {
        if (!matchers.isEmpty()) {
            if (matchers.size() != actualArgs.length) return false;
            for (int i = 0; i < matchers.size(); i++) {
                Matcher matcher = matchers.get(i);
                if (matcher instanceof ArgumentCaptor.CaptureMatcher) continue;
                if (!matcher.matches(actualArgs[i])) return false;
            }
            for (int i = 0; i < matchers.size(); i++) {
                Matcher matcher = matchers.get(i);
                if (matcher instanceof ArgumentCaptor.CaptureMatcher) {
                    @SuppressWarnings("unchecked")
                    ArgumentCaptor.CaptureMatcher<Object> capture = (ArgumentCaptor.CaptureMatcher<Object>) matcher;
                    capture.captor().captureFrom(actualArgs[i]);
                }
            }
            return true;
        }
        if (args != null) {
            int length = Math.min(actualArgs.length, args.length);
            for (int i = 0; i < length; i++) {
                if (!Objects.equals(actualArgs[i], args[i])) return false;
            }
        }
        return true;
    }
}
