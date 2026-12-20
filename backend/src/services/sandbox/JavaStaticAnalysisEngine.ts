import { AstSecurityScanner } from './AstSecurityScanner';
import { RefactoringAstVerifier } from './RefactoringAstVerifier';
import { TestQualityAnalyzerClient } from './TestQualityAnalyzerClient';
import { AnalyzerChannelAttempt } from './testQualityTypes';
import { AstBytecodeConstraint } from '@interview-prep/shared';

export interface StaticAnalysisPolicy {
  structuralConstraints?: AstBytecodeConstraint;
  isRefactoring?: boolean;
  enforceTestQuality?: boolean;
}

export interface StaticAnalysisViolation {
  category: 'SECURITY' | 'AST_INVARIANT' | 'TEST_QUALITY';
  rule: string;
  file: string;
  line: number;
  message: string;
  severity: 'ERROR' | 'WARNING';
}

export interface StaticAnalysisVerdict {
  passed: boolean;
  violations: StaticAnalysisViolation[];
  analysisStatus: 'OK' | 'ANALYSIS_UNAVAILABLE';
  blockingFailure?: {
    gate: 'JVM_UNIT_TESTS' | 'AST_INVARIANTS' | 'MUTATION_TESTS';
    score: number;
    error: string;
    code?: 'ANALYSIS_UNAVAILABLE';
    attempts?: AnalyzerChannelAttempt[];
  };
}

/**
 * JavaStaticAnalysisEngine
 * Unified Pre-Execution Static Analysis Seam (Spec 24, evolved by Spec 72).
 * Performs:
 * 1. Security Scanner (dangerous OS/reflection/network calls)
 * 2. Structural AST Verifier (refactoring & design pattern constraints)
 * 3. Compiler-grade Test Quality Analyzer (async daemon/CLI, fail-closed)
 * The legacy lexical TestQualityScanner is shadow-only and never satisfies the gate.
 */
export class JavaStaticAnalysisEngine {
  public static async verify(
    files: Array<{ path: string; content: string }>,
    policy: StaticAnalysisPolicy = {}
  ): Promise<StaticAnalysisVerdict> {
    const violations: StaticAnalysisViolation[] = [];

    // 1. Fast Security AST Scan
    const secResult = AstSecurityScanner.scan(files);
    if (!secResult.isSafe) {
      for (const v of secResult.violations) {
        violations.push({
          category: 'SECURITY',
          rule: v.rule,
          file: v.file,
          line: v.lineNumber,
          message: v.message,
          severity: 'ERROR'
        });
      }
      return {
        passed: false,
        violations,
        analysisStatus: 'OK',
        blockingFailure: {
          gate: 'JVM_UNIT_TESTS',
          score: 0,
          error: `Отклонено политикой безопасности песочницы: ${secResult.violations[0]?.message || 'обнаружен запрещенный вызов'}`
        }
      };
    }

    // 2. Structural AST Verification (Smells, Patterns, Clock/Loom/Money Invariants)
    if (policy.structuralConstraints) {
      const astResult = RefactoringAstVerifier.verify(files, policy.structuralConstraints);
      if (!astResult.passed) {
        for (const v of astResult.violations) {
          violations.push({
            category: 'AST_INVARIANT',
            rule: v.rule,
            file: v.file,
            line: v.lineNumber,
            message: v.message,
            severity: 'ERROR'
          });
        }
        return {
          passed: false,
          violations,
          analysisStatus: 'OK',
          blockingFailure: {
            gate: 'AST_INVARIANTS',
            score: 30,
            error: `Отклонено Gate 2 AST: ${astResult.violations[0]?.message || 'нарушение инвариантов'}`
          }
        };
      }
    }

    // 3. Compiler-Grade Test Quality Analysis (fail-closed)
    if (policy.enforceTestQuality) {
      let attempts: AnalyzerChannelAttempt[] = [];
      let failureMessage: string | null = null;
      let findings: Array<{
        rule: string; file: string; lineNumber: number; snippet: string; message: string;
        severity: 'ERROR' | 'WARNING';
      }> | null = null;

      try {
        const outcome = await TestQualityAnalyzerClient.analyze({
          operation: 'analyzeTestQuality',
          files
        });
        attempts = outcome.attempts || [];
        const response = outcome.response;
        if (!response) {
          failureMessage = outcome.error || 'Analyzer channels unavailable';
        } else if (!response.ok) {
          failureMessage = response.error || 'ANALYSIS_PARSE_FAILED';
        } else {
          findings = response.findings || [];
        }
      } catch (err: any) {
        const reason: string = err?.message || 'Analyzer invocation failed';
        failureMessage = reason;
        if (attempts.length === 0) {
          attempts = [{ channel: 'daemon', error: reason }];
        }
      }

      if (failureMessage !== null || findings === null) {
        const message = failureMessage || 'Analyzer channels unavailable';
        const detail = attempts.map((a) => `${a.channel}: ${a.error}`).join('; ');
        return {
          passed: false,
          violations,
          analysisStatus: 'ANALYSIS_UNAVAILABLE',
          blockingFailure: {
            gate: 'AST_INVARIANTS',
            score: 0,
            error: `ANALYSIS_UNAVAILABLE: ${message}${detail ? ` (${detail})` : ''}`,
            code: 'ANALYSIS_UNAVAILABLE',
            attempts
          }
        };
      }

      for (const f of findings) {
        violations.push({
          category: 'TEST_QUALITY',
          rule: f.rule,
          file: f.file,
          line: f.lineNumber,
          message: f.message,
          severity: f.severity
        });
      }
      const errors = findings.filter((f) => f.severity === 'ERROR');
      if (errors.length > 0) {
        return {
          passed: false,
          violations,
          analysisStatus: 'OK',
          blockingFailure: {
            gate: 'MUTATION_TESTS',
            score: 20,
            error: `Отклонено проверкой качества тестов: ${errors[0].message}`
          }
        };
      }
    }

    return {
      passed: true,
      violations,
      analysisStatus: 'OK'
    };
  }
}
