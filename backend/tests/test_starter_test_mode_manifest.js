/**
 * Spec 74 P3 / T11: optional P3 manifest fields and golden-gate review_repair starter exemption.
 * Real-wire: real TypeBox schema, real JvmMutationEngine / ResidentSandboxDaemon,
 * real TestQualityScanner, zero mocked verdicts.
 */
const assert = require('assert');
const { Value, CodingChallengeSchema } = require('@interview-prep/shared');
const { TestQualityScanner } = require('../dist/services/sandbox/TestQualityScanner');
const { JvmMutationEngine } = require('../dist/services/sandbox/JvmMutationEngine');
const { evaluatePass } = require('./golden_gate_rules');

const SERVICE = `package com.core;
public class Adder {
    public int add(int a, int b) { return a + b; }
    public int zero() { return 0; }
}`;

const RAW_TEST = `package com.core;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
public class AdderTest {
    @Test void weakStarter() {
        assertEquals(0, new Adder().zero());
        assertTrue(true);
    }
}`;

const CLEAN_TEST = `package com.core;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
public class AdderTest {
    @Test void adds() { assertEquals(5, new Adder().add(2, 3)); }
}`;

const SERVICE_PATH = 'src/main/java/com/core/Adder.java';
const TEST_PATH = 'src/test/java/com/core/AdderTest.java';

function manifest(extra) {
  return {
    id: 'kata_starter_mode_contract',
    slug: 'kata-starter-mode-contract',
    title: 'Starter Mode Contract',
    category: 'machine_coding',
    badge: 'Kata',
    difficulty: 'Senior',
    shortDescription: 'P3 manifest validation fixture',
    instructionsMarkdown: 'Solve',
    workspaceFiles: [{ path: SERVICE_PATH, content: SERVICE }],
    ...extra
  };
}

function testSchemaValidation() {
  console.log('=== 1. Manifest P3 fields: additive optional + review_repair pairing ===');
  assert.strictEqual(Value.Check(CodingChallengeSchema, manifest({})), true,
    'absent P3 fields preserve legacy validation');
  assert.strictEqual(Value.Check(CodingChallengeSchema, manifest({
    assertionProbeRequired: true, refactorResilienceProbe: true
  })), true, 'probe booleans are accepted independently');

  const validReview = manifest({
    starterTestMode: 'review_repair', gradingContract: 'semantic_v2', catalogTier: 'L3'
  });
  assert.strictEqual(Value.Check(CodingChallengeSchema, validReview), true,
    'review_repair + semantic_v2 + L3 must be accepted');

  const invalidCases = [
    { starterTestMode: 'review_repair' },
    { starterTestMode: 'review_repair', gradingContract: 'semantic_v2' },
    { starterTestMode: 'review_repair', catalogTier: 'L3' },
    { starterTestMode: 'review_repair', gradingContract: 'legacy_percentage', catalogTier: 'L3' },
    { starterTestMode: 'review_repair', gradingContract: 'semantic_v2', catalogTier: 'L2' },
    { starterTestMode: 'anything_else', gradingContract: 'semantic_v2', catalogTier: 'L3' }
  ];
  for (const extra of invalidCases) {
    assert.strictEqual(Value.Check(CodingChallengeSchema, manifest(extra)), false,
      `combination must be rejected: ${JSON.stringify(extra)}`);
  }
  console.log('  ✅ schema accepts valid combinations and rejects invalid review_repair pairings');
}

function mutant() {
  return {
    id: 'm_add_subtract',
    name: 'add returns subtraction',
    file: SERVICE_PATH,
    line: 3,
    mutatedContent: SERVICE.replace('return a + b;', 'return a - b;')
  };
}

async function runEngine(testSource, gradingContract) {
  return JvmMutationEngine.execute({
    files: [
      { path: SERVICE_PATH, content: SERVICE },
      { path: TEST_PATH, content: testSource }
    ],
    mutants: [mutant()],
    requiredScore: 80,
    ...(gradingContract ? { gradingContract } : {})
  });
}

