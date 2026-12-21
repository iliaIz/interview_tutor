package org.mockito.exceptions.misusing;

import org.mockito.exceptions.base.MockitoException;

public class InvalidUseOfMatchersException extends MockitoException {
    public InvalidUseOfMatchersException(String message) {
        super(message);
    }
}
