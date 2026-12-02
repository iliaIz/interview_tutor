import { loadSqlChallenges } from './sqlChallenges';
import { llmGateway, LlmExecutionOptions } from '../services/LlmGatewayClient';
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
  opts: { targetSolutions: string[]; isSocratic: boolean; enableWhiteboardTool: boolean; arena?: string }
): AsyncIterable<TutorStreamEvent> {
  if (!opts.enableWhiteboardTool) {
    for await (const delta of llmGateway.streamChat(execOpts)) {
      yield { type: 'delta', delta };
    }
    return;
  }

  const pass1Opts: LlmExecutionOptions = {
    ...execOpts,
    tools: [TEXT_WHITEBOARD_OPENAI_TOOL],
    toolChoice: 'auto'
  };

  let emittedText = false;
  let capturedCalls: Array<{ id: string; name: string; argumentsJson: string }> = [];

  try {
    for await (const ev of llmGateway.streamChatEvents(pass1Opts)) {
      if (ev.type === 'delta') {
        emittedText = true;
        yield { type: 'delta', delta: ev.delta };
      } else if (ev.type === 'tool_calls') {
        capturedCalls = Array.isArray(ev.calls) ? ev.calls : [];
      }
    }
  } catch (err: any) {
    const msg = String(err?.message || '').toLowerCase();
    // Graceful fallback if upstream proxy/model rejects tools parameter before emitting any chunk
    if (!emittedText && msg.includes('http 400') && msg.includes('tool')) {
      for await (const delta of llmGateway.streamChat(execOpts)) {
        yield { type: 'delta', delta };
      }
      return;
    }
    throw err;
  }

  const wbCalls = capturedCalls.filter((c) => c.name === 'update_whiteboard');
  for (const call of wbCalls) {
    const payload = sanitizeWhiteboardToolCall(call.argumentsJson, opts.targetSolutions, opts.isSocratic, opts.arena);
    if (payload) {
      yield { type: 'whiteboard', payload };
    }
  }

  // If the model emitted only tool_calls with no conversational text yet, perform 1 clean follow-up stream pass
  if (!emittedText && capturedCalls.length > 0 && execOpts.messages) {
    const toolMessages = capturedCalls.map((c) => ({
      role: 'tool' as const,
      tool_call_id: c.id,
      content: JSON.stringify({
        status: c.name === 'update_whiteboard' ? 'SUCCESS' : 'UNSUPPORTED',
        message:
          c.name === 'update_whiteboard'
            ? 'Доска ИИ обновлена на экране кандидата. Кратко поясни показанный фрагмент без дублирования всего кода в тексте.'
            : `Инструмент ${c.name} недоступен в текстовом режиме.`
      })
    }));

    const followUpOpts: LlmExecutionOptions = {
      ...execOpts,
      messages: [
        ...execOpts.messages,
        {
          role: 'assistant',
          content: null,
          tool_calls: capturedCalls.map((c) => ({
            id: c.id,
            type: 'function',
            function: { name: c.name, arguments: c.argumentsJson }
          }))
        },
        ...toolMessages
      ]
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
