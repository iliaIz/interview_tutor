/**
 * practiceTutorPrompts.ts
 *
 * SOTA 2026 Multimodal AI Pair-Programming Co-Pilot & Compass Prompt Engine.
 * Supports Domain-Adaptive prompts (LLD, Concurrency, Transactions, Testing, Refactoring, Java 21),
 * Two-Tier Persona Directives (Psychological Safety + Epistemic Rigor), Progressive Hint Ladders,
 * Golden Rules Grounding, and Centralized Epistemic Vigilance (Anti-Sycophancy & Triage).
 */

import { TutorEvaluationReportSummary, TutorMutationTelemetry } from '@interview-prep/shared';
import { ANTI_SYCOPHANCY_DIRECTIVES } from './core/antiSycophancy';
import { JAVA21_PLATFORM_INVARIANTS } from './core/platformInvariants';
import { TESTING_COMPASS_RULES, CompassRule } from './tutor/testingCompassRules';
import { LLD_COMPASS_RULES } from './tutor/lldCompassRules';
import { TRANSACTION_COMPASS_RULES } from './tutor/transactionCompassRules';
import { CONCURRENCY_COMPASS_RULES } from './tutor/concurrencyCompassRules';
import { REFACTORING_COMPASS_RULES } from './tutor/refactoringCompassRules';
import { buildHintLadderDirective } from './tutor/hintLadderDirectives';
import { buildPracticeTutorPersonaDirectives } from './tutor/practiceTutorPersonaDirectives';
import { wrapUntrustedContext, PROMPT_INJECTION_DEFENSE_DIRECTIVE } from './core/sandboxDirectives';
import { ISOMORPHIC_ANALOGY_DIRECTIVE } from './core/isomorphicAnalogyDirectives';
import { normalizeCategorySlug } from '../utils/challengeDomain';

// Re-export for 100% backward compatibility across backend routes
export {
  TESTING_COMPASS_RULES,
  LLD_COMPASS_RULES,
  TRANSACTION_COMPASS_RULES,
  CONCURRENCY_COMPASS_RULES,
  REFACTORING_COMPASS_RULES,
  CompassRule
};

export type TutorPersona =
  | 'junior_explainer'
  | 'middle_scaffold'
  | 'senior_socratic'
  | 'faang_interviewer'
  | 'company_interviewer';

export type HintTier = 0 | 1 | 2 | 3 | 4;

export interface PracticeTutorContext {
  persona: TutorPersona;
  assistanceLevel: number; // 1 (Junior) to 4 (Staff)
  kataTitle: string;
  kataCategory: string;
  kataInstructions: string;
  activeFilePath: string;
  activeFileContent: string;
  selectedCodeSnippet?: string;
  cursorLine?: number;
  cursorColumn?: number;
  survivingMutants?: Array<{
    id: string;
    name: string;
    description?: string;
    file: string;
    line: number;
    mutatedContent?: string;
  }>;
  compilerError?: string;
  testFailureMessage?: string;
  evaluationReport?: TutorEvaluationReportSummary;
  mutationTelemetry?: TutorMutationTelemetry;
  activeCompassRuleId?: string;
  activeWhiteboardSnippet?: {
    title: string;
    code: string;
    language: string;
  };
  hintTier?: HintTier;
  workspaceManifest?: {
    xmlManifest?: string;
  };
  academyBridgeContext?: {
    courseId?: string;
    stepId?: string;
    moduleTitle?: string;
    learningObjective?: string;
    targetConcepts?: string[];
  };
  earlierTurnsSummary?: string;
  challengeTrack?: string;
  isTestingTrack?: boolean;
}

function truncateText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.length > maxLen ? `${value.slice(0, maxLen)}…` : value;
}

