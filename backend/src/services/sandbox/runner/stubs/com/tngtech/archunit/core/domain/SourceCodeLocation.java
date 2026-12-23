package com.tngtech.archunit.core.domain;

/** Source file and line attributed to a bytecode event. */
public final class SourceCodeLocation {
    private final String sourceFileName;
    private final int lineNumber;

    public SourceCodeLocation(String sourceFileName, int lineNumber) {
        this.sourceFileName = sourceFileName != null ? sourceFileName : "";
        this.lineNumber = lineNumber;
    }

    public int getLineNumber() {
        return lineNumber;
    }

    public String getSourceFileName() {
        return sourceFileName;
    }

    @Override
    public String toString() {
        return lineNumber > 0 ? sourceFileName + ":" + lineNumber : sourceFileName;
    }
}
