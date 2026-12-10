package org.mockito;

import org.mockito.MockitoExecutionContext.Invocation;
import org.mockito.MockitoExecutionContext.MockState;
import org.mockito.MockitoExecutionContext.OngoingStubbing;
import org.mockito.MockitoExecutionContext.StubContext;
import org.mockito.MockitoExecutionContext.Stubber;
import org.mockito.verification.VerificationMode;
import java.lang.reflect.*;
import java.util.*;

/**
 * Thin facade of the in-memory Mockito stub. State lives in MockitoExecutionContext
 * (ThreadLocal-scoped), verification algorithms in MockitoVerificationEngine.
 */
public class Mockito extends ArgumentMatchers {

    public static final int CALLS_REAL_METHODS = 1;

    private static MockitoExecutionContext ctx() {
        return MockitoExecutionContext.current();
    }

    public static void registerMatcher(Matcher matcher) {
        ctx().matchers.add(matcher);
    }

    public static void registerCaptor(ArgumentCaptor<?> captor) {
        ctx().captor = captor;
    }

    @SuppressWarnings("unchecked")
    public static <T> T mock(Class<T> classToMock) {
        return mock(classToMock, 0);
    }

    @SuppressWarnings("unchecked")
    public static <T> T mock(Class<T> classToMock, int answer) {
        if (!classToMock.isInterface()) {
            try {
                Constructor<T> ctor = classToMock.getDeclaredConstructor();
                ctor.setAccessible(true);
                return spy(ctor.newInstance());
            } catch (Exception ignored) {
                // abstract or no default ctor: fall through to a dynamic proxy
            }
        }
        InvocationHandler handler = (proxy, method, args) -> handleInvocation(proxy, method, args);
        T proxy = (T) Proxy.newProxyInstance(
            classToMock.getClassLoader() != null ? classToMock.getClassLoader() : Mockito.class.getClassLoader(),
            new Class<?>[]{classToMock},
            handler
        );
        ctx().mockStates.put(proxy, new MockState(null, false));
        return proxy;
    }

    @SuppressWarnings("unchecked")
    public static <T> T spy(T instance) {
        if (instance == null) return null;
        Class<?> clazz = instance.getClass();
        if (clazz.getInterfaces().length > 0) {
            InvocationHandler handler = (proxy, method, args) -> handleInvocation(proxy, method, args);
            T proxy = (T) Proxy.newProxyInstance(clazz.getClassLoader(), clazz.getInterfaces(), handler);
            ctx().mockStates.put(proxy, new MockState(instance, true));
            return proxy;
        }
        ctx().mockStates.put(instance, new MockState(instance, true));
        return instance;
    }

    public static Object handleInvocation(Object mock, Method method, Object[] args) throws Throwable {
        if (method.getName().equals("equals")) {
            return mock == (args != null && args.length > 0 ? args[0] : null);
        }
        if (method.getName().equals("hashCode")) {
            return System.identityHashCode(mock);
        }
        if (method.getName().equals("toString")) {
            return "Mock<" + method.getDeclaringClass().getSimpleName() + ">";
        }

        MockitoExecutionContext context = ctx();
        MockState state = context.mockStates.computeIfAbsent(mock, k -> new MockState(null, false));
        List<Matcher> matchers = new ArrayList<>(context.matchers);
        context.matchers.clear();
        ArgumentCaptor<?> captor = context.captor;
        context.captor = null;

        if (context.verifyContext != null) {
            MockitoExecutionContext.VerificationContext vCtx = context.verifyContext;
            context.verifyContext = null;
            if (vCtx.inOrderState != null) {
                MockitoVerificationEngine.verifyInOrderCall(vCtx, method, args, matchers, captor);
            } else {
                MockitoVerificationEngine.verifyCall(vCtx, state, method, args, matchers, captor);
            }
            return defaultValueFor(method.getReturnType());
        }

        if (context.stubContext != null) {
            StubContext sCtx = context.stubContext;
            context.stubContext = null;
            MockitoExecutionContext.Stubbing stub = new MockitoExecutionContext.Stubbing();
            stub.returnValue = sCtx.value;
            stub.throwable = sCtx.throwable;
            stub.isThrow = sCtx.isThrow;
            state.stubs.computeIfAbsent(method, m -> new ArrayList<>()).add(stub);
            return defaultValueFor(method.getReturnType());
        }

        Invocation inv = new Invocation(mock, method, args);
        state.invocations.add(inv);
        context.globalInvocations.add(inv);
        context.lastInvocation = inv;

        List<MockitoExecutionContext.Stubbing> stubList = state.stubs.get(method);
        if (stubList == null) {
            for (Map.Entry<Method, List<MockitoExecutionContext.Stubbing>> entry : state.stubs.entrySet()) {
                if (entry.getKey().getName().equals(method.getName())
                    && entry.getKey().getParameterCount() == method.getParameterCount()) {
                    stubList = entry.getValue();
                    break;
                }
            }
        }
        if (stubList != null && !stubList.isEmpty()) {
            MockitoExecutionContext.Stubbing stub = stubList.size() > 1 ? stubList.remove(0) : stubList.get(0);
            if (stub.isThrow) throw stub.throwable;
            return stub.returnValue;
        }

        if (state.isSpy && state.targetInstance != null && state.targetInstance != mock) {
            try {
                method.setAccessible(true);
                return method.invoke(state.targetInstance, args);
            } catch (InvocationTargetException ite) {
                throw ite.getCause();
            }
        }

        return defaultValueFor(method.getReturnType());
    }

    private static Object defaultValueFor(Class<?> type) {
        if (type == boolean.class) return false;
        if (type == int.class) return 0;
        if (type == long.class) return 0L;
        if (type == double.class) return 0.0;
        if (type == float.class) return 0.0f;
        if (type == Optional.class) return Optional.empty();
        if (type == List.class) return new ArrayList<>();
        if (type == Set.class) return new HashSet<>();
        if (type == Map.class) return new HashMap<>();
        return null;
    }

    public static <T> OngoingStubbing<T> when(T methodCall) {
        return new OngoingStubbing<>(ctx().lastInvocation);
    }

    public static Stubber doReturn(Object value) {
        return new Stubber(value, null, false);
    }

    public static Stubber doThrow(Throwable throwable) {
        return new Stubber(null, throwable, true);
    }

    public static <T> T verify(T mock) {
        return verify(mock, times(1));
    }

    public static <T> T verify(T mock, VerificationMode mode) {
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
        if (sCtx != null) {
            context.stubContext = null;
            MockState state = context.mockStates.computeIfAbsent(mock, k -> new MockState(mock, true));
            state.methodNameStubs.put(methodName, sCtx.value);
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

    public static void reset() {
        MockitoExecutionContext.resetCurrentThread();
    }
}
