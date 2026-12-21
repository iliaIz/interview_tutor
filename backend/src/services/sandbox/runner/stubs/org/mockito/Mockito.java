package org.mockito;

import org.mockito.ArgumentMatchers.Matcher;
import org.mockito.MockitoExecutionContext.MockState;
import org.mockito.MockitoExecutionContext.StubContext;
import org.mockito.MockitoExecutionContext.Stubbing;
import org.mockito.exceptions.misusing.InvalidUseOfMatchersException;
import org.mockito.exceptions.verification.UnnecessaryStubbingException;
import org.mockito.quality.Strictness;
import org.mockito.stubbing.Answer;
import org.mockito.stubbing.LenientStubber;
import org.mockito.stubbing.OngoingStubbing;
import org.mockito.stubbing.Stubber;
import org.mockito.verification.VerificationMode;
import java.lang.reflect.*;
import java.util.*;

/**
 * Thin facade of the in-memory Mockito stub. State lives in MockitoExecutionContext
 * (ThreadLocal-scoped), invocation routing in MockitoDispatch, verification algorithms
 * in MockitoVerificationEngine.
 */
public class Mockito extends ArgumentMatchers {

    public static final int CALLS_REAL_METHODS = 1;
    public static final int RETURNS_DEFAULTS = 0;

    private static MockitoExecutionContext ctx() {
        return MockitoExecutionContext.current();
    }

    public static void registerMatcher(Matcher matcher) {
        ctx().matchers.add(matcher);
    }

    public static void registerCaptor(ArgumentCaptor<?> captor) {
        ctx().matchers.add(new ArgumentCaptor.CaptureMatcher<>(captor));
    }

    /** Validates and resets the per-thread matcher stack; leftover matchers are an error. */
    public static void validateMatcherStack() {
        MockitoExecutionContext context = ctx();
        if (!context.matchers.isEmpty()) {
            int recorded = context.matchers.size();
            context.matchers.clear();
            throw new InvalidUseOfMatchersException(
                "Invalid use of argument matchers! " + recorded
                + " matcher(s) recorded but not attached to any invocation.");
        }
    }

    public static void beginSession(Strictness strictness) {
        MockitoExecutionContext context = ctx();
        context.sessionStrictness = strictness != null ? strictness : Strictness.WARN;
        context.sessionActive = true;
        context.sessionFinished = false;
    }

    public static void ensureSession() {
        MockitoExecutionContext context = ctx();
        if (!context.sessionActive) {
            context.sessionStrictness = Strictness.WARN;
            context.sessionActive = true;
            context.sessionFinished = false;
        }
    }

    public static void finishSession() {
        MockitoExecutionContext context = ctx();
        if (context.sessionFinished) return;
        context.sessionFinished = true;
        List<String> unused = new ArrayList<>();
        for (Map.Entry<Object, MockState> entry : context.mockStates.entrySet()) {
            MockState state = entry.getValue();
            Strictness effective = state.strictness != null ? state.strictness : context.sessionStrictness;
            if (effective != Strictness.STRICT_STUBS) continue;
            for (Map.Entry<Method, List<Stubbing>> stubEntry : state.stubs.entrySet()) {
                for (Stubbing stub : stubEntry.getValue()) {
                    if (!stub.used && !stub.lenient) {
                        unused.add(describeStub(stubEntry.getKey(), stub));
                    }
                }
            }
        }
        if (!unused.isEmpty()) {
            throw new UnnecessaryStubbingException(
                "Unnecessary stubbing detected on strict mock(s): " + String.join("; ", unused));
        }
    }

    private static String describeStub(Method method, Stubbing stub) {
        StringBuilder sb = new StringBuilder(method.getName()).append("(");
        int count = Math.max(stub.expectedArgs.length, stub.matchers.size());
        for (int i = 0; i < count; i++) {
            if (i > 0) sb.append(", ");
            if (i < stub.matchers.size()) sb.append(stub.matchers.get(i).describe());
            else sb.append(stub.expectedArgs[i]);
        }
        return sb.append(")").toString();
    }

    public static MockSettings withSettings() {
        return new MockSettings();
    }

    public static LenientStubber lenient() {
        return new MockitoDsl.LenientStubberImpl();
    }

    public static <T> T mock(Class<T> classToMock) {
        return mock(classToMock, (MockSettings) null);
    }

    public static <T> T mock(Class<T> classToMock, int answer) {
        return mock(classToMock, (MockSettings) null);
    }

