package com.assessment.sandbox;

/**
 * Compiler-grade test quality finding (Spec 72 §4.1).
 * Location-addressable result emitted by the AST analyzer.
 */
final class TestQualityFinding {
    final String rule;
    final String file;
    final long lineNumber;
    final long column;
    final long endLine;
    final String snippet;
    final String message;
    final String severity;

    TestQualityFinding(
        String rule,
        String file,
        long lineNumber,
        long column,
        long endLine,
        String snippet,
        String message,
        String severity
    ) {
        this.rule = rule;
        this.file = file;
        this.lineNumber = lineNumber;
        this.column = column;
        this.endLine = endLine;
        this.snippet = snippet == null ? "" : snippet;
        this.message = message == null ? "" : message;
        this.severity = severity;
    }

    String toJson() {
        StringBuilder sb = new StringBuilder(256);
        sb.append("{\"rule\":\"").append(SandboxJsonCodec.escapeJson(rule)).append("\"")
            .append(",\"file\":\"").append(SandboxJsonCodec.escapeJson(file)).append("\"")
            .append(",\"lineNumber\":").append(lineNumber)
            .append(",\"column\":").append(column)
            .append(",\"endLine\":").append(endLine)
            .append(",\"snippet\":\"").append(SandboxJsonCodec.escapeJson(snippet)).append("\"")
            .append(",\"message\":\"").append(SandboxJsonCodec.escapeJson(message)).append("\"")
            .append(",\"severity\":\"").append(SandboxJsonCodec.escapeJson(severity)).append("\"}")
            ;
        return sb.toString();
    }
}
