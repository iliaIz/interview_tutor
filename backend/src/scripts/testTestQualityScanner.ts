import assert from 'assert';
import { TestQualityScanner } from '../services/sandbox/TestQualityScanner';

console.log('========================================================================');
console.log('🧪 SOTA TEST QUALITY SCANNER & POTEMKIN TEST BYPASS VERIFICATION SUITE');
console.log('========================================================================\n');

// 1. Valid test with nested braces (if block, lambda) + AssertJ
const validNestedCode = `
package com.example;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class UserServiceTest {
    @Test
    void testUserProcessing() {
        var user = new User("Alice", 25);
        if (user.getAge() > 18) {
            System.out.println("Adult user");
        }
        assertThat(user.getName()).isEqualTo("Alice");
    }
}
`;

const res1 = TestQualityScanner.scan([{ path: 'src/test/java/UserServiceTest.java', content: validNestedCode }]);
assert.strictEqual(res1.isValid, true, 'Test with nested blocks and assertThat must be valid');
assert.strictEqual(res1.violations.length, 0, 'No violations expected for valid test');
console.log('✅ Test 1 Passed: Nested brace test with assertThat correctly identified as valid');

// 2. Potemkin Test (Empty method body)
const potemkinCode = `
package com.example;
import org.junit.jupiter.api.Test;

class EmptyTest {
    @Test
    void emptyTestMethod() {
        // No assertions here!
    }
}
`;

const res2 = TestQualityScanner.scan([{ path: 'src/test/java/EmptyTest.java', content: potemkinCode }]);
assert.strictEqual(res2.isValid, false, 'Empty test method must be invalid (Potemkin test)');
const noAssertViolation = res2.violations.find((v) => v.rule === 'UNKNOWN_TEST');
assert.ok(noAssertViolation, 'Must have UNKNOWN_TEST violation');
assert.strictEqual(noAssertViolation?.severity, 'ERROR', 'UNKNOWN_TEST must have ERROR severity');
console.log('✅ Test 2 Passed: Potemkin test rejected with ERROR severity');

// 3. Flaky Sleep Test
const sleepCode = `
package com.example;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class SleepTest {
    @Test
    void testWithSleep() throws Exception {
        Thread.sleep(100);
        assertThat(1).isEqualTo(1);
    }
}
`;

const res3 = TestQualityScanner.scan([{ path: 'src/test/java/SleepTest.java', content: sleepCode }]);
assert.strictEqual(res3.isValid, false, 'Thread.sleep test must be invalid');
assert.ok(res3.violations.some((v) => v.rule === 'THREAD_SLEEP' && v.severity === 'ERROR'));
console.log('✅ Test 3 Passed: Flaky Thread.sleep rejected with ERROR severity');

// 4. Over-Mocking Test
const overMockCode = `
package com.example;
import org.junit.jupiter.api.Test;
import static org.mockito.Mockito.*;

class OverMockTest {
    @Test
    void testCollectionMock() {
        var list = mock(List.class);
        verify(list, never()).clear();
    }
}
`;

const res4 = TestQualityScanner.scan([{ path: 'src/test/java/OverMockTest.java', content: overMockCode }]);
assert.strictEqual(res4.isValid, false, 'mock(List.class) must be invalid');
assert.ok(res4.violations.some((v) => v.rule === 'DO_NOT_MOCK_VALUE_OR_COLLECTION' && v.severity === 'ERROR'));
console.log('✅ Test 4 Passed: mock(List.class) over-mocking rejected with ERROR severity');

// 5. MockMvc andExpect / andExpectAll support
const mockMvcCode = `
package com.example;
import org.junit.jupiter.api.Test;
class CustomerWebMvcTest {
    @Test
    void shouldReturnOk() throws Exception {
        mockMvc.perform(get("/api/customers/1"))
            .andExpect(status().isOk())
            .andExpectAll(jsonPath("$.id").value("1"));
    }
}
`;
const res5 = TestQualityScanner.scan([{ path: 'src/test/java/CustomerWebMvcTest.java', content: mockMvcCode }]);
assert.strictEqual(res5.isValid, true, 'MockMvc andExpect must be accepted');
assert.strictEqual(res5.violations.length, 0, 'MockMvc andExpect must produce 0 violations');
console.log('✅ Test 5 Passed: MockMvc .andExpect() / .andExpectAll() accepted');

// 6. Pure ArchUnit check() & should() support
const archUnitCode = `
package com.example;
import org.junit.jupiter.api.Test;
class ArchLayerTest {
    @Test
    void shouldEnforceLayerIsolation() {
        noClasses().that().resideInAPackage("..domain..")
            .should().dependOnClassesThat().resideInAPackage("..service..")
            .check(importedClasses);
    }
}
`;
const res6 = TestQualityScanner.scan([{ path: 'src/test/java/ArchLayerTest.java', content: archUnitCode }]);
assert.strictEqual(res6.isValid, true, 'ArchUnit check() + should() must be accepted');
assert.strictEqual(res6.violations.length, 0, 'ArchUnit rule.check() must produce 0 violations');
console.log('✅ Test 6 Passed: Pure ArchUnit .should() + .check() accepted');

