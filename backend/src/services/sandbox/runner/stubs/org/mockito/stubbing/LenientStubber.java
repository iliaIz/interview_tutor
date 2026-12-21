package org.mockito.stubbing;

public interface LenientStubber extends BaseStubber {
    <T> OngoingStubbing<T> when(T methodCall);
}
