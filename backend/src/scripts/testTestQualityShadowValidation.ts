import assert from 'assert';
import { ChallengeCatalogLoader } from '../services/db/ChallengeCatalogLoader';
import { TestQualityAnalyzerClient } from '../services/sandbox/TestQualityAnalyzerClient';
import { TestQualityFinding } from '../services/sandbox/testQualityTypes';

console.log('========================================================================');
console.log('🧪 SPEC 72 P1b (T04) SHADOW VALIDATION — 42 GOLDEN SUITES');
console.log('========================================================================\n');

interface SourceFile { path: string; content: string; }

const EXPECTED_GOLDEN_SUITES = 42;

function mergeGoldenFiles(files: SourceFile[]): SourceFile[] {
  const byPath = new Map<string, { path: string; content: string }>();
  for (const file of files || []) {
    if (!file || typeof file.path !== 'string') continue;
    byPath.set(file.path, { path: file.path, content: file.content || '' });
  }
  return [...byPath.values()];
}

async function run(): Promise<void> {
  const challenges = ChallengeCatalogLoader.loadMutationChallenges()
    .slice()
    .sort((a, b) => (a.curriculumOrder ?? 0) - (b.curriculumOrder ?? 0));

  assert.ok(challenges.length > 0, 'Mutation challenge catalog must not be empty');
  assert.strictEqual(
    challenges.length,
    EXPECTED_GOLDEN_SUITES,
    `Shadow validation expects ${EXPECTED_GOLDEN_SUITES} mutation katas, got ${challenges.length}`
  );

  const failures: string[] = [];
  const warningCounts = new Map<string, number>();
  let totalWarnings = 0;
  let suitesWithFindings = 0;

  for (const challenge of challenges) {
    assert.ok(
      Array.isArray(challenge.referenceSolutionFiles) && challenge.referenceSolutionFiles.length > 0,
      `Kata ${challenge.id} must carry referenceSolutionFiles for golden shadow validation`
    );
    const goldenFiles = mergeGoldenFiles([
      ...(challenge.workspaceFiles || []),
      ...(challenge.referenceSolutionFiles || [])
    ]);
    const testFiles = goldenFiles.filter((f) => f.path.endsWith('.java'));

    const result = await TestQualityAnalyzerClient.analyze({
      operation: 'analyzeTestQuality',
      files: testFiles
    });
    if (!result.response) {
      failures.push(
        `${challenge.id}: analyzer returned no response (attempts=${JSON.stringify(result.attempts)}, error=${result.error})`
      );
      continue;
    }
    const response = result.response;
    if (!response.ok) {
      failures.push(
        `${challenge.id}: analyzer failed ok=false error=${response.error} parseErrors=${JSON.stringify(response.parseErrors || [])}`
      );
      continue;
    }

    const errors = response.findings.filter((f: TestQualityFinding) => f.severity === 'ERROR');
    const warnings = response.findings.filter((f: TestQualityFinding) => f.severity === 'WARNING');
    if (errors.length > 0) {
      failures.push(
        `${challenge.id}: ${errors.length} ERROR finding(s): ${errors
          .map((f) => `${f.rule}@${f.file}:${f.lineNumber} (${f.snippet})`)
          .join('; ')}`
      );
    }
    if (warnings.length > 0) {
      suitesWithFindings++;
      totalWarnings += warnings.length;
      for (const warning of warnings) {
        warningCounts.set(warning.rule, (warningCounts.get(warning.rule) || 0) + 1);
      }
    }
  }

  if (failures.length > 0) {
    console.error(`❌ Shadow validation found ERROR false positives in ${failures.length} suite(s):`);
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
  }

  console.log(
    `  ✅ All ${EXPECTED_GOLDEN_SUITES} golden suites produced 0 ERROR findings ` +
    `(WARNING findings: ${totalWarnings} across ${suitesWithFindings} suite(s))`
  );
  if (warningCounts.size > 0) {
    console.log('  ℹ️ Shadow WARNING distribution:', JSON.stringify(Object.fromEntries(warningCounts)));
  }
  console.log('\n========================================================================');
  console.log('🎉 SHADOW VALIDATION PASSED; ZERO ERROR FALSE POSITIVES ACROSS 42 GOLDEN SUITES');
  console.log('========================================================================');
}

run().catch((err) => {
  console.error('❌ Shadow validation script failed:', err);
  process.exit(1);
});
