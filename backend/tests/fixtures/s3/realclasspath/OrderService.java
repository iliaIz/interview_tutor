package com.acme.s3;

import java.math.BigDecimal;

public class OrderService {
    public BigDecimal total(BigDecimal subtotal, boolean vip) {
        BigDecimal base = subtotal == null ? BigDecimal.ZERO : subtotal;
        if (vip) {
            return base.multiply(new BigDecimal("0.90"));
        }
        return base;
    }
}
