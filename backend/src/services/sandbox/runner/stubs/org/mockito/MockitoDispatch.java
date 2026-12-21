package org.mockito;

import org.mockito.ArgumentMatchers.Matcher;
import org.mockito.MockitoExecutionContext.Invocation;
import org.mockito.MockitoExecutionContext.MockState;
import org.mockito.MockitoExecutionContext.StubContext;
import org.mockito.MockitoExecutionContext.Stubbing;
import org.mockito.MockitoExecutionContext.VerificationContext;
import org.mockito.exceptions.base.MockitoException;
import org.mockito.exceptions.misusing.InvalidUseOfMatchersException;
import org.mockito.exceptions.misusing.PotentialStubbingProblem;
import org.mockito.invocation.InvocationOnMock;
import org.mockito.quality.Strictness;
import org.mockito.stubbing.Answer;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.Optional;

/**
 * Invocation routing for Proxy-based mocks and spies: argument matcher validation,
 * stubbing lookup, strictness checks, answers, real-method delegation and nested spy wrapping.
 */
final class MockitoDispatch {
    private MockitoDispatch() {
    }

    static Object handle(Object mock, Method method, Object[] args) throws Throwable {
        if (method.getName().equals("equals") && method.getParameterCount() == 1) {
            return mock == (args != null && args.length > 0 ? args[0] : null);
        }
        if (method.getName().equals("hashCode") && method.getParameterCount() == 0) {
            return System.identityHashCode(mock);
        }
        if (method.getName().equals("toString") && method.getParameterCount() == 0) {
            MockState existing = MockitoExecutionContext.current().mockStates.get(mock);
            if (existing != null && existing.name != null) return existing.name;
            return "Mock<" + method.getDeclaringClass().getSimpleName() + ">";
        }

        MockitoExecutionContext context = MockitoExecutionContext.current();
        MockState state = context.mockStates.computeIfAbsent(mock, k -> new MockState(null, false));
        List<Matcher> matchers = new ArrayList<>(context.matchers);
        context.matchers.clear();
        VerificationContext vCtx = context.verifyContext;
        context.verifyContext = null;
        StubContext sCtx = context.stubContext;
        context.stubContext = null;
        try {
            return dispatch(context, state, mock, method, args, matchers, vCtx, sCtx);
        } finally {
            context.matchers.clear();
        }
    }

    private static Object dispatch(MockitoExecutionContext context, MockState state, Object mock,
                                   Method method, Object[] args, List<Matcher> matchers,
                                   VerificationContext vCtx, StubContext sCtx) throws Throwable {
        int argCount = args != null ? args.length : 0;
        if (!matchers.isEmpty() && matchers.size() != argCount) {
            throw new InvalidUseOfMatchersException(
                "Invalid use of argument matchers! " + argCount + " matchers expected, "
                + matchers.size() + " recorded for method " + method.getName() + ".");
        }

        if (vCtx != null) {
            if (vCtx.inOrderState != null) {
                MockitoVerificationEngine.verifyInOrderCall(vCtx, method, args, matchers);
            } else {
                MockitoVerificationEngine.verifyCall(vCtx, state, method, args, matchers);
            }
            return defaultValueFor(method.getReturnType());
        }

        if (sCtx != null) {
            List<Stubbing> list = state.stubs.computeIfAbsent(method, m -> new ArrayList<>());
            for (Stubbing action : sCtx.actions) {
                list.add(action.copyFor(args, matchers, sCtx.lenient));
            }
            return defaultValueFor(method.getReturnType());
        }

        Invocation inv = new Invocation(mock, method, args);
        inv.matchers.addAll(matchers);
        state.invocations.add(inv);
        context.globalInvocations.add(inv);
        context.lastInvocation = inv;

        Stubbing matched = null;
        List<Stubbing> stubList = findStubList(state, method);
        if (stubList != null && !stubList.isEmpty()) {
            List<Stubbing> matching = new ArrayList<>();
            for (Stubbing candidate : stubList) {
                if (stubMatches(candidate, inv.args)) matching.add(candidate);
            }
            if (!matching.isEmpty()) {
                matched = matching.get(0);
                if (matching.size() > 1) stubList.remove(matched);
            } else {
                Strictness effective = effectiveStrictness(context, state);
                if (effective == Strictness.STRICT_STUBS) {
                    List<Stubbing> strictStubs = new ArrayList<>();
                    for (Stubbing candidate : stubList) {
                        if (!candidate.lenient) strictStubs.add(candidate);
                    }
                    if (!strictStubs.isEmpty()) {
                        throw new PotentialStubbingProblem(
                            buildMismatchMessage(method, inv.args, strictStubs));
                    }
                }
            }
        }

        if (matched != null) {
            matched.used = true;
            if (matched.isThrow) throw matched.throwable;
            if (matched.isAnswer) return answerFrom(matched.answer, mock, method, inv.args, state);
            if (matched.callRealMethod) return invokeReal(mock, state, method, inv.args);
            if (matched.isNothing) return defaultValueFor(method.getReturnType());
            return matched.returnValue;
        }

        if (state.isSpy && state.targetInstance != null && state.targetInstance != mock) {
            Object result = invokeReal(mock, state, method, inv.args);
            return wrapNestedSpy(context, state, mock, method, inv.args, result);
        }

        if (state.defaultAnswer != null) {
            return answerFrom(state.defaultAnswer, mock, method, inv.args, state);
        }

        return defaultValueFor(method.getReturnType());
    }

