package com.assessment.pricing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assertions.assertEquals;

import java.math.BigDecimal;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import org.assertj.core.api.AbstractAssert;
import org.assertj.core.api.SoftAssertions;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.AfterAllCallback;
import org.junit.jupiter.api.extension.AfterEachCallback;
import org.junit.jupiter.api.extension.BeforeAllCallback;
import org.junit.jupiter.api.extension.BeforeEachCallback;
import org.junit.jupiter.api.extension.ExtensionContext;
import org.junit.jupiter.api.extension.RegisterExtension;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

public class OrderPricingFeatureTest {
    static final List<String> LIFECYCLE = new CopyOnWriteArrayList<>();

    static class StoreResource implements AutoCloseable {
        private final String id;

        StoreResource(String id) {
            this.id = id;
            LIFECYCLE.add("open:" + id);
        }

        @Override
        public void close() {
            LIFECYCLE.add("close:" + id);
        }
    }

    static class LifecycleExtension
            implements BeforeAllCallback, BeforeEachCallback, AfterEachCallback, AfterAllCallback {
        private final String id;

        LifecycleExtension(String id) {
            this.id = id;
        }

        @Override
        public void beforeAll(ExtensionContext context) {
            LIFECYCLE.add("beforeAll:" + id);
            context.getStore(ExtensionContext.Namespace.create("s1-lifecycle"))
                .put("store-" + id, new StoreResource("store-" + id));
        }

        @Override
        public void beforeEach(ExtensionContext context) {
            LIFECYCLE.add("beforeEach:" + id);
        }

        @Override
        public void afterEach(ExtensionContext context) {
            LIFECYCLE.add("afterEach:" + id);
        }

        @Override
        public void afterAll(ExtensionContext context) {
            LIFECYCLE.add("afterAll:" + id);
        }
    }

    @RegisterExtension
    @Order(1)
    static final LifecycleExtension FIRST_EXTENSION = new LifecycleExtension("one");

    @RegisterExtension
    @Order(2)
    static final LifecycleExtension SECOND_EXTENSION = new LifecycleExtension("two");

    private final OrderPricing pricing = new OrderPricing();

    static class PriceAssert extends AbstractAssert<PriceAssert, BigDecimal> {
        PriceAssert(BigDecimal actual) {
            super(actual, PriceAssert.class);
        }

        static PriceAssert assertThatPrice(BigDecimal actual) {
            return new PriceAssert(actual);
        }

        PriceAssert isEqualToAmount(String expected) {
            isNotNull();
            if (actual.compareTo(new BigDecimal(expected)) != 0) {
                failWithMessage("Expected price <%s> but was <%s>", expected, actual);
            }
            return this;
        }
    }

    @Test
    void customAssertAndOrderedExtensionsRun() {
        assertThat(LIFECYCLE.indexOf("beforeAll:one")).isLessThan(LIFECYCLE.indexOf("beforeAll:two"));
        assertThat(LIFECYCLE.indexOf("beforeEach:one")).isLessThan(LIFECYCLE.indexOf("beforeEach:two"));
        PriceAssert.assertThatPrice(pricing.total(new BigDecimal("100.00"), true)).isEqualToAmount("90.00");
        assertThat(pricing.stockAlert(4)).isEqualTo(4);
    }

    @Test
    void softAssertionsAggregateVipDiscount() {
        SoftAssertions softly = new SoftAssertions();
        softly.assertThat(pricing.total(new BigDecimal("100.00"), true)).isEqualByComparingTo("90.00");
        softly.assertThat(pricing.total(new BigDecimal("200.00"), true)).isEqualByComparingTo("180.00");
        softly.assertThat(pricing.total(new BigDecimal("100.00"), false)).isEqualByComparingTo("100.00");
        softly.assertAll();
    }

    @Test
    void nonVipPaysExactSubtotal() {
        assertEquals(0, pricing.total(new BigDecimal("100.00"), false).compareTo(new BigDecimal("100.00")));
        assertEquals(0, pricing.total(new BigDecimal("42.50"), false).compareTo(new BigDecimal("42.50")));
    }

    @Test
    void nullSubtotalIsZero() {
        assertEquals(0, pricing.total(null, false).compareTo(BigDecimal.ZERO));
        assertEquals(0, pricing.total(null, true).compareTo(BigDecimal.ZERO));
    }

    @Test
    void stubClassesAreNotVisibleFromS1Subtree() {
        Class<?> testClass = OrderPricingFeatureTest.class;
        assertThat(Thread.currentThread().getContextClassLoader()).isSameAs(testClass.getClassLoader());
        assertThatThrownBy(() -> Class.forName("com.assessment.sandbox.CompilerService"))
            .isInstanceOf(ClassNotFoundException.class);
        assertThatThrownBy(() -> Class.forName("org.junit.jupiter.api.TimeoutSupport"))
            .isInstanceOf(ClassNotFoundException.class);
        assertThatThrownBy(() -> Class.forName("com.assessment.sandbox.ResidentSandboxDaemon"))
            .isInstanceOf(ClassNotFoundException.class);
    }

    @Nested
    class NestedPricingTest {
        @Test
        void nestedRejectsNonPositiveQuantity() {
            assertThatThrownBy(() -> pricing.stockAlert(0))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("quantity");
        }

        @ParameterizedTest
        @CsvSource({"1, 1", "7, 7"})
        void nestedCsvSourceQuantities(int input, int expected) {
            assertThat(pricing.stockAlert(input)).isEqualTo(expected);
        }
    }
}
