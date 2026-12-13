import { loadSqlChallenges } from './sqlChallenges';
import { llmGateway, LlmExecutionOptions } from '../services/LlmGatewayClient';
import { LlmStreamToolCall } from '../services/llmStreamToolEvents';
import {
  ChallengeGroundTruthService,
  GroundTruthDisclosureIntent
} from '../services/practice/ChallengeGroundTruthService';
import { TreeEditDistanceGuard } from '../services/sandbox/TreeEditDistanceGuard';

/**
 * practiceTutorWhiteboardLoop.ts
 * Text-mode SSE `update_whiteboard` tool loop + SQL ground-truth loader (Spec 63 T3).
 * Ensures Socratic text chat and Live voice share identical Whiteboard artifact capabilities.
 */

export interface WhiteboardPayload {
  action: 'write' | 'patch' | 'highlight' | 'clear';
  title?: string;
  language?: string;
  code?: string;
  explanation?: string;
  highlightLines?: number[];
  updatedAt?: number;
}

export type TutorStreamEvent =
  | { type: 'delta'; delta: string }
  | { type: 'whiteboard'; payload: WhiteboardPayload };

export const TEXT_WHITEBOARD_OPENAI_TOOL = {
  type: 'function',
  function: {
    name: 'update_whiteboard',
    description:
      'Отобразить, обновить, подсветить или стереть код, SQL-фрагмент или Mermaid-схему на интерактивной Доске ИИ справа от редактора кандидата.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['write', 'patch', 'highlight', 'clear'],
          description: 'write: показать новый фрагмент/схему; patch: показать diff; highlight: акцентировать строки; clear: очистить'
        },
        title: { type: 'string', description: 'Короткий заголовок артефакта на доске' },
        language: { type: 'string', description: 'Язык: sql, mermaid, java, json' },
        code: { type: 'string', description: 'Код, шаблон CTE или Mermaid-диаграмма (без полного готового решения задачи)' },
        highlightLines: { type: 'array', items: { type: 'integer' } },
        explanation: { type: 'string', description: 'Короткое пояснение того, что изображено на доске' }
      },
      required: ['action']
    }
  }
};

export const TEXT_GROUND_TRUTH_OPENAI_TOOL = {
  type: 'function',
  function: {
    name: 'inspect_challenge_ground_truth',
    description:
      'Получить эталонное решение (referenceSolutionFiles), список мутантов и политику раскрытия (disclosurePolicy) для текущей каты testing_mutation на сервере. Вызывай с internal_verification для тихой проверки контрактов/стабов или с user_explicitly_requested_solution / post_solve_review при явном запросе ответа либо статусе PASSED.',
    parameters: {
      type: 'object',
      properties: {
        disclosureIntent: {
          type: 'string',
          enum: [
            'internal_verification',
            'hint_pattern',
            'user_explicitly_requested_solution',
            'post_solve_review'
          ],
          description: 'Цель обращения к эталону'
        },
        includeMutants: {
          type: 'boolean',
          description: 'Включить ли список мутантов каты (по умолчанию true)'
        }
      },
      required: ['disclosureIntent']
    }
  }
};

export interface WhiteboardLoopOptions {
  targetSolutions: string[];
  isSocratic: boolean;
  enableWhiteboardTool: boolean;
  enableGroundTruthTool?: boolean;
  arena?: string;
  challengeId?: string;
  userId?: string;
  isTestingTrack?: boolean;
  turnState?: { allowFullDisclosure: boolean };
}

const MAX_TOOL_HOPS = 2;
const VALID_DISCLOSURE_INTENTS = new Set<GroundTruthDisclosureIntent>([
  'internal_verification',
  'hint_pattern',
  'user_explicitly_requested_solution',
  'post_solve_review'
]);

