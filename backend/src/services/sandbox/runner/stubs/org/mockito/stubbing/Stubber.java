package org.mockito.stubbing;

public interface Stubber extends BaseStubber {
    <T> T when(T mock);
}
