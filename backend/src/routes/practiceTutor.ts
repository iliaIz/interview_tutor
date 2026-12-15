import { Router, Request, Response } from 'express';
import { envConfig } from '../config/env';
import { getAuthUserId } from '../middleware/auth';
import { ChallengeGroundTruthService } from '../services/practice/ChallengeGroundTruthService';
import { TreeEditDistanceGuard } from '../services/sandbox/TreeEditDistanceGuard';
import {
  buildPracticeTutorSystemPrompt,
  TESTING_COMPASS_RULES,
  LLD_COMPASS_RULES,
  TRANSACTION_COMPASS_RULES,
  CONCURRENCY_COMPASS_RULES,
  REFACTORING_COMPASS_RULES,
  CompassRule,
  HintTier
} from '../prompts/practiceTutorPrompts';
import { buildPolymorphicTutorSystemPrompt } from '../prompts/tutor/polymorphicPromptBuilder';
import { streamTutorSse } from './practiceTutorStreaming';
import { llmGateway, LlmGatewayUnavailableError } from '../services/LlmGatewayClient';
import { db } from '../services/db';
import {
  resolveTutorRouteContext,
  toPracticeTutorContext,
  ResolvedTutorRouteContext
} from './tutorContextResolver';
import { resolveCompassRule } from './compassRuleResolver';
import { getBugChallengeGroundTruth, verifyBugDiagnosisOutcome } from './bugDiagnosisVerifier';
import { getSqlGroundTruthContext, streamTutorWithWhiteboardTools } from './practiceTutorWhiteboardLoop';

export { resolveTutorRouteContext } from './tutorContextResolver';

const router = Router();

interface PracticeGroundTruthMeta {
  isPassed: boolean;
  isTestingTrack: boolean;
  enableGroundTruthTool: boolean;
  targetSolutions: string[];
  starterSources: string[];
}

function createCloseAbortController(res: Response): AbortController {
  const abortController = new AbortController();
  res.on('close', () => { if (!res.writableEnded) abortController.abort(); });
  return abortController;
}

function resolvePracticeGroundTruthMeta(resolved: ResolvedTutorRouteContext, userId: string): PracticeGroundTruthMeta {
  if (!resolved.isPracticeArena || !resolved.rawEntityId) {
    return { isPassed: false, isTestingTrack: false, enableGroundTruthTool: false, targetSolutions: [], starterSources: [] };
  }
  const probe = ChallengeGroundTruthService.inspect(resolved.rawEntityId, userId, {
    disclosureIntent: 'internal_verification',
    includeMutants: false
  });
  if (probe.available) {
    return {
      isPassed: probe.challengeStatus === 'PASSED',
      isTestingTrack: true,
      enableGroundTruthTool: true,
      targetSolutions: Array.from(new Set(probe.referenceSolutionFiles.map((f) => f.content))),
      starterSources: ChallengeGroundTruthService.getStarterSources(resolved.rawEntityId)
    };
  }
  const isPassed =
    probe.reason === 'NO_REFERENCE_SOLUTION' || probe.reason === 'NOT_TESTING_MUTATION'
      ? ChallengeGroundTruthService.getSubmissionStatus(resolved.rawEntityId, userId) === 'PASSED'
      : false;
  return {
    isPassed,
    isTestingTrack: probe.reason === 'NO_REFERENCE_SOLUTION',
    enableGroundTruthTool: false,
    targetSolutions: probe.reason === 'NOT_TESTING_MUTATION' ? ChallengeGroundTruthService.getTargetSolutions(resolved.rawEntityId) : [],
    starterSources: probe.reason === 'NOT_TESTING_MUTATION' ? ChallengeGroundTruthService.getStarterSources(resolved.rawEntityId) : []
  };
}

