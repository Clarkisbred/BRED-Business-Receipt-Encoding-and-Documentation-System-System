package com.bred.rms.repositories;

import com.bred.rms.models.Receipt;

import java.util.List;

/** One server-filtered slice of the receipt directory. */
public record ReceiptPage(List<Receipt> receipts, long totalCount) {
    public ReceiptPage {
        receipts = List.copyOf(receipts);
        if (totalCount < receipts.size()) {
            throw new IllegalArgumentException("The total receipt count cannot be smaller than the page.");
        }
    }
}
