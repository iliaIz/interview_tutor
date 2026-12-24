import React from 'react';
import { resolveCatalogMeta } from '@interview-prep/shared';
import { ChallengeCategory, CodingChallenge } from '../../types/practice';
import {
  Code2,
  Layers,
  Zap,
  Sparkles,
  Shield,
  Bug,
  Database,
  Crown,
  CheckCircle2,
  Crosshair,
  Terminal,
  Flame
} from 'lucide-react';

export const FlameIcon = Flame;

export const CATEGORIES: { id: ChallengeCategory; name: string; icon: React.ComponentType<any>; badge?: string }[] = [
  { id: 'all', name: 'Все задачи', icon: Code2 },
  { id: 'alfa_digital', name: '🅰️ Альфа-Банк', icon: FlameIcon, badge: 'Alfa Digital Track' },
  { id: 'raiffeisen', name: '🏦 Райффайзенбанк', icon: Crown, badge: 'FinTech Track' },
  { id: 'design_patterns', name: 'Design Patterns', icon: Layers, badge: '7 Katas (SOTA 2026)' },
  { id: 'refactoring_kata', name: 'Refactoring Arena', icon: Shield, badge: '24 Katas (L0–L3)' },
  { id: 'spring_transactions', name: 'Spring Transactions Lab', icon: Database, badge: 'SOTA 2026' },
  { id: 'testing_mutation', name: 'Testing & Mutation', icon: Bug },
  { id: 'lld_bigtech', name: 'BigTech LLD', icon: Layers, badge: 'Яндекс/Озон' },
  { id: 'lld_fintech', name: 'FinTech & Ledger', icon: Crown, badge: 'Т-Банк/Stripe' },
  { id: 'lld_concurrency', name: 'Concurrency Lab', icon: Zap, badge: 'Loom/Threads' },
  { id: 'java21_idioms', name: 'Java 21 Idioms', icon: Sparkles }
];

export const DESIGN_PATTERNS_ARCHETYPES = [
  { id: 'all', name: 'Все (7 кат)', badge: '🏆 Все паттерны', icon: Sparkles, match: [] },
  { id: 'modern_alternatives', name: '⚡ Java 21 Replacements (2)', badge: '⚡ Idiomatic 2026', icon: Zap, match: ['dp_01', 'dp_02', 'sealed_visitor', 'lambda_strategy'] },
  { id: 'anti_patterns', name: '🚫 Anti-Pattern Smells (3)', badge: '🚫 Smells & Traps', icon: Shield, match: ['dp_03', 'dp_04', 'dp_05', 'singleton_god', 'order_fsm', 'hexagonal_adapter'] },
  { id: 'enterprise_gof', name: '🏛️ Enterprise Spring GoF (2)', badge: '🏛️ Spring AOP & DI', icon: Layers, match: ['dp_06', 'dp_07', 'spring_proxy', 'decorator_audit'] }
];

export const TESTING_ARCHETYPE_PRESENTATION: Array<{
  id: string;
  label: string;
  badge: string;
  icon: React.ComponentType<any>;
}> = [
  { id: 'l0_primitives', label: '🟢 L0: Primitives', badge: '🟢 База', icon: CheckCircle2 },
  { id: 'l1_reverse', label: '🟡 L1: Reverse Testing', badge: '🟡 Code Defenders', icon: Crosshair },
  { id: 'legacy', label: 'Legacy Seams', badge: '✂️ Seams', icon: Shield },
  { id: 'junit5', label: 'JUnit 5 & Boundaries', badge: '🧪 Deep JUnit', icon: Terminal },
  { id: 'mockito', label: 'Mockito 5 Verification', badge: '🎭 Mockito 5', icon: CheckCircle2 },
  { id: 'fsm', label: 'State Machines & Retries', badge: '🔄 Automata', icon: FlameIcon },
  { id: 'concurrency', label: 'Concurrency & Loom', badge: '⚡ Loom & Races', icon: Zap },
  { id: 'archunit', label: 'ArchUnit & Slices', badge: '🏛️ ArchUnit', icon: Layers },
  { id: 'concurrency_vthreads', label: 'Concurrency & Virtual Threads', badge: '⚡ VThreads', icon: Zap },
  { id: 'time_identity_determinism', label: 'Time, Identity & Determinism', badge: '⏱ Determinism', icon: Terminal },
  { id: 'interaction_mockito', label: 'Interaction & Mockito', badge: '🎭 Interactions', icon: CheckCircle2 },
  { id: 'sociable_fakes_fixtures', label: 'Sociable Fakes & Fixtures', badge: '🧩 Sociable Fakes', icon: Shield },
  { id: 'test_adequacy_review', label: 'Test Adequacy Review', badge: '🔍 Adequacy Review', icon: Crosshair },
  { id: 'junit_platform_suites', label: 'JUnit Platform Suites', badge: '🧪 Platform Suites', icon: Layers },
  { id: 'boundary_slices', label: 'WebMvc, Jackson & Validation Slices', badge: '🧩 Boundary Slices', icon: Layers }
];

