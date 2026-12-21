/**
 * test_catalog_path_resolver.js
 * Verifies that JSON catalog paths are resolved robustly in both source and dist environments.
 */

const assert = require('assert');
const path = require('path');
const fs = require('fs');

console.log('🧪 VERIFYING CATALOG PATH RESOLVER...');

function resolveJsonCatalogPath(filename, mockDirname, mockCwd) {
  const currentDir = mockDirname || __dirname;
  const cwd = mockCwd || process.cwd();

  const candidates = [
    path.resolve(cwd, 'json', filename),
    path.resolve(cwd, '../json', filename),
    path.resolve(currentDir, '../../json', filename),
    path.resolve(currentDir, '../../../json', filename),
    path.resolve(currentDir, '../../../../json', filename),
    path.join('/app/json', filename),
    path.join('/json', filename)
  ];

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {}
  }
  return candidates[0];
}

// 1. Resolve from current repo root
const companyPath = resolveJsonCatalogPath('company_profiles.json');
assert.ok(fs.existsSync(companyPath), `company_profiles.json must be found at ${companyPath}`);
const profiles = JSON.parse(fs.readFileSync(companyPath, 'utf-8'));
assert.ok(Array.isArray(profiles), 'company_profiles.json must be an array');
assert.ok(profiles.some(p => p.id === 'raiffeisen_dgtl'), 'Must contain raiffeisen_dgtl profile');

// 2. Resolve SQL challenges
const sqlPath = resolveJsonCatalogPath('sql_challenges.json');
assert.ok(fs.existsSync(sqlPath), `sql_challenges.json must be found at ${sqlPath}`);
const challenges = JSON.parse(fs.readFileSync(sqlPath, 'utf-8'));
assert.ok(Array.isArray(challenges), 'sql_challenges.json must be an array');
assert.strictEqual(challenges.length, 12, 'Must contain exactly 12 PostgreSQL challenges (5 Raiffeisen + 7 Alfa)');

// 3. Simulate dist/routes directory structure
const repoRoot = path.resolve(__dirname, '..');
const simulatedDistRoutes = path.join(repoRoot, 'dist', 'routes');
const resolvedFromDist = resolveJsonCatalogPath('company_profiles.json', simulatedDistRoutes, repoRoot);
assert.ok(fs.existsSync(resolvedFromDist), `Must resolve correctly when called from dist/routes: ${resolvedFromDist}`);

// 4. Resolve sharded mutation_challenges directory
const mutationDirPath = resolveJsonCatalogPath('mutation_challenges', simulatedDistRoutes, repoRoot);
assert.ok(fs.existsSync(mutationDirPath) && fs.statSync(mutationDirPath).isDirectory(), `mutation_challenges directory must be found at ${mutationDirPath}`);
const shardFiles = fs.readdirSync(mutationDirPath).filter(f => f.endsWith('.json'));
const catalogBaseline = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures', 'mutation_catalog_baseline.json'), 'utf-8')
);
assert.ok(
  shardFiles.length >= catalogBaseline.shardCount,
  `Expected at least ${catalogBaseline.shardCount} mutation shard JSON files in ${mutationDirPath}, found ${shardFiles.length}`
);

console.log('✅ Catalog path resolver verified successfully across all environments.');
