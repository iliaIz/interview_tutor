package com.tngtech.archunit.core.importer;

/**
 * Deterministic, fail-closed error raised when compiled class bytes cannot be
 * parsed or analysed. Malformed bytecode must never degrade into a silent pass.
 */
public class ClassFileAnalysisException extends RuntimeException {
    public static final String ERROR_PREFIX = "CLASS_FILE_ANALYSIS_ERROR: ";

    public ClassFileAnalysisException(String message) {
        super(ERROR_PREFIX + message);
    }

    public ClassFileAnalysisException(String message, Throwable cause) {
        super(ERROR_PREFIX + message, cause);
    }
}
