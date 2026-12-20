import { DEFAULT_REQUIRED_MUTATION_SCORE } from '@interview-prep/shared';
import type { CodingChallenge } from '@interview-prep/shared';
import type { GradingContract, OracleDimension } from './testQualityTypes';
import type { MutantDefinition } from './JvmMutationEngine';

/**
 * Single server-side manifest resolution for mutation grading (Spec 72 §4.5/§4.6/§6.3).
 * Used by both ChallengeEvaluationSession (pipeline Gate 3) and POST /api/sandbox/execute-mutation.
 */
export interface ManifestMutationDefaults {
  mutants: MutantDefinition[];
  requiredScore: number;
  gradingContract: GradingContract;
  oracleDimensions?: OracleDimension[];
}

export interface ClientMutationContractInput {
  mutants?: unknown;
  requiredScore?: unknown;
  gradingContract?: unknown;
}

export interface EndpointContractResolution {
  conflict: boolean;
  mutants: MutantDefinition[];
  requiredScore: number;
  gradingContract: GradingContract;
  oracleDimensions?: OracleDimension[];
}

function normalizeContract(contract: unknown): GradingContract {
  return contract === 'semantic_v2' ? 'semantic_v2' : 'legacy_percentage';
}

export function resolveManifestMutationDefaults(
  manifest?: CodingChallenge | null
): ManifestMutationDefaults {
  return {
    mutants: (manifest?.mutants || []) as MutantDefinition[],
    requiredScore: manifest?.requiredMutationScore ?? DEFAULT_REQUIRED_MUTATION_SCORE,
    gradingContract: normalizeContract(manifest?.gradingContract),
    oracleDimensions: manifest?.oracleDimensions
  };
}

function canonicalize(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalize(item)).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * Resolves the effective mutation contract for the direct endpoint.
 * When a server manifest exists, client-supplied mutants/threshold/contract must be identical
 * (canonical deep equality) or the request is rejected as an override conflict.
 */
export function resolveEndpointMutationContract(
  manifest: CodingChallenge | undefined,
  input: ClientMutationContractInput
): EndpointContractResolution {
  if (!manifest) {
    const mutants = Array.isArray(input.mutants) ? (input.mutants as MutantDefinition[]) : [];
    const requiredScore = typeof input.requiredScore === 'number'
      ? input.requiredScore
      : DEFAULT_REQUIRED_MUTATION_SCORE;
    return {
      conflict: false,
      mutants,
      requiredScore,
      gradingContract: normalizeContract(input.gradingContract)
    };
  }

  const server = resolveManifestMutationDefaults(manifest);
  let conflict = false;

  if (input.mutants !== undefined && canonicalize(input.mutants) !== canonicalize(server.mutants)) {
    conflict = true;
  }
  if (input.requiredScore !== undefined && input.requiredScore !== server.requiredScore) {
    conflict = true;
  }
  if (input.gradingContract !== undefined && input.gradingContract !== server.gradingContract) {
    conflict = true;
  }

  return {
    conflict,
    mutants: server.mutants,
    requiredScore: server.requiredScore,
    gradingContract: server.gradingContract,
    oracleDimensions: server.oracleDimensions
  };
}