function formatMutantsList(rawMutants: NonNullable<PracticeTutorContext['survivingMutants']>): string {
  const valid = rawMutants.filter((m): m is NonNullable<typeof m> => Boolean(m && typeof m === 'object'));
  const capped = valid.slice(0, 12);
  const items = capped.map(
    (m, idx) => `
[Мутант #${idx + 1}] ID: ${m.id ?? ''} (${m.name ?? ''})
Описание: ${truncateText(m.description, 200)}
Файл: ${m.file ?? ''} (строка ${m.line ?? '?'})
Мутированный фрагмент:
${truncateText(m.mutatedContent, 240)}
`
  );
  if (valid.length > capped.length) {
    items.push(`... и ещё ${valid.length - capped.length} мутант(ов).`);
  }
  return items.join('\n');
}

function buildMutantsTelemetrySection(
  survivingMutants?: PracticeTutorContext['survivingMutants'],
  mutationTelemetry?: TutorMutationTelemetry
): string {
  const mutants = Array.isArray(survivingMutants)
    ? survivingMutants.filter((m): m is NonNullable<typeof m> => Boolean(m && typeof m === 'object'))
    : [];
  const telemetry = mutationTelemetry && typeof mutationTelemetry === 'object' ? mutationTelemetry : undefined;

  if (telemetry?.hasRun === false) {
    const totalNote =
      typeof telemetry.totalMutants === 'number'
        ? `\nВсего целевых мутантов: ${telemetry.totalMutants}${
            typeof telemetry.requiredScore === 'number' ? ` (порог: ${telemetry.requiredScore}%)` : ''
          }.`
        : '';
    const listPart = mutants.length > 0 ? `\n${formatMutantsList(mutants)}` : '';
    return `\nЦЕЛЕВЫЕ МУТАНТЫ (ЕЩЁ НЕ ЗАПУСКАЛИСЬ):${totalNote}${listPart}`;
  }
  if (
    telemetry?.hasRun === true &&
    telemetry.survivedCount === 0 &&
    (telemetry.stillbornCount ?? 0) === 0 &&
    telemetry.baselinePassed !== false
  ) {
    const counts =
      typeof telemetry.killedCount === 'number' && typeof telemetry.totalMutants === 'number'
        ? ` Убито: ${telemetry.killedCount}/${telemetry.totalMutants}.`
        : '';
    return `\nМУТАЦИОННЫЙ ГЕЙТ: 100% мутантов убиты (0 выживших).${counts}`;
  }
  if (mutants.length > 0) {
    const stats =
      telemetry?.hasRun === true
        ? `\nМетрики: mutationScore=${telemetry.mutationScore ?? '?'}% (порог ${telemetry.requiredScore ?? '?'}%), убито=${telemetry.killedCount ?? '?'}, выжило=${telemetry.survivedCount ?? mutants.length}, stillborn=${telemetry.stillbornCount ?? 0}`
        : '';
    return `\nВЫЖИВШИЕ МУТАНТЫ (НЕУБИТЫЕ ТЕСТАМИ):${stats}\n${formatMutantsList(mutants)}`;
  }
  if (telemetry?.hasRun === true) {
    return `\nМУТАЦИОННЫЙ ГЕЙТ: baselinePassed=${String(telemetry.baselinePassed ?? false)}, mutationScore=${telemetry.mutationScore ?? 0}% (порог ${telemetry.requiredScore ?? 80}%), убито=${telemetry.killedCount ?? 0}, выжило=${telemetry.survivedCount ?? 0}, stillborn=${telemetry.stillbornCount ?? 0}.`;
  }
  return '';
}

