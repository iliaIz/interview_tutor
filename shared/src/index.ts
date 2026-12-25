export * from './schemas/manifest';
export * from './schemas/refactoringManifest';
export * from './schemas/designPatternManifest';
export * from './schemas/codingChallenge';
export * from './schemas/assertionProbe';
export * from './schemas/refactorResilienceProbe';
// Explicit re-export: the CJS barrel's `export *` is not statically analyzable by
// Node's cjs-module-lexer, so ESM consumers (tsx frontend tests) cannot import this name.
export { DEFAULT_REQUIRED_MUTATION_SCORE, findSemanticClassificationViolations } from './schemas/codingChallenge';
export * from './catalog/catalogMeta';
export { resolveCatalogMeta, CATALOG_TIERS, CATALOG_CAPABILITY_TIERS } from './catalog/catalogMeta';
export * from './schemas/telemetry';
export * from './schemas/voiceEvents';
export type {
  WhiteboardSpoilerShieldMeta,
  WhiteboardUpdatePayload,
  WhiteboardPayload
} from './schemas/voiceEvents';
export * from './schemas/hrSimulator';
export * from './schemas/sqlChallenge';
export * from './schemas/companyProfile';
export * from './schemas/tutorContext';
export {
  TutorAstViolationSchema,
  TutorEvaluationReportSummarySchema,
  TutorMutationTelemetrySchema
} from './schemas/tutorContext';
export * from './schemas/tutorNormalizer';
export * from './schemas/tutorPracticeNormalizer';
export * from './schemas/tutorIncidentsNormalizer';
export * from './utils/utcTimestamp';
export * from './validation/celEvaluator';
export * from './validation/invariantEngine';
export { evaluateCel } from './validation/celEvaluator';
export { validateInvariants } from './validation/invariantEngine';
export {
  DEFAULT_SOCRATIC_COMPANY_CHIPS,
  normalizeSqlArenaContext,
  normalizeCompanyContext,
  normalizeSystemDesignContext
} from './schemas/tutorNormalizer';
export { normalizePracticeContext } from './schemas/tutorPracticeNormalizer';
export { normalizeIncidentsContext } from './schemas/tutorIncidentsNormalizer';
export { Value } from '@sinclair/typebox/value';
export { Type } from '@sinclair/typebox';

export type SessionType =
  | 'interview'
  | 'tutor'
  | 'system_design'
  | 'incident'
  | 'hr_simulation'
  | 'hr_micro_drill'
  | 'hr_tutor';

export function isHrSessionType(sessionType: string | undefined): sessionType is 'hr_simulation' | 'hr_micro_drill' | 'hr_tutor' {
  return sessionType === 'hr_simulation' || sessionType === 'hr_micro_drill' || sessionType === 'hr_tutor';
}

export function isHrPersonaId(persona: string | undefined): persona is import('./schemas/hrSimulator').HrPersonaId {
  return (
    persona === 'friendly_sourcer' ||
    persona === 'bank_compliance_officer' ||
    persona === 'behavioral_conflict_hunter' ||
    persona === 'mentor_coach'
  );
}
