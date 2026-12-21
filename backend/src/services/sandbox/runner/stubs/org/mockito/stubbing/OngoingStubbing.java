package org.mockito.stubbing;

public interface OngoingStubbing<T> {
    OngoingStubbing<T> thenReturn(T value);

    @SuppressWarnings("unchecked")
    OngoingStubbing<T> thenReturn(T value, T... values);

    OngoingStubbing<T> thenThrow(Throwable... throwables);

    OngoingStubbing<T> thenThrow(Class<? extends Throwable> throwableType);

    @SuppressWarnings("rawtypes")
    OngoingStubbing<T> thenAnswer(Answer answer);

    OngoingStubbing<T> thenCallRealMethod();
}