    @SuppressWarnings("rawtypes")
    public static <T> T mock(Class<T> classToMock, Answer answer) {
        return mock(classToMock, withSettings().defaultAnswer(answer));
    }

    public static <T> T mock(Class<T> classToMock, String name) {
        return mock(classToMock, withSettings().name(name));
    }

    @SafeVarargs
    public static <T> T mock(Class<T> classToMock, Class<?>... extraInterfaces) {
        return mock(classToMock, withSettings().extraInterfaces(extraInterfaces));
    }

    @SuppressWarnings("unchecked")
    public static <T> T mock(Class<T> classToMock, MockSettings settings) {
        if (!classToMock.isInterface() && (settings == null || settings.spiedInstance == null)) {
            try {
                Constructor<T> ctor = classToMock.getDeclaredConstructor();
                ctor.setAccessible(true);
                return spyWithSettings(ctor.newInstance(), settings);
            } catch (Exception ignored) {
                // abstract or no default ctor: fall through to a dynamic proxy
            }
        }
        if (settings != null && settings.spiedInstance != null) {
            return spyWithSettings((T) settings.spiedInstance, settings);
        }
        Set<Class<?>> interfaces = new LinkedHashSet<>();
        collectInterfaces(classToMock, interfaces);
        if (settings != null && settings.extraInterfaces != null) {
            for (Class<?> extra : settings.extraInterfaces) {
                if (extra != null && extra.isInterface()) collectInterfaces(extra, interfaces);
            }
        }
        return (T) createProxy(classToMock.getClassLoader(), interfaces, null, false, settings);
    }

    @SuppressWarnings("unchecked")
    public static <T> T spy(T instance) {
        return spyWithSettings(instance, null);
    }

    @SuppressWarnings("unchecked")
    private static <T> T spyWithSettings(T instance, MockSettings settings) {
        if (instance == null) return null;
        Class<?> clazz = instance.getClass();
        Set<Class<?>> interfaces = new LinkedHashSet<>();
        collectInterfaces(clazz, interfaces);
        if (settings != null && settings.extraInterfaces != null) {
            for (Class<?> extra : settings.extraInterfaces) {
                if (extra != null && extra.isInterface()) collectInterfaces(extra, interfaces);
            }
        }
        if (!interfaces.isEmpty()) {
            ClassLoader loader = clazz.getClassLoader() != null ? clazz.getClassLoader() : Mockito.class.getClassLoader();
            return (T) createProxy(loader, interfaces, instance, true, settings);
        }
        MockState state = new MockState(instance, true);
        applySettings(state, settings);
        ctx().mockStates.put(instance, state);
        return instance;
    }

    private static void collectInterfaces(Class<?> type, Set<Class<?>> out) {
        if (type == null) return;
        if (type.isInterface()) {
            if (out.add(type)) {
                for (Class<?> parent : type.getInterfaces()) collectInterfaces(parent, out);
            }
            return;
        }
        for (Class<?> current = type; current != null; current = current.getSuperclass()) {
            for (Class<?> implemented : current.getInterfaces()) collectInterfaces(implemented, out);
        }
    }

    private static Object createProxy(ClassLoader loader, Set<Class<?>> interfaces,
                                      Object target, boolean isSpy, MockSettings settings) {
        Class<?>[] ifaceArray = interfaces.toArray(new Class<?>[0]);
        InvocationHandler handler = (proxy, method, args) -> handleInvocation(proxy, method, args);
        Object proxy = Proxy.newProxyInstance(
            loader != null ? loader : Mockito.class.getClassLoader(), ifaceArray, handler);
        MockState state = new MockState(target, isSpy);
        applySettings(state, settings);
        ctx().mockStates.put(proxy, state);
        return proxy;
    }

    private static void applySettings(MockState state, MockSettings settings) {
        if (settings == null) return;
        state.strictness = settings.strictness;
        state.defaultAnswer = settings.defaultAnswer;
        state.name = settings.name;
    }

    public static Object handleInvocation(Object mock, Method method, Object[] args) throws Throwable {
        return MockitoDispatch.handle(mock, method, args);
    }

    public static <T> OngoingStubbing<T> when(T methodCall) {
        validateMatcherStack();
        MockitoExecutionContext context = ctx();
        try {
            return new MockitoDsl.OngoingStubbing<>(context.lastInvocation);
        } finally {
            context.matchers.clear();
        }
    }

    public static Stubber doReturn(Object value) {
        return new MockitoDsl.Stubber(false).doReturn(value);
    }