export interface TestingCapabilityTierPresentation {
  id: string;
  label: string;
  badge: string;
  icon: React.ComponentType<any>;
}

/**
 * Spec 78 §4.2: presentation-only labels/icons/badges for Wave A capability tiers.
 * Counts and catalog membership are always derived from loaded manifests.
 */
export const TESTING_CAPABILITY_TIER_PRESENTATION: TestingCapabilityTierPresentation[] = [
  { id: 'in_sandbox_now', label: 'In Sandbox Now', badge: 'In Sandbox', icon: CheckCircle2 },
  { id: 'generic_stub_enhancement', label: 'Generic Stub Enhancement', badge: 'Stub Enhanced', icon: Terminal },
  { id: 'real_classpath_spike', label: 'Real Classpath Spike', badge: 'Classpath Spike', icon: Layers }
];

export function getTestingCapabilityTierLabel(id: string): string {
  return TESTING_CAPABILITY_TIER_PRESENTATION.find((tier) => tier.id === id)?.label || id;
}

export function getTestingCapabilityTierBadge(id: string): string {
  return TESTING_CAPABILITY_TIER_PRESENTATION.find((tier) => tier.id === id)?.badge || id;
}

export interface TestingArchetypeOption {
  id: string;
  name: string;
  badge: string;
  icon: React.ComponentType<any>;
  count: number;
}

function isTestingMutationChallenge(c: { category?: string; track?: string }): boolean {
  return c.category === 'testing_mutation' || c.track === 'testing_mutation';
}

export function countTestingChallenges(challenges: Array<{ category?: string; track?: string }>): number {
  return challenges.filter(isTestingMutationChallenge).length;
}

export function getTestingCategoryBadge(challenges: Array<{ category?: string; track?: string }>): string {
  return `${countTestingChallenges(challenges)} Katas (L0-L3)`;
}

export function deriveTestingArchetypes(challenges: CodingChallenge[]): TestingArchetypeOption[] {
  const counts = new Map<string, number>();
  for (const challenge of challenges) {
    if (!isTestingMutationChallenge(challenge)) continue;
    try {
      const meta = resolveCatalogMeta(challenge);
      counts.set(meta.archetype, (counts.get(meta.archetype) || 0) + 1);
    } catch {
      // Unresolvable custom challenge is not counted or guessed.
    }
  }
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  const options: TestingArchetypeOption[] = [{
    id: 'all',
    name: `Все (${total} каты)`,
    badge: '🏆 Все уровни',
    icon: Sparkles,
    count: total
  }];
  const presentation = new Map<string, (typeof TESTING_ARCHETYPE_PRESENTATION)[number]>();
  for (const p of TESTING_ARCHETYPE_PRESENTATION) presentation.set(p.id, p);
  const orderedIds = [
    ...TESTING_ARCHETYPE_PRESENTATION.map((p) => p.id).filter((id) => (counts.get(id) || 0) > 0),
    ...[...counts.keys()].filter((id) => !presentation.has(id)).sort()
  ];
  for (const id of orderedIds) {
    const meta = presentation.get(id) || { id, label: id, badge: id, icon: Sparkles };
    const count = counts.get(id) || 0;
    options.push({ id, name: `${meta.label} (${count})`, badge: meta.badge, icon: meta.icon, count });
  }
  return options;
}

export function getTestingArchetypeLabel(id: string): string {
  return TESTING_ARCHETYPE_PRESENTATION.find((p) => p.id === id)?.label || id;
}

export const REFACTORING_ARCHETYPES = [
  { id: 'all', name: 'Все каты (26)', badge: '🏆 Все уровни (L0–L3)', icon: Sparkles, match: [] },
  { id: 'l0_junior', name: '🟢 Junior L0 (4)', badge: '🟢 Clean Code', icon: CheckCircle2, match: ['l0-ref'] },
  { id: 'l1_middle', name: '🟡 Middle L1 (4)', badge: '🟡 Seams & DTO', icon: Shield, match: ['l1-ref'] },
  { id: 'l2_senior', name: '🔴 Senior L2 (10)', badge: '🔴 Concurrency & Loom', icon: Zap, match: ['l2-ref', 'gilded_rose', 'trip_service'] },
  { id: 'l3_staff', name: '🟣 Staff L3 (8)', badge: '🟣 BigTech Architecture', icon: Crown, match: ['l3-ref'] }
];

