package com.bred.rms.repositories;

import com.bred.rms.models.Receipt;
import com.bred.rms.models.InvoicePayment;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** Stores receipts with their items and attachment records. */
public interface ReceiptRepository {
    List<Receipt> findAll();

    Optional<Receipt> findById(UUID id);

    /** Inserts or updates (by id) atomically with items and attachment rows; returns the stored receipt. */
    Receipt save(Receipt receipt);

    /** Records a payment only when the latest invoice balance can accommodate it. */
    default InvoicePayment recordInvoicePayment(UUID receiptId, BigDecimal amount, LocalDate paymentDate,
                                                String paymentMethod, String otherMethod, String reference, UUID requestKey) {
        throw new RepositoryException("Invoice payments are not supported by this repository.", false);
    }

    default InvoicePayment recordInvoicePayment(UUID receiptId, BigDecimal amount, LocalDate paymentDate,
                                                String paymentMethod, String reference, UUID requestKey) {
        return recordInvoicePayment(receiptId, amount, paymentDate, paymentMethod, "", reference, requestKey);
    }

    /** Updates an existing payment; implementations must revalidate the invoice balance atomically. */
    default InvoicePayment updateInvoicePayment(UUID receiptId, UUID paymentId, BigDecimal amount,
                                                LocalDate paymentDate, String paymentMethod, String otherMethod,
                                                String reference) {
        throw new RepositoryException("Invoice payment changes are not supported by this repository.", false);
    }

    default InvoicePayment updateInvoicePayment(UUID receiptId, UUID paymentId, BigDecimal amount,
                                                LocalDate paymentDate, String paymentMethod, String reference) {
        return updateInvoicePayment(receiptId, paymentId, amount, paymentDate, paymentMethod, "", reference);
    }

    /** Deletes an existing payment after the caller has confirmed the change. */
    default void deleteInvoicePayment(UUID receiptId, UUID paymentId) {
        throw new RepositoryException("Invoice payment changes are not supported by this repository.", false);
    }

    /**
     * Creates a new AI-imported receipt through a server-side administrator/company authorization gate.
     * Implementations without that server authorization must fail closed.
     */
    default Receipt saveApprovedImport(Receipt receipt) {
        throw new RepositoryException("AI receipt approval requires server-side authorization.", false);
    }

    /** Links attachments to a saved imported receipt through the same server-side approval gate. */
    default Receipt saveApprovedImportAttachments(Receipt receipt) {
        throw new RepositoryException("AI receipt attachment linking requires server-side authorization.", false);
    }

    /** Deletes a receipt (admin only) and returns the Storage paths of its attachments so files can be removed. */
    List<String> delete(UUID id);
}
