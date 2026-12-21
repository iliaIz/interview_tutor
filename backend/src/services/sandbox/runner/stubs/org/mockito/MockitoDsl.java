package org.mockito;

import org.mockito.MockitoExecutionContext.Invocation;
import org.mockito.MockitoExecutionContext.MockState;
import org.mockito.MockitoExecutionContext.StubContext;
import org.mockito.MockitoExecutionContext.Stubbing;
import org.mockito.stubbing.Answer;
import java.util.ArrayList;
import java.util.List;

/**
 * Fluent stubbing DSL implementations (OngoingStubbing / Stubber / LenientStubber)
 * extracted from MockitoExecutionContext to keep state and DSL bounded.
 */
final class MockitoDsl {
    private MockitoDsl() {
    }

    public static class OngoingStubbing<T> implements org.mockito.stubbing.OngoingStubbing<T> {
        private final Invocation invocation;
        private final MockState targetState;
        private final boolean lenient;

        public OngoingStubbing(Invocation invocation) {
            this.invocation = invocation;
            MockitoExecutionContext ctx = MockitoExecutionContext.current();
            this.lenient = ctx.lenientNextStubbing;
            ctx.lenientNextStubbing = false;
            MockState found = null;
            if (invocation != null) {
                for (MockState state : ctx.mockStates.values()) {
                    if (state.invocations.contains(invocation)) {
                        found = state;
                        state.invocations.remove(invocation);
                        ctx.globalInvocations.remove(invocation);
                        break;
                    }
                }
            }
            this.targetState = found;
        }

        private Stubbing newStub() {
            if (targetState == null || invocation == null) return null;
            Stubbing stub = new Stubbing();
            stub.lenient = lenient;
            stub.expectedArgs = invocation.args.clone();
            stub.matchers.addAll(invocation.matchers);
            targetState.stubs.computeIfAbsent(invocation.method, m -> new ArrayList<>()).add(stub);
            return stub;
        }

        @Override
        public OngoingStubbing<T> thenReturn(T value) {
            Stubbing stub = newStub();
            if (stub != null) stub.returnValue = value;
            return this;
        }

        @Override
        @SafeVarargs
        public final OngoingStubbing<T> thenReturn(T value, T... values) {
            thenReturn(value);
            if (values != null) {
                for (T next : values) thenReturn(next);
            }
            return this;
        }

        @Override
        public OngoingStubbing<T> thenThrow(Throwable... throwables) {
            if (throwables != null) {
                for (Throwable t : throwables) {
                    Stubbing stub = newStub();
                    if (stub != null) {
                        stub.throwable = t;
                        stub.isThrow = true;
                    }
                }
            }
            return this;
        }

        @Override
        public OngoingStubbing<T> thenThrow(Class<? extends Throwable> throwableType) {
            Stubbing stub = newStub();
            if (stub != null) {
                stub.throwable = instantiateThrowable(throwableType);
                stub.isThrow = true;
            }
            return this;
        }

        @Override
        public OngoingStubbing<T> thenAnswer(Answer answer) {
            Stubbing stub = newStub();
            if (stub != null) {
                stub.answer = answer;
                stub.isAnswer = true;
            }
            return this;
        }

        @Override
        public OngoingStubbing<T> thenCallRealMethod() {
            Stubbing stub = newStub();
            if (stub != null) stub.callRealMethod = true;
            return this;
        }
    }

    static Throwable instantiateThrowable(Class<? extends Throwable> type) {
        if (type == null) return new RuntimeException("Stubbed exception");
        try {
            return type.getDeclaredConstructor().newInstance();
        } catch (Exception ignored) {
            try {
                return type.getDeclaredConstructor(String.class).newInstance(type.getName());
            } catch (Exception ignored2) {
                return new RuntimeException("Stubbed exception of type " + type.getName());
            }
        }
    }

    public static class Stubber implements org.mockito.stubbing.Stubber {
        private final List<Stubbing> actions = new ArrayList<>();
        private final boolean lenient;

        public Stubber(boolean lenient) {
            this.lenient = lenient;
        }

