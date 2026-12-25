/**
 * Regression #368: OracleDiversityAnalyzer must locate top-level oracleDimensions
 * with string-aware JSON scanning. Unbalanced brackets inside Java source strings
 * must not corrupt parser depth or drop the override.
 */
const assert = require('assert');
const { JvmMutationEngine } = require('../dist/services/sandbox/JvmMutationEngine');

// "(0, 100]" contributes one unmatched `]` inside a JSON string literal.
const PRODUCTION = `package com.core;
public class BillingService {
    public int applyDiscount(int amount, int code) {
        if (amount <= 0 || code < 0) {
            throw new IllegalArgumentException("invalid amount or code (0, 100]");
        }
        return amount - code;
    }
}`;

const TEST = `package com.core;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
public class BillingServiceTest {
    @Test void rejectsInvalidInputs() {
        BillingService service = new BillingService();
        assertThrows(Exception.class, () -> service.applyDiscount(0, 1));
        assertThrows(Exception.class, () -> service.applyDiscount(1, -1));
        assertThrows(Exception.class, () -> service.applyDiscount(0, -1));
    }
    @Test void appliesDiscount() {
        assertEquals(8, new BillingService().applyDiscount(10, 2));
    }
}`;

const FILES = [
  { path: 'src/main/java/com/core/BillingService.java', content: PRODUCTION },
  { path: 'src/test/java/com/core/BillingServiceTest.java', content: TEST }
];

function mutant(id, methodBody) {
  return {
    id,
    name: id,
    file: 'src/main/java/com/core/BillingService.java',
    line: 1,
    mutatedContent: `package com.core;
public class BillingService {
    public int applyDiscount(int amount, int code) {
${methodBody}
    }
}`
  };
}

const GUARD = `        if (amount <= 0 || code < 0) {
            throw new IllegalArgumentException("invalid amount or code (0, 100]");
        }`;

const MUTANTS = [
  mutant('m_return_plus_one', `${GUARD}\n        return amount - code + 1;`),
  mutant('m_add_instead_of_subtract', `${GUARD}\n        return amount + code;`),
  mutant('m_boundary_strict', `        if (amount < 0 || code < 0) {
            throw new IllegalArgumentException("invalid amount or code (0, 100]");
        }\n        return amount - code;`),
  mutant('m_code_threshold', `        if (amount <= 0 || code < -100) {
            throw new IllegalArgumentException("invalid amount or code (0, 100]");
        }\n        return amount - code;`)
];

function request(oracleDimensions) {
  return {
    files: FILES,
    mutants: MUTANTS,
    requiredScore: 80,
    gradingContract: 'semantic_v2',
    oracleDimensions
  };
}

async function main() {
  console.log('=== Oracle dimensions parser: bracket-bearing JSON strings (#368) ===');

  const unNarrowed = await JvmMutationEngine.execute(request(undefined));
  assert.strictEqual(unNarrowed.baselinePassed, true, `baseline must pass: ${unNarrowed.error}`);
  assert.strictEqual(unNarrowed.oracleDiversity, 0.67,
    `un-narrowed diversity=${unNarrowed.oracleDiversity}`);

  const narrowed = await JvmMutationEngine.execute(request(['VALUE_STATE_EQUALITY']));
  assert.strictEqual(narrowed.baselinePassed, true, `baseline must pass: ${narrowed.error}`);
  assert.strictEqual(narrowed.passedThreshold, true,
    `bracket-bearing content must not drop oracleDimensions override: ${narrowed.error}`);
  assert.strictEqual(narrowed.oracleDiversity, 1,
    `narrowed oracleDiversity=${narrowed.oracleDiversity}`);
  assert.strictEqual(narrowed.mutationScore, 91,
    `narrowed score=${narrowed.mutationScore}`);

  const emptyOverride = await JvmMutationEngine.execute(request([]));
  assert.strictEqual(emptyOverride.baselinePassed, true, `baseline must pass: ${emptyOverride.error}`);
  assert.strictEqual(emptyOverride.oracleDiversity, 0.67,
    `empty override must behave as absent: ${emptyOverride.oracleDiversity}`);

  const invalid = await JvmMutationEngine.execute(request(['NOT_A_REAL_DIMENSION']));
  assert.strictEqual(invalid.passedThreshold, false,
    'unknown override must fail closed despite bracket-bearing content');
  assert(String(invalid.error || '').includes('ORACLE_DIMENSIONS_INVALID'),
    `expected ORACLE_DIMENSIONS_INVALID, got: ${invalid.error}`);
  assert(String(invalid.error || '').includes('NOT_A_REAL_DIMENSION'),
    `expected unknown dimension in error, got: ${invalid.error}`);

  console.log('ALL ORACLE DIMENSIONS PARSER REGRESSION TESTS PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
