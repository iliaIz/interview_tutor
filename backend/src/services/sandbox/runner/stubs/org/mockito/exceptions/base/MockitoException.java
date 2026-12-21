package org.mockito.exceptions.base;

public class MockitoException extends RuntimeException {
    public MockitoException(String message) {
        super(message);
    }

    public MockitoException(String message, Throwable cause) {
        super(message, cause);
    }

    public MockitoException(Throwable cause) {
        super(cause);
    }
}
