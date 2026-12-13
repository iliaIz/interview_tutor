/**
 * test_challenge_ground_truth_service.js
 * Deterministic :memory: SQLite verification for ChallengeGroundTruthService (Spec 69 T1 / #263).
 */

process.env.DB_PATH = ':memory:';

const assert = require('assert');
const Database = require('better-sqlite3');
const { DEFAULT_REQUIRED_MUTATION_SCORE } = require('@interview-prep/shared');
const { DatabaseBootstrap } = require('../dist/services/db/DatabaseBootstrap');
const { ChallengeGroundTruthService } = require('../dist/services/practice/ChallengeGroundTruthService');

function insertChallenge(memDb, { id, slug, track, manifest }) {
  memDb.prepare(`
    INSERT INTO coding_challenges (
      id, slug, title, category, track, badge, difficulty, target_stack,
      time_limit_minutes, short_description, instructions_markdown, manifest_json, task_code
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    slug,
    manifest.title || id,
    manifest.category || track,
    track,
    manifest.badge || 'Testing',
    manifest.difficulty || 'Senior',
    manifest.targetStack || 'Java 21',
    manifest.timeLimitMinutes || 20,
    manifest.shortDescription || 'Short description',
    manifest.instructionsMarkdown || '# Instructions',
    JSON.stringify(manifest),
    manifest.taskCode || null
  );
}

function insertSubmission(memDb, { id, challengeId, userId, status, score = null, updatedAt }) {
  memDb.prepare(`
    INSERT INTO coding_submissions (
      id, challenge_id, user_id, files_json, active_phase, status, score, evaluation_json, time_spent_seconds, updated_at
    ) VALUES (?, ?, ?, '[]', 1, ?, ?, NULL, 42, ?)
  `).run(id, challengeId, userId, status, score, updatedAt);
}

function runTests() {
  console.log('🧪 Running Spec 69 T1 ChallengeGroundTruthService Contract Suite...');

  const memDb = new Database(':memory:');
  memDb.pragma('foreign_keys = ON');
  DatabaseBootstrap.initSchema(memDb);

  const starterProd = 'public class DiscountCalc { public int calc(int x) { return x; } }';
  const starterTest = 'class DiscountCalcTest { /* weak starter test */ }';
  const refSolutionA = 'class DiscountCalcTest { @Test void killsMutants() { assertEquals(90, calc(100)); } }';
  const refSolutionB = 'class DiscountCalcHelperTest { @Test void edgeCase() { assertThrows(IAE.class, () -> calc(-1)); } }';

  insertChallenge(memDb, {
    id: 'kata_tst_01',
    slug: 'kata-tst-01',
    track: 'testing_mutation',
    manifest: {
      id: 'kata_tst_01',
      slug: 'kata-tst-01',
      title: 'TST-01: Discount Oracle',
      category: 'testing_mutation',
      track: 'testing_mutation',
      curriculumOrder: 13,
      requiredMutationScore: 100,
      workspaceFiles: [
        { path: 'src/main/java/DiscountCalc.java', content: starterProd, readOnly: true },
        { path: 'src/test/java/DiscountCalcTest.java', content: starterTest, readOnly: false }
      ],
      referenceSolutionFiles: [
        { path: 'src/test/java/DiscountCalcTest.java', content: refSolutionA },
        { path: 'src/test/java/DiscountCalcHelperTest.java', content: refSolutionB },
        { path: 'src/test/java/DuplicateTest.java', content: refSolutionA }
      ],
      mutants: [
        {
          id: 'm1',
          name: 'MathMutator',
          description: 'Replaces - with +',
          file: 'src/main/java/DiscountCalc.java',
          line: 1,
          mutatedContent: 'public class DiscountCalc { public int calc(int x) { return x + 10; } }'
        }
      ]
    }
  });

  insertChallenge(memDb, {
    id: 'kata_tst_no_ref',
    slug: 'kata-tst-no-ref',
    track: 'testing_mutation',
    manifest: {
      id: 'kata_tst_no_ref',
      slug: 'kata-tst-no-ref',
      track: 'testing_mutation',
      workspaceFiles: [{ path: 'src/test/java/FooTest.java', content: starterTest }],
      referenceSolutionFiles: []
    }
  });

  insertChallenge(memDb, {
    id: 'kata_tst_default_score',
    slug: 'kata-tst-default-score',
    track: 'testing_mutation',
    manifest: {
      id: 'kata_tst_default_score',
      slug: 'kata-tst-default-score',
      track: 'testing_mutation',
      workspaceFiles: [{ path: 'src/test/java/FooTest.java', content: starterTest }],
      referenceSolutionFiles: [{ path: 'src/test/java/FooTest.java', content: refSolutionA }]
    }
  });

  insertChallenge(memDb, {
    id: 'ch_lld_rate_limiter',
    slug: 'ch-lld-rate-limiter',
    track: 'lld_bigtech',
    manifest: {
      id: 'ch_lld_rate_limiter',
      slug: 'ch-lld-rate-limiter',
      track: 'lld_bigtech',
      workspaceFiles: [{ path: 'src/main/java/Limiter.java', content: starterProd }],
      referenceSolutionFiles: [{ path: 'src/main/java/LimiterSol.java', content: refSolutionA }]
    }
  });

  insertChallenge(memDb, {
    id: 'ch_sql_arena_01',
    slug: 'ch-sql-arena-01',
    track: 'sql_arena',
    manifest: {
      id: 'ch_sql_arena_01',
      slug: 'ch-sql-arena-01',
      track: 'sql_arena',
      workspaceFiles: [],
      referenceSolutionFiles: [{ path: 'solution.sql', content: 'SELECT 1;' }]
    }
  });

  // Submissions for multi-tenant isolation & status resolution
  insertSubmission(memDb, {
    id: 'sub_kata_tst_01_user_a',
    challengeId: 'kata_tst_01',
    userId: 'user_a',
    status: 'PASSED',
    score: 100,
    updatedAt: '2026-12-13T10:00:00.000Z'
  });
  insertSubmission(memDb, {
    id: 'sub_kata_tst_01_user_failed_old',
    challengeId: 'kata_tst_01',
    userId: 'user_failed',
    status: 'DRAFT',
    score: null,
    updatedAt: '2026-12-13T09:00:00.000Z'
  });
  insertSubmission(memDb, {
    id: 'sub_kata_tst_01_user_failed_new',
    challengeId: 'kata_tst_01',
    userId: 'user_failed',
    status: 'FAILED',
    score: 40,
    updatedAt: '2026-12-13T10:05:00.000Z'
  });
  insertSubmission(memDb, {
    id: 'sub_kata_tst_01_user_draft',
    challengeId: 'kata_tst_01',
    userId: 'user_draft',
    status: 'DRAFT',
    score: null,
    updatedAt: '2026-12-13T10:00:00.000Z'
  });

  const service = new ChallengeGroundTruthService(memDb, () => []);

  // 1. NOT_FOUND
  assert.deepStrictEqual(
    service.inspect('unknown-kata', 'user_a', { disclosureIntent: 'internal_verification' }),
    { available: false, reason: 'NOT_FOUND' }
  );

  // 2. Non-testing_mutation tracks gated out
  assert.deepStrictEqual(
    service.inspect('ch_lld_rate_limiter', 'user_a', { disclosureIntent: 'user_explicitly_requested_solution' }),
    { available: false, reason: 'NOT_TESTING_MUTATION' }
  );
  assert.deepStrictEqual(
    service.inspect('ch_sql_arena_01', 'user_a', { disclosureIntent: 'internal_verification' }),
    { available: false, reason: 'NOT_TESTING_MUTATION' }
  );

  // 3. Missing referenceSolutionFiles
  assert.deepStrictEqual(
    service.inspect('kata_tst_no_ref', 'user_a', { disclosureIntent: 'internal_verification' }),
    { available: false, reason: 'NO_REFERENCE_SOLUTION' }
  );

  // 4. getTargetSolutions excludes starter workspaceFiles and deduplicates referenceSolutionFiles
  const targetById = service.getTargetSolutions('kata_tst_01');
  const targetBySlug = service.getTargetSolutions('kata-tst-01');
  assert.deepStrictEqual(targetById, [refSolutionA, refSolutionB]);
  assert.deepStrictEqual(targetBySlug, [refSolutionA, refSolutionB]);
  assert.ok(!targetById.includes(starterTest), 'workspaceFiles starter test must NEVER leak into targetSolutions');
  assert.ok(!targetById.includes(starterProd), 'workspaceFiles prod code must NEVER leak into targetSolutions');

  // 5. Tenant isolation & getSubmissionStatus
  assert.strictEqual(service.getSubmissionStatus('kata-tst-01', 'user_a'), 'PASSED');
  assert.strictEqual(service.getSubmissionStatus('kata-tst-01', 'user_b'), 'NOT_STARTED');
  assert.strictEqual(service.getSubmissionStatus('kata-tst-01', 'user_failed'), 'FAILED');
  assert.strictEqual(service.getSubmissionStatus('kata-tst-01', 'user_draft'), 'IN_PROGRESS');

  const userBInternal = service.inspect('kata-tst-01', 'user_b', { disclosureIntent: 'internal_verification' });
  assert.strictEqual(userBInternal.available, true);
  assert.strictEqual(userBInternal.challengeStatus, 'NOT_STARTED');
  assert.strictEqual(userBInternal.disclosurePolicy, 'INTERNAL_ONLY');

  // 6. Full disclosurePolicy matrix across disclosureIntent x challengeStatus
  const allIntents = [
    'internal_verification',
    'hint_pattern',
    'user_explicitly_requested_solution',
    'post_solve_review'
  ];
  const usersByStatus = [
    { userId: 'user_b', expectedStatus: 'NOT_STARTED' },
    { userId: 'user_failed', expectedStatus: 'FAILED' },
    { userId: 'user_draft', expectedStatus: 'IN_PROGRESS' },
    { userId: 'user_a', expectedStatus: 'PASSED' }
  ];

  for (const { userId, expectedStatus } of usersByStatus) {
    for (const disclosureIntent of allIntents) {
      const res = service.inspect('kata_tst_01', userId, { disclosureIntent });
      assert.strictEqual(res.available, true);
      assert.strictEqual(res.challengeId, 'kata_tst_01');
      assert.strictEqual(res.challengeStatus, expectedStatus);
      const expectedPolicy =
        expectedStatus === 'PASSED' || disclosureIntent === 'user_explicitly_requested_solution'
          ? 'ALLOW_FULL_DISCLOSURE'
          : 'INTERNAL_ONLY';
      assert.strictEqual(
        res.disclosurePolicy,
        expectedPolicy,
        `Policy mismatch for status=${expectedStatus}, intent=${disclosureIntent}`
      );
      assert.ok(res.directive.includes(expectedPolicy), 'Directive must reflect disclosurePolicy');
      assert.strictEqual(res.requiredMutationScore, 100);
      assert.strictEqual(res.curriculumOrder, 13);
      assert.strictEqual(res.referenceSolutionFiles.length, 3);
      assert.strictEqual(res.mutants.length, 1);
      assert.strictEqual(res.mutants[0].id, 'm1');
    }
  }

  // 7. includeMutants: false omits mutants; default requiredMutationScore fallback
  const noMutantsRes = service.inspect('kata_tst_default_score', 'user_b', {
    disclosureIntent: 'hint_pattern',
    includeMutants: false
  });
  assert.strictEqual(noMutantsRes.available, true);
  assert.strictEqual(noMutantsRes.requiredMutationScore, DEFAULT_REQUIRED_MUTATION_SCORE);
  assert.strictEqual('mutants' in noMutantsRes, false, 'includeMutants=false must omit mutants property');
  assert.strictEqual(noMutantsRes.mutants, undefined);

  // 8. Static convenience wrappers & fallback catalog loader
  const staticInspect = ChallengeGroundTruthService.inspect(
    'kata-tst-01',
    'user_a',
    { disclosureIntent: 'post_solve_review' },
    memDb
  );
  assert.strictEqual(staticInspect.available, true);
  assert.strictEqual(staticInspect.disclosurePolicy, 'ALLOW_FULL_DISCLOSURE');
  assert.deepStrictEqual(ChallengeGroundTruthService.getTargetSolutions('kata_tst_01', memDb), [refSolutionA, refSolutionB]);
  assert.strictEqual(ChallengeGroundTruthService.getSubmissionStatus('kata-tst-01', 'user_b', memDb), 'NOT_STARTED');

  const fallbackService = new ChallengeGroundTruthService(memDb, () => [
    {
      id: 'kata_fallback_only',
      slug: 'kata-fallback-only',
      title: 'Fallback Kata',
      category: 'testing_mutation',
      track: 'testing_mutation',
      badge: 'Testing',
      difficulty: 'Middle',
      shortDescription: 'Fallback',
      instructionsMarkdown: 'Fallback',
      workspaceFiles: [{ path: 'src/test/java/StarterTest.java', content: starterTest }],
      referenceSolutionFiles: [{ path: 'src/test/java/GoldenTest.java', content: refSolutionA }],
      mutants: []
    }
  ]);
  const fallbackRes = fallbackService.inspect('kata-fallback-only', 'user_b', {
    disclosureIntent: 'internal_verification'
  });
  assert.strictEqual(fallbackRes.available, true);
  assert.strictEqual(fallbackRes.challengeId, 'kata_fallback_only');
  assert.deepStrictEqual(fallbackService.getTargetSolutions('kata-fallback-only'), [refSolutionA]);

  memDb.close();
  console.log('✅ All Spec 69 T1 ChallengeGroundTruthService tests passed!');
}

runTests();
