package org.mockito.stubbing;

public interface BaseStubber {
    Stubber doThrow(Throwable... toBeThrown);

    Stubber doThrow(Class<? extends Throwable> toBeThrown);

    @SuppressWarnings("unchecked")
    Stubber doThrow(Class<? extends Throwable> toBeThrown, Class<? extends Throwable>... nextToBeThrown);

    @SuppressWarnings("rawtypes")
    Stubber doAnswer(Answer answer);

    Stubber doNothing();

    Stubber doReturn(Object toBeReturned);

    @SuppressWarnings("unchecked")
    Stubber doReturn(Object toBeReturned, Object... nextToBeReturned);

    Stubber doCallRealMethod();
}