// Context pruning (pruneTutorContext) and academyBridgeContext normalization run inside resolveTutorRouteContext
function hydrateAndBuildPrompt(
  resolved: ResolvedTutorRouteContext,
  gtMeta: PracticeGroundTruthMeta,
  opts: { hintTier?: HintTier; activeCompassRuleId?: string; fallbackCategory?: string; extraRule?: CompassRule } = {}
): { systemPrompt: string; targetSolutions: string[]; starterSources: string[]; isSolvedOrPassed: boolean } {
  if (!resolved.isPracticeArena) {
    const incidentId = resolved.context.incidentMeta?.incidentId || resolved.rawEntityId;
    const bugGroundTruth =
      resolved.context.arena === 'incidents' && incidentId
        ? getBugChallengeGroundTruth(incidentId)
        : null;
    let prompt = buildPolymorphicTutorSystemPrompt(
      resolved.context,
      bugGroundTruth
        ? { bugExplanation: bugGroundTruth.bugExplanation, isSolved: bugGroundTruth.isSolved }
        : undefined
    );
    if (resolved.pruned.earlierTurnsSummary) prompt += `\n\n=== РЕЗЮМЕ РАННЕГО ДИАЛОГА (СЖАТЫЙ КОНТЕКСТ) ===\n${resolved.pruned.earlierTurnsSummary}`;
    if (resolved.pruned.academyDirectives) prompt += `\n\n${resolved.pruned.academyDirectives}`;
    if (opts.hintTier !== undefined) prompt += `\n\nРЕЖИМ ПОДСКАЗКИ: УРОВЕНЬ ${opts.hintTier}. Дай сфокусированную Socratic-подсказку без раскрытия готового решения.`;
    if (opts.extraRule) prompt += `\n\nАКТИВНОЕ ПРАВИЛО КОМПАСА: "${opts.extraRule.name}" — ${opts.extraRule.shortFormula}`;
    const sqlGt =
      resolved.context.arena === 'sql_arena' && resolved.rawEntityId
        ? getSqlGroundTruthContext(resolved.rawEntityId)
        : { targetSolutions: [], starterSources: [] };
    const targetSolutions =
      bugGroundTruth && !bugGroundTruth.isSolved && bugGroundTruth.fixedCode
        ? [bugGroundTruth.fixedCode]
        : sqlGt.targetSolutions;
    const starterSources =
      bugGroundTruth && !bugGroundTruth.isSolved && bugGroundTruth.codeSnippet
        ? [bugGroundTruth.codeSnippet]
        : sqlGt.starterSources;
    return { systemPrompt: prompt, targetSolutions, starterSources, isSolvedOrPassed: Boolean(bugGroundTruth?.isSolved) };
  }

  let resolvedInstructions = resolved.context.instructions || '';
  let resolvedTitle = resolved.context.entityTitle;
  let resolvedCategory = resolved.context.domain;

  if (resolved.rawEntityId && (!resolvedInstructions || resolvedInstructions.trim().length < 20)) {
    try {
      const row = db
        .prepare('SELECT title, category, short_description, instructions_markdown FROM coding_challenges WHERE id = ? OR slug = ? LIMIT 1')
        .get(resolved.rawEntityId, resolved.rawEntityId) as any;
      if (row) {
        resolvedInstructions = row.instructions_markdown || row.short_description || '';
        if (!resolvedTitle || resolvedTitle === resolved.rawEntityId) resolvedTitle = row.title;
        if (!resolvedCategory || resolvedCategory === 'Testing & Mutation Katas') resolvedCategory = row.category;
      }
    } catch (dbErr) {
      console.warn('[practiceTutor] Failed to hydrate kata instructions from SQLite:', dbErr);
    }
  }

  if (opts.fallbackCategory && (!resolvedCategory || resolvedCategory === 'Testing & Mutation Katas')) {
    resolvedCategory = opts.fallbackCategory;
  }

  const practiceContext = toPracticeTutorContext(resolved, {
    kataTitle: resolvedTitle,
    kataCategory: resolvedCategory,
    kataInstructions: resolvedInstructions,
    hintTier: opts.hintTier,
    activeCompassRuleId: opts.activeCompassRuleId,
    isTestingTrack: gtMeta.isTestingTrack,
    challengeTrack: gtMeta.isTestingTrack ? 'testing_mutation' : resolved.challengeTrack
  });

  return {
    systemPrompt: buildPracticeTutorSystemPrompt(practiceContext),
    targetSolutions: gtMeta.targetSolutions,
    starterSources: gtMeta.starterSources,
    isSolvedOrPassed: gtMeta.isPassed
  };
}

function handleTutorRouteError(err: any, res: Response, routeLabel: string, fallbackMessage: string): void {
  if (err?.name === 'AbortError') return;
  console.error(`Error in /api/practice-tutor/${routeLabel}:`, err);
  if (res.headersSent) {
    res.write(`data: ${JSON.stringify({ error: err instanceof LlmGatewayUnavailableError ? err.userMessage : (err?.message || 'Stream error') })}\n\n`);
    res.end();
    return;
  }
  if (err instanceof LlmGatewayUnavailableError || err?.name === 'LlmGatewayUnavailableError') {
    const status = err.reason === 'rate_limit_exceeded' ? 429 : 503;
    res.status(status).json({
      error: err.userMessage,
      isGatewayUnavailable: true,
      reason: err.reason,
      retryAfterSeconds: err.retryAfterSeconds
    });
    return;
  }
  res.status(500).json({ error: err?.message || fallbackMessage });
}

