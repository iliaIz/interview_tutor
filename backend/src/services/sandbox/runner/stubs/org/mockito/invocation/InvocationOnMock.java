package org.mockito.invocation;

import java.io.Serializable;
import java.lang.reflect.Method;

public interface InvocationOnMock extends Serializable {
    Object getMock();

    Method getMethod();

    Object[] getRawArguments();

    Object[] getArguments();

    <T> T getArgument(int index);

    <T> T getArgument(int index, Class<T> clazz);

    Object callRealMethod() throws Throwable;
}
