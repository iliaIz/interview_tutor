package com.assessment.pricing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;

import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.AnnotatedElementContext;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.aggregator.AggregateWith;
import org.junit.jupiter.params.aggregator.ArgumentsAccessor;
import org.junit.jupiter.params.aggregator.ArgumentsAggregationException;
import org.junit.jupiter.params.aggregator.SimpleArgumentsAggregator;
import org.junit.jupiter.params.converter.ConvertWith;
import org.junit.jupiter.params.converter.TypedArgumentConverter;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.FieldSource;

public class OrderPricingParameterizedTest {
    record Money(int cents) {}

    record PriceCase(BigDecimal amount, boolean vip, BigDecimal expected) {}

    static class CentsConverter extends TypedArgumentConverter<String, Money> {
        protected CentsConverter() {
            super(String.class, Money.class);
        }

        @Override
        protected Money convert(String source) {
            return new Money(Integer.parseInt(source.trim()));
        }
    }

    static class PriceCaseAggregator extends SimpleArgumentsAggregator {
        @Override
        protected Object aggregateArguments(
                ArgumentsAccessor accessor,
                Class<?> targetType,
                AnnotatedElementContext elementContext,
                int index) throws ArgumentsAggregationException {
            return new PriceCase(
                new BigDecimal(accessor.getString(0)),
                accessor.getBoolean(1),
                new BigDecimal(accessor.getString(2)));
        }
    }

    static final List<BigDecimal> FIELD_AMOUNTS =
        List.of(new BigDecimal("100.00"), new BigDecimal("50.00"));

    private final OrderPricing pricing = new OrderPricing();

    @Test
    void storeResourcesClosedAfterFeatureClass() {
        List<String> lifecycle = OrderPricingFeatureTest.LIFECYCLE;
        assertThat(lifecycle).contains("close:store-one", "close:store-two");
        int lastAfterAll = Math.max(
            lifecycle.lastIndexOf("afterAll:one"),
            lifecycle.lastIndexOf("afterAll:two"));
        int lastClose = Math.max(
            lifecycle.lastIndexOf("close:store-one"),
            lifecycle.lastIndexOf("close:store-two"));
        assertThat(lastAfterAll).isGreaterThanOrEqualTo(0);
        assertThat(lastClose).isGreaterThan(lastAfterAll);
    }

    @ParameterizedTest
    @CsvSource({"100.00, true, 90.00", "100.00, false, 100.00", "250.00, true, 225.00"})
    void aggregatedCases(@AggregateWith(PriceCaseAggregator.class) PriceCase priceCase) {
        assertEquals(0, pricing.total(priceCase.amount(), priceCase.vip()).compareTo(priceCase.expected()));
    }

    @ParameterizedTest
    @CsvSource({"100", "250"})
    void typedConverterDiscount(@ConvertWith(CentsConverter.class) Money money) {
        BigDecimal subtotal = BigDecimal.valueOf(money.cents(), 2);
        assertThat(pricing.total(subtotal, true))
            .isEqualByComparingTo(subtotal.multiply(new BigDecimal("0.90")));
    }

    @ParameterizedTest
    @FieldSource("FIELD_AMOUNTS")
    void fieldSourceAmounts(BigDecimal amount) {
        assertThat(pricing.total(amount, false)).isEqualByComparingTo(amount);
    }
}