// GET /api/practice-tutor/*compass-rules
router.get('/compass-rules', (_req: Request, res: Response) => res.json({ rules: Object.values(TESTING_COMPASS_RULES) }));
router.get('/lld-compass-rules', (_req: Request, res: Response) => res.json({ rules: Object.values(LLD_COMPASS_RULES) }));
router.get('/transaction-compass-rules', (_req: Request, res: Response) => res.json({ rules: Object.values(TRANSACTION_COMPASS_RULES) }));
router.get('/concurrency-compass-rules', (_req: Request, res: Response) => res.json({ rules: Object.values(CONCURRENCY_COMPASS_RULES) }));
router.get('/refactoring-compass-rules', (_req: Request, res: Response) => res.json({ rules: Object.values(REFACTORING_COMPASS_RULES) }));

// POST /api/practice-tutor/chat
router.post('/chat', async (req: Request, res: Response): Promise<void> => {
  const abortController = createCloseAbortController(res);

  try {
    const userId = getAuthUserId(req);
    const resolved = resolveTutorRouteContext(req.body);
    const gtMeta = resolvePracticeGroundTruthMeta(resolved, userId);
    const { systemPrompt, targetSolutions, starterSources, isSolvedOrPassed } = hydrateAndBuildPrompt(resolved, gtMeta);
    const { persona, assistanceLevel } = resolved.context;
    const isSocraticTone = gtMeta.isPassed
      ? false
      : gtMeta.isTestingTrack || persona === 'senior_socratic' || persona === 'faang_interviewer' || assistanceLevel >= 3;
    const enforceAntiSpoiler = !isSolvedOrPassed;

    const chatMessages = [
      { role: 'system' as const, content: systemPrompt },
      ...resolved.pruned.prunedMessages.map((m) => ({ role: m.role, content: m.content }))
    ];
    const execOpts = {
      messages: chatMessages,
      model: envConfig.models.text,
      temperature: isSocraticTone ? 0.2 : 0.4,
      maxTokens: 1500,
      presetKey: 'deepIncidentSynthesis' as const,
      abortSignal: abortController.signal
    };

    if (!resolved.stream) {
      const rawText = await llmGateway.completeText(execOpts);
      const guardResult = TreeEditDistanceGuard.guardResponse(rawText, targetSolutions, {
        leakThreshold: 0.40,
        isSocraticEnforced: enforceAntiSpoiler,
        starterSources
      });
      res.json({
        content: guardResult.redactedText,
        leakDetected: guardResult.leakDetected,
        similarity: guardResult.maxSimilarity
      });
      return;
    }

    const enableWhiteboardTool =
      resolved.arena === 'sql_arena' ||
      resolved.arena === 'practice' ||
      resolved.arena === 'incidents' ||
      resolved.arena === 'system_design';
    const turnState = { allowFullDisclosure: isSolvedOrPassed };
    await streamTutorSse(
      streamTutorWithWhiteboardTools(execOpts, {
        targetSolutions,
        starterSources,
        isSocratic: enforceAntiSpoiler,
        enableWhiteboardTool,
        enableGroundTruthTool: gtMeta.enableGroundTruthTool,
        arena: resolved.arena,
        challengeId: resolved.rawEntityId || undefined,
        userId,
        isTestingTrack: gtMeta.isTestingTrack,
        turnState
      }),
      res,
      {
        targetSolutions,
        isSocratic: enforceAntiSpoiler,
        shouldBypassAntiSpoiler: () => turnState.allowFullDisclosure
      }
    );
  } catch (err: any) {
    handleTutorRouteError(err, res, 'chat', 'Internal tutor error');
  }
});

