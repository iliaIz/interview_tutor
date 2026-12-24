import { ChallengeSubmissionRepository } from './ChallengeSubmissionRepository';
import { loadCodingChallengeCatalogs } from '../db/ChallengeCatalogLoader';

/**
 * Spec 79 T47/T52: capability profile seam.
 * Explicit capabilityProfile passes through (unknown values fail closed in the daemon).
 * Otherwise manifests declaring capabilityTier: 'real_classpath_spike' resolve by archetype:
 *  - junit_platform_suites -> 's1'
 *  - boundary_slices or explicit U1/U2 ids -> 's3'
 *  - any other/unmapped real_classpath_spike manifest -> fail-closed sentinel (never 's1' or undefined)
 * Non-real-classpath manifests return undefined so legacy payloads stay unchanged.
 */
export interface CapabilityProfileInput {
  capabilityProfile?: string;
  challengeId?: string;
  manifest?: CapabilityProfileManifest | null;
}

export interface CapabilityProfileManifest {
  id?: string;
  slug?: string;
  archetype?: string;
  capabilityTier?: string;
}

const REAL_CLASSPATH_TIER = 'real_classpath_spike';
const S1_ARCHETYPE = 'junit_platform_suites';
const S3_ARCHETYPE = 'boundary_slices';
export const S3_EXPLICIT_PROFILE_IDS = Object.freeze([
  'kata_test_spring_webmvc_problem_detail',
  'kata-test-spring-webmvc-problem-detail',
  'kata_test_jackson_financial_pan_masking',
  'kata-test-jackson-financial-pan-masking'
]);
export const UNMAPPED_REAL_CLASSPATH_PROFILE = 'unmapped_real_classpath';

function lookupManifest(challengeId: string): CapabilityProfileManifest | undefined {
  try {
    const fromRepo = ChallengeSubmissionRepository.loadManifest(challengeId);
    if (fromRepo) return fromRepo as CapabilityProfileManifest;
  } catch {}
  try {
    const found = loadCodingChallengeCatalogs().all.find(
      (challenge) => challenge.id === challengeId || challenge.slug === challengeId
    );
    if (found) return found as CapabilityProfileManifest;
  } catch {}
  return undefined;
}

function isExplicitS3Id(ids: Array<string | undefined>): boolean {
  return ids.some((id) => typeof id === 'string' && S3_EXPLICIT_PROFILE_IDS.includes(id));
}

export function resolveCapabilityProfile(input: CapabilityProfileInput): string | undefined {
  if (input.capabilityProfile !== undefined) return input.capabilityProfile;
  const manifest = input.manifest ?? (input.challengeId ? lookupManifest(input.challengeId) : undefined);
  if (!manifest || manifest.capabilityTier !== REAL_CLASSPATH_TIER) return undefined;
  const archetype = typeof manifest.archetype === 'string' ? manifest.archetype.trim() : undefined;
  if (archetype === S3_ARCHETYPE || isExplicitS3Id([input.challengeId, manifest.id, manifest.slug])) {
    return 's3';
  }
  if (archetype === S1_ARCHETYPE) return 's1';
  return UNMAPPED_REAL_CLASSPATH_PROFILE;
}
