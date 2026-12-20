/**
 * catalogMeta.ts
 * Single source of truth for resolving effective catalog metadata
 * (Spec 73 §4.1-4.3). Declared manifest fields always win; the legacy
 * 42-kata baseline resolves through the single fallback table below.
 */

export const CATALOG_TIERS = ['L0', 'L1', 'L2', 'L3'] as const;
export type CatalogTier = (typeof CATALOG_TIERS)[number];

export const CATALOG_CAPABILITY_TIERS = [
  'in_sandbox_now',
  'generic_stub_enhancement',
  'real_classpath_spike'
] as const;
export type CatalogCapabilityTier = (typeof CATALOG_CAPABILITY_TIERS)[number];

export interface EffectiveCatalogMeta {
  catalogTier: CatalogTier;
  archetype: string;
  capabilityTier: CatalogCapabilityTier;
}

export interface CatalogMetaInput {
  id: string;
  catalogTier?: string;
  archetype?: string;
  capabilityTier?: string;
}

/** Legacy six-archetype membership for kata_test_* (moved verbatim from UI constants). */
const LEGACY_L3_ARCHETYPE_KEYS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['legacy', ['trip_service_seam', 'gilded_rose_approval', 'overloaded_constructor', 'legacy_security_context', 'legacy_tax_engine']],
  ['junit5', ['financial_tx_validator', 'combinatorial_pricing', 'dynamic_rbac', 'banking_account_lifecycle', 'security_context_cleanup']],
  ['mockito', ['strict_in_order_audit', 'async_event_dto_captor', 'spy_partial_mocking', 'resilient_cascading_retry', 'deterministic_time_mockstatic']],
  ['fsm', ['order_state_machine', 'idempotent_account', 'resilience_circuit_breaker', 'sliding_window_rate_limiter', 'distributed_saga']],
  ['concurrency', ['awaitility_polling', 'race_condition_ledger', 'deadlock_provocation', 'virtual_thread_carrier_pinning', 'lock_free_ringbuffer']],
  ['archunit', ['archunit_layer_isolation', 'archunit_enterprise_api_governance', 'archunit_transactional_integrity', 'spring_webmvc_problem_detail', 'jackson_financial_pan_masking']]
];

interface LegacyMeta {
  catalogTier: CatalogTier;
  archetype: string;
}

function legacyMetaFor(id: string): LegacyMeta | null {
  if (id.startsWith('kata_prim_')) return { catalogTier: 'L0', archetype: 'l0_primitives' };
  if (id.startsWith('kata_rev_')) return { catalogTier: 'L1', archetype: 'l1_reverse' };
  if (id.startsWith('kata_test_')) {
    for (const [archetype, keys] of LEGACY_L3_ARCHETYPE_KEYS) {
      if (keys.some((key) => id.includes(key))) return { catalogTier: 'L3', archetype };
    }
    return null;
  }
  return null;
}

function assertValidTier(value: string, id: string): CatalogTier {
  if (!(CATALOG_TIERS as readonly string[]).includes(value)) {
    throw new Error(`[CATALOG_META_INVALID] Challenge '${id}' declares invalid catalogTier '${value}'`);
  }
  return value as CatalogTier;
}

function assertValidCapabilityTier(value: string, id: string): CatalogCapabilityTier {
  if (!(CATALOG_CAPABILITY_TIERS as readonly string[]).includes(value)) {
    throw new Error(`[CATALOG_META_INVALID] Challenge '${id}' declares invalid capabilityTier '${value}'`);
  }
  return value as CatalogCapabilityTier;
}

/**
 * Resolves effective catalog metadata. Declared fields win. Non-legacy IDs MUST
 * declare all three fields; otherwise resolution fails instead of guessing.
 */
export function resolveCatalogMeta(challenge: CatalogMetaInput): EffectiveCatalogMeta {
  if (!challenge || typeof challenge.id !== 'string' || challenge.id.trim().length === 0) {
    throw new Error('[CATALOG_META_UNRESOLVED] Challenge id is required to resolve catalog metadata');
  }
  const id = challenge.id;
  const legacy = legacyMetaFor(id);
  const declaredTier = typeof challenge.catalogTier === 'string' && challenge.catalogTier.trim().length > 0
    ? challenge.catalogTier.trim()
    : undefined;
  const declaredArchetype = typeof challenge.archetype === 'string' && challenge.archetype.trim().length > 0
    ? challenge.archetype.trim()
    : undefined;
  const declaredCapability = typeof challenge.capabilityTier === 'string' && challenge.capabilityTier.trim().length > 0
    ? challenge.capabilityTier.trim()
    : undefined;

  if (!legacy) {
    if (!declaredTier || !declaredArchetype || !declaredCapability) {
      throw new Error(
        `[CATALOG_META_UNRESOLVED] Challenge '${id}' has no legacy fallback and must declare catalogTier, archetype and capabilityTier`
      );
    }
  }

  const catalogTier = declaredTier ? assertValidTier(declaredTier, id) : legacy!.catalogTier;
  const archetype = declaredArchetype || legacy!.archetype;
  const capabilityTier = declaredCapability
    ? assertValidCapabilityTier(declaredCapability, id)
    : 'in_sandbox_now';

  return { catalogTier, archetype, capabilityTier };
}
