import { DEFAULT_REQUIRED_MUTATION_SCORE } from '@interview-prep/shared';
import type { CodingChallenge } from '../../types/practice';

/**
 * Resolves the authoritative mutation kill threshold and mutant count for a challenge.
 */
export function resolveRequiredMutationScore(
  challenge?: Pick<CodingChallenge, 'requiredMutationScore'> | null,
  overrideScore?: number
): number {
  return overrideScore ?? challenge?.requiredMutationScore ?? DEFAULT_REQUIRED_MUTATION_SCORE;
}

export function resolveMutantCount(
  challenge?: Pick<CodingChallenge, 'mutants' | 'mutantsCount'> | null
): number {
  return challenge?.mutants?.length ?? challenge?.mutantsCount ?? 0;
}