export function isChallengeInCategory(c: { id?: string; category?: string; track?: string }, category: ChallengeCategory): boolean {
  if (category === 'all') return true;
  if (category === 'alfa_digital') {
    const alfaIds = [
      'cr-alfa-01', 'cr-alfa-02', 'cr-alfa-03', 'cr-alfa-04', 'cr-alfa-05', 'cr-alfa-06',
      'lc-alfa-01', 'lc-alfa-02', 'lld-key-value-cache-ttl', 'lc-alfa-04', 'lc-alfa-05'
    ];
    return alfaIds.includes(c.id || '') || c.track === 'alfa_livecoding' || c.track === 'alfa_code_review';
  }
  if (category === 'raiffeisen') {
    const rIds = ['iban-validator', 'sparse-vector', 'case_transfer_service', 'case_account_collections'];
    return rIds.includes(c.id || '') || c.track === 'raiffeisen_code_review';
  }
  if (category === 'design_patterns') return c.category === 'design_patterns' || c.track === 'design_patterns';
  if (category === 'refactoring_kata') return c.category === 'refactoring_kata' || c.track === 'refactoring';
  if (category === 'spring_transactions') return c.category === 'spring_transactions';
  if (category === 'testing_mutation') return c.category === 'testing_mutation' || c.track === 'testing_mutation';
  if (category === 'lld_bigtech') return (c.track === 'lld_bigtech' && c.category === 'machine_coding') || c.category === 'lld_bigtech';
  if (category === 'lld_fintech') return c.track === 'lld_fintech' || c.category === 'lld_fintech';
  if (category === 'lld_concurrency') return c.track === 'lld_concurrency' || c.category === 'lld_concurrency' || c.category === 'concurrency_lab';
  if (category === 'java21_idioms') return c.category === 'java21_idioms';
  return c.category === category || c.track === category;
}

export function isChallengeInArchetype(
  c: {
    id: string;
    slug?: string;
    taskCode?: string;
    difficulty?: string;
    catalogTier?: string;
    archetype?: string;
    capabilityTier?: string;
  },
  category: ChallengeCategory,
  archetypeId: string
): boolean {
  if (archetypeId === 'all') return true;

  if (category === 'design_patterns') {
    const arch = DESIGN_PATTERNS_ARCHETYPES.find((a) => a.id === archetypeId);
    if (!arch || arch.match.length === 0) return true;
    const target = `${c.id} ${c.slug || ''} ${c.taskCode || ''}`.toLowerCase().replace(/-/g, '_');
    return arch.match.some((m) => target.includes(m.toLowerCase().replace(/-/g, '_')));
  }

  if (category === 'refactoring_kata') {
    const cid = (c.id || '').toLowerCase();
    const diff = (c.difficulty || '').toLowerCase();
    if (archetypeId === 'l0_junior') return cid.startsWith('l0-ref') || diff === 'junior';
    if (archetypeId === 'l1_middle') return cid.startsWith('l1-ref') || diff === 'middle';
    if (archetypeId === 'l2_senior') return cid.startsWith('l2-ref') || cid === 'kata_gilded_rose' || cid === 'kata_trip_service' || diff === 'senior';
    if (archetypeId === 'l3_staff') return cid.startsWith('l3-ref') || diff === 'lead' || diff === 'staff';
    return true;
  }

  if (category === 'testing_mutation') {
    try {
      return resolveCatalogMeta(c).archetype === archetypeId;
    } catch {
      return false;
    }
  }

  return true;
}

export const GRADE_CONFIG = [
  {
    id: 'Junior',
    name: 'Junior Foundation',
    badge: '🟢 Базовый уровень (L0)',
    subline: 'Скалярные ассерты, чистые функции, Clock-инжекция, AAA-паттерн',
    tagClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    barColor: 'bg-emerald-500',
    bgHeader: 'from-emerald-50/80 via-teal-50/40 to-white'
  },
  {
    id: 'Middle',
    name: 'Middle Specialist',
    badge: '🟡 Продвинутый уровень (L1)',
    subline: 'Обратное тестирование, швы для легаси, Mockito 5, кэши с TTL, паттерны проектирования',
    tagClass: 'bg-blue-100 text-blue-800 border-blue-300',
    barColor: 'bg-blue-500',
    bgHeader: 'from-blue-50/80 via-sky-50/40 to-white'
  },
  {
    id: 'Senior',
    name: 'Senior Architect',
    badge: '🔴 Экспертный уровень (L2)',
    subline: 'Deadlock-Free Ledgers, Outbox, Concurrency, ArchUnit, FSM, Rate Limiters, Distributed Sagas',
    tagClass: 'bg-rose-100 text-rose-800 border-rose-300',
    barColor: 'bg-rose-500',
    bgHeader: 'from-rose-50/80 via-pink-50/40 to-white'
  },
  {
    id: 'Lead',
    name: 'Staff / Principal & High-Load',
    badge: '🟣 Системный уровень (L3)',
    subline: 'LMAX Disruptor Ring Buffer, Loom Carrier Pinning, Striped Counters, Non-blocking Algorithms',
    tagClass: 'bg-purple-100 text-purple-800 border-purple-300',
    barColor: 'bg-purple-500',
    bgHeader: 'from-purple-50/80 via-violet-50/40 to-white'
  }
];

export type StatusFilter = 'all' | 'completed' | 'in_progress' | 'not_started';

export function getDifficultyColor(diff: string): string {
  switch (diff?.toLowerCase()) {
    case 'lead':
      return 'bg-purple-100 text-purple-800 border-purple-300';
    case 'senior':
      return 'bg-rose-100 text-rose-800 border-rose-300';
    case 'middle':
      return 'bg-blue-100 text-blue-800 border-blue-300';
    default:
      return 'bg-emerald-100 text-emerald-800 border-emerald-300';
  }
}
