package org.mockito;

import org.mockito.ArgumentMatchers.Matcher;
import java.lang.reflect.Method;
import java.util.*;

/**
 * Per-thread execution state and DSL value objects for the in-memory Mockito stub.
 * Every mutable collection is ThreadLocal-scoped: Mockito.reset() in one thread must
 * never wipe mocks, stubs or static overrides observed by sibling mutant threads.
 */
public final class MockitoExecutionContext {

    private static final ThreadLocal<MockitoExecutionContext> CURRENT =
        ThreadLocal.withInitial(MockitoExecutionContext::new);

    final List<Matcher> matchers = new ArrayList<>();
    ArgumentCaptor<?> captor;
    final Map<Object, MockState> mockStates = new LinkedHashMap<>();
    final List<Invocation> globalInvocations = new ArrayList<>();
    VerificationContext verifyContext;
    StubContext stubContext;
    Invocation lastInvocation;
    final Map<Class<?>, Object> staticOverrides = new HashMap<>();
    final Map<Class<?>, Integer> staticAnswers = new HashMap<>();

    private MockitoExecutionContext() {
    }

    public static MockitoExecutionContext current() {
        return CURRENT.get();
    }

    /** Clears only the calling thread's state; sibling threads keep their isolated mocks. */
    public static void resetCurrentThread() {
        MockitoExecutionContext ctx = CURRENT.get();
        ctx.matchers.clear();
        ctx.captor = null;
        ctx.mockStates.clear();
        ctx.globalInvocations.clear();
        ctx.verifyContext = null;
        ctx.stubContext = null;
        ctx.lastInvocation = null;
        ctx.staticOverrides.clear();
        ctx.staticAnswers.clear();
    }

    public static class Invocation {
        public final Object mock;
        public final Method method;
        public final Object[] args;
        public final long timestamp;

        public Invocation(Object mock, Method method, Object[] args) {
            this.mock = mock;
            this.method = method;
            this.args = args != null ? args.clone() : new Object[0];
            this.timestamp = System.nanoTime();
        }
    }

    public static class Stubbing {
        public Object returnValue;
        public Throwable throwable;
        public boolean isThrow;
    }

    public static class MockState {
        public final List<Invocation> invocations = new ArrayList<>();
        public final Set<Invocation> verifiedInvocations = Collections.newSetFromMap(new IdentityHashMap<>());
        public final Map<Method, List<Stubbing>> stubs = new HashMap<>();
        public final Map<String, Object> methodNameStubs = new HashMap<>();
        public final Object targetInstance;
        public boolean isSpy;

        public MockState(Object targetInstance, boolean isSpy) {
            this.targetInstance = targetInstance;
            this.isSpy = isSpy;
        }
    }

    public static class InOrderState {
        final Set<Object> mocks = Collections.newSetFromMap(new IdentityHashMap<>());
        final java.util.concurrent.atomic.AtomicInteger currentIndex = new java.util.concurrent.atomic.AtomicInteger(0);

        public InOrderState(Object... mocks) {
            for (Object m : mocks) {
                if (m != null) this.mocks.add(m);
            }
        }
    }

    public static class VerificationContext {
        final Object mock;
        final org.mockito.verification.VerificationMode mode;
        final InOrderState inOrderState;

        public VerificationContext(Object mock, org.mockito.verification.VerificationMode mode, InOrderState inOrderState) {
            this.mock = mock;
            this.mode = mode;
            this.inOrderState = inOrderState;
        }
    }

    public static class StubContext {
        final Object value;
        final Throwable throwable;
        final boolean isThrow;

        public StubContext(Object value, Throwable throwable, boolean isThrow) {
            this.value = value;
            this.throwable = throwable;
            this.isThrow = isThrow;
        }
    }

    public static class OngoingStubbing<T> {
        private final Invocation invocation;
        private final MockState targetState;

        public OngoingStubbing(Invocation invocation) {
            this.invocation = invocation;
            MockitoExecutionContext ctx = current();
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

        public OngoingStubbing<T> thenReturn(T value) {
            if (targetState != null && invocation != null) {
                Stubbing stub = new Stubbing();
                stub.returnValue = value;
                targetState.stubs.computeIfAbsent(invocation.method, m -> new ArrayList<>()).add(stub);
            }
            return this;
        }

        public OngoingStubbing<T> thenThrow(Throwable throwable) {
            if (targetState != null && invocation != null) {
                Stubbing stub = new Stubbing();
                stub.throwable = throwable;
                stub.isThrow = true;
                targetState.stubs.computeIfAbsent(invocation.method, m -> new ArrayList<>()).add(stub);
            }
            return this;
        }

        public OngoingStubbing<T> thenThrow(Class<? extends Throwable> throwableType) {
            try {
                return thenThrow(throwableType.getDeclaredConstructor().newInstance());
            } catch (Exception e) {
                return thenThrow(new RuntimeException("Stubbed exception of type " + throwableType.getName()));
            }
        }
    }

    public static class Stubber {
        private final Object value;
        private final Throwable throwable;
        private final boolean isThrow;

        public Stubber(Object value, Throwable throwable, boolean isThrow) {
            this.value = value;
            this.throwable = throwable;
            this.isThrow = isThrow;
        }

        public <T> T when(T mock) {
            current().stubContext = new StubContext(value, throwable, isThrow);
            return mock;
        }
    }
}