// 7. assertAll, verifyNoInteractions, verifyNoMoreInteractions, BDD should(), and @TestFactory
const advancedVerifiersCode = `
package com.example;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;
import java.util.stream.Stream;
class AdvancedVerifiersTest {
    @Test
    void shouldVerifyAllAndInteractions() {
        var dto = service.execute();
        assertAll(() -> assertEquals("OK", dto.status()));
        verifyNoInteractions(auditClient);
        verifyNoMoreInteractions(gateway);
        then(notifier).should().notifyDone();
    }

    @TestFactory
    Stream<DynamicContainer> verifyMatrix() {
        return Stream.of(DynamicContainer.dynamicContainer("c", Stream.of(
            DynamicTest.dynamicTest("t", () -> assertThat(engine.decide()).isEqualTo("PERMIT"))
        )));
    }
}
`;
const res7 = TestQualityScanner.scan([{ path: 'src/test/java/AdvancedVerifiersTest.java', content: advancedVerifiersCode }]);
assert.strictEqual(res7.isValid, true, 'assertAll / verifyNoInteractions / @TestFactory must be accepted');
assert.strictEqual(res7.violations.length, 0, 'Advanced verifiers must produce 0 violations');
console.log('✅ Test 7 Passed: assertAll, verifyNoInteractions, verifyNoMoreInteractions, should(), @TestFactory accepted');

// 8. Literal self-tautologies emit blocking CONSTANT_TAUTOLOGY ERROR (T12 contract)
const literalTautologyCode = `
package com.example;
import org.junit.jupiter.api.Test;
class LiteralTautologyTest {
    @Test
    void shouldFlagLiteralTautologies() {
        assertThat(true).isTrue();
        assertThat(false)
            .isFalse();
        assertTrue(true);
        assertFalse(false);
        assertEquals(true, true);
    }
}
`;
const res8 = TestQualityScanner.scan([{ path: 'src/test/java/LiteralTautologyTest.java', content: literalTautologyCode }]);
assert.strictEqual(res8.isValid, false, 'CONSTANT_TAUTOLOGY is ERROR in T12 so isValid must be false');
const litErrors = res8.violations.filter((v) => v.rule === 'CONSTANT_TAUTOLOGY' && v.severity === 'ERROR');
assert.strictEqual(litErrors.length, 5, `Expected 5 literal tautology errors, got ${litErrors.length}`);
assert.strictEqual(res8.summary.tautologyAssertionCount, 5);
console.log('✅ Test 8 Passed: Literal self-tautologies rejected as CONSTANT_TAUTOLOGY ERROR');

// 9. Standalone assertThat(<fixture>).isNotNull() as the ONLY assertion in @Test emits ERROR
const standaloneNotNullCode = `
package com.example;
import org.junit.jupiter.api.Test;
class StandaloneNotNullTest {
    @Test
    void shouldFlagBareNotNull() {
        var res = service.getCustomer("1");
        assertThat(res).isNotNull();
    }

    @Test
    void shouldFlagMultilineBareNotNull() {
        assertThat(service.getCustomer("2"))
            .isNotNull();
    }
}
`;
const res9 = TestQualityScanner.scan([{ path: 'src/test/java/StandaloneNotNullTest.java', content: standaloneNotNullCode }]);
assert.strictEqual(res9.isValid, false, 'Standalone isNotNull ERROR must set isValid=false');
const notNullErrors = res9.violations.filter((v) => v.rule === 'CONSTANT_TAUTOLOGY' && v.severity === 'ERROR');
assert.strictEqual(notNullErrors.length, 2, `Expected 2 standalone isNotNull errors, got ${notNullErrors.length}`);
console.log('✅ Test 9 Passed: Standalone assertThat(x).isNotNull() rejected as CONSTANT_TAUTOLOGY ERROR');

// 10. Multi-assertion tests or chained assertions with isNotNull() must NOT be flagged
const multiAssertionNotNullCode = `
package com.example;
import org.junit.jupiter.api.Test;
class MultiAssertionTest {
    @Test
    void shouldNotFlagWhenDomainAssertionFollows() {
        var res = service.getCustomer("1");
        assertThat(res).isNotNull();
        assertThat(res.getName()).isEqualTo("Alice");
    }

    @Test
    void shouldNotFlagWhenVerifyFollows() {
        var res = service.getCustomer("2");
        assertThat(res).isNotNull();
        verify(repo).findById("2");
    }

    @Test
    void shouldNotFlagWhenChainedAfterIsNotNull() {
        var res = service.getCustomer("3");
        assertThat(res)
            .isNotNull()
            .extracting(Customer::getName)
            .isEqualTo("Bob");
    }
}
`;
const res10 = TestQualityScanner.scan([{ path: 'src/test/java/MultiAssertionTest.java', content: multiAssertionNotNullCode }]);
assert.strictEqual(res10.isValid, true);
assert.strictEqual(res10.violations.length, 0, 'Multi-assertion and chained isNotNull tests must have 0 violations');
console.log('✅ Test 10 Passed: Multi-assertion and chained isNotNull tests not falsely flagged');

