package org.mockito.exceptions.misusing;

import org.mockito.exceptions.base.MockitoException;

public class PotentialStubbingProblem extends MockitoException {
    public PotentialStubbingProblem(String message) {
        super(message);
    }

    public PotentialStubbingProblem(String message, Throwable cause) {
        super(message, cause);
    }
}