function executeGroundTruthToolCall(
  rawArgsJson: string,
  challengeId: string,
  userId: string,
  turnState: { allowFullDisclosure: boolean }
): string {
  let args: any = {};
  try {
    args = JSON.parse(rawArgsJson || '{}');
  } catch {
    return JSON.stringify({ available: false, reason: 'INVALID_ARGUMENTS' });
  }
  const intent: GroundTruthDisclosureIntent = VALID_DISCLOSURE_INTENTS.has(args?.disclosureIntent)
    ? args.disclosureIntent
    : 'internal_verification';
  const includeMutants = args?.includeMutants === false ? false : true;
  const result = ChallengeGroundTruthService.inspect(challengeId, userId, {
    disclosureIntent: intent,
    includeMutants
  });
  if (result.available && result.disclosurePolicy === 'ALLOW_FULL_DISCLOSURE') {
    turnState.allowFullDisclosure = true;
  }
  return JSON.stringify(result);
}

export function getSqlGroundTruthSolutions(entityId: string): string[] {
  if (!entityId) return [];
  try {
    const all = loadSqlChallenges();
    const match = all.find((c) => c.id === entityId || c.slug === entityId);
    return match?.expectedQuery ? [match.expectedQuery] : [];
  } catch {
    return [];
  }
}

export function sanitizeWhiteboardToolCall(
  rawArgsJson: string,
  targetSolutions: string[],
  isSocratic: boolean,
  arena?: string
): WhiteboardPayload | null {
  let args: any;
  try {
    args = JSON.parse(rawArgsJson || '{}');
  } catch {
    return null;
  }
  const action = args.action === 'patch' || args.action === 'highlight' || args.action === 'clear' ? args.action : 'write';
  const language = typeof args.language === 'string' && args.language.trim() ? args.language.trim() : arena === 'sql_arena' ? 'sql' : 'java';
  const title = typeof args.title === 'string' && args.title.trim() ? args.title.trim() : action === 'clear' ? 'Доска очищена' : 'Разбор на Доске ИИ';
  const highlightLines = Array.isArray(args.highlightLines) ? args.highlightLines.filter((n: any) => Number.isFinite(Number(n))).map(Number) : [];
  let code = typeof args.code === 'string' ? args.code : '';
  let explanation = typeof args.explanation === 'string' ? args.explanation : '';

  if (action !== 'clear' && code.trim().length > 0 && language !== 'mermaid') {
    const leak = TreeEditDistanceGuard.guardRawSnippet(code, targetSolutions, {
      leakThreshold: 0.40,
      isSocraticEnforced: isSocratic
    });
    if (leak.leakDetected) {
      code =
        language === 'sql'
          ? '-- 💡 [Socratic Guard]: Готовое решение скрыто на Доске ИИ.\n-- Опишите JOIN / CTE / фильтр самостоятельно по схеме таблиц.'
          : '// 💡 [Socratic Guard]: Прямое решение скрыто для тренировки самостоятельного мышления.';
      explanation = explanation || 'Фрагмент сокращён анти-спойлер фильтром.';
    }
  }

  return {
    action,
    title,
    language,
    code,
    explanation,
    highlightLines,
    updatedAt: Date.now()
  };
}

