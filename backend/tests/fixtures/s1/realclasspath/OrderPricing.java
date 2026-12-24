package com.assessment.pricing;

import java.math.BigDecimal;

public class OrderPricing {
    public BigDecimal total(BigDecimal subtotal, boolean vip) {
        BigDecimal base = subtotal == null ? BigDecimal.ZERO : subtotal;
        if (vip) {
            return base.multiply(new BigDecimal("0.90"));
        }
        return base;
    }

    public int stockAlert(int quantity) {
        if (quantity <= 0) {
            throw new IllegalArgumentException("quantity must be positive");
        }
        return quantity;
    }
}
