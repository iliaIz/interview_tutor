/**
 * testSpec66EvaluationGates.ts
 * Spec 66 (T2 / #246) verification seam:
 *  1. Gate 3 fails closed when mutationRunner rejects / returns a zero-mutant error.
 *  2. Gate 4 switches to the Testing Compass rubric for testing_mutation / write_the_tests.
 *  3. Public challenge DTOs never leak referenceSolutionFiles.
 *  4. CatalogSeeder orders TST task codes by manifest curriculumOrder.
 *
 * Run from backend/: npx ts-node src/scripts/testSpec66EvaluationGates.ts
 */

import assert from 'assert';
import Database from 'better-sqlite3';
import { ChallengeEvaluationSession } from '../services/sandbox/ChallengeEvaluationSession';
import { DEFAULT_REQUIRED_MUTATION_SCORE } from '../services/sandbox/JvmMutationEngine';
import { buildCodeEvaluatorSystemInstruction } from '../services/codeEvaluator';
import { redactPublicChallengeSecrets } from '../services/practice/publicChallengeView';
import { CatalogSeeder } from '../services/db/CatalogSeeder';

console.log('========================================================================');
console.log('🧪 SPEC 66 (T2) EVALUATION GATES, RUBRIC, ANTI-SPOILER & SEEDER SUITE');
console.log('========================================================================\n');

const VALID_LLM_RESULT: any = {
  compilationStatus: { isCompilable: true, syntaxErrors: [] },
  virtualExecutionResult: { passCount: 1, failCount: 0, testCases: [] },
  concurrencyAnalysis: { hasRaceConditions: false, hasJmmVisibilityIssues: false, hasCarrierThreadPinning: false, findings: [] },
  architecturalCompliance: { isSolidCompliant: true, springBootBestPracticesViolations: [], modernJava21IdiomAdoption: [] },
  scoreBreakdown: { correctnessScore: 90, concurrencyScore: 90, architectureScore: 90, modernIdiomsScore: 90, overallScore: 90, summaryReview: 'ok' }
};

function buildManifest(overrides: Record<string, any> = {}): any {
  return {
    id: 'kata_gate3',
    slug: 'kata-gate3',
    title: 'Gate 3 Fail-Closed Kata',
    category: 'machine_coding',
    track: 'testing_mutation',
    badge: '🧪 Testing',
    difficulty: 'Senior',
    targetStack: 'Java 21 LTS',
    timeLimitMinutes: 30,
    shortDescription: 'Gate 3 fail-closed verification',
    instructionsMarkdown: 'Write killer tests',
    workspaceFiles: [{ path: 'Main.java', content: 'class Main {}', readOnly: false, hidden: false }],
    mutants: [{ id: 'm1', name: 'Negate condition', file: 'Main.java', line: 1 }],
    ...overrides
  };
}

function buildPorts(persisted: any[], overrides: Record<string, any> = {}): any {
  return {
    submissionRepo: {
      loadManifest: () => undefined,
      persistSubmission: (params: any) => { persisted.push(params); }
    },
    jvmRunner: async () => ({
      success: true, isCompilable: true, compilationTimeMs: 1, executionTimeMs: 1, totalDurationMs: 2,
      passedCount: 1, failedCount: 0, testResults: [{ testName: 'T1', status: 'PASSED', durationMs: 1 }]
    }),
    staticAnalyzer: () => ({ passed: true, violations: [] }),
    mutationRunner: async () => ({
      isMutationRun: true, baselinePassed: true, totalMutants: 1, validMutants: 1, killedCount: 1, survivedCount: 0,
      mutationScore: 100, passedThreshold: true, requiredScore: DEFAULT_REQUIRED_MUTATION_SCORE, executionTimeMs: 10, mutantResults: []
    }),
    llmJudge: async () => VALID_LLM_RESULT,
    ...overrides
  };
}