export async function* streamTutorWithWhiteboardTools(
  execOpts: LlmExecutionOptions,
  opts: WhiteboardLoopOptions
): AsyncIterable<TutorStreamEvent> {
  const turnState = opts.turnState ?? { allowFullDisclosure: !opts.isSocratic };
  const userId = opts.userId || 'default_user';
  const groundTruthSupported =
    opts.arena === 'practice' &&
    Boolean(opts.challengeId) &&
    (opts.enableGroundTruthTool ??
      ChallengeGroundTruthService.inspect(opts.challengeId!, userId, {
        disclosureIntent: 'internal_verification',
        includeMutants: false
      }).available);

  const activeTools: any[] = [];
  if (opts.enableWhiteboardTool) activeTools.push(TEXT_WHITEBOARD_OPENAI_TOOL);
  if (groundTruthSupported) activeTools.push(TEXT_GROUND_TRUTH_OPENAI_TOOL);

  if (activeTools.length === 0) {
    for await (const delta of llmGateway.streamChat(execOpts)) {
      yield { type: 'delta', delta };
    }
    return;
  }

  const messages: NonNullable<LlmExecutionOptions['messages']> = execOpts.messages
    ? [...execOpts.messages]
    : [
        ...(execOpts.systemPrompt ? [{ role: 'system' as const, content: execOpts.systemPrompt }] : []),
        ...(execOpts.userPrompt ? [{ role: 'user' as const, content: execOpts.userPrompt }] : [])
      ];

  let emittedAnyText = false;
  let needsFinalProsePass = false;

  for (let hop = 0; hop < MAX_TOOL_HOPS; hop++) {
    const hopOpts: LlmExecutionOptions = {
      ...execOpts,
      messages,
      tools: activeTools,
      toolChoice: 'auto'
    };

    let hopEmittedText = false;
    let hopText = '';
    let capturedCalls: LlmStreamToolCall[] = [];

    try {
      for await (const ev of llmGateway.streamChatEvents(hopOpts)) {
        if (ev.type === 'delta') {
          emittedAnyText = true;
          hopEmittedText = true;
          hopText += ev.delta;
          yield { type: 'delta', delta: ev.delta };
        } else if (ev.type === 'tool_calls') {
          capturedCalls = Array.isArray(ev.calls) ? ev.calls : [];
        }
      }
    } catch (err: any) {
      const msg = String(err?.message || '').toLowerCase();
      // Graceful fallback if upstream proxy/model rejects tools parameter before emitting any chunk
      if (hop === 0 && !emittedAnyText && msg.includes('http 400') && msg.includes('tool')) {
        for await (const delta of llmGateway.streamChat(execOpts)) {
          yield { type: 'delta', delta };
        }
        return;
      }
      throw err;
    }

    if (capturedCalls.length === 0) {
      return;
    }

    const toolOutputs = new Map<string, string>();
    // Execute ground-truth inspection calls first so turnState.allowFullDisclosure updates atomically before whiteboard checks
    for (const call of capturedCalls) {
      if (call.name !== 'inspect_challenge_ground_truth') continue;
      const content =
        groundTruthSupported && opts.challengeId
          ? executeGroundTruthToolCall(call.argumentsJson, opts.challengeId, userId, turnState)
          : JSON.stringify({ available: false, reason: 'NOT_TESTING_MUTATION' });
      toolOutputs.set(call.id, content);
    }

    for (const call of capturedCalls) {
      if (call.name === 'inspect_challenge_ground_truth') continue;
      if (call.name === 'update_whiteboard' && opts.enableWhiteboardTool) {
        const payload = sanitizeWhiteboardToolCall(
          call.argumentsJson,
          opts.targetSolutions,
          !turnState.allowFullDisclosure,
          opts.arena
        );
        if (payload) {
          yield { type: 'whiteboard', payload };
        }
        toolOutputs.set(
          call.id,
          JSON.stringify({
            status: payload ? 'SUCCESS' : 'INVALID_ARGUMENTS',
            message: payload
              ? 'Доска ИИ обновлена на экране кандидата. Кратко поясни показанный фрагмент без дублирования всего кода в тексте.'
              : 'Некорректные аргументы для update_whiteboard.'
          })
        );
      } else {
        toolOutputs.set(
          call.id,
          JSON.stringify({
            status: 'UNSUPPORTED',
            message: `Инструмент ${call.name} недоступен в текстовом режиме.`
          })
        );
      }
    }

    messages.push({
      role: 'assistant',
      content: hopText.length > 0 ? hopText : null,
      tool_calls: capturedCalls.map((c) => ({
        id: c.id,
        type: 'function',
        function: { name: c.name, arguments: c.argumentsJson }
      }))
    });
    for (const call of capturedCalls) {
      messages.push({
        role: 'tool' as const,
        tool_call_id: call.id,
        content: toolOutputs.get(call.id) || '{}'
      });
    }

    const hasGroundTruthCall = capturedCalls.some((c) => c.name === 'inspect_challenge_ground_truth');
    if (hopEmittedText && !hasGroundTruthCall) {
      return;
    }
    if (hop === MAX_TOOL_HOPS - 1) {
      needsFinalProsePass = true;
    }
  }

  if (needsFinalProsePass) {
    const followUpOpts: LlmExecutionOptions = {
      ...execOpts,
      messages
    };
    delete followUpOpts.tools;
    delete followUpOpts.toolChoice;

    for await (const ev of llmGateway.streamChatEvents(followUpOpts)) {
      if (ev.type === 'delta') {
        yield { type: 'delta', delta: ev.delta };
      }
    }
  }
}