// POST /api/practice-tutor/hint (Progressive Hint Ladder Tiers 0..4)
router.post('/hint', async (req: Request, res: Response): Promise<void> => {
  const abortController = createCloseAbortController(res);

  try {
    const userId = getAuthUserId(req);
    const resolved = resolveTutorRouteContext(req.body);
    const hintTier = Number(req.body?.hintTier ?? resolved.context.hintTier ?? 1);
    const gtMeta = resolvePracticeGroundTruthMeta(resolved, userId);
    const { systemPrompt, targetSolutions, starterSources } = hydrateAndBuildPrompt(resolved, gtMeta, { hintTier: hintTier as HintTier });
    const userPrompt = `Мне нужна подсказка уровня ${hintTier} по модели RIPR для решения этой задачи. Пожалуйста, дай четкий педагогический совет без списывания.`;

    const rawText = await llmGateway.completeText({
      systemPrompt,
      userPrompt,
      model: envConfig.models.text,
      temperature: 0.2,
      maxTokens: 800,
      presetKey: 'deepIncidentSynthesis',
      abortSignal: abortController.signal
    });

    const guardResult = TreeEditDistanceGuard.guardResponse(rawText, targetSolutions, {
      leakThreshold: 0.40,
      isSocraticEnforced: !gtMeta.isPassed,
      starterSources
    });

    res.json({
      hintTier,
      content: guardResult.redactedText,
      leakDetected: guardResult.leakDetected
    });
  } catch (err: any) {
    handleTutorRouteError(err, res, 'hint', 'Failed to generate hint');
  }
});

// POST /api/practice-tutor/rule-grounding (All 5 Domain Compasses)
router.post('/rule-grounding', async (req: Request, res: Response): Promise<void> => {
  const abortController = createCloseAbortController(res);

  try {
    const userId = getAuthUserId(req);
    const resolved = resolveTutorRouteContext(req.body);
    const ruleId = String(req.body?.ruleId || resolved.context.activeCompassRuleId || '');
    const matched = resolveCompassRule(ruleId);
    if (!matched) {
      res.status(400).json({ error: `Unknown ruleId: ${ruleId}` });
      return;
    }

    const gtMeta = resolvePracticeGroundTruthMeta(resolved, userId);
    const { systemPrompt, targetSolutions, starterSources } = hydrateAndBuildPrompt(resolved, gtMeta, {
      activeCompassRuleId: matched.resolvedRuleId,
      fallbackCategory: matched.defaultCategory,
      extraRule: matched.rule
    });
    const userPrompt = `Проверь мой код на соответствие правилу Компаса "${matched.rule.name}". Укажи, где в моем коде есть расхождения с этим правилом и как их устранить.`;

    const rawText = await llmGateway.completeText({
      systemPrompt,
      userPrompt,
      model: envConfig.models.text,
      temperature: 0.2,
      maxTokens: 1000,
      presetKey: 'deepIncidentSynthesis',
      abortSignal: abortController.signal
    });

    const guardResult = TreeEditDistanceGuard.guardResponse(rawText, targetSolutions, {
      leakThreshold: 0.40,
      isSocraticEnforced: !gtMeta.isPassed,
      starterSources
    });

    res.json({
      ruleId,
      ruleName: matched.rule.name,
      content: guardResult.redactedText,
      leakDetected: guardResult.leakDetected
    });
  } catch (err: any) {
    handleTutorRouteError(err, res, 'rule-grounding', 'Failed to ground rule');
  }
});

// POST /api/practice-tutor/verify-diagnosis (Bug Hunt Root-Cause Check & FSRS Sync)
router.post('/verify-diagnosis', async (req: Request, res: Response): Promise<void> => {
  const abortController = createCloseAbortController(res);

  try {
    const diagnosis = String(req.body?.diagnosis || '').trim();
    if (!diagnosis) {
      res.status(400).json({ error: 'diagnosis must be a non-empty string' });
      return;
    }

    const rawCtx = req.body?.context && typeof req.body.context === 'object' ? req.body.context : req.body;
    const resolved = resolveTutorRouteContext(rawCtx);
    const bugId = String(req.body?.bugId || resolved.context.incidentMeta?.incidentId || resolved.rawEntityId || '');
    const userId = String((req as any).user?.id || req.headers['x-user-id'] || req.body?.userId || 'anonymous');

    const outcome = await verifyBugDiagnosisOutcome({
      bugId,
      diagnosis,
      context: resolved.context,
      userId,
      abortSignal: abortController.signal
    });

    if (outcome.notFound) {
      res.status(404).json({ error: `Bug challenge not found: ${bugId || 'unknown'}` });
      return;
    }

    res.json(outcome.result);
  } catch (err: any) {
    handleTutorRouteError(err, res, 'verify-diagnosis', 'Failed to verify bug diagnosis');
  }
});

export default router;
