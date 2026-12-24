package com.acme.s3;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;

public class OrderTotalFeatureTest {

    private final OrderService service = new OrderService();

    @Test
    void vipGetsTenPercentDiscount() {
        assertThat(service.total(new BigDecimal("100.00"), true))
            .isEqualByComparingTo(new BigDecimal("90.00"));
    }

    @Test
    void nonVipPaysExactSubtotal() {
        assertThat(service.total(new BigDecimal("50.00"), false))
            .isEqualByComparingTo(new BigDecimal("50.00"));
    }

    @Test
    void nullSubtotalIsZero() {
        assertEquals(0, service.total(null, false).compareTo(BigDecimal.ZERO));
    }
}
