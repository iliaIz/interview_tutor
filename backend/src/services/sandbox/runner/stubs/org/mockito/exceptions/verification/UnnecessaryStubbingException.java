package org.mockito.exceptions.verification;

import org.mockito.exceptions.base.MockitoAssertionError;

public class UnnecessaryStubbingException extends MockitoAssertionError {
    public UnnecessaryStubbingException(String message) {
        super(message);
    }
}