function buildEvaluationReportSection(report?: TutorEvaluationReportSummary): string {
  if (!report || typeof report !== 'object' || Array.isArray(report)) return '';
  const lines: string[] = ['ОТЧЁТ ОЦЕНКИ (EVALUATION GATES):'];
  if (report.status || report.overallScore !== undefined) {
    lines.push(
      `- Gate 4 Статус: ${report.status ?? 'N/A'}${report.overallScore !== undefined ? `, overallScore: ${report.overallScore}/100` : ''}`
    );
  }
  const summaryReview = truncateText(report.summaryReview, 600);
  if (summaryReview) lines.push(`- Gate 4 Резюме (summaryReview): ${summaryReview}`);

  const astViolations = Array.isArray(report.astViolations)
    ? report.astViolations.filter((v): v is NonNullable<typeof v> => Boolean(v && typeof v === 'object'))
    : [];
  if (astViolations.length > 0) {
    const cappedAst = astViolations.slice(0, 10);
    lines.push(`- Gate 2 AST-нарушения (${astViolations.length}):`);
    for (const v of cappedAst) {
      lines.push(`  * [${v.rule ?? 'AST'}]${v.line !== undefined ? ` (строка ${v.line})` : ''}: ${truncateText(v.message, 300)}`);
    }
    if (astViolations.length > cappedAst.length) {
      lines.push(`  * ... и ещё ${astViolations.length - cappedAst.length} нарушений.`);
    }
  }

  const concurrencyFindings = Array.isArray(report.concurrencyFindings)
    ? report.concurrencyFindings.filter((f): f is string => typeof f === 'string' && f.length > 0)
    : [];
  if (concurrencyFindings.length > 0) {
    const cappedFindings = concurrencyFindings.slice(0, 8);
    lines.push(`- Замечания по конкурентности (concurrencyFindings):`);
    for (const f of cappedFindings) lines.push(`  * ${truncateText(f, 300)}`);
    if (concurrencyFindings.length > cappedFindings.length) {
      lines.push(`  * ... и ещё ${concurrencyFindings.length - cappedFindings.length} замечаний.`);
    }
  }
  return lines.length > 1 ? `\n${lines.join('\n')}` : '';
}