    public static Stubber doThrow(Throwable... throwables) {
        return new MockitoDsl.Stubber(false).doThrow(throwables);
    }

    public static Stubber doThrow(Class<? extends Throwable> throwableType) {
        return new MockitoDsl.Stubber(false).doThrow(throwableType);
    }

    @SafeVarargs
    public static final Stubber doThrow(Class<? extends Throwable> throwableType,
                                        Class<? extends Throwable>... nextThrowableTypes) {
        return new MockitoDsl.Stubber(false).doThrow(throwableType, nextThrowableTypes);
    }

    @SuppressWarnings("rawtypes")
    public static Stubber doAnswer(Answer answer) {
        return new MockitoDsl.Stubber(false).doAnswer(answer);
    }

    public static Stubber doNothing() {
        return new MockitoDsl.Stubber(false).doNothing();
    }

    public static Stubber doCallRealMethod() {
        return new MockitoDsl.Stubber(false).doCallRealMethod();
    }

    public static <T> T verify(T mock) {
        return verify(mock, times(1));
    }

    public static <T> T verify(T mock, VerificationMode mode) {
        validateMatcherStack();
        ctx().verifyContext = new MockitoExecutionContext.VerificationContext(mock, mode, null);
        return mock;
    }

    public static void verifyNoInteractions(Object... mocks) {
        for (Object mock : mocks) {
            MockState state = ctx().mockStates.get(mock);
            if (state != null && !state.invocations.isEmpty()) {
                throw new AssertionError("Expected 0 interactions with " + mock
                    + " but was " + state.invocations.size());
            }
        }
    }

    public static void verifyNoMoreInteractions(Object... mocks) {
        MockitoVerificationEngine.verifyNoMoreInteractions(mocks);
    }

    public static VerificationMode times(int wantedNumberOfInvocations) {
        return () -> wantedNumberOfInvocations;
    }

    public static VerificationMode calls(int wantedNumberOfInvocations) {
        return new VerificationMode() {
            @Override
            public int getTimes() {
                return wantedNumberOfInvocations;
            }

            @Override
            public boolean isNonGreedy() {
                return true;
            }
        };
    }

    public static VerificationMode never() {
        return times(0);
    }

    public static VerificationMode atLeastOnce() {
        return () -> 1;
    }

    public static InOrder inOrder(Object... mocks) {
        return MockitoVerificationEngine.inOrder(mocks);
    }

    public static <T> MockedStatic<T> mockStatic(Class<T> classToMock) {
        return mockStatic(classToMock, 0);
    }

    public static <T> MockedStatic<T> mockStatic(Class<T> classToMock, int answer) {
        MockitoExecutionContext context = ctx();
        context.staticAnswers.put(classToMock, answer);
        return new MockedStatic<T>() {
            @Override
            public <S> Verification<S> when(VerificationSupplier<S> verification) {
                return val -> context.staticOverrides.put(classToMock, val);
            }

            @Override
            public void close() {
                context.staticOverrides.remove(classToMock);
                context.staticAnswers.remove(classToMock);
            }
        };
    }

    public static Object getStaticOverride(Class<?> clazz) {
        return ctx().staticOverrides.get(clazz);
    }

    public static boolean isStaticMocked(Class<?> clazz) {
        return ctx().staticAnswers.containsKey(clazz);
    }

    public static int getStaticAnswer(Class<?> clazz) {
        Integer answer = ctx().staticAnswers.get(clazz);
        return answer != null ? answer : 0;
    }

    public static boolean isStubbing(Object mock) {
        return ctx().stubContext != null;
    }

    public static void recordStubMethod(Object mock, String methodName) {
        MockitoExecutionContext context = ctx();
        StubContext sCtx = context.stubContext;
        if (sCtx != null && !sCtx.actions.isEmpty()) {
            context.stubContext = null;
            MockState state = context.mockStates.computeIfAbsent(mock, k -> new MockState(mock, true));
            state.methodNameStubs.put(methodName, sCtx.actions.get(0).returnValue);
        }
    }

    public static boolean hasStub(Object mock, String methodName) {
        MockState state = ctx().mockStates.get(mock);
        return state != null && state.methodNameStubs.containsKey(methodName);
    }

    public static Object getStub(Object mock, String methodName) {
        MockState state = ctx().mockStates.get(mock);
        return state != null ? state.methodNameStubs.get(methodName) : null;
    }

    public static void validateMockitoUsage() {
        validateMatcherStack();
    }

    public static void reset() {
        MockitoExecutionContext.resetCurrentThread();
    }
}
