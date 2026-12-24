import { ChallengeSubmissionRepository } from './ChallengeSubmissionRepository';
import { loadCodingChallengeCatalogs } from '../db/ChallengeCatalogLoader';

/**
 * Spec 79 T47: capability profile seam. Explicit capabilityProfile passes through
 * (unknown values fail closed in the daemon); otherwise manifests declaring
 * capabilityTier: 'real_classpath_spike' resolve to the S1 profile.
 * Non-S1 challenges resolve to undefined so legacy payloads stay unchanged.
 */
export interface CapabilityProfileInput {
  capabilityProfile?: string;
  challengeId?: string;
  manifest?: { capabilityTier?: string } | null;
}

const REAL_CLASSPATH_TIER = 'real_classpath_spike';
const S1_PROFILE = 's1';

function lookupManifest(challengeId: string): { capabilityTier?: string } | undefined {
  try {
    const fromRepo = ChallengeSubmissionRepository.loadManifest(challengeId);
    if (fromRepo) return fromRepo as { capabilityTier?: string };
  } catch {}
  try {
    const found = loadCodingChallengeCatalogs().all.find(
      (challenge) => challenge.id === challengeId || challenge.slug === challengeId
    );
    if (found) return found as { capabilityTier?: string };
  } catch {}
  return undefined;
}

export function resolveCapabilityProfile(input: CapabilityProfileInput): string | undefined {
  if (input.capabilityProfile !== undefined) return input.capabilityProfile;
  const manifest = input.manifest ?? (input.challengeId ? lookupManifest(input.challengeId) : undefined);
  if (manifest && manifest.capabilityTier === REAL_CLASSPATH_TIER) return S1_PROFILE;
  return undefined;
}
