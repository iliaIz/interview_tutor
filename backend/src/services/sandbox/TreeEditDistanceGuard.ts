import {
  extractRawTokens,
  hasActionableSolutionDelta,
  isDomainBoundSnippet,
  normalizeRawTokens,
  subtractStarterBaseline
} from './differentialTokenUtils';

/**
 * TreeEditDistanceGuard.ts
 *
 * Implements differential pedagogical anti-cheat and solution leak prevention (Spec 70 T1 / #270).
 * Subtracts starter workspace boilerplate before computing normalized AST/syntactic edit distance,
 * enforces a delta token/oracle floor, and suppresses false positives on unrelated domain analogies.
 */

export interface CodeLeakCheckResult {
  leakDetected: boolean;
  maxSimilarity: number;
  redactedText: string;
  matchedSnippetsCount: number;
}

export interface DifferentialGuardOptions {
  leakThreshold?: number;
  isSocraticEnforced?: boolean;
  starterSources?: string[];
}

export interface RawSnippetGuardResult {
  leakDetected: boolean;
  maxSimilarity: number;
  similarityPercent: number;
  domainBoundMatch: boolean;
}

const MIN_DELTA_TOKENS = 8;
const VERBATIM_ANALOGY_OVERRIDE_THRESHOLD = 0.80;

function toSimilarityPercent(similarity: number): number {
  return Math.round(Math.max(0, Math.min(1, similarity)) * 100);
}

export class TreeEditDistanceGuard {
  /**
   * Tokenizes Java/SQL code into a stream of normalized syntactic tokens:
   * Keywords and testing primitives are kept intact;
   * Custom variable/method identifiers are normalized to '$ID' to detect structural plagiarism;
   * Literals are normalized to '$LIT';
   * Punctuation and operators are preserved.
   */
  public static tokenize(code: string): string[] {
    if (!code) return [];
    return normalizeRawTokens(extractRawTokens(code));
  }

  /**
   * Fast Levenshtein distance on token arrays using two-row memory buffer O(min(N, M)).
   */
  public static tokenLevenshtein(tokensA: string[], tokensB: string[]): number {
    if (tokensA.length === 0) return tokensB.length;
    if (tokensB.length === 0) return tokensA.length;

    let s1 = tokensA;
    let s2 = tokensB;
    if (s1.length > s2.length) {
      s1 = tokensB;
      s2 = tokensA;
    }

    const n = s1.length;
    const m = s2.length;
    let prev = new Int32Array(n + 1);
    let curr = new Int32Array(n + 1);

    for (let i = 0; i <= n; i++) {
      prev[i] = i;
    }

    for (let j = 1; j <= m; j++) {
      curr[0] = j;
      const tok2 = s2[j - 1];
      for (let i = 1; i <= n; i++) {
        const cost = s1[i - 1] === tok2 ? 0 : 1;
        curr[i] = Math.min(
          curr[i - 1] + 1,
          prev[i] + 1,
          prev[i - 1] + cost
        );
      }
      const tmp = prev;
      prev = curr;
      curr = tmp;
    }

    return prev[n];
  }

  private static tokenSimilarity(tokensA: string[], tokensB: string[]): number {
    if (tokensA.length === 0 || tokensB.length === 0) return 0.0;
    const maxLen = Math.max(tokensA.length, tokensB.length);
    const dist = this.tokenLevenshtein(tokensA, tokensB);
    return Math.max(0.0, 1.0 - dist / maxLen);
  }

  /**
   * Calculates structural similarity in range [0.0, 1.0].
   */
  public static calculateSimilarity(codeA: string, codeB: string): number {
    return this.tokenSimilarity(this.tokenize(codeA), this.tokenize(codeB));
  }

