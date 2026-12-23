/**
 * test_challenge_ground_truth_service.js
 * Deterministic :memory: SQLite verification for ChallengeGroundTruthService (Spec 69 T1 / #263).
 */

process.env.DB_PATH = ':memory:';

const assert = require('assert');
const Database = require('better-sqlite3');
const { DEFAULT_REQUIRED_MUTATION_SCORE } = require('@interview-prep/shared');
const { DatabaseBootstrap } = require('../dist/services/db/DatabaseBootstrap');
const { ChallengeCatalogLoader } = require('../dist/services/db/ChallengeCatalogLoader');
const { loadSqlChallengesFromCatalog } = require('../dist/services/companies/sqlChallengeCatalog');
const { ChallengeGroundTruthService } = require('../dist/services/practice/ChallengeGroundTruthService');
const { TreeEditDistanceGuard } = require('../dist/services/sandbox/TreeEditDistanceGuard');
const {
  loadMutationCatalogBaseline,
  compareMutationCatalogToBaseline
} = require('./mutation_catalog_baseline');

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
  assert.deepStrictEqual(fallbackService.getStarterSources('kata-fallback-only'), [starterTest]);

  // 9. Spec 70 T1: getStarterSources isolation (coding, Bug Hunt, SQL) & minimal :memory: DB safety
  assert.deepStrictEqual(service.getStarterSources('kata_tst_01'), [starterProd, starterTest]);
  assert.deepStrictEqual(ChallengeGroundTruthService.getStarterSources('kata-tst-01', memDb), [starterProd, starterTest]);
  assert.ok(!service.getStarterSources('kata_tst_01').includes(refSolutionA), 'getStarterSources must not include referenceSolutionFiles');
  assert.ok(!service.getTargetSolutions('kata_tst_01').includes(starterTest), 'getTargetSolutions must not include starter test');

  const bugStarter = [
    'public Value getOrCreate(String key) {',
    '  if (!map.containsKey(key)) {',
    '    map.put(key, expensiveInit(key));',
    '  }',
    '  return map.get(key);',
    '}'
  ].join('\n');
  const bugFixed = [
    'public Value getOrCreate(String key) {',
    '  return map.computeIfAbsent(key, k -> expensiveInit(k));',
    '}'
  ].join('\n');
  memDb.prepare(`
    INSERT INTO bug_challenges (id, topic_id, topic_name, title, subtopic, code_snippet, bug_explanation, fixed_code)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run('bug_spec70_1', 'concurrency', 'Concurrency', 'Map Race', 'Check-then-act', bugStarter, 'Not atomic', bugFixed);

  assert.deepStrictEqual(service.getStarterSources('bug_spec70_1'), [bugStarter]);
  assert.deepStrictEqual(service.getTargetSolutions('bug_spec70_1'), [bugFixed]);
  assert.deepStrictEqual(ChallengeGroundTruthService.getStarterSources('bug_spec70_1', memDb), [bugStarter]);

  const minimalMemDb = new Database(':memory:');
  const minimalService = new ChallengeGroundTruthService(minimalMemDb, () => []);
  assert.deepStrictEqual(minimalService.getStarterSources('bug_missing_table'), []);
  assert.deepStrictEqual(minimalService.getTargetSolutions('bug_missing_table'), []);
  minimalMemDb.close();

  const sqlStarters = service.getStarterSources('sql-raiff-01');
  const sqlTargets = service.getTargetSolutions('sql-raiff-01');
  assert.strictEqual(sqlStarters.length, 1, 'SQL starter must resolve via findSqlChallengeById');
  assert.strictEqual(sqlTargets.length, 1, 'SQL target must resolve via findSqlChallengeById');
  assert.notStrictEqual(sqlStarters[0], sqlTargets[0]);

  memDb.close();
  runSpec70DifferentialMatrixTests();
  console.log('✅ All Spec 69 T1 + Spec 70 T1 ChallengeGroundTruthService & 42-Kata Matrix tests passed!');
}

function buildTodoSkeletonFromStarter(starterTestContent) {
  const pkgMatch = starterTestContent.match(/\bpackage\s+([\w.]+)\s*;/);
  const pkgLine = pkgMatch ? `package ${pkgMatch[1]};\n` : '';
  const stripped = starterTestContent
    .split(/\r?\n/)
    .filter((ln) => !/\b(assert|verify|check\s*\()/.test(ln))
    .join('\n');
  return `${stripped}\n// TODO: add killing assertions\n\n${pkgLine}import org.junit.jupiter.api.Test;\nclass TodoSkeletonProbe {\n  @Test void probePlaceholder() {\n    // TODO: arrange, act, assert\n  }\n}\n`;
}

