/**
 * Pure Java 21 lexical helpers for TestQualityScanner.
 * Preserves exact character offsets and line numbers across stripped views so
 * delimiter matching runs safely on cleanNoStrings while expressions are read from cleanWithStrings.
 */

export interface ExtractedTestMethod {
  methodName: string;
  annotationOffset: number;
  bodyStart: number;
  methodBody: string;
}

const TEST_ANNOTATION_REGEX = /@(?:[\w.]+\.)?(?:Test|ParameterizedTest|TestFactory|RepeatedTest)\b/g;

/**
 * Strips Java comments (and optionally string/text-block/char literal interiors)
 * while preserving 1:1 character offsets and newline positions.
 */
export function stripJavaSource(source: string, stripStringInteriors: boolean): string {
  const out: string[] = [];
  let state: 'normal' | 'lineComment' | 'blockComment' | 'textBlock' | 'string' | 'char' = 'normal';

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];

    if (state === 'lineComment') {
      if (ch === '\n') {
        state = 'normal';
        out.push('\n');
      } else {
        out.push(' ');
      }
      continue;
    }

    if (state === 'blockComment') {
      if (ch === '*' && next === '/') {
        state = 'normal';
        out.push('  ');
        i++;
      } else {
        out.push(ch === '\n' ? '\n' : ' ');
      }
      continue;
    }

    if (state === 'textBlock') {
      if (ch === '\\' && i + 1 < source.length) {
        out.push(stripStringInteriors ? (next === '\n' ? ' \n' : '  ') : ch + next);
        i++;
      } else if (source.startsWith('"""', i)) {
        state = 'normal';
        out.push('"""');
        i += 2;
      } else {
        out.push(stripStringInteriors ? (ch === '\n' ? '\n' : ' ') : ch);
      }
      continue;
    }

    if (state === 'string') {
      if (ch === '\\' && i + 1 < source.length) {
        out.push(stripStringInteriors ? (next === '\n' ? ' \n' : '  ') : ch + next);
        i++;
      } else if (ch === '"') {
        state = 'normal';
        out.push('"');
      } else if (ch === '\n') {
        state = 'normal';
        out.push('\n');
      } else {
        out.push(stripStringInteriors ? ' ' : ch);
      }
      continue;
    }

    if (state === 'char') {
      if (ch === '\\' && i + 1 < source.length) {
        out.push(stripStringInteriors ? (next === '\n' ? ' \n' : '  ') : ch + next);
        i++;
      } else if (ch === "'") {
        state = 'normal';
        out.push("'");
      } else if (ch === '\n') {
        state = 'normal';
        out.push('\n');
      } else {
        out.push(stripStringInteriors ? ' ' : ch);
      }
      continue;
    }

    if (ch === '/' && next === '/') {
      state = 'lineComment';
      out.push('  ');
      i++;
    } else if (ch === '/' && next === '*') {
      state = 'blockComment';
      out.push('  ');
      i++;
    } else if (source.startsWith('"""', i)) {
      state = 'textBlock';
      out.push('"""');
      i += 2;
    } else if (ch === '"') {
      state = 'string';
      out.push('"');
    } else if (ch === "'") {
      state = 'char';
      out.push("'");
    } else {
      out.push(ch);
    }
  }

  return out.join('');
}

export function findClosingDelimiter(text: string, openIndex: number, openChar: string, closeChar: string): number {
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

/**
 * Splits comma-separated arguments using cleanNoStrings for delimiter depth
 * and cleanWithStrings (identical character indices) for argument text.
 */
export function splitTopLevelArgs(cleanNoStringsSlice: string, cleanWithStringsSlice: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let start = 0;

  for (let i = 0; i < cleanNoStringsSlice.length; i++) {
    const ch = cleanNoStringsSlice[i];
    if (ch === '(' || ch === '[' || ch === '{') {
      depth++;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      if (depth > 0) depth--;
    } else if (ch === ',' && depth === 0) {
      args.push(cleanWithStringsSlice.slice(start, i).trim());
      start = i + 1;
    }
  }

  const tail = cleanWithStringsSlice.slice(start).trim();
  if (tail.length > 0 || args.length > 0) {
    args.push(tail);
  }
  return args;
}

export function lineNumberAt(content: string, offset: number): number {
  return content.substring(0, offset).split(/\r?\n/).length;
}

/**
 * Extracts `@Test`/`@ParameterizedTest`/`@TestFactory`/`@RepeatedTest` method bodies
 * cleanly across stacked annotations (e.g. `@CsvSource({...})`), nested generics, and parameter annotations.
 */
export function extractAnnotatedTestMethods(cleanNoStrings: string): ExtractedTestMethod[] {
  const methods: ExtractedTestMethod[] = [];
  const seenBraceStarts = new Set<number>();
  const testRegex = new RegExp(TEST_ANNOTATION_REGEX.source, 'g');
  const len = cleanNoStrings.length;
  let annotationMatch: RegExpExecArray | null;

  while ((annotationMatch = testRegex.exec(cleanNoStrings)) !== null) {
    const annotationOffset = annotationMatch.index;
    let pos = annotationOffset + annotationMatch[0].length;

    while (pos < len) {
      while (pos < len && /\s/.test(cleanNoStrings[pos])) pos++;
      if (cleanNoStrings[pos] === '(') {
        const close = findClosingDelimiter(cleanNoStrings, pos, '(', ')');
        if (close === -1) break;
        pos = close + 1;
        continue;
      }
      if (cleanNoStrings[pos] === '@') {
        const annMatch = /^@[\w.]+/.exec(cleanNoStrings.slice(pos));
        if (!annMatch) break;
        pos += annMatch[0].length;
        continue;
      }
      break;
    }

    let parenDepth = 0;
    let lastTopLevelParenOpen = -1;
    let braceStartIndex = -1;

    for (let i = pos; i < len; i++) {
      const ch = cleanNoStrings[i];
      if (ch === '(') {
        if (parenDepth === 0) lastTopLevelParenOpen = i;
        parenDepth++;
      } else if (ch === ')') {
        if (parenDepth > 0) parenDepth--;
      } else if (parenDepth === 0 && ch === ';') {
        break;
      } else if (parenDepth === 0 && ch === '{') {
        braceStartIndex = i;
        break;
      }
    }

    if (braceStartIndex === -1 || lastTopLevelParenOpen === -1 || seenBraceStarts.has(braceStartIndex)) {
      continue;
    }

    const beforeParen = cleanNoStrings.slice(pos, lastTopLevelParenOpen).trimEnd();
    const nameMatch = /([A-Za-z_$][A-Za-z0-9_$]*)$/.exec(beforeParen);
    if (!nameMatch) continue;

    const methodName = nameMatch[1];
    if (methodName.startsWith('setup') || methodName.startsWith('tearDown')) continue;

    seenBraceStarts.add(braceStartIndex);
    const bodyEndIndex = findClosingDelimiter(cleanNoStrings, braceStartIndex, '{', '}');
    const bodyStart = braceStartIndex + 1;
    const methodBody = bodyEndIndex !== -1
      ? cleanNoStrings.slice(bodyStart, bodyEndIndex)
      : cleanNoStrings.slice(bodyStart);

    methods.push({ methodName, annotationOffset, bodyStart, methodBody });
  }

  return methods;
}