  /**
   * Evaluates a raw code snippet against target solutions with optional starter-baseline
   * subtraction, skeleton safety floor, and domain-binding awareness.
   */
  public static guardRawSnippet(
    rawSnippet: string,
    targetSolutionSources: string[],
    options: DifferentialGuardOptions = {}
  ): RawSnippetGuardResult {
    const threshold = options.leakThreshold ?? 0.40;
    const isSocratic = options.isSocraticEnforced ?? true;
    const starterSources = Array.isArray(options.starterSources)
      ? options.starterSources.filter((s) => typeof s === 'string' && s.trim().length > 0)
      : [];

    if (!isSocratic || !rawSnippet?.trim() || !targetSolutionSources?.length) {
      return { leakDetected: false, maxSimilarity: 0, similarityPercent: 0, domainBoundMatch: false };
    }

    const hasStarters = starterSources.length > 0;
    const snDeltaRaw = hasStarters ? subtractStarterBaseline(rawSnippet, starterSources) : extractRawTokens(rawSnippet);
    if (snDeltaRaw.length < MIN_DELTA_TOKENS) {
      return { leakDetected: false, maxSimilarity: 0, similarityPercent: 0, domainBoundMatch: false };
    }

    const snDeltaNorm = normalizeRawTokens(snDeltaRaw);
    let maxSimilarity = 0;
    let anyDomainBound = false;

    for (const target of targetSolutionSources) {
      if (!target || !target.trim()) continue;
      const tgDeltaRaw = hasStarters ? subtractStarterBaseline(target, starterSources) : extractRawTokens(target);
      if (!hasActionableSolutionDelta(snDeltaRaw, tgDeltaRaw)) continue;

      const tgDeltaNorm = normalizeRawTokens(tgDeltaRaw);
      const sim = this.tokenSimilarity(snDeltaNorm, tgDeltaNorm);
      if (sim > maxSimilarity) maxSimilarity = sim;

      const domainBound = isDomainBoundSnippet(rawSnippet, target, starterSources);
      if (domainBound) anyDomainBound = true;

      if (sim >= threshold) {
        if (domainBound) {
          return {
            leakDetected: true,
            maxSimilarity,
            similarityPercent: toSimilarityPercent(maxSimilarity),
            domainBoundMatch: true
          };
        }
        const verbatimSim = this.tokenSimilarity(snDeltaRaw, tgDeltaRaw);
        if (verbatimSim >= VERBATIM_ANALOGY_OVERRIDE_THRESHOLD) {
          const effectiveSim = Math.max(maxSimilarity, verbatimSim);
          return {
            leakDetected: true,
            maxSimilarity: effectiveSim,
            similarityPercent: toSimilarityPercent(effectiveSim),
            domainBoundMatch: false
          };
        }
      }
    }

    return {
      leakDetected: false,
      maxSimilarity,
      similarityPercent: toSimilarityPercent(maxSimilarity),
      domainBoundMatch: anyDomainBound
    };
  }

  /**
   * Inspects text generated by AI. If a code block leaks significant portions of the target
   * canonical test or solution above the threshold, redacts it with pedagogical guidance.
   */
  public static guardResponse(
    aiResponseText: string,
    targetSolutionSources: string[],
    options: DifferentialGuardOptions = {}
  ): CodeLeakCheckResult {
    const isSocratic = options.isSocraticEnforced ?? true;

    if (!isSocratic || !targetSolutionSources || targetSolutionSources.length === 0) {
      return {
        leakDetected: false,
        maxSimilarity: 0,
        redactedText: aiResponseText,
        matchedSnippetsCount: 0
      };
    }

    const codeBlockRegex = /```(java|typescript|javascript|sql)?\s*([\s\S]*?)```/gi;
    let leakDetected = false;
    let maxSimilarity = 0.0;
    let matchedSnippetsCount = 0;

    const redactedText = aiResponseText.replace(codeBlockRegex, (match, lang, codeSnippet) => {
      const lines = codeSnippet.trim().split(/\r?\n/);
      if (lines.length < 3) return match;

      const check = this.guardRawSnippet(codeSnippet, targetSolutionSources, options);
      if (check.maxSimilarity > maxSimilarity) {
        maxSimilarity = check.maxSimilarity;
      }

      if (check.leakDetected) {
        leakDetected = true;
        matchedSnippetsCount++;
        if (String(lang || '').toLowerCase() === 'sql') {
          return (
            `\`\`\`sql\n` +
            `-- 💡 [Socratic Guard]: Готовый SQL-запрос скрыт для самостоятельной проработки.\n` +
            `-- Проверьте гранулярность таблиц, граничные условия дат и обработку NULL.\n` +
            `\`\`\``
          );
        }
        return (
          `\`\`\`java\n` +
          `// 💡 [Socratic Guard]: Прямое решение скрыто для тренировки навыка.\n` +
          `// Сформулируйте тест самостоятельно: какой входной параметр или граничное условие\n` +
          `// заставит тестируемый метод проявить дефект (RIPR: Reachability -> Infection -> Propagation)?\n` +
          `\`\`\``
        );
      }

      return match;
    });

    return {
      leakDetected,
      maxSimilarity,
      redactedText,
      matchedSnippetsCount
    };
  }
}
