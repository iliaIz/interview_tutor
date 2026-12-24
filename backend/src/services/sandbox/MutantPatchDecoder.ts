import { createHash } from 'crypto';
import type { MutantPatchV1 } from '@interview-prep/shared';
import type { MutantDefinition, MutationExecutionRequest } from './JvmMutationEngine';

/**
 * Spec 77 T10 (Expand): pure, fail-closed mutant representation validator and
 * line-hunk v1 patch decoder. Mirrors runner/MutantPatchDecoder.java byte-for-byte.
 * No anchor search, fuzzy matching, regex rewriting, or substring replacement.
 */
export type MutantPatchErrorCode =
  | 'PATCH_FORMAT_INVALID'
  | 'PATCH_BASE_SHA_MISMATCH'
  | 'PATCH_RANGE_OUT_OF_BOUNDS'
  | 'PATCH_CONTEXT_MISMATCH';

export type MutantRepresentation = 'full' | 'patch';

export type MutantPatchResult =
  | { ok: true; content: string }
  | { ok: false; error: MutantPatchErrorCode; detail: string };

export type MutantUnionValidationResult =
  | { ok: true; representation: MutantRepresentation }
  | { ok: false; error: 'PATCH_FORMAT_INVALID'; detail: string };

export type MutantPatchShapeResult =
  | { ok: true; patch: MutantPatchV1 }
  | { ok: false; error: 'PATCH_FORMAT_INVALID'; detail: string };

export interface NormalizeMutantsOptions {
  /** Materialize patch mutants into full content for authoring/validation/previews. */
  materializePatches?: boolean;
  /** Base authority for preview materialization (defaults to request.files). */
  baseFiles?: Array<{ path: string; content: string }>;
}

export type PatchDecodeError = Error & { code: MutantPatchErrorCode };

const BASE_SHA_PATTERN = /^[0-9a-f]{16}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown[]): value is string[] {
  for (let i = 0; i < value.length; i++) {
    if (typeof value[i] !== 'string') return false;
  }
  return true;
}

export function patchError(code: MutantPatchErrorCode, detail: string): PatchDecodeError {
  const err = new Error(`${code}: ${detail}`) as PatchDecodeError;
  err.code = code;
  return err;
}

export function sha256Base16(base: string): string {
  return createHash('sha256').update(base, 'utf8').digest('hex').slice(0, 16);
}

export function validatePatchShape(raw: unknown): MutantPatchShapeResult {
  if (!isRecord(raw)) {
    return { ok: false, error: 'PATCH_FORMAT_INVALID', detail: 'patch must be an object' };
  }
  const { start, removed, added, baseSha } = raw;
  if (typeof start !== 'number' || !Number.isInteger(start) || start < 0) {
    return { ok: false, error: 'PATCH_FORMAT_INVALID', detail: 'patch.start must be an integer >= 0' };
  }
  if (!Array.isArray(removed) || !isStringArray(removed)) {
    return { ok: false, error: 'PATCH_FORMAT_INVALID', detail: 'patch.removed must be an array of strings' };
  }
  if (!Array.isArray(added) || !isStringArray(added)) {
    return { ok: false, error: 'PATCH_FORMAT_INVALID', detail: 'patch.added must be an array of strings' };
  }
  if (typeof baseSha !== 'string' || !BASE_SHA_PATTERN.test(baseSha)) {
    return { ok: false, error: 'PATCH_FORMAT_INVALID', detail: 'patch.baseSha must match ^[0-9a-f]{16}$' };
  }
  return {
    ok: true,
    patch: { start, removed: removed.slice(), added: added.slice(), baseSha }
  };
}

export function validateMutantRepresentation(mutant: unknown): MutantUnionValidationResult {
  if (!isRecord(mutant)) {
    return { ok: false, error: 'PATCH_FORMAT_INVALID', detail: 'mutant must be an object' };
  }
  const hasContent = Object.prototype.hasOwnProperty.call(mutant, 'mutatedContent')
    && mutant.mutatedContent !== undefined;
  const hasPatch = Object.prototype.hasOwnProperty.call(mutant, 'patch')
    && mutant.patch !== undefined;
  if (hasContent === hasPatch) {
    return {
      ok: false,
      error: 'PATCH_FORMAT_INVALID',
      detail: hasContent
        ? 'mutant must declare exactly one of mutatedContent or patch (both present)'
        : 'mutant must declare exactly one of mutatedContent or patch (neither present)'
    };
  }

  const formatVersion = mutant.formatVersion;
  if (formatVersion !== undefined && formatVersion !== 1 && formatVersion !== 2) {
    return { ok: false, error: 'PATCH_FORMAT_INVALID', detail: 'formatVersion must be 1 or 2' };
  }

  if (hasContent) {
    if (formatVersion !== undefined && formatVersion !== 1) {
      return { ok: false, error: 'PATCH_FORMAT_INVALID', detail: 'formatVersion 2 requires patch' };
    }
    if (typeof mutant.mutatedContent !== 'string') {
      return { ok: false, error: 'PATCH_FORMAT_INVALID', detail: 'mutatedContent must be a string' };
    }
    return { ok: true, representation: 'full' };
  }

  if (formatVersion !== undefined && formatVersion !== 2) {
    return { ok: false, error: 'PATCH_FORMAT_INVALID', detail: 'formatVersion 1 requires mutatedContent' };
  }
  const shape = validatePatchShape(mutant.patch);
  if (!shape.ok) return shape;
  return { ok: true, representation: 'patch' };
}

export interface PreparedMutantBase {
  readonly base: string;
  /** Start offset of each `\n`-split line; last line ends at base.length. */
  readonly offsets: number[];
  readonly baseSha: string;
}