        private Stubber append(Stubbing action) {
            Stubber next = new Stubber(lenient);
            next.actions.addAll(this.actions);
            next.actions.add(action);
            return next;
        }

        @Override
        public Stubber doThrow(Throwable... toBeThrown) {
            Stubber currentStubber = this;
            if (toBeThrown != null) {
                for (Throwable t : toBeThrown) {
                    Stubbing s = new Stubbing();
                    s.throwable = t;
                    s.isThrow = true;
                    currentStubber = currentStubber.append(s);
                }
            }
            return currentStubber;
        }

        @Override
        public Stubber doThrow(Class<? extends Throwable> toBeThrown) {
            Stubbing s = new Stubbing();
            s.throwable = instantiateThrowable(toBeThrown);
            s.isThrow = true;
            return append(s);
        }

        @Override
        @SafeVarargs
        public final Stubber doThrow(Class<? extends Throwable> toBeThrown, Class<? extends Throwable>... nextToBeThrown) {
            Stubber currentStubber = doThrow(toBeThrown);
            if (nextToBeThrown != null) {
                for (Class<? extends Throwable> cls : nextToBeThrown) {
                    currentStubber = currentStubber.doThrow(cls);
                }
            }
            return currentStubber;
        }

        @Override
        public Stubber doAnswer(Answer answer) {
            Stubbing s = new Stubbing();
            s.answer = answer;
            s.isAnswer = true;
            return append(s);
        }

        @Override
        public Stubber doNothing() {
            Stubbing s = new Stubbing();
            s.isNothing = true;
            return append(s);
        }

        @Override
        public Stubber doReturn(Object toBeReturned) {
            Stubbing s = new Stubbing();
            s.returnValue = toBeReturned;
            return append(s);
        }

        @Override
        public Stubber doReturn(Object toBeReturned, Object... nextToBeReturned) {
            Stubber currentStubber = doReturn(toBeReturned);
            if (nextToBeReturned != null) {
                for (Object value : nextToBeReturned) {
                    currentStubber = currentStubber.doReturn(value);
                }
            }
            return currentStubber;
        }

        @Override
        public Stubber doCallRealMethod() {
            Stubbing s = new Stubbing();
            s.callRealMethod = true;
            return append(s);
        }

        @Override
        @SuppressWarnings("unchecked")
        public <T> T when(T mock) {
            Mockito.validateMatcherStack();
            MockitoExecutionContext.current().stubContext = new StubContext(actions, lenient);
            return mock;
        }
    }

    public static class LenientStubberImpl implements org.mockito.stubbing.LenientStubber {
        private Stubber stubber() {
            return new Stubber(true);
        }

        @Override
        public <T> org.mockito.stubbing.OngoingStubbing<T> when(T methodCall) {
            Mockito.validateMatcherStack();
            MockitoExecutionContext ctx = MockitoExecutionContext.current();
            ctx.lenientNextStubbing = true;
            return new OngoingStubbing<>(ctx.lastInvocation);
        }

        @Override
        public Stubber doThrow(Throwable... toBeThrown) {
            return stubber().doThrow(toBeThrown);
        }

        @Override
        public Stubber doThrow(Class<? extends Throwable> toBeThrown) {
            return stubber().doThrow(toBeThrown);
        }

        @Override
        @SafeVarargs
        public final Stubber doThrow(Class<? extends Throwable> toBeThrown, Class<? extends Throwable>... next) {
            return stubber().doThrow(toBeThrown, next);
        }

        @Override
        public Stubber doAnswer(Answer answer) {
            return stubber().doAnswer(answer);
        }

        @Override
        public Stubber doNothing() {
            return stubber().doNothing();
        }

        @Override
        public Stubber doReturn(Object toBeReturned) {
            return stubber().doReturn(toBeReturned);
        }

        @Override
        public Stubber doReturn(Object toBeReturned, Object... nextToBeReturned) {
            return stubber().doReturn(toBeReturned, nextToBeReturned);
        }

        @Override
        public Stubber doCallRealMethod() {
            return stubber().doCallRealMethod();
        }
    }
}
