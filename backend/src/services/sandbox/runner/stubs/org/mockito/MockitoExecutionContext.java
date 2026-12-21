package org.mockito;

import org.mockito.ArgumentMatchers.Matcher;
import org.mockito.quality.Strictness;
import org.mockito.stubbing.Answer;
import java.lang.reflect.Method;
import java.util.*;

/**
 * Per-thread execution state and model objects for the in-memory Mockito stub.
 * Every mutable collection is ThreadLocal-scoped: Mockito.reset() in one thread must
 * never wipe mocks, stubs or static overrides observed by sibling mutant threads.
 * Fluent stubbing DSL implementations live in {@link MockitoDsl}.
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
    Strictness sessionStrictness = Strictness.WARN;
    boolean sessionActive = false;
    boolean sessionFinished = false;
    boolean lenientNextStubbing = false;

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
        ctx.sessionStrictness = Strictness.WARN;
        ctx.sessionActive = false;
        ctx.sessionFinished = false;
        ctx.lenientNextStubbing = false;
    }

    public static class Invocation {
        public final Object mock;
        public final Method method;
        public final Object[] args;
        public final long timestamp;
        public final List<Matcher> matchers = new ArrayList<>();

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
        @SuppressWarnings("rawtypes")
        public Answer answer;
        public boolean isAnswer;
        public boolean callRealMethod;
        public boolean isNothing;
        public boolean lenient;
        public boolean used;
        public Object[] expectedArgs = new Object[0];
        public final List<Matcher> matchers = new ArrayList<>();

        public Stubbing copyFor(Object[] args, List<Matcher> expectedMatchers, boolean lenientFlag) {
            Stubbing s = new Stubbing();
            s.returnValue = returnValue;
            s.throwable = throwable;
            s.isThrow = isThrow;
            s.answer = answer;
            s.isAnswer = isAnswer;
            s.callRealMethod = callRealMethod;
            s.isNothing = isNothing;
            s.lenient = lenientFlag || lenient;
            s.expectedArgs = args != null ? args.clone() : new Object[0];
            if (expectedMatchers != null) s.matchers.addAll(expectedMatchers);
            return s;
        }
    }

    public static class MockState {
        public final List<Invocation> invocations = new ArrayList<>();
        public final Set<Invocation> verifiedInvocations = Collections.newSetFromMap(new IdentityHashMap<>());
        public final Map<Method, List<Stubbing>> stubs = new HashMap<>();
        public final Map<String, Object> methodNameStubs = new HashMap<>();
        public final Map<String, Object> nestedSpies = new HashMap<>();
        public final Object targetInstance;
        public boolean isSpy;
        public Strictness strictness;
        @SuppressWarnings("rawtypes")
        public Answer defaultAnswer;
        public String name;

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
        final List<Stubbing> actions;
        final boolean lenient;

        public StubContext(List<Stubbing> actions, boolean lenient) {
            this.actions = actions;
            this.lenient = lenient;
        }
    }
}
