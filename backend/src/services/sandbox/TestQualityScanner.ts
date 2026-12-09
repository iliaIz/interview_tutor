import {
  extractAnnotatedTestMethods,
  findClosingDelimiter,
  lineNumberAt,
  splitTopLevelArgs,
  stripJavaSource
} from './javaTestLexer';

export interface TestQualityViolation {
  rule: 'FLAKY_SLEEP' | 'NO_ASSERTIONS' | 'OVER_MOCKING' | 'IGNORED_TEST' | 'TAUTOLOGY_ASSERTION';
  file: string;
  lineNumber: number;
  snippet: string;
  message: string;
  severity: 'ERROR' | 'WARNING';
}

export interface TestQualityScanResult {
  isValid: boolean;
  violations: TestQualityViolation[];
  summary: {
    flakySleepCount: number;
    noAssertionCount: number;
    overMockingCount: number;
    ignoredTestCount: number;
    tautologyAssertionCount: number;
  };
}

export class TestQualityScanner {
  private static readonly SLEEP_REGEX = /\b(Thread\s*\.\s*sleep|TimeUnit\s*\.\s*\w+\s*\.\s*sleep)\s*\(/;
  private static readonly OVER_MOCK_REGEX = /\bmock\s*\(\s*(List|Map|Set|Collection|ArrayList|HashMap|HashSet)\s*\.\s*class\s*\)/;
  private static readonly ASSERTION_REGEX =
    /\b(assert\w*|assertThat\w*|andExpect\w*|check|expect|verify\w*|fail|await|should)\s*[\(\{]/;
  private static readonly IGNORED_ANNOTATION_REGEX = /@(?:Disabled|Ignore)\b/;

  private static literalKey(expr: string): string | null {
    const trimmed = expr.trim();
    if (trimmed === 'true' || trimmed === 'false') return `bool:${trimmed}`;
    if (trimmed === 'null') return 'null';
    if (/^[+-]?\d+(?:\.\d+)?(?:[lLfFdD])?$/.test(trimmed)) return `num:${trimmed}`;
    if (/^"(?:[^"\\]|\\.)*"$/.test(trimmed)) return `str:${trimmed}`;
    if (/^'(?:[^'\\]|\\.)*'$/.test(trimmed)) return `char:${trimmed}`;
    return null;
  }

  private static isStringLiteral(expr: string): boolean {
    return /^"(?:[^"\\]|\\.)*"$/.test(expr.trim());
  }

  private static skipAssertJMetadata(cleanNoStrings: string, startOffset: number): number {
    let cursor = startOffset;
    while (cursor < cleanNoStrings.length) {
      const slice = cleanNoStrings.slice(cursor);
      const metaMatch = /^\s*\.\s*(?:as|describedAs)\s*\(/.exec(slice);
      if (!metaMatch) break;
      const openParen = cursor + slice.indexOf('(');
      const closeParen = findClosingDelimiter(cleanNoStrings, openParen, '(', ')');
      if (closeParen === -1) break;
      cursor = closeParen + 1;
    }
    return cursor;
  }

  private static detectLiteralTautologies(
    filePath: string,
    rawLines: string[],
    cleanWithStrings: string,
    cleanNoStrings: string
  ): TestQualityViolation[] {
    const found: TestQualityViolation[] = [];
    const seenOffsets = new Set<number>();

    const record = (offset: number) => {
      if (seenOffsets.has(offset)) return;
      seenOffsets.add(offset);
      const lineNumber = lineNumberAt(cleanNoStrings, offset);
      found.push({
        rule: 'TAUTOLOGY_ASSERTION',
        file: filePath,
        lineNumber,
        snippet: (rawLines[lineNumber - 1] ?? '').trim(),
        message: 'Обнаружена тавтологичная проверка (self-tautology), которая всегда проходит и не тестирует поведение сервиса.',
        severity: 'WARNING'
      });
    };

    const boolCallRegex = /\b(assertTrue|assertFalse)\s*\(/g;
    let m: RegExpExecArray | null;
    while ((m = boolCallRegex.exec(cleanNoStrings)) !== null) {
      const openParen = cleanNoStrings.indexOf('(', m.index);
      const closeParen = findClosingDelimiter(cleanNoStrings, openParen, '(', ')');
      if (closeParen === -1) continue;
      const args = splitTopLevelArgs(
        cleanNoStrings.slice(openParen + 1, closeParen),
        cleanWithStrings.slice(openParen + 1, closeParen)
      );
      const expectedLiteral = m[1] === 'assertTrue' ? 'true' : 'false';
      const isTautology =
        (args.length >= 1 && args[0].trim() === expectedLiteral) ||
        (args.length === 2 && this.isStringLiteral(args[0]) && args[1].trim() === expectedLiteral);
      if (isTautology) record(m.index);
    }

    const eqCallRegex = /\b(assertEquals|assertSame)\s*\(/g;
    while ((m = eqCallRegex.exec(cleanNoStrings)) !== null) {
      const openParen = cleanNoStrings.indexOf('(', m.index);
      const closeParen = findClosingDelimiter(cleanNoStrings, openParen, '(', ')');
      if (closeParen === -1) continue;
      const args = splitTopLevelArgs(
        cleanNoStrings.slice(openParen + 1, closeParen),
        cleanWithStrings.slice(openParen + 1, closeParen)
      );
      if (args.length < 2) continue;
      const k0 = this.literalKey(args[0]);
      const k1 = this.literalKey(args[1]);
      if (k0 !== null && k0 === k1) {
        record(m.index);
      } else if (args.length === 3 && this.isStringLiteral(args[0])) {
        const k2 = this.literalKey(args[2]);
        if (k1 !== null && k1 === k2) record(m.index);
      }
    }

    const assertThatRegex = /\bassertThat\s*\(/g;
    while ((m = assertThatRegex.exec(cleanNoStrings)) !== null) {
      const openParen = cleanNoStrings.indexOf('(', m.index);
      const closeParen = findClosingDelimiter(cleanNoStrings, openParen, '(', ')');
      if (closeParen === -1) continue;
      const actualExpr = cleanWithStrings.slice(openParen + 1, closeParen).trim();
      const afterMeta = this.skipAssertJMetadata(cleanNoStrings, closeParen + 1);
      const chainMatch = /^\s*\.\s*(isTrue|isFalse|isNull|isEqualTo|isEqualByComparingTo|isSameAs)\s*\(/.exec(
        cleanNoStrings.slice(afterMeta)
      );
      if (!chainMatch) continue;

      const chainOpen = afterMeta + cleanNoStrings.slice(afterMeta).indexOf('(');
      const chainClose = findClosingDelimiter(cleanNoStrings, chainOpen, '(', ')');
      if (chainClose === -1) continue;
      const method = chainMatch[1];

      if (method === 'isTrue' && actualExpr === 'true') record(m.index);
      else if (method === 'isFalse' && actualExpr === 'false') record(m.index);
      else if (method === 'isNull' && actualExpr === 'null') record(m.index);
      else if (method === 'isEqualTo' || method === 'isEqualByComparingTo' || method === 'isSameAs') {
        const expectedExpr = cleanWithStrings.slice(chainOpen + 1, chainClose);
        const actualKey = this.literalKey(actualExpr);
        const expectedKey = this.literalKey(expectedExpr);
        if (actualKey !== null && actualKey === expectedKey) record(m.index);
      }
    }

    return found;
  }

  private static isStandaloneNotNullAssertion(cleanMethodBody: string, matchIndex: number, matchedKeyword: string): boolean {
    if (matchedKeyword === 'assertNotNull') {
      return true;
    }
    if (matchedKeyword !== 'assertThat') {
      return false;
    }
    const openParen = cleanMethodBody.indexOf('(', matchIndex);
    if (openParen === -1) return false;
    const closeParen = findClosingDelimiter(cleanMethodBody, openParen, '(', ')');
    if (closeParen === -1) return false;

    const afterMeta = this.skipAssertJMetadata(cleanMethodBody, closeParen + 1);
    return /^\s*\.\s*isNotNull\s*\(\s*\)(?!\s*\.)/.test(cleanMethodBody.slice(afterMeta));
  }

  /**
   * Scans candidate test files for testing anti-patterns
   */
  public static scan(files: Array<{ path: string; content: string }>): TestQualityScanResult {
    const violations: TestQualityViolation[] = [];
    let flakySleepCount = 0;
    let noAssertionCount = 0;
    let overMockingCount = 0;
    let ignoredTestCount = 0;
    let tautologyAssertionCount = 0;

    for (const file of files) {
      if (!file.path.toLowerCase().includes('test') || !file.content) continue;

      const rawLines = file.content.split(/\r?\n/);
      const cleanWithStrings = stripJavaSource(file.content, false);
      const cleanNoStrings = stripJavaSource(file.content, true);
      const cleanLines = cleanNoStrings.split(/\r?\n/);

      for (let i = 0; i < cleanLines.length; i++) {
        const cleanLine = cleanLines[i];
        const rawLine = rawLines[i] ?? '';
        const lineNum = i + 1;

        if (this.SLEEP_REGEX.test(cleanLine)) {
          flakySleepCount++;
          violations.push({
            rule: 'FLAKY_SLEEP',
            file: file.path,
            lineNumber: lineNum,
            snippet: rawLine.trim(),
            message: 'Использование Thread.sleep() в тестах строго запрещено (Flaky timing). Используйте Awaitility или внедряемый java.time.Clock.',
            severity: 'ERROR'
          });
        }

        if (this.OVER_MOCK_REGEX.test(cleanLine)) {
          overMockingCount++;
          violations.push({
            rule: 'OVER_MOCKING',
            file: file.path,
            lineNumber: lineNum,
            snippet: rawLine.trim(),
            message: 'Обнаружено избыточное мокирование (Over-mocking): не мокируйте стандартные коллекции (List, Map, Set). Используйте реальные структуры данных.',
            severity: 'ERROR'
          });
        }

        if (this.IGNORED_ANNOTATION_REGEX.test(cleanLine)) {
          ignoredTestCount++;
          violations.push({
            rule: 'IGNORED_TEST',
            file: file.path,
            lineNumber: lineNum,
            snippet: rawLine.trim(),
            message: 'Тест отключен аннотацией @Disabled / @Ignore. Включите тест перед сдачей.',
            severity: 'WARNING'
          });
        }
      }

      const literalTautologies = this.detectLiteralTautologies(file.path, rawLines, cleanWithStrings, cleanNoStrings);
      tautologyAssertionCount += literalTautologies.length;
      violations.push(...literalTautologies);

      for (const { methodName, annotationOffset, bodyStart, methodBody } of extractAnnotatedTestMethods(cleanNoStrings)) {
        const lineNum = lineNumberAt(cleanNoStrings, annotationOffset);
        const globalAssertRegex = new RegExp(this.ASSERTION_REGEX.source, 'g');
        const assertionMatches = [...methodBody.matchAll(globalAssertRegex)];

        if (assertionMatches.length === 0) {
          noAssertionCount++;
          violations.push({
            rule: 'NO_ASSERTIONS',
            file: file.path,
            lineNumber: lineNum,
            snippet: `void ${methodName}()`,
            message: `Тестовый метод '${methodName}' не содержит утверждений (assert/assertThat/verify). Тест без ассертов не проверяет поведение сервиса (Potemkin test).`,
            severity: 'ERROR'
          });
        } else if (
          assertionMatches.length === 1 &&
          assertionMatches[0].index !== undefined &&
          this.isStandaloneNotNullAssertion(methodBody, assertionMatches[0].index, assertionMatches[0][1])
        ) {
          const absOffset = bodyStart + assertionMatches[0].index;
          const assertLine = lineNumberAt(cleanNoStrings, absOffset);
          tautologyAssertionCount++;
          violations.push({
            rule: 'TAUTOLOGY_ASSERTION',
            file: file.path,
            lineNumber: assertLine,
            snippet: (rawLines[assertLine - 1] ?? '').trim(),
            message: `Тестовый метод '${methodName}' содержит только проверку на not-null без проверки доменного поведения.`,
            severity: 'WARNING'
          });
        }
      }
    }

    const hasErrors = violations.some(v => v.severity === 'ERROR');

    return {
      isValid: !hasErrors,
      violations,
      summary: {
        flakySleepCount,
        noAssertionCount,
        overMockingCount,
        ignoredTestCount,
        tautologyAssertionCount
      }
    };
  }
}