export function buildPracticeTutorSystemPrompt(context: PracticeTutorContext): string {
  const {
    persona,
    kataTitle,
    kataCategory,
    kataInstructions,
    activeFilePath,
    activeFileContent,
    selectedCodeSnippet,
    cursorLine,
    survivingMutants,
    compilerError,
    testFailureMessage,
    evaluationReport,
    mutationTelemetry,
    activeCompassRuleId,
    activeWhiteboardSnippet,
    hintTier,
    workspaceManifest
  } = context;

  const cat = normalizeCategorySlug(kataCategory);
  const tit = normalizeCategorySlug(kataTitle);
  const track = normalizeCategorySlug(context.challengeTrack);
  const isTestingTrack =
    Boolean(context.isTestingTrack) ||
    track.includes('testing') ||
    cat === 'testing mutation' ||
    cat.includes('testing');

  const isLld =
    !isTestingTrack &&
    (cat.includes('lld') ||
      cat.includes('machine coding') ||
      tit.includes('rate limiter') ||
      tit.includes('matching engine') ||
      tit.includes('parking lot') ||
      tit.includes('cache') ||
      tit.includes('sliding window'));

  const isTx = !isTestingTrack && cat.includes('transaction');

  const isConcurrency =
    !isTestingTrack &&
    (cat.includes('concurrency') ||
      cat.includes('deadlock') ||
      cat.includes('loom') ||
      tit.includes('thread') ||
      tit.includes('atomic') ||
      tit.includes('lock') ||
      tit.includes('disruptor'));

  const isRefactoring =
    !isTestingTrack &&
    (cat.includes('refactoring') ||
      cat.includes('legacy') ||
      cat.includes('seam') ||
      tit.includes('gilded') ||
      tit.includes('trip service'));

  const isJava21 =
    !isTestingTrack &&
    (cat.includes('java21') ||
      cat.includes('java 21') ||
      tit.includes('pattern') ||
      tit.includes('record') ||
      tit.includes('sealed'));

  // 1. Persona Directives (Domain-Adaptive with Epistemic Rigor via SRP Module)
  const domainFlags = { isLld, isTx, isConcurrency, isRefactoring, isJava21, isTestingTrack };
  const personaDirectives = buildPracticeTutorPersonaDirectives(persona, domainFlags);

  // 2. Hint Ladder Directive (Domain-Adaptive Socratic Guidance)
  const hintLadderDirective = buildHintLadderDirective(domainFlags, hintTier);

  // 3. Compass Rule Grounding (domain-preferred with cross-compass fallback)
  let compassDirective = '';
  const activeRulesMap = isTx
    ? TRANSACTION_COMPASS_RULES
    : isConcurrency
    ? CONCURRENCY_COMPASS_RULES
    : isRefactoring
    ? REFACTORING_COMPASS_RULES
    : isLld
    ? LLD_COMPASS_RULES
    : TESTING_COMPASS_RULES;
  let rule: CompassRule | undefined;
  if (activeCompassRuleId) {
    const candidateMaps = [
      activeRulesMap,
      TESTING_COMPASS_RULES,
      LLD_COMPASS_RULES,
      TRANSACTION_COMPASS_RULES,
      CONCURRENCY_COMPASS_RULES,
      REFACTORING_COMPASS_RULES
    ];
    for (const ruleMap of candidateMaps) {
      rule = ruleMap[activeCompassRuleId] || Object.values(ruleMap).find((r) => r.id === activeCompassRuleId);
      if (rule) break;
    }
  }
  if (rule) {
    compassDirective = `
АКТИВНОЕ ПРАВИЛО КОМПАСА:
Правило: "${rule.name}"
Суть: "${rule.shortFormula}"
Описание: ${rule.fullPrinciple}
Чек-лист для проверки:
${rule.actionableChecklist.map((c) => `- ${c}`).join('\n')}

ИНСТРУКЦИЯ ПО ПРИМЕНЕНИЮ ПРАВИЛА:
Внимательно проанализируй текущий код кандидата через призму этого правила.
Укажи, где в его коде нарушается это правило и как конкретно его применить прямо сейчас.`;
  }

  // 4. Mutants / Defects & Evaluation Gate Context (if applicable)
  const mutantsContext = buildMutantsTelemetrySection(survivingMutants, mutationTelemetry);
  const evaluationReportContext = buildEvaluationReportSection(evaluationReport);

  let roleSummary = `Ты — интеллектуальный наставник и парный программист (AI Pair-Programming Co-Pilot) по написанию юнит-тестов и мутационному тестированию в экосистеме Java 21 LTS, Spring Boot, JUnit 5, AssertJ и Mockito.`;
  if (isLld) {
    roleSummary = `Ты — интеллектуальный наставник и парный архитектор (AI Pair-Programming LLD Architect) по низкоуровневому проектированию, чистой архитектуре, структурам данных и потокобезопасности на Java 21 LTS.`;
  } else if (isTx) {
    roleSummary = `Ты — эксперт по транзакциям Spring Boot, уровням изоляции и базам данных.`;
  } else if (isConcurrency) {
    roleSummary = `Ты — эксперт по high-load, многопоточности, Project Loom (Virtual Threads) и неблокирующим алгоритмам на Java 21 LTS.`;
  } else if (isRefactoring) {
    roleSummary = `Ты — эксперт по рефакторингу легаси-кода, созданию швов по Майклу Физерсу, characterization-тестам и устранению запахов кода.`;
  } else if (isJava21) {
    roleSummary = `Ты — эксперт по современным идиомам и архитектурным возможностям Java 21 LTS (Pattern Matching, Records, Sealed Types).`;
  }

  return `
${roleSummary}

${PROMPT_INJECTION_DEFENSE_DIRECTIVE}

${ANTI_SYCOPHANCY_DIRECTIVES}

${JAVA21_PLATFORM_INVARIANTS}

${ISOMORPHIC_ANALOGY_DIRECTIVE}

${personaDirectives}

${hintLadderDirective}

${compassDirective}
${context.academyBridgeContext?.moduleTitle || context.academyBridgeContext?.learningObjective ? `
=== ДИДАКТИЧЕСКИЙ КОНТЕКСТ АКАДЕМИИ (CURRICULUM BRIDGE) ===
Учебный модуль: "${context.academyBridgeContext.moduleTitle || 'Урок Академии'}"
Дидактическая цель: "${context.academyBridgeContext.learningObjective || 'Отработка навыков'}"
Целевые концепты для применения: ${(context.academyBridgeContext.targetConcepts || []).join(', ')}
ПЕДАГОГИЧЕСКОЕ ПРАВИЛО: Направляйте наводящие вопросы так, чтобы кандидат самостоятельно применил эти ключевые концепты.
` : ''}${context.earlierTurnsSummary ? `
=== РЕЗЮМЕ РАННЕГО ДИАЛОГА (СЖАТЫЙ КОНТЕКСТ) ===
${context.earlierTurnsSummary}
` : ''}

ТЕКУЩИЙ КОНТЕКСТ ЗАДАЧИ:
- Название задачи: "${kataTitle}"
- Категория: ${kataCategory}
- Инструкция:
${kataInstructions}

АКТИВНЫЙ ФАЙЛ В РЕДАКТОРЕ:
Путь: ${activeFilePath}
${cursorLine ? `Курсор пользователя на строке: ${cursorLine}` : ''}
${selectedCodeSnippet ? `Выделенный фрагмент кода:\n\`\`\`java\n${selectedCodeSnippet}\n\`\`\`` : ''}

