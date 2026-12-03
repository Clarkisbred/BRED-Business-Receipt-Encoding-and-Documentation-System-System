package com.bred.rms.models;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

/** An auditable payment recorded against a Sales or Cash Invoice. */
public record InvoicePayment(UUID id, UUID receiptId, BigDecimal amount, LocalDate paymentDate,
                             String paymentMethod, String reference, UUID recordedBy, Instant recordedAt,
                             UUID requestKey, String otherMethod) {
    private static final java.util.Set<String> PAYMENT_METHODS = java.util.Set.of(
            "Cash", "Bank Transfer", "Check", "Manager's Check", "Credit Card", "Debit Card",
            "E-Wallet", "Over-the-Counter", "Other", "Card", "E-wallet");

    public InvoicePayment {
        if (id == null || receiptId == null || amount == null || amount.signum() <= 0
                || paymentDate == null || recordedAt == null) {
            throw new IllegalArgumentException("Invoice payment details are incomplete.");
        }
        if (!PAYMENT_METHODS.contains(paymentMethod)) {
            throw new IllegalArgumentException("Choose a supported payment method.");
        }
        otherMethod = otherMethod == null ? "" : otherMethod.trim();
        if (otherMethod.length() > 100 || ("Other".equals(paymentMethod) && otherMethod.isBlank())) {
            throw new IllegalArgumentException("Enter a valid description for the Other payment method.");
        }
        if (!"Other".equals(paymentMethod)) otherMethod = "";
        reference = reference == null ? "" : reference.trim();
    }

    public InvoicePayment(UUID id, UUID receiptId, BigDecimal amount, LocalDate paymentDate,
                         String paymentMethod, String reference, UUID recordedBy, Instant recordedAt,
                         UUID requestKey) {
        this(id, receiptId, amount, paymentDate, paymentMethod, reference, recordedBy, recordedAt, requestKey, "");
    }

    public InvoicePayment(UUID id, UUID receiptId, BigDecimal amount, LocalDate paymentDate,
                          String paymentMethod, String reference, UUID recordedBy, Instant recordedAt) {
        this(id, receiptId, amount, paymentDate, paymentMethod, reference, recordedBy, recordedAt, null, "");
    }
}
