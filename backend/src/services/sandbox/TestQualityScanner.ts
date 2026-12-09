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
    /\b(assert\w*|assertThat\w*|andExpect\w*|check|expect|verify\w*|fail|await|should\w*)\s*[\(\{]/;
  private static readonly IGNORED_ANNOTATION_REGEX = /@(?:Disabled|Ignore)\b/;
  private static readonly TEST_ANNOTATION_REGEX =
    /@(?:[\w.]+\.)?(?:Test|ParameterizedTest|TestFactory|RepeatedTest)\b/g;
  private static readonly METHOD_SIG_REGEX =
    /(?:^|\s)(?:(?:public|protected|private|static)\s+)*(?:void|[A-Z][\w$]*(?:<[^>{}]+>)?)\s+([a-zA-Z0-9_]+)\s*\([^)]*\)\s*(?:throws\s+[\w.,\s]+)?\s*\{/;

  /**
   * Strips Java comments (and optionally string literal interiors) while preserving offsets and newlines.
   */
  private static stripSource(source: string, stripStringInteriors: boolean): string {
    const out: string[] = [];
    let inLineComment = false;
    let inBlockComment = false;
    let inString = false;

    for (let i = 0; i < source.length; i++) {
      const ch = source[i];
      const next = source[i + 1];

      if (inLineComment) {
        if (ch === '\n') {
          inLineComment = false;
          out.push('\n');
        } else {
          out.push(' ');
        }
        continue;
      }
      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false;
          out.push('  ');
          i++;
        } else {
          out.push(ch === '\n' ? '\n' : ' ');
        }
        continue;
      }
      if (inString) {
        if (ch === '\\' && i + 1 < source.length) {
          out.push(stripStringInteriors ? '  ' : ch + next);
          i++;
        } else if (ch === '"') {
          inString = false;
          out.push('"');
        } else {
          out.push(stripStringInteriors ? (ch === '\n' ? '\n' : ' ') : ch);
        }
        continue;
      }

      if (ch === '/' && next === '/') {
        inLineComment = true;
        out.push('  ');
        i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        out.push('  ');
        i++;
        continue;
      }
      if (ch === '"') {
        inString = true;
        out.push('"');
        continue;
      }
      out.push(ch);
    }

    return out.join('');
  }

  private static findClosingDelimiter(text: string, openIndex: number, openChar: string, closeChar: string): number {
    let depth = 0;
    for (let i = openIndex; i < text.length; i++) {
      if (text[i] === openChar) depth++;
      else if (text[i] === closeChar) {
        depth--;
        if (depth === 0) return i;
      }
    }
    return -1;
  }

  private static lineNumberAt(content: string, offset: number): number {
    return content.substring(0, offset).split(/\r?\n/).length;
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
      const lineNumber = this.lineNumberAt(cleanNoStrings, offset);
      found.push({
        rule: 'TAUTOLOGY_ASSERTION',
        file: filePath,
        lineNumber,
        snippet: (rawLines[lineNumber - 1] ?? '').trim(),
        message: 'Обнаружена тавтологичная проверка (self-tautology), которая всегда проходит и не тестирует поведение сервиса.',
        severity: 'WARNING'
      });
    };

    const patterns: Array<{ regex: RegExp; source: string }> = [
      { regex: /\bassertThat\s*\(\s*true\s*\)\s*\.\s*isTrue\s*\(\s*\)/g, source: cleanNoStrings },
      { regex: /\bassertThat\s*\(\s*false\s*\)\s*\.\s*isFalse\s*\(\s*\)/g, source: cleanNoStrings },
      { regex: /\bassertThat\s*\(\s*(true|false|\d+(?:\.\d+)?)\s*\)\s*\.\s*isEqualTo\s*\(\s*\1\s*\)/g, source: cleanNoStrings },
      { regex: /\bassertTrue\s*\(\s*(?:"[^"]*"\s*,\s*)?true\s*(?:,\s*(?:"[^"]*"|\(\s*\)\s*->\s*"[^"]*"))?\s*\)/g, source: cleanNoStrings },
      { regex: /\bassertFalse\s*\(\s*(?:"[^"]*"\s*,\s*)?false\s*(?:,\s*(?:"[^"]*"|\(\s*\)\s*->\s*"[^"]*"))?\s*\)/g, source: cleanNoStrings },
      { regex: /\bassertEquals\s*\(\s*(?:"[^"]*"\s*,\s*)?(true|false|\d+(?:\.\d+)?)\s*,\s*\1\s*(?:,\s*[^)]+)?\)/g, source: cleanNoStrings },
      { regex: /\bassertEquals\s*\(\s*("(?:[^"\\]|\\.)*")\s*,\s*\1\s*\)/g, source: cleanWithStrings },
      { regex: /\bassertThat\s*\(\s*("(?:[^"\\]|\\.)*")\s*\)\s*\.\s*isEqualTo\s*\(\s*\1\s*\)/g, source: cleanWithStrings }
    ];

    for (const { regex, source } of patterns) {
      let m: RegExpExecArray | null;
      while ((m = regex.exec(source)) !== null) {
        record(m.index);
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
    const closeParen = this.findClosingDelimiter(cleanMethodBody, openParen, '(', ')');
    if (closeParen === -1) return false;

    let tail = cleanMethodBody.slice(closeParen + 1);
    const asMatch = /^\s*\.\s*as\s*\(/.exec(tail);
    if (asMatch) {
      const asOpen = tail.indexOf('(');
      const asClose = this.findClosingDelimiter(tail, asOpen, '(', ')');
      if (asClose !== -1) {
        tail = tail.slice(asClose + 1);
      }
    }
    return /^\s*\.\s*isNotNull\s*\(\s*\)(?!\s*\.)/.test(tail);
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
      const cleanWithStrings = this.stripSource(file.content, false);
      const cleanNoStrings = this.stripSource(file.content, true);
      const cleanLines = cleanNoStrings.split(/\r?\n/);

      // Line by line checks for Sleep, Over-mocking, and Ignored annotations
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

      // Literal self-tautologies across test file
      const literalTautologies = this.detectLiteralTautologies(file.path, rawLines, cleanWithStrings, cleanNoStrings);
      tautologyAssertionCount += literalTautologies.length;
      violations.push(...literalTautologies);

      // Check test methods for assertions & standalone isNotNull tautologies with balanced brace parsing
      const testRegex = new RegExp(this.TEST_ANNOTATION_REGEX.source, 'g');
      let annotationMatch: RegExpExecArray | null;

      while ((annotationMatch = testRegex.exec(cleanNoStrings)) !== null) {
        const annotationIndex = annotationMatch.index;
        const lineNum = this.lineNumberAt(cleanNoStrings, annotationIndex);

        const afterAnnotation = cleanNoStrings.substring(annotationIndex);
        const methodSigMatch = this.METHOD_SIG_REGEX.exec(afterAnnotation);
        if (!methodSigMatch) continue;

        const methodName = methodSigMatch[1];
        if (methodName.startsWith('setup') || methodName.startsWith('tearDown')) continue;

        const braceStartIndex = annotationIndex + methodSigMatch.index + methodSigMatch[0].length - 1;
        const bodyEndIndex = this.findClosingDelimiter(cleanNoStrings, braceStartIndex, '{', '}');
        const bodyStart = braceStartIndex + 1;
        const methodBody = bodyEndIndex !== -1
          ? cleanNoStrings.substring(bodyStart, bodyEndIndex)
          : cleanNoStrings.substring(bodyStart);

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
          const assertLine = this.lineNumberAt(cleanNoStrings, absOffset);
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