function computeLineOffsets(base: string): number[] {
  const offsets: number[] = [0];
  for (let i = 0; i < base.length; i++) {
    if (base.charCodeAt(i) === 10) offsets.push(i + 1);
  }
  return offsets;
}

export function prepareMutantPatchBase(base: string): PreparedMutantBase {
  return { base, offsets: computeLineOffsets(base), baseSha: sha256Base16(base) };
}

function spliceLineRange(
  base: string,
  offsets: number[],
  start: number,
  end: number,
  added: string[]
): string {
  const lineCount = offsets.length;
  const hasPrefix = start > 0;
  let content = hasPrefix ? (start === lineCount ? base : base.slice(0, offsets[start] - 1)) : '';
  let needsSeparator = hasPrefix;
  if (added.length > 0) {
    if (needsSeparator) content += '\n';
    for (let i = 0; i < added.length; i++) {
      if (i > 0) content += '\n';
      content += added[i];
    }
    needsSeparator = true;
  }
  if (end < lineCount) {
    if (needsSeparator) content += '\n';
    content += base.slice(offsets[end]);
  }
  return content;
}

export function applyMutantPatchPrepared(
  prepared: PreparedMutantBase,
  patch: unknown
): MutantPatchResult {
  const shape = validatePatchShape(patch);
  if (!shape.ok) return shape;
  const valid = shape.patch;

  if (prepared.baseSha !== valid.baseSha) {
    return { ok: false, error: 'PATCH_BASE_SHA_MISMATCH', detail: 'base hash does not equal patch.baseSha' };
  }

  const offsets = prepared.offsets;
  const lineCount = offsets.length;
  const end = valid.start + valid.removed.length;
  if (!Number.isInteger(valid.start) || valid.start < 0 || end > lineCount) {
    return { ok: false, error: 'PATCH_RANGE_OUT_OF_BOUNDS', detail: `range [${valid.start}, ${end}) exceeds ${lineCount} lines` };
  }

  for (let i = 0; i < valid.removed.length; i++) {
    const lineIndex = valid.start + i;
    const lineStart = offsets[lineIndex];
    const lineEnd = lineIndex === lineCount - 1 ? prepared.base.length : offsets[lineIndex + 1] - 1;
    if (prepared.base.slice(lineStart, lineEnd) !== valid.removed[i]) {
      return { ok: false, error: 'PATCH_CONTEXT_MISMATCH', detail: `removed line ${i} does not equal base line ${lineIndex}` };
    }
  }

  const content = spliceLineRange(prepared.base, offsets, valid.start, end, valid.added);
  return { ok: true, content };
}

export function applyMutantPatch(base: string, patch: unknown): MutantPatchResult {
  if (typeof base !== 'string') {
    return { ok: false, error: 'PATCH_FORMAT_INVALID', detail: 'base must be a string' };
  }
  return applyMutantPatchPrepared(prepareMutantPatchBase(base), patch);
}

/** Authoring/preview helper: produces canonical full content from a validated mutant. */
export function reconstructMutantContent(base: string, mutant: unknown): MutantPatchResult {
  const validation = validateMutantRepresentation(mutant);
  if (!validation.ok) return validation;
  if (validation.representation === 'full') {
    return { ok: true, content: (mutant as { mutatedContent: string }).mutatedContent };
  }
  return applyMutantPatch(base, (mutant as { patch: unknown }).patch);
}

function findTargetFile(
  files: Array<{ path: string; content: string }>,
  mutantFile: string
): { path: string; content: string } | undefined {
  return files.find(
    (f) => f.path === mutantFile || f.path.endsWith(mutantFile) || mutantFile.endsWith(f.path)
  );
}

/**
 * Exported pure normalization previously private in JvmMutationEngine.
 * Validates the Spec 77 union and rejects malformed mutants with PATCH_FORMAT_INVALID.
 * Legacy full-unit behavior (including legacy single-line normalization) is unchanged.
 * Patch representation is preserved for daemon execution unless materializePatches is requested.
 */
export function normalizeMutants(
  request: Pick<MutationExecutionRequest, 'files' | 'mutants'>,
  options: NormalizeMutantsOptions = {}
): MutantDefinition[] {
  const files = request.files || [];
  const baseFiles = options.baseFiles || files;
  return (request.mutants || []).map((rawMutant) => {
    const validation = validateMutantRepresentation(rawMutant);
    if (!validation.ok) {
      throw patchError(validation.error, validation.detail);
    }

    if (validation.representation === 'patch') {
      if (!options.materializePatches) {
        return { ...rawMutant } as MutantDefinition;
      }
      const baseFile = baseFiles.find((f) => f.path === rawMutant.file);
      if (!baseFile) {
        throw patchError('PATCH_BASE_SHA_MISMATCH', `base file not found for ${rawMutant.file}`);
      }
      const decoded = applyMutantPatch(baseFile.content, rawMutant.patch);
      if (!decoded.ok) throw patchError(decoded.error, decoded.detail);
      const { patch: _omitted, ...rest } = rawMutant;
      return { ...rest, formatVersion: 1, mutatedContent: decoded.content };
    }

    let mutatedContent = rawMutant.mutatedContent;
    if (
      mutatedContent &&
      !mutatedContent.includes('class ') &&
      !mutatedContent.includes('interface ') &&
      !mutatedContent.includes('record ') &&
      !mutatedContent.includes('enum ')
    ) {
      const targetFile = findTargetFile(files, rawMutant.file);
      if (targetFile && rawMutant.line > 0) {
        const lines = targetFile.content.split('\n');
        const lineIdx = rawMutant.line - 1;
        if (lineIdx >= 0 && lineIdx < lines.length) {
          lines[lineIdx] = mutatedContent;
          mutatedContent = lines.join('\n');
        }
      }
    }
    return { ...rawMutant, mutatedContent };
  });
}
