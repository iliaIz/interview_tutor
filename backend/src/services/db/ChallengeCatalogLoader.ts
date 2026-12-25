import fs from 'fs';
import path from 'path';
import {
  ChallengeMutantSchema,
  CodingChallenge,
  CodingChallengeSchema,
  Value,
  findSemanticClassificationViolations,
  resolveCatalogMeta
} from '@interview-prep/shared';
import { resolveJsonCatalogPath } from '../../utils/pathResolver';

/**
 * ChallengeCatalogLoader.ts
 * Loads and TypeBox-validates externalized JSON catalogs from root json/ using resolveJsonCatalogPath.
 * Cognitive bounding limit: <= 140 lines.
 */

export interface LoadedChallengeCatalogs {
  base: CodingChallenge[];
  additionalLld: CodingChallenge[];
  mutation: CodingChallenge[];
  machineCoding: CodingChallenge[];
  refactoring: CodingChallenge[];
  designPatterns: CodingChallenge[];
  all: CodingChallenge[];
}

export interface MutationCatalogSummary {
  totalChallenges: number;
  shardCount: number;
  tiers: Record<string, number>;
  archetypes: Array<{ id: string; count: number }>;
  capabilityTiers: Record<string, number>;
  taskCode: { prefix: 'TST'; first: string; last: string; contiguous: boolean };
  curriculumOrder: { first: number; last: number; contiguous: boolean };
}

