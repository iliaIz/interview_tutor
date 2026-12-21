import fs from 'fs';
import path from 'path';
import type {
  CodingChallenge,
  RefactorResilienceFixture,
  RefactorResilienceProbeFile,
  RefactorResilienceProbeResult
} from '@interview-prep/shared';
import { JvmMutationEngine } from './JvmMutationEngine';
import type { MutationExecutionRequest, MutationExecutionResponse } from './JvmMutationEngine';
import { resolveManifestMutationDefaults } from './MutationContractResolver';

/**
 * Spec 74 §4.4-4.5 / §6.3: Observe-only Refactor-Resilience Probe.
 * Loads real sidecar fixtures from backend/tests/fixtures/kata_authoring_gates/<kataId>.json,
 * runs baseline/mutation against the refactored production workspace, and returns telemetry
 * only. Fixture source never enters candidate workspaces, payloads, or error strings.
 * Cognitive bounding limit: <= 350 lines.
 */

export type RefactorMutationRunner = (
  request: MutationExecutionRequest
) => Promise<MutationExecutionResponse>;

export interface RefactorResilienceFixtureLoadResult {
  ok: boolean;
  fixture?: RefactorResilienceFixture;
  error?: string;
}

const DEFAULT_FIXTURES_DIR = path.resolve(__dirname, '../../../tests/fixtures/kata_authoring_gates');
const KATA_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

export function defaultRefactorFixturesDir(): string {
  return DEFAULT_FIXTURES_DIR;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isSafeRelativePath(rawPath: unknown): rawPath is string {
  if (typeof rawPath !== 'string') return false;
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.length > 260 || /[\x00-\x1f\\]/.test(trimmed)) return false;
  if (trimmed.startsWith('/') || /^[A-Za-z]:/.test(trimmed)) return false;
  return !trimmed.split('/').some((seg) => seg === '' || seg === '.' || seg === '..');
}

/** Validates the fixture contract half required by §4.5 (extra authoring-gate fields tolerated). */
export function validateRefactorResilienceFixture(
  raw: unknown,
  expectedKataId?: string
): RefactorResilienceFixtureLoadResult {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'REFACTOR_FIXTURE_INVALID: fixture root must be an object' };
  }
  if (raw.schemaVersion !== undefined && raw.schemaVersion !== 1) {
    return { ok: false, error: 'REFACTOR_FIXTURE_INVALID: unsupported schemaVersion' };
  }
  if (expectedKataId && raw.kataId !== undefined && raw.kataId !== expectedKataId) {
    return { ok: false, error: 'REFACTOR_FIXTURE_INVALID: kataId mismatch' };
  }
  const fixtureId = raw.fixtureId === undefined ? raw.kataId : raw.fixtureId;
  if (typeof fixtureId !== 'string' || fixtureId.trim().length === 0) {
    return { ok: false, error: 'REFACTOR_FIXTURE_INVALID: fixtureId must be a non-empty string' };
  }
  if (raw.description !== undefined && typeof raw.description !== 'string') {
    return { ok: false, error: 'REFACTOR_FIXTURE_INVALID: description must be a string' };
  }
  const description = typeof raw.description === 'string' ? raw.description : '';
  if (!Array.isArray(raw.refactoredWorkspaceFiles)) {
    return { ok: false, error: 'REFACTOR_FIXTURE_INVALID: refactoredWorkspaceFiles is required' };
  }
  if (raw.refactoredWorkspaceFiles.length === 0) {
    return { ok: false, error: 'REFACTOR_FIXTURE_INVALID: refactoredWorkspaceFiles must be non-empty' };
  }
  const seen = new Set<string>();
  const files: RefactorResilienceProbeFile[] = [];
  for (const entry of raw.refactoredWorkspaceFiles) {
    if (!isPlainObject(entry)) {
      return { ok: false, error: 'REFACTOR_FIXTURE_INVALID: refactoredWorkspaceFiles entry must be an object' };
    }
    if (!isSafeRelativePath(entry.path)) {
      return { ok: false, error: 'REFACTOR_FIXTURE_INVALID: refactoredWorkspaceFiles has an unsafe path' };
    }
    if (typeof entry.content !== 'string') {
      return { ok: false, error: 'REFACTOR_FIXTURE_INVALID: refactoredWorkspaceFiles entry content must be a string' };
    }
    const cleanPath = entry.path.trim();
    if (seen.has(cleanPath)) {
      return { ok: false, error: 'REFACTOR_FIXTURE_INVALID: duplicate refactoredWorkspaceFiles path' };
    }
    seen.add(cleanPath);
    files.push({ path: cleanPath, content: entry.content });
  }
  return {
    ok: true,
    fixture: { fixtureId, description, refactoredWorkspaceFiles: files }
  };
}