async function testGoldenGateRules() {
  console.log('=== 2. Golden gate review_repair starter exemption (real engine + scanner) ===');
  const reviewKata = manifest({
    starterTestMode: 'review_repair', gradingContract: 'semantic_v2', catalogTier: 'L3',
    requiredMutationScore: 80
  });
  const legacyKata = manifest({ requiredMutationScore: 80 });

  const rawScan = TestQualityScanner.scan([
    { path: SERVICE_PATH, content: SERVICE },
    { path: TEST_PATH, content: RAW_TEST }
  ]);
  assert.strictEqual(rawScan.isValid, false, 'intentional tautology starter must produce scanner ERROR');
  assert(rawScan.violations.some((v) => v.severity === 'ERROR' && v.rule === 'CONSTANT_TAUTOLOGY'),
    `expected CONSTANT_TAUTOLOGY ERROR, got ${JSON.stringify(rawScan.violations)}`);

  // Review-repair manifests are semantic_v2; the semantic engine reports ERROR findings
  // through qualityFindings/hard gates instead of aborting before baseline execution.
  const rawResponse = await runEngine(RAW_TEST, 'semantic_v2');
  assert.strictEqual(rawResponse.baselinePassed, true, `starter baseline failed: ${rawResponse.error}`);
  assert(rawResponse.mutationScore < 80, `weak starter score must be < 80, got ${rawResponse.mutationScore}`);

  const reviewStarter = evaluatePass({
    kata: reviewKata, pass: 'starter', scan: rawScan, response: rawResponse, latencyMs: 1
  });
  assert.deepStrictEqual(reviewStarter.failures, [],
    `review_repair starter must pass gate checks: ${reviewStarter.failures.join('; ')}`);
  assert(reviewStarter.expectedStarterDefects.some((d) => d.includes('CONSTANT_TAUTOLOGY')),
    'expected starter ERROR findings must still be reported, not suppressed');

  const legacyStarter = evaluatePass({
    kata: legacyKata, pass: 'starter', scan: rawScan, response: rawResponse, latencyMs: 1
  });
  assert(legacyStarter.failures.some((f) => f.includes('scanner rejected suite')),
    'non-review starter with ERROR findings must still fail');

  const reviewGoldenRaw = evaluatePass({
    kata: reviewKata, pass: 'golden', scan: rawScan, response: rawResponse, latencyMs: 1
  });
  assert(reviewGoldenRaw.failures.some((f) => f.includes('scanner rejected suite')),
    'golden pass is never exempt from scanner ERROR findings');

  const cleanScan = TestQualityScanner.scan([
    { path: SERVICE_PATH, content: SERVICE },
    { path: TEST_PATH, content: CLEAN_TEST }
  ]);
  assert.strictEqual(cleanScan.isValid, true, 'clean golden suite must be scanner-valid');
  const cleanResponse = await runEngine(CLEAN_TEST);
  assert.strictEqual(cleanResponse.baselinePassed, true, `golden baseline failed: ${cleanResponse.error}`);
  assert.strictEqual(cleanResponse.mutationScore, 100, `golden score=${cleanResponse.mutationScore}`);
  const golden = evaluatePass({
    kata: reviewKata, pass: 'golden', scan: cleanScan, response: cleanResponse, latencyMs: 1
  });
  assert.deepStrictEqual(golden.failures, [], `golden clean pass failed: ${golden.failures.join('; ')}`);
  console.log('  ✅ review starter exemption, non-review/golden rejection and clean golden pass');
}

(async () => {
  testSchemaValidation();
  await testGoldenGateRules();
  console.log('\n✅ T11 starter test mode manifest & golden-gate rules PASSED');
})().catch((err) => {
  console.error('❌ T11 starter test mode test failed:', err);
  process.exit(1);
});
