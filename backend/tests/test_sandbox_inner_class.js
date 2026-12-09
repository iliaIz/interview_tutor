const { JvmExecutionService } = require('../dist/services/sandbox/JvmExecutionService');

async function testSandboxInnerClassFiltering() {
  console.log('========================================================================');
  console.log('🧪 VERIFYING INNER CLASS FILTERING & @Nested JUNIT 5 EXECUTION');
  console.log('========================================================================\n');

  // 1. Non-static inner helper & static nested helper (non-@Nested) must NOT execute as standalone tests
  const helperFiles = [
    {
      path: 'src/main/java/com/assessment/demo/OrderService.java',
      content: `package com.assessment.demo;

public class OrderService {
    public int calculateTotal(int amount, int tax) {
        return amount + tax;
    }
}`
    },
    {
      path: 'src/test/java/com/assessment/demo/OrderServiceTest.java',
      content: `package com.assessment.demo;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

public class OrderServiceTest {

    public class InnerHelperTest {
        public String describe() {
            return "helper";
        }
    }

    public static class NestedStaticTestHelper {
        public static int getMultiplier() { return 1; }
    }

    @Test
    void testCalculationWithInnerHelper() {
        OrderService svc = new OrderService();
        InnerHelperTest helper = new InnerHelperTest();
        int res = svc.calculateTotal(100, 20) * NestedStaticTestHelper.getMultiplier();
        assertThat(res).isEqualTo(120);
        assertThat(helper.describe()).isEqualTo("helper");
    }
}`
    }
  ];

  console.log('1. Executing test with non-@Nested inner helper classes...');
  const res1 = await JvmExecutionService.execute({
    challengeId: 'test_inner_classes',
    files: helperFiles
  });

  if (!res1.isCompilable || res1.failedCount > 0 || res1.passedCount !== 1) {
    throw new Error(`Inner class filtering failed! passed=${res1.passedCount}, failed=${res1.failedCount}, err=${res1.error}`);
  }
  console.log('✅ Non-@Nested inner helpers filtered cleanly (passedCount=1).');

  // 2. Multi-level @Nested execution with @BeforeEach/@AfterEach propagation & per-method isolation
  const nestedFiles = [
    {
      path: 'src/main/java/com/bigtech/banking/lifecycle/AccountState.java',
      content: `package com.bigtech.banking.lifecycle;

public class AccountState {
    private final String status;
    public AccountState(String status) { this.status = status; }
    public String status() { return status; }
}`
    },
    {
      path: 'src/test/java/com/bigtech/banking/lifecycle/AccountLifecycleSpec.java',
      content: `package com.bigtech.banking.lifecycle;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import java.util.ArrayList;
import java.util.List;
import static org.assertj.core.api.Assertions.assertThat;

class AccountLifecycleSpec {
    private final List<String> hooks = new ArrayList<>();
    private int perTestCounter = 0;

    @BeforeEach
    void outerBefore() {
        perTestCounter++;
        hooks.add("outerBefore");
    }

    @AfterEach
    void outerAfter() {
        assertThat(hooks).contains("outerBefore");
    }

    @Test
    @DisplayName("Top-level root test")
    void rootTest() {
        assertThat(perTestCounter).isEqualTo(1);
        assertThat(hooks).containsExactly("outerBefore");
    }

    @Nested
    @DisplayName("Given Active Account")
    class GivenActive {
        private AccountState state;

        @BeforeEach
        void middleBefore() {
            state = new AccountState("ACTIVE");
            hooks.add("middleBefore");
        }

        @AfterEach
        void middleAfter() {
            hooks.add("middleAfter");
        }

        @Test
        void activeMiddleTest() {
            assertThat(state.status()).isEqualTo("ACTIVE");
            assertThat(perTestCounter).isEqualTo(1);
            assertThat(hooks).containsExactly("outerBefore", "middleBefore");
        }

        @Nested
        @DisplayName("When Deeply Nested")
        class DeepLeaf {
            @BeforeEach
            void innerBefore() {
                hooks.add("innerBefore");
            }

            @AfterEach
            void innerAfter() {
                assertThat(hooks).doesNotContain("middleAfter");
                hooks.add("innerAfter");
            }

            @Test
            @DisplayName("propagates full outer-to-inner lifecycle")
            void executesFullHierarchy() {
                assertThat(state.status()).isEqualTo("ACTIVE");
                assertThat(perTestCounter).isEqualTo(1);
                assertThat(hooks).containsExactly("outerBefore", "middleBefore", "innerBefore");
            }
        }
    }
}`
    }
  ];

  console.log('2. Executing multi-level @Nested hierarchy with @BeforeEach/@AfterEach propagation...');
  const res2 = await JvmExecutionService.execute({
    challengeId: 'test_nested_hierarchy',
    files: nestedFiles
  });

  console.log(`Compilable: ${res2.isCompilable}, Passed: ${res2.passedCount}, Failed: ${res2.failedCount}`);
  (res2.testResults || []).forEach(t => console.log(`  - [${t.status}] ${t.testName} ${t.failureReason || ''}`));

  if (!res2.isCompilable || res2.failedCount > 0 || res2.passedCount !== 3) {
    throw new Error(`Multi-level @Nested execution failed! passed=${res2.passedCount}, failed=${res2.failedCount}`);
  }

  const deepTest = res2.testResults.find(t => t.testName.includes('Given Active Account > When Deeply Nested > propagates full outer-to-inner lifecycle'));
  if (!deepTest || deepTest.status !== 'PASSED') {
    throw new Error('Expected hierarchical DisplayName for 2-level @Nested test!');
  }

  console.log('\n🎉 INNER CLASS FILTERING & MULTI-LEVEL @Nested LIFECYCLE VERIFIED!');
}

testSandboxInnerClassFiltering().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