/** Loads and validates the real sidecar fixture for a kata; never throws. */
export function loadRefactorResilienceFixture(
  kataId: string,
  fixturesDir: string = DEFAULT_FIXTURES_DIR
): RefactorResilienceFixtureLoadResult {
  if (typeof kataId !== 'string' || !KATA_ID_PATTERN.test(kataId) || kataId === '.' || kataId === '..') {
    return { ok: false, error: 'REFACTOR_FIXTURE_INVALID: unsafe kataId' };
  }
  const filePath = path.join(fixturesDir, `${kataId}.json`);
  if (!fs.existsSync(filePath)) {
    return { ok: false, error: `REFACTOR_FIXTURE_MISSING: no fixture for kata ${kataId}` };
  }
  let rawText: string;
  try {
    rawText = fs.readFileSync(filePath, 'utf-8');
  } catch {
    return { ok: false, error: `REFACTOR_FIXTURE_INVALID: fixture unreadable for kata ${kataId}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: `REFACTOR_FIXTURE_INVALID: invalid JSON for kata ${kataId}` };
  }
  return validateRefactorResilienceFixture(parsed, kataId);
}

function isTestSourcePath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  return /(^|\/)src\/test\//.test(normalized) || /(^|\/)[^/]+Tests?\.java$/.test(normalized);
}

/** Keeps test files from the base workspace and replaces production sources with fixture files. */
export function replaceProductionSources(
  baseFiles: Array<{ path: string; content: string }>,
  refactoredWorkspaceFiles: Array<{ path: string; content: string }>
): Array<{ path: string; content: string }> {
  const byPath = new Map<string, { path: string; content: string }>();
  for (const file of baseFiles) {
    if (isTestSourcePath(file.path)) {
      byPath.set(file.path, { path: file.path, content: file.content });
    }
  }
  for (const file of refactoredWorkspaceFiles) {
    byPath.set(file.path, { path: file.path, content: file.content });
  }
  return [...byPath.values()];
}

/** Golden workspace: workspaceFiles overlaid with referenceSolutionFiles, production replaced. */
export function mergeGoldenWorkspaceFiles(
  manifest: CodingChallenge,
  fixture: RefactorResilienceFixture
): Array<{ path: string; content: string }> {
  const byPath = new Map<string, { path: string; content: string }>();
  for (const file of manifest.workspaceFiles || []) {
    byPath.set(file.path, { path: file.path, content: file.content });
  }
  for (const golden of manifest.referenceSolutionFiles || []) {
    byPath.set(golden.path, { path: golden.path, content: golden.content });
  }
  return replaceProductionSources([...byPath.values()], fixture.refactoredWorkspaceFiles);
}

/** Candidate probe workspace: candidate tests kept, production replaced by the refactored workspace. */
export function buildCandidateRefactoredWorkspaceFiles(
  candidateFiles: Array<{ path: string; content: string }>,
  fixture: RefactorResilienceFixture
): Array<{ path: string; content: string }> {
  return replaceProductionSources(candidateFiles, fixture.refactoredWorkspaceFiles);
}

function stillbornCountOf(response?: MutationExecutionResponse): number {
  if (typeof response?.stillbornCount === 'number') return response.stillbornCount;
  return (response?.mutantResults || []).filter((m) => m.status === 'STILLBORN').length;
}

function failureResult(fixtureId: string, error: string): RefactorResilienceProbeResult {
  return { fixtureId, status: 'FAILED', mode: 'observe_only', baselinePassed: false, error };
}

/** Evaluates the §6.3 golden/candidate pass criteria from a real mutation response. */
export function evaluateRefactorProbeResult(
  fixtureId: string,
  response: MutationExecutionResponse | undefined,
  requiredScore: number
): RefactorResilienceProbeResult {
  const baselinePassed = Boolean(response?.baselinePassed);
  const stillbornCount = stillbornCountOf(response);
  const mutationScore = typeof response?.mutationScore === 'number' ? response.mutationScore : undefined;
  const failures: string[] = [];
  if (!baselinePassed) {
    failures.push(`baseline failed: ${response?.error || 'baseline test suite does not pass'}`);
  }
  if (stillbornCount > 0) {
    failures.push(`stillbornCount=${stillbornCount}`);
  }
  if (mutationScore === undefined || !(mutationScore >= requiredScore)) {
    failures.push(`mutationScore=${mutationScore ?? 'n/a'} below requiredMutationScore=${requiredScore}`);
  }
  const result: RefactorResilienceProbeResult = {
    fixtureId,
    status: failures.length === 0 ? 'PASSED' : 'FAILED',
    mode: 'observe_only',
    baselinePassed
  };
  if (mutationScore !== undefined) result.mutationScore = mutationScore;
  result.stillbornCount = stillbornCount;
  if (failures.length > 0) result.error = failures.join('; ');
  return result;
}

function mutationRequestFor(
  manifest: CodingChallenge,
  files: Array<{ path: string; content: string }>,
  skipPreScan: boolean
): { request: MutationExecutionRequest; requiredScore: number } {
  const defaults = resolveManifestMutationDefaults(manifest);
  const request: MutationExecutionRequest = {
    challengeId: manifest.id,
    files,
    mutants: defaults.mutants,
    requiredScore: defaults.requiredScore,
    gradingContract: defaults.gradingContract,
    ...(defaults.oracleDimensions ? { oracleDimensions: defaults.oracleDimensions } : {}),
    ...(skipPreScan ? { skipPreScan: true } : {})
  };
  return { request, requiredScore: defaults.requiredScore };
}

function executionError(err: unknown): string {
  const message = err && typeof err === 'object' && 'message' in err
    ? String((err as { message?: unknown }).message)
    : 'mutation execution failed';
  return `REFACTOR_PROBE_EXECUTION_FAILED: ${message}`;
}

/** Golden-solution probe used by the golden/authoring gate (fails closed on missing fixture). */
export async function runGoldenRefactorResilienceProbe(options: {
  manifest: CodingChallenge;
  mutationRunner?: RefactorMutationRunner;
  fixturesDir?: string;
}): Promise<RefactorResilienceProbeResult> {
  const { manifest } = options;
  const loaded = loadRefactorResilienceFixture(manifest.id, options.fixturesDir || DEFAULT_FIXTURES_DIR);
  if (!loaded.ok || !loaded.fixture) return failureResult(manifest.id, loaded.error || 'REFACTOR_FIXTURE_INVALID');
  const fixture = loaded.fixture;
  const files = mergeGoldenWorkspaceFiles(manifest, fixture);
  const { request, requiredScore } = mutationRequestFor(manifest, files, false);
  const runner = options.mutationRunner || ((req: MutationExecutionRequest) => JvmMutationEngine.execute(req));
  try {
    const response = await runner(request);
    return evaluateRefactorProbeResult(fixture.fixtureId, response, requiredScore);
  } catch (err) {
    return failureResult(fixture.fixtureId, executionError(err));
  }
}

/**
 * Candidate observe-only probe. Returns undefined when the manifest does not opt in;
 * never throws and never modifies the caller's files or mutation scoring inputs.
 */
export async function runCandidateRefactorResilienceProbe(options: {
  manifest?: CodingChallenge | null;
  files: Array<{ path: string; content: string }>;
  mutationRunner: RefactorMutationRunner;
  fixturesDir?: string;
}): Promise<RefactorResilienceProbeResult | undefined> {
  const manifest = options.manifest;
  if (!manifest || manifest.refactorResilienceProbe !== true) return undefined;
  const loaded = loadRefactorResilienceFixture(manifest.id, options.fixturesDir || DEFAULT_FIXTURES_DIR);
  if (!loaded.ok || !loaded.fixture) return failureResult(manifest.id, loaded.error || 'REFACTOR_FIXTURE_INVALID');
  const fixture = loaded.fixture;
  const files = buildCandidateRefactoredWorkspaceFiles(options.files, fixture);
  const { request, requiredScore } = mutationRequestFor(manifest, files, true);
  if (!request.mutants || request.mutants.length === 0) {
    return {
      fixtureId: fixture.fixtureId,
      status: 'SKIPPED',
      mode: 'observe_only',
      baselinePassed: false,
      error: 'REFACTOR_PROBE_NO_MUTANTS'
    };
  }
  try {
    const response = await options.mutationRunner(request);
    return evaluateRefactorProbeResult(fixture.fixtureId, response, requiredScore);
  } catch (err) {
    return failureResult(fixture.fixtureId, executionError(err));
  }
}