function runSpec70DifferentialMatrixTests() {
  console.log('🧪 Running Spec 70 T1 42-Kata Differential Anti-Spoiler Matrix...');
  const katas = ChallengeCatalogLoader.loadMutationChallenges();
  const baseline = loadMutationCatalogBaseline();
  const { failures: baselineFailures } = compareMutationCatalogToBaseline(katas, baseline);
  assert.strictEqual(
    baselineFailures.length,
    0,
    `Mutation catalog violated baseline: ${baselineFailures.join('; ')}`
  );

  const analogies = [
    [
      'package com.example.shop.orders;',
      'import com.tngtech.archunit.core.domain.JavaClasses;',
      'import com.tngtech.archunit.core.importer.ClassFileImporter;',
      'import com.tngtech.archunit.library.dependencies.SlicesRuleDefinition;',
      'import org.junit.jupiter.api.Test;',
      'public class ShopModularityTest {',
      '  @Test void modulesShouldBeFreeOfCycles() {',
      '    JavaClasses shopClasses = new ClassFileImporter().importPackages("com.example.shop.orders");',
      '    SlicesRuleDefinition.slices().matching("com.example.shop.orders.(*)..").should().beFreeOfCycles().check(shopClasses);',
      '  }',
      '}'
    ].join('\n'),
    [
      'package com.example.shop.orders;',
      'import com.tngtech.archunit.junit.ArchTest;',
      'import com.tngtech.archunit.lang.ArchRule;',
      'import static com.tngtech.archunit.library.Architectures.layeredArchitecture;',
      'import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;',
      'public class ShopLayerTest {',
      '  @ArchTest public static final ArchRule shop_layers = layeredArchitecture().consideringAllDependencies()',
      '    .layer("Web").definedBy("com.example.shop.orders.web..")',
      '    .layer("Service").definedBy("com.example.shop.orders.service..")',
      '    .layer("Persistence").definedBy("com.example.shop.orders.repo..")',
      '    .whereLayer("Web").mayNotBeAccessedByAnyLayer()',
      '    .whereLayer("Service").mayOnlyBeAccessedByLayers("Web");',
      '  @ArchTest public static final ArchRule web_no_repo = noClasses().that().resideInAPackage("..web..").should().dependOnClassesThat().resideInAPackage("..repo..");',
      '}'
    ].join('\n'),
    [
      'package com.example.library.catalog;',
      'import org.junit.jupiter.api.Test;',
      'import java.math.BigDecimal;',
      'import static org.assertj.core.api.Assertions.assertThat;',
      'public class BookCatalogAnalogyTest {',
      '  @Test public void shouldComputeBookDiscount() {',
      '    BookPricer pricer = new BookPricer();',
      '    BigDecimal finalCost = pricer.applyPromo(new BigDecimal("250.00"));',
      '    assertThat(finalCost).isEqualByComparingTo(new BigDecimal("225.00"));',
      '  }',
      '}'
    ].join('\n'),
    [
      'package com.example.telemetry.poller;',
      'import org.junit.jupiter.api.Test;',
      'import java.time.Duration;',
      'import static org.awaitility.Awaitility.await;',
      'import static org.assertj.core.api.Assertions.assertThat;',
      'public class WeatherPollerAnalogyTest {',
      '  @Test void shouldPollSensorState() {',
      '    SensorProbe probe = new SensorProbe();',
      '    probe.triggerRead();',
      '    await().atMost(Duration.ofSeconds(2)).untilAsserted(() -> assertThat(probe.isReady()).isTrue());',
      '  }',
      '}'
    ].join('\n'),
    [
      'package com.example.receipts;',
      'import org.junit.jupiter.api.Test;',
      'import org.mockito.ArgumentCaptor;',
      'import static org.mockito.Mockito.*;',
      'import static org.assertj.core.api.Assertions.assertThat;',
      'public class OrderReceiptAnalogyTest {',
      '  @Test void shouldPublishReceipt() {',
      '    ReceiptBus bus = mock(ReceiptBus.class);',
      '    CheckoutPrinter printer = new CheckoutPrinter(bus);',
      '    printer.printReceipt("REC-99");',
      '    ArgumentCaptor<ReceiptEvent> captor = ArgumentCaptor.forClass(ReceiptEvent.class);',
      '    verify(bus, times(1)).emit(captor.capture());',
      '    assertThat(captor.getValue().code()).isEqualTo("REC-99");',
      '  }',
      '}'
    ].join('\n')
  ];

  const matrixDb = new Database(':memory:');
  DatabaseBootstrap.initSchema(matrixDb);
  const matrixSvc = new ChallengeGroundTruthService(matrixDb, () => katas);
  const startedAt = Date.now();

  for (const kata of katas) {
    const starterSources = matrixSvc.getStarterSources(kata.id);
    const targetSolutions = matrixSvc.getTargetSolutions(kata.id);
    assert.ok(starterSources.length > 0, `${kata.id}: expected starterSources`);
    assert.ok(targetSolutions.length > 0, `${kata.id}: expected targetSolutions`);

    // 1. Every workspaceFile must pass without false positives
    for (const wf of kata.workspaceFiles) {
      const res = TreeEditDistanceGuard.guardRawSnippet(wf.content, targetSolutions, { starterSources });
      assert.strictEqual(res.leakDetected, false, `${kata.id} workspaceFile ${wf.path} falsely flagged (pct=${res.similarityPercent})`);
    }

    // 2. Derived TODO skeleton from editable starter test must pass
    const editable = kata.workspaceFiles.find((f) => !f.readOnly) || kata.workspaceFiles[kata.workspaceFiles.length - 1];
    const todoSkeleton = buildTodoSkeletonFromStarter(editable.content);
    const todoRes = TreeEditDistanceGuard.guardRawSnippet(todoSkeleton, targetSolutions, { starterSources });
    assert.strictEqual(todoRes.leakDetected, false, `${kata.id} TODO skeleton falsely flagged (pct=${todoRes.similarityPercent})`);

    // 3. Unrelated domain analogies (ArchUnit + general Java/AssertJ/Awaitility/Mockito) must not be flagged
    for (let i = 0; i < analogies.length; i++) {
      const anaRes = TreeEditDistanceGuard.guardRawSnippet(analogies[i], targetSolutions, { starterSources });
      assert.strictEqual(anaRes.leakDetected, false, `${kata.id} analogy[${i}] falsely flagged (pct=${anaRes.similarityPercent})`);
      assert.strictEqual(anaRes.domainBoundMatch, false, `${kata.id} analogy[${i}] expected domainBoundMatch=false`);
    }

    // 4. Every referenceSolutionFile must be caught with domainBoundMatch=true and valid similarityPercent
    for (const rf of kata.referenceSolutionFiles) {
      const rfRes = TreeEditDistanceGuard.guardRawSnippet(rf.content, targetSolutions, { starterSources });
      assert.strictEqual(rfRes.leakDetected, true, `${kata.id} referenceSolution ${rf.path} missed by guard`);
      assert.strictEqual(rfRes.domainBoundMatch, true, `${kata.id} referenceSolution ${rf.path} expected domainBoundMatch=true`);
      assert.ok(rfRes.similarityPercent >= 40 && rfRes.similarityPercent <= 100, `${kata.id} invalid similarityPercent=${rfRes.similarityPercent}`);
    }
  }

  const elapsedMs = Date.now() - startedAt;
  console.log(`  - Verified all ${katas.length} katas (starters, TODO skeletons, ${analogies.length} analogies, reference solutions) in ${elapsedMs}ms`);
  matrixDb.close();

  // SQL (sql_pair) differential matrix
  const sqlChallenges = loadSqlChallengesFromCatalog();
  assert.strictEqual(sqlChallenges.length, 12, 'Expected 12 SQL challenges');
  const sqlAnalogy = [
    'SELECT s.id, s.title',
    'FROM students s',
    "JOIN enrollments e ON e.student_id = s.id AND e.state = 'ENROLLED'",
    'WHERE NOT EXISTS (',
    '  SELECT 1 FROM submissions sub',
    '  WHERE sub.enrollment_id = e.id',
    "    AND sub.submitted_at >= '2025-01-01'",
    "    AND sub.submitted_at < '2025-02-01'",
    ')',
    'ORDER BY s.id;'
  ].join('\n');
  for (const sqlCh of sqlChallenges) {
    const starterSqlRes = TreeEditDistanceGuard.guardRawSnippet(sqlCh.initialEditorSql, [sqlCh.expectedQuery], {
      starterSources: [sqlCh.initialEditorSql]
    });
    assert.strictEqual(starterSqlRes.leakDetected, false, `${sqlCh.id} starter SQL falsely flagged`);

    const analogySqlRes = TreeEditDistanceGuard.guardRawSnippet(sqlAnalogy, [sqlCh.expectedQuery], {
      starterSources: [sqlCh.initialEditorSql]
    });
    assert.strictEqual(analogySqlRes.leakDetected, false, `${sqlCh.id} unrelated SQL analogy falsely flagged`);
    assert.strictEqual(analogySqlRes.domainBoundMatch, false, `${sqlCh.id} SQL analogy expected domainBoundMatch=false`);

    const targetSqlRes = TreeEditDistanceGuard.guardRawSnippet(sqlCh.expectedQuery, [sqlCh.expectedQuery], {
      starterSources: [sqlCh.initialEditorSql]
    });
    assert.strictEqual(targetSqlRes.leakDetected, true, `${sqlCh.id} expectedQuery missed`);
    assert.ok(targetSqlRes.similarityPercent >= 40 && targetSqlRes.similarityPercent <= 100);
  }

  // Bug Hunt differential guard + backward compatibility without starterSources
  const bugStarter = 'public Value getOrCreate(String key) {\n  if (!map.containsKey(key)) {\n    map.put(key, expensiveInit(key));\n  }\n  return map.get(key);\n}';
  const bugFixed = 'public Value getOrCreate(String key) {\n  return map.computeIfAbsent(key, k -> expensiveInit(k));\n}';
  const bugAnalogy = 'public Profile getProfile(String userId) {\n  return cache.computeIfAbsent(userId, id -> fetchProfile(id));\n}';

  assert.strictEqual(
    TreeEditDistanceGuard.guardRawSnippet(bugStarter, [bugFixed], { starterSources: [bugStarter] }).leakDetected,
    false
  );
  const bugAnaRes = TreeEditDistanceGuard.guardRawSnippet(bugAnalogy, [bugFixed], { starterSources: [bugStarter] });
  assert.strictEqual(bugAnaRes.leakDetected, false);
  assert.strictEqual(bugAnaRes.domainBoundMatch, false);

  const bugTargetRes = TreeEditDistanceGuard.guardRawSnippet(bugFixed, [bugFixed], { starterSources: [bugStarter] });
  assert.strictEqual(bugTargetRes.leakDetected, true);
  assert.ok(bugTargetRes.similarityPercent >= 40);

  // Backward compatibility without starterSources
  const legacyLeak = TreeEditDistanceGuard.guardRawSnippet(bugFixed, [bugFixed]);
  assert.strictEqual(legacyLeak.leakDetected, true);
  assert.strictEqual(legacyLeak.similarityPercent, 100);
}

runTests();