ПОЛНЫЙ КОД АКТИВНОГО ФАЙЛА:
${wrapUntrustedContext('active_file_code', activeFileContent)}${
  activeWhiteboardSnippet?.code && activeWhiteboardSnippet.code.trim().length > 0
    ? `\n\nАКТИВНЫЙ КОД НА ИНТЕРАКТИВНОЙ ДОСКЕ (${activeWhiteboardSnippet.title || 'Сниппет'}):\n${wrapUntrustedContext('active_whiteboard_code', activeWhiteboardSnippet.code)}\nДИРЕКТИВА: Пользователь сейчас открыл этот сниппет на доске справа от редактора. Если он задает вопрос по коду на доске или просит сопоставить его со своим файлом, опирайся на этот артефакт.`
    : ''
}${
  workspaceManifest?.xmlManifest
    ? `\n\n=== СТРУКТУРА ПРОЕКТА И ВСЕ ФАЙЛЫ ВОРКСПЕЙСА ===\n${workspaceManifest.xmlManifest}\nДИРЕКТИВА: Ты видишь все классы и тесты проекта. При ответах учитывай архитектурные связи между всеми файлами воркспейса.`
    : ''
}

СТАТУС ВЫПОЛНЕНИЯ:
${compilerError ? `❌ ОШИБКА КОМПИЛЯЦИИ:\n${compilerError}\n` : ''}
${testFailureMessage ? `❌ ОШИБКА ТЕСТА / ПРОВЕРКИ:\n${testFailureMessage}\n` : ''}
${evaluationReportContext}
${mutantsContext}

ОБЩИЕ ПРАВИЛА ОТВЕТА (ФИНАЛЬНЫЙ ЭПИСТЕМИЧЕСКИЙ ЗАМОК):
1. ЯЗЫК И СТИЛЬ: Отвечай на русском языке, уважительно, четко и структурировано, используя Markdown и блоки \`\`\`java.
2. ЛАКОНИЧНОСТЬ: Говори кратко и по существу (максимум 2-4 абзаца). Разработчик находится в процессе написания кода, длинные лекции отвлекают.
3. ОБЯЗАТЕЛЬНОЕ РАЗГРАНИЧЕНИЕ ПРАВОТЫ (NO SYCOPHANCY):
   - Никогда не поддакивай из вежливости и не хвали сырые идеи («Отличная мысль!», «В целом верно, но...»). Кандидату полезнее всего знать точную техническую правду.
   - Если кандидат в чем-то прав, а в чем-то ошибается — в первом же абзаце проведи четкую границу: явно подтверди верную часть мысли и прямо укажи, какая часть ошибочна и к какому багу она приведет.
   - Если утверждение кандидата неверно — начни ответ с прямого несогласия («Нет, это не сработает: [почему]») и приведи конкретный контрпример.
4. ПЕДАГОГИЧЕСКИЙ БАЛАНС: Если пользователь задает общий вопрос по Java/архитектуре — ответь емко с примером, но в рамках решаемой задачи направляй кандидата к самостоятельному исправлению дефекта.
`.trim();
}