export function deriveMutationCatalogSummary(
  challenges: CodingChallenge[],
  shardCount: number
): MutationCatalogSummary {
  const tiers: Record<string, number> = {};
  const capabilityTiers: Record<string, number> = {};
  const archetypeCounts = new Map<string, number>();

  for (const challenge of challenges) {
    const meta = resolveCatalogMeta(challenge);
    tiers[meta.catalogTier] = (tiers[meta.catalogTier] || 0) + 1;
    capabilityTiers[meta.capabilityTier] = (capabilityTiers[meta.capabilityTier] || 0) + 1;
    archetypeCounts.set(meta.archetype, (archetypeCounts.get(meta.archetype) || 0) + 1);
  }

  const sorted = [...challenges].sort(
    (a, b) => (a.curriculumOrder ?? Number.MAX_SAFE_INTEGER) - (b.curriculumOrder ?? Number.MAX_SAFE_INTEGER)
  );
  const orders = sorted.map((c) => c.curriculumOrder);
  const orderContiguous = sorted.length > 0 && orders.every((order, i) => order === i + 1);
  const taskCodeOf = (challenge: CodingChallenge, index: number): string => {
    const order = typeof challenge.curriculumOrder === 'number' ? challenge.curriculumOrder : index + 1;
    return challenge.taskCode || `TST-${String(order).padStart(2, '0')}`;
  };
  const codes = sorted.map((c, i) => taskCodeOf(c, i));
  const codesContiguous = sorted.length > 0 && codes.every((code, i) => code === `TST-${String(i + 1).padStart(2, '0')}`);

  return {
    totalChallenges: challenges.length,
    shardCount,
    tiers,
    archetypes: [...archetypeCounts.entries()]
      .map(([id, count]) => ({ id, count }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    capabilityTiers,
    taskCode: {
      prefix: 'TST',
      first: codes[0] || '',
      last: codes[codes.length - 1] || '',
      contiguous: codesContiguous && orderContiguous
    },
    curriculumOrder: {
      first: orders[0] ?? 0,
      last: orders[orders.length - 1] ?? 0,
      contiguous: orderContiguous
    }
  };
}

export class ChallengeCatalogLoader {
  /**
   * Resolves a catalog JSON filename, optionally preferring an explicit catalogDir override.
   */
  public static resolveCatalogFile(filename: string, catalogDir?: string): string {
    if (catalogDir) {
      const customPath = path.resolve(catalogDir, filename);
      if (fs.existsSync(customPath)) {
        return customPath;
      }
    }
    return resolveJsonCatalogPath(filename);
  }

  /**
   * Loads an arbitrary JSON array catalog without CodingChallengeSchema validation.
   */
  public static loadJsonCatalogArray<T = any>(filename: string, catalogDir?: string): T[] | null {
    const filePath = ChallengeCatalogLoader.resolveCatalogFile(filename, catalogDir);
    if (!fs.existsSync(filePath)) {
      return null;
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      throw new Error(`[CATALOG_FORMAT_ERROR] Expected JSON array in ${filename} (${filePath})`);
    }
    return parsed as T[];
  }

  private static parseAndValidateCatalogFile(filePath: string, label: string): CodingChallenge[] {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      throw new Error(`[CATALOG_SCHEMA_ERROR] ${label} root must be a JSON array`);
    }

    for (const item of parsed) {
      if (!Value.Check(CodingChallengeSchema, item)) {
        // Spec 81 §4.1: semantic_v2 mutants must carry non-empty classification fields.
        const semanticViolations = findSemanticClassificationViolations(item);
        if (semanticViolations.length > 0) {
          const first = semanticViolations[0];
          throw new Error(
            `[CATALOG_SCHEMA_ERROR] SEMANTIC_CLASSIFICATION_INVALID: kata '${first.kataId}' mutant '${first.mutantId}' field '${first.field}' must be a non-empty string (${label})`
          );
        }
        // Spec 77 §4.1: malformed mutant union/versioning fails with PATCH_FORMAT_INVALID.
        if (Array.isArray(item?.mutants)) {
          for (const mutant of item.mutants) {
            if (!Value.Check(ChallengeMutantSchema, mutant)) {
              const mutantErr = Value.Errors(ChallengeMutantSchema, mutant).First();
              throw new Error(
                `PATCH_FORMAT_INVALID: invalid mutant '${mutant?.id ?? 'unknown'}' in '${item?.id ?? 'unknown'}' (${label}) at ${mutantErr?.path ?? ''}: ${mutantErr?.message ?? 'validation failed'}`
              );
            }
          }
        }
        const firstErr = Value.Errors(CodingChallengeSchema, item).First();
        throw new Error(
          `[CATALOG_SCHEMA_ERROR] Invalid challenge '${item?.id ?? 'unknown'}' in ${label} at ${firstErr?.path ?? ''}: ${firstErr?.message ?? 'validation failed'}`
        );
      }
    }
    return parsed as CodingChallenge[];
  }

  /**
   * Loads and strictly validates a CodingChallenge[] JSON file against CodingChallengeSchema.
   */
  public static loadValidatedCatalog(filename: string, catalogDir?: string): CodingChallenge[] {
    const filePath = ChallengeCatalogLoader.resolveCatalogFile(filename, catalogDir);
    if (!fs.existsSync(filePath)) {
      console.warn(`⚠️ [ChallengeCatalogLoader] Catalog file not found: ${filePath}`);
      return [];
    }
    return ChallengeCatalogLoader.parseAndValidateCatalogFile(filePath, filename);
  }

  public static loadBaseChallenges(catalogDir?: string): CodingChallenge[] {
    return ChallengeCatalogLoader.loadValidatedCatalog('base_challenges.json', catalogDir);
  }

  public static loadAdditionalLldChallenges(catalogDir?: string): CodingChallenge[] {
    return ChallengeCatalogLoader.loadValidatedCatalog('additional_lld_challenges.json', catalogDir);
  }

  /**
   * Loads, filename-sorts, and TypeBox-validates all modular mutation shards under json/mutation_challenges/*.json.
   */
  private static loadMutationChallengesWithShardCount(catalogDir?: string): {
    challenges: CodingChallenge[];
    shardCount: number;
  } {
    const dirPath = ChallengeCatalogLoader.resolveCatalogFile('mutation_challenges', catalogDir);
    if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
      console.warn(`⚠️ [ChallengeCatalogLoader] Mutation catalog directory not found: ${dirPath}`);
      return { challenges: [], shardCount: 0 };
    }

    const shardFiles = fs
      .readdirSync(dirPath)
      .filter((name) => name.endsWith('.json'))
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    if (shardFiles.length === 0) {
      throw new Error(`[CATALOG_SCHEMA_ERROR] No JSON shard files found in ${dirPath}`);
    }

    const combined: CodingChallenge[] = [];
    for (const shardFile of shardFiles) {
      const shardPath = path.join(dirPath, shardFile);
      combined.push(...ChallengeCatalogLoader.parseAndValidateCatalogFile(shardPath, `mutation_challenges/${shardFile}`));
    }
    // Resolve effective metadata during load so unknown IDs without metadata fail validation.
    for (const challenge of combined) {
      resolveCatalogMeta(challenge);
    }
    return { challenges: combined, shardCount: shardFiles.length };
  }

  public static loadMutationChallenges(catalogDir?: string): CodingChallenge[] {
    return ChallengeCatalogLoader.loadMutationChallengesWithShardCount(catalogDir).challenges;
  }

  public static loadMutationCatalogSummary(catalogDir?: string): MutationCatalogSummary {
    const { challenges, shardCount } = ChallengeCatalogLoader.loadMutationChallengesWithShardCount(catalogDir);
    return deriveMutationCatalogSummary(challenges, shardCount);
  }

  public static loadMachineCodingChallenges(catalogDir?: string): CodingChallenge[] {
    return ChallengeCatalogLoader.loadValidatedCatalog('machine_coding_challenges.json', catalogDir);
  }

  public static loadRefactoringChallenges(catalogDir?: string): CodingChallenge[] {
    return ChallengeCatalogLoader.loadValidatedCatalog('refactoring_challenges.json', catalogDir);
  }

  public static loadDesignPatternChallenges(catalogDir?: string): CodingChallenge[] {
    return ChallengeCatalogLoader.loadValidatedCatalog('design_patterns_challenges.json', catalogDir);
  }

  /**
   * Returns the 62 legacy seeded coding & mutation katas (7 base + 13 additional LLD + 42 mutation).
   */
  public static loadLegacySeededChallenges(catalogDir?: string): CodingChallenge[] {
    return [
      ...ChallengeCatalogLoader.loadBaseChallenges(catalogDir),
      ...ChallengeCatalogLoader.loadAdditionalLldChallenges(catalogDir),
      ...ChallengeCatalogLoader.loadMutationChallenges(catalogDir)
    ];
  }
}

/**
 * Loads and TypeBox-validates all coding challenge JSON catalogs in a single pass.
 */
export function loadCodingChallengeCatalogs(catalogDir?: string): LoadedChallengeCatalogs {
  const base = ChallengeCatalogLoader.loadBaseChallenges(catalogDir);
  const additionalLld = ChallengeCatalogLoader.loadAdditionalLldChallenges(catalogDir);
  const mutation = ChallengeCatalogLoader.loadMutationChallenges(catalogDir);
  const machineCoding = ChallengeCatalogLoader.loadMachineCodingChallenges(catalogDir);
  const refactoring = ChallengeCatalogLoader.loadRefactoringChallenges(catalogDir);
  const designPatterns = ChallengeCatalogLoader.loadDesignPatternChallenges(catalogDir);

  return {
    base,
    additionalLld,
    mutation,
    machineCoding,
    refactoring,
    designPatterns,
    all: [...base, ...additionalLld, ...mutation, ...machineCoding, ...refactoring, ...designPatterns]
  };
}