    private static List<Stubbing> findStubList(MockState state, Method method) {
        List<Stubbing> stubList = state.stubs.get(method);
        if (stubList == null) {
            for (java.util.Map.Entry<Method, List<Stubbing>> entry : state.stubs.entrySet()) {
                if (entry.getKey().getName().equals(method.getName())
                    && entry.getKey().getParameterCount() == method.getParameterCount()) {
                    stubList = entry.getValue();
                    break;
                }
            }
        }
        return stubList;
    }

    private static boolean stubMatches(Stubbing stub, Object[] actualArgs) {
        int expectedLength = stub.expectedArgs.length;
        int actualLength = actualArgs != null ? actualArgs.length : 0;
        if (expectedLength != actualLength) return false;
        for (int i = 0; i < actualLength; i++) {
            if (i < stub.matchers.size()) {
                if (!stub.matchers.get(i).matches(actualArgs[i])) return false;
            } else if (!Objects.equals(stub.expectedArgs[i], actualArgs[i])) {
                return false;
            }
        }
        return true;
    }

    private static Strictness effectiveStrictness(MockitoExecutionContext context, MockState state) {
        if (state.strictness != null) return state.strictness;
        return context.sessionStrictness != null ? context.sessionStrictness : Strictness.WARN;
    }

    private static Object answerFrom(Answer<?> answer, Object mock, Method method, Object[] args, MockState state)
        throws Throwable {
        if (answer == null) return defaultValueFor(method.getReturnType());
        final Object[] safeArgs = args != null ? args : new Object[0];
        InvocationOnMock invocation = new InvocationOnMock() {
            @Override
            public Object getMock() {
                return mock;
            }

            @Override
            public Method getMethod() {
                return method;
            }

            @Override
            public Object[] getRawArguments() {
                return safeArgs.clone();
            }

            @Override
            public Object[] getArguments() {
                return safeArgs.clone();
            }

            @Override
            @SuppressWarnings("unchecked")
            public <T> T getArgument(int index) {
                return (T) safeArgs[index];
            }

            @Override
            public <T> T getArgument(int index, Class<T> clazz) {
                return clazz.cast(safeArgs[index]);
            }

            @Override
            public Object callRealMethod() throws Throwable {
                return invokeReal(mock, state, method, safeArgs);
            }
        };
        return answer.answer(invocation);
    }

    private static Object invokeReal(Object mock, MockState state, Method method, Object[] args) throws Throwable {
        if (state != null && state.targetInstance != null) {
            try {
                method.setAccessible(true);
                return method.invoke(state.targetInstance, args);
            } catch (InvocationTargetException ite) {
                throw ite.getCause() != null ? ite.getCause() : ite;
            }
        }
        throw new MockitoException("Cannot call real method on a mock without a real instance: " + method.getName());
    }

    private static Object wrapNestedSpy(MockitoExecutionContext context, MockState state, Object mock,
                                        Method method, Object[] args, Object result) {
        if (result == null || state == null || !state.isSpy) return result;
        Class<?> returnType = method.getReturnType();
        if (!returnType.isInterface()) return result;
        if (returnType.getName().startsWith("java.")) return result;
        if (context.mockStates.containsKey(result)) return result;
        final Object[] safeArgs = args != null ? args : new Object[0];
        String key = method.getName() + ":" + Arrays.deepToString(safeArgs);
        Object cached = state.nestedSpies.get(key);
        if (cached != null) return cached;
        Object nested = Mockito.spy(result);
        state.nestedSpies.put(key, nested);
        return nested;
    }

    private static String buildMismatchMessage(Method method, Object[] actualArgs, List<Stubbing> strictStubs) {
        StringBuilder sb = new StringBuilder();
        sb.append("Strict stubbing argument mismatch. Method '").append(method.getName())
            .append("' invoked with actual args ").append(Arrays.deepToString(actualArgs))
            .append(" but expected: ");
        for (int i = 0; i < strictStubs.size(); i++) {
            if (i > 0) sb.append(", ");
            sb.append(describeExpected(strictStubs.get(i)));
        }
        return sb.toString();
    }

    private static String describeExpected(Stubbing stub) {
        int count = Math.max(stub.expectedArgs.length, stub.matchers.size());
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < count; i++) {
            if (i > 0) sb.append(", ");
            if (i < stub.matchers.size()) sb.append(stub.matchers.get(i).describe());
            else sb.append(stub.expectedArgs[i]);
        }
        return sb.append("]").toString();
    }

    static Object defaultValueFor(Class<?> type) {
        if (type == void.class || type == Void.class) return null;
        if (type == boolean.class) return false;
        if (type == int.class) return 0;
        if (type == long.class) return 0L;
        if (type == double.class) return 0.0;
        if (type == float.class) return 0.0f;
        if (type == short.class) return (short) 0;
        if (type == byte.class) return (byte) 0;
        if (type == char.class) return (char) 0;
        if (type == Optional.class) return Optional.empty();
        if (type == List.class) return new ArrayList<>();
        if (type == java.util.Set.class) return new java.util.HashSet<>();
        if (type == java.util.Map.class) return new java.util.HashMap<>();
        return null;
    }
}