// 11. Comments containing assertThat(...) or tautologies must not spoof scanner
const commentedTestCode = `
package com.example;
import org.junit.jupiter.api.Test;
class CommentedTest {
    @Test
    void shouldIgnoreCommentedAssertions() {
        // TODO: assertThat(res).isEqualTo("OK");
        /* assertThat(true).isTrue(); */
    }
}
`;
const res11 = TestQualityScanner.scan([{ path: 'src/test/java/CommentedTest.java', content: commentedTestCode }]);
assert.strictEqual(res11.isValid, false, 'Commented-out assertion must fail with UNKNOWN_TEST');
assert.ok(res11.violations.some((v) => v.rule === 'UNKNOWN_TEST' && v.severity === 'ERROR'));
assert.strictEqual(res11.summary.tautologyAssertionCount, 0, 'Commented tautology must not be counted');
console.log('✅ Test 11 Passed: Comments ignored for both UNKNOWN_TEST and CONSTANT_TAUTOLOGY');

// 12. Java 21 text blocks (""") before andExpect must not scramble string/brace state
const textBlockCode = `
package com.example;
import org.junit.jupiter.api.Test;
class TextBlockWebMvcTest {
    @Test
    void shouldParseTextBlockThenAssert() throws Exception {
        String json = """
                {
                    "name": "John Doe",
                    "note": "// not a comment"
                }
                """;
        mockMvc.perform(post("/api/v1/customers").content(json))
            .andExpect(status().isCreated());
    }

    @Test
    void secondMethodMustNotBeScrambled() {
        assertThat(service.count()).isEqualTo(1);
    }
}
`;
const res12 = TestQualityScanner.scan([{ path: 'src/test/java/TextBlockWebMvcTest.java', content: textBlockCode }]);
assert.strictEqual(res12.isValid, true, 'Java 21 text block + andExpect must be valid');
assert.strictEqual(res12.violations.length, 0, 'Text block must not scramble subsequent assertions or methods');
console.log('✅ Test 12 Passed: Java 21 text blocks handled without string-state corruption');

// 13. Java char literals ('"', '}') must not corrupt string or brace matching
const charLiteralCode = `
package com.example;
import org.junit.jupiter.api.Test;
class CharLiteralTest {
    @Test
    void shouldHandleCharLiterals() {
        char quote = '"';
        char brace = '}';
        assertThat(quote).isNotEqualTo(brace);
    }
}
`;
const res13 = TestQualityScanner.scan([{ path: 'src/test/java/CharLiteralTest.java', content: charLiteralCode }]);
assert.strictEqual(res13.isValid, true);
assert.strictEqual(res13.violations.length, 0);
console.log('✅ Test 13 Passed: Java char literals (quote/brace) do not corrupt scanner');

// 14. Domain helper methods starting with should* must NOT spoof ASSERTION_REGEX
const shouldHelperSpoofCode = `
package com.example;
import org.junit.jupiter.api.Test;
class ShouldHelperSpoofTest {
    @Test
    void testWithoutAssertions() {
        boolean allowed = creditService.shouldAllowWithdrawal(100);
    }
}
`;
const res14 = TestQualityScanner.scan([{ path: 'src/test/java/ShouldHelperSpoofTest.java', content: shouldHelperSpoofCode }]);
assert.strictEqual(res14.isValid, false, 'shouldAllowWithdrawal() without assertion must fail UNKNOWN_TEST');
assert.ok(res14.violations.some((v) => v.rule === 'UNKNOWN_TEST'));
console.log('✅ Test 14 Passed: should* domain helpers do not bypass UNKNOWN_TEST');

// 15. Tautology edge cases: .as(...)/.describedAs(...), lambda message suppliers, string-with-comma args
const edgeTautologyCode = `
package com.example;
import org.junit.jupiter.api.Test;
class EdgeTautologyTest {
    @Test
    void shouldCatchDescribedAndSupplierTautologies() {
        assertThat(true).as("always true").isTrue();
        assertEquals(1, 1, () -> "msg " + 42);
        assertEquals("a, b", "a, b");
    }

    @Test
    void shouldCatchDescribedStandaloneNotNull() {
        var x = service.find();
        assertThat(x).describedAs("exists").isNotNull();
    }
}
`;
const res15 = TestQualityScanner.scan([{ path: 'src/test/java/EdgeTautologyTest.java', content: edgeTautologyCode }]);
assert.strictEqual(res15.isValid, false, 'Edge tautologies are blocking ERRORs in T12');
assert.strictEqual(res15.summary.tautologyAssertionCount, 4, `Expected 4 edge tautology errors, got ${res15.summary.tautologyAssertionCount}`);
console.log('✅ Test 15 Passed: .as()/.describedAs(), lambda suppliers & comma-strings handled cleanly');

console.log('\n========================================================================');
console.log('🎉 ALL TEST QUALITY SCANNER CONTRACT TESTS PASSED (15/15)!');
console.log('========================================================================');