async function collect(stream: AsyncIterable<any>): Promise<any[]> {
  const events: any[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

async function testGate3FailsClosedOnRejection(): Promise<void> {
  const persisted: any[] = [];
  let llmCalled = false;
  let seenRequiredScore: number | undefined;

  const session = new ChallengeEvaluationSession(buildPorts(persisted, {
    mutationRunner: async (req: any) => {
      seenRequiredScore = req.requiredScore;
      throw new Error('mutation daemon unreachable');
    },
    llmJudge: async () => { llmCalled = true; return VALID_LLM_RESULT; }
  }));

  const events = await collect(session.runGates({
    challengeId: 'kata_gate3',
    userId: 'tenant_gate3',
    codeFiles: [{ path: 'Main.java', content: 'class Main {}' }],
    manifest: buildManifest({ requiredMutationScore: 90 })
  }));

  const failedEvent = events.find((e) => e.gate === 'MUTATION_TESTS' && e.status === 'FAILED');
  assert.ok(failedEvent, 'Gate 3 rejection MUST emit MUTATION_TESTS FAILED');
  assert.strictEqual(failedEvent.payload?.evaluation?.scoreBreakdown?.overallScore, 0, 'Rejected mutation run scores 0');
  assert.strictEqual(seenRequiredScore, 90, 'Gate 3 must forward manifest.requiredMutationScore');
  assert.strictEqual(llmCalled, false, 'Gates 4-5 MUST be aborted after Gate 3 failure');
  assert.strictEqual(events.some((e) => e.gate === 'AI_EVALUATION'), false, 'No AI_EVALUATION event after Gate 3 failure');
  assert.strictEqual(persisted.length, 1, 'Gate 3 failure MUST be persisted exactly once');
  assert.strictEqual(persisted[0].status, 'FAILED');
  assert.strictEqual(persisted[0].score, 0);
  assert.strictEqual(session.getTerminalVerdict()?.status, 'FAILED');
  console.log('  ✅ Gate 3 fails closed when mutationRunner rejects (abort Gates 4-5, persisted FAILED)');
}

async function testGate3FailsClosedOnZeroMutants(): Promise<void> {
  const persisted: any[] = [];
  let llmCalled = false;
  let seenRequiredScore: number | undefined;

  const session = new ChallengeEvaluationSession(buildPorts(persisted, {
    mutationRunner: async (req: any) => {
      seenRequiredScore = req.requiredScore;
      return {
        isMutationRun: true, baselinePassed: true, totalMutants: 0, killedCount: 0, survivedCount: 0,
        mutationScore: 0, passedThreshold: false, requiredScore: req.requiredScore, executionTimeMs: 1, mutantResults: [],
        error: 'JVM daemon returned an empty mutant report'
      };
    },
    llmJudge: async () => { llmCalled = true; return VALID_LLM_RESULT; }
  }));

  const events = await collect(session.runGates({
    challengeId: 'kata_gate3',
    userId: 'tenant_gate3_zero',
    codeFiles: [{ path: 'Main.java', content: 'class Main {}' }],
    manifest: buildManifest({ requiredMutationScore: undefined })
  }));

  assert.strictEqual(seenRequiredScore, DEFAULT_REQUIRED_MUTATION_SCORE, 'Gate 3 must default to the SSOT threshold');
  const failedEvent = events.find((e) => e.gate === 'MUTATION_TESTS' && e.status === 'FAILED');
  assert.ok(failedEvent, 'Zero-mutant execution error MUST emit MUTATION_TESTS FAILED');
  assert.match(String(failedEvent.payload?.error), /мутант/i, 'Failure payload must explain the zero-mutant execution error');
  assert.strictEqual(llmCalled, false, 'Gates 4-5 MUST be aborted after zero-mutant error');
  assert.strictEqual(persisted.length, 1, 'Zero-mutant error MUST be persisted');
  assert.strictEqual(persisted[0].status, 'FAILED');
  assert.strictEqual(session.getTerminalVerdict()?.status, 'FAILED');
  console.log('  ✅ Gate 3 fails closed on zero-mutant execution error (default threshold 85)');
}

function testGate4TestingRubric(): void {
  const testingInstruction = buildCodeEvaluatorSystemInstruction({ track: 'testing_mutation' });
  assert.ok(testingInstruction.includes('TESTING & MUTATION ARENA'), 'testing_mutation must switch to the Testing Compass rubric');
  assert.ok(testingInstruction.includes('ТОЧНОСТЬ АССЕРТОВ'), 'Testing rubric must grade assertion precision');
  assert.ok(testingInstruction.includes('ГРАНИЦЫ'), 'Testing rubric must grade boundary coverage');
  assert.ok(testingInstruction.includes('MOCKITO'), 'Testing rubric must grade Mockito hygiene');
  assert.ok(testingInstruction.includes('ИЗБЫТОЧНОЕ МОКАНИЕ'), 'Testing rubric must penalize over-mocking');
  assert.strictEqual(testingInstruction.includes('Идиомы Java 21'), false, 'Testing rubric must replace Sealed Interfaces idiom grading');
  assert.strictEqual(testingInstruction.includes('Многопоточность и JMM'), false, 'Testing rubric must replace Loom pinning grading');

  const writeTheTestsInstruction = buildCodeEvaluatorSystemInstruction({ track: 'core', challengeMode: 'write_the_tests' });
  assert.ok(writeTheTestsInstruction.includes('TESTING & MUTATION ARENA'), 'write_the_tests must switch to the Testing Compass rubric');

  const machineCodingInstruction = buildCodeEvaluatorSystemInstruction({ track: 'core', challengeMode: 'machine_coding' });
  assert.strictEqual(machineCodingInstruction.includes('TESTING & MUTATION ARENA'), false, 'machine_coding keeps the architecture rubric');
  assert.ok(machineCodingInstruction.includes('Идиомы Java 21'), 'machine_coding keeps Java 21 idiom grading');

  assert.ok(buildCodeEvaluatorSystemInstruction().includes('Идиомы Java 21'), 'No-arg call remains backward compatible');
  console.log('  ✅ Gate 4 switches rubric only for testing_mutation / write_the_tests');
}

function testAntiSpoilerRedaction(): void {
  const original: any = {
    challenge: {
      id: 'kata_secret',
      title: 'Anti-Spoiler Kata',
      referenceSolutionFiles: [{ path: 'Solution.java', content: 'class Solution {}' }],
      workspaceFiles: [{ path: 'Main.java', content: 'class Main {}' }]
    },
    savedDraft: null,
    lastEvaluation: { nested: [{ referenceSolutionFiles: ['secret'], keep: true }] }
  };

  const redacted: any = redactPublicChallengeSecrets(original);
  assert.strictEqual(redacted.challenge.referenceSolutionFiles, undefined, 'Top-level referenceSolutionFiles must be omitted');
  assert.strictEqual(JSON.stringify(redacted).includes('referenceSolutionFiles'), false, 'No nested referenceSolutionFiles may leak');
  assert.deepStrictEqual(redacted.challenge.workspaceFiles, original.challenge.workspaceFiles, 'Non-spoiler fields must be preserved');
  assert.deepStrictEqual(redacted.lastEvaluation, { nested: [{ keep: true }] }, 'Recursive redaction must preserve sibling fields');
  assert.ok(Array.isArray(original.challenge.referenceSolutionFiles), 'Redaction must not mutate server-side input');
  console.log('  ✅ Public challenge DTO omits referenceSolutionFiles without mutating server-side data');
}

function testCatalogSeederCurriculumOrdering(): void {
  const memDb = new Database(':memory:');
  memDb.exec(`
    CREATE TABLE coding_challenges (
      id TEXT PRIMARY KEY,
      track TEXT,
      category TEXT,
      difficulty TEXT,
      manifest_json TEXT NOT NULL,
      task_code TEXT
    );
  `);
  const insert = memDb.prepare(
    'INSERT INTO coding_challenges (id, track, category, difficulty, manifest_json) VALUES (?, ?, ?, ?, ?)'
  );
  insert.run('tst_c', 'testing_mutation', 'testing_mutation', 'Junior', JSON.stringify({ curriculumOrder: 3 }));
  insert.run('tst_a', 'testing_mutation', 'testing_mutation', 'Senior', JSON.stringify({ curriculumOrder: 1 }));
  insert.run('tst_b', 'testing_mutation', 'testing_mutation', 'Junior', JSON.stringify({ curriculumOrder: 1 }));
  insert.run('tst_e', 'testing_mutation', 'testing_mutation', 'Middle', JSON.stringify({}));
  insert.run('tst_d', 'testing_mutation', 'testing_mutation', 'Junior', JSON.stringify({}));
  insert.run('dp_x', 'design_patterns', 'design_patterns', 'Middle', JSON.stringify({}));
  insert.run('lld_x', 'lld_bigtech', 'machine_coding', 'Middle', JSON.stringify({}));

  CatalogSeeder.assignDisjointTaskCodes(memDb);

  const rows = memDb.prepare('SELECT id, task_code FROM coding_challenges').all() as Array<{ id: string; task_code: string }>;
  const codes = Object.fromEntries(rows.map((r) => [r.id, r.task_code]));
  memDb.close();

  assert.strictEqual(codes.tst_b, 'TST-01', 'curriculumOrder 1 tie breaks by difficulty rank (Junior first)');
  assert.strictEqual(codes.tst_a, 'TST-02', 'curriculumOrder 1 (Senior) sorts before curriculumOrder 3');
  assert.strictEqual(codes.tst_c, 'TST-03', 'curriculumOrder 3 follows');
  assert.strictEqual(codes.tst_d, 'TST-04', 'Missing curriculumOrder falls back to 9999, then Junior difficulty');
  assert.strictEqual(codes.tst_e, 'TST-05', 'Missing curriculumOrder tie breaks by difficulty rank');
  assert.strictEqual(codes.dp_x, 'DP-01', 'Design-pattern partition remains independent');
  assert.strictEqual(codes.lld_x, 'LLD-01', 'LLD partition remains independent');
  console.log('  ✅ CatalogSeeder orders TST codes by curriculumOrder, then difficulty, then id');
}

async function main(): Promise<void> {
  await testGate3FailsClosedOnRejection();
  await testGate3FailsClosedOnZeroMutants();
  testGate4TestingRubric();
  testAntiSpoilerRedaction();
  testCatalogSeederCurriculumOrdering();
  console.log('\n🎉 All Spec 66 (T2) verification assertions PASSED!\n');
}

main().catch((err) => {
  console.error('❌ Spec 66 (T2) verification suite failed:', err);
  process.exit(1);
});
