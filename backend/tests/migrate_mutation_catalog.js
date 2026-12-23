/**
 * Spec 77 §4.6 / T25 (#317): one-shot baseline catalog migration to strict
 * per-mutant break-even representation.
 *
 * Uses the T24 migration plan/helper (`planCatalogMigration`,
 * `writeMigratedShards`) and re-validates every planned chosen mutant with the
 * real TypeScript union validator/decoder before writing. Refuses to write if
 * the plan has failures, any chosen mutant is not lossless, or the strict
 * per-mutant break-even rule is violated. Preserves each shard's newline style
 * (CRLF in a Windows working tree, LF in git/Linux blobs).
 *
 * Cognitive limit: <= 350 lines.
 */
'use strict';

const { validateMutantRepresentation, reconstructMutantContent } =
  require('../dist/services/sandbox/MutantPatchDecoder');
const { loadCatalogInputs } = require('./mutation_representation_catalog');
const { writeMigratedShards } = require('./mutation_representation_tooling');

function verifyPlannedMigration(plan) {
  const failures = [...plan.failures];
  let checked = 0;
  for (const entry of plan.entries) {
    checked++;
    const validation = validateMutantRepresentation(entry.chosenMutant);
    if (!validation.ok || validation.representation !== entry.chosenRepresentation) {
      failures.push(`${entry.label}: chosen representation failed union validation`);
    }
    const decoded = reconstructMutantContent(entry.base, entry.chosenMutant);
    if (!decoded.ok || decoded.content !== entry.canonicalContent) {
      failures.push(`${entry.label}: chosen representation is not byte-identical`);
    }
    if (entry.fullMutant.mutatedContent !== entry.canonicalContent) {
      failures.push(`${entry.label}: full-format equivalent content mismatch`);
    }
    const expected = entry.patchBytes < entry.fullBytes ? 'patch' : 'full';
    if (entry.chosenRepresentation !== expected) {
      failures.push(`${entry.label}: strict per-mutant break-even rule violation`);
    }
    if (entry.chosenBytes > entry.fullBytes) {
      failures.push(`${entry.label}: chosen representation larger than full`);
    }
  }
  return {
    ok: failures.length === 0 && checked === plan.entries.length,
    checked,
    failures
  };
}

function main() {
  const inputs = loadCatalogInputs();
  const proof = verifyPlannedMigration(inputs.plan);
  console.log(
    `T25 migration plan: shards=${inputs.plan.shards.length} mutants=${inputs.plan.entries.length} ` +
    `patch=${inputs.plan.totals.patchChosen} full=${inputs.plan.totals.fullChosen} ` +
    `plannedChanged=${inputs.plan.shards.filter((shard) => shard.changed).length}`
  );
  if (!proof.ok) {
    for (const failure of proof.failures) console.error(`  - ${failure}`);
    throw new Error(`pre-write migration proof failed (${proof.failures.length} failure(s))`);
  }
  if (process.argv.includes('--dry-run')) {
    console.log('Dry run: pre-write migration proof passed; manifests untouched.');
    return;
  }
  const written = writeMigratedShards(inputs.plan, { ok: proof.ok, proofs: proof }, inputs.shardDir);
  console.log(`Migrated shards written: ${written.length}${written.length ? ` (${written.join(', ')})` : ''}`);
}

try {
  main();
} catch (err) {
  console.error(`T25 catalog migration failed: ${err && err.message ? err.message : err}`);
  process.exit(1);
}
