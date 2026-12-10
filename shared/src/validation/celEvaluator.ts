type CelModule = typeof import('cel-js');

// cel-js is ESM-only and depends on chevrotain, whose exports map declares no CJS condition.
// Loading it on demand keeps the shared barrel importable under ESM test loaders (tsx),
// where a top-level require of cel-js fails to resolve chevrotain.
declare const require: (id: string) => any;
let celModule: CelModule | null = null;

function cel(): CelModule {
  if (!celModule) {
    celModule = require('cel-js') as CelModule;
  }
  return celModule;
}

export interface CelEvaluationResult {
  success: boolean;
  value?: any;
  error?: string;
}

// In-memory AST/CST cache to avoid redundant lexing & parsing during 60 FPS canvas interactions
const cstCache = new Map<string, any>();
const MAX_CST_CACHE_SIZE = 500;

function getOrParseCst(expression: string): any {
  if (cstCache.has(expression)) {
    return cstCache.get(expression);
  }
  const result = cel().parse(expression);
  if (!result.isSuccess) {
    throw new (cel().CelParseError)('Given string is not a valid CEL expression: ' + (result.errors || []).join(', '));
  }
  if (cstCache.size >= MAX_CST_CACHE_SIZE) {
    // Evict oldest entry (LRU approximation via iterator)
    const firstKey = cstCache.keys().next().value;
    if (firstKey !== undefined) cstCache.delete(firstKey);
  }
  cstCache.set(expression, result.cst);
  return result.cst;
}

/**
 * Изоморфная песочница для безопасного вычисления CEL-предикатов (Common Expression Language).
 * Исполняется идентично в Node.js (бэкенд) и Web Browser (фронтенд).
 * Использует кеширование CST для ускорения повторных вычислений в реальном времени.
 */
export function evaluateCel(expression: string, context: Record<string, any>): CelEvaluationResult {
  try {
    const cst = getOrParseCst(expression);
    const value = cel().evaluate(cst, context);
    return {
      success: true,
      value
    };
  } catch (err: any) {
    let message = err.message || 'Unknown CEL evaluation error';
    const mod = celModule;
    if (mod && err instanceof mod.CelParseError) {
      message = `CEL Syntax Error: ${err.message}`;
    } else if (mod && err instanceof mod.CelEvaluationError) {
      message = `CEL Runtime Error: ${err.message}`;
    }
    return {
      success: false,
      error: message
    };
  }
}
