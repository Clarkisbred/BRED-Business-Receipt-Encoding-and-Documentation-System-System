package com.bred.rms.repositories.supabase;

import com.fasterxml.jackson.databind.JsonNode;
import com.bred.rms.models.Attachment;
import com.bred.rms.models.InvoicePayment;
import com.bred.rms.models.Receipt;
import com.bred.rms.models.ReceiptItem;
import com.bred.rms.models.ReceiptType;
import com.bred.rms.repositories.ReceiptRepository;
import com.bred.rms.repositories.ReceiptPage;
import com.bred.rms.repositories.ReceiptPageRepository;
import com.bred.rms.repositories.RepositoryException;
import com.bred.rms.repositories.SavedReceiptReadbackException;
import com.bred.rms.services.ReceiptQuery;
import com.bred.rms.supabase.RestClient;
import com.bred.rms.supabase.SupabaseException;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

/** Receipts over PostgREST; writes go through the save_receipt / delete_receipt RPCs. */
public final class SupabaseReceiptRepository implements ReceiptRepository, ReceiptPageRepository {
    private static final String SELECT = "select=*,receipt_items(*),receipt_attachments(*),invoice_payments(*)";
    private final RestClient rest;

    public SupabaseReceiptRepository(RestClient rest) { this.rest = rest; }

    @Override public List<Receipt> findAll() {
        try {
            List<Receipt> out = new ArrayList<>();
            for (JsonNode row : rest.selectAll("receipts", SELECT + "&order=receipt_date.desc,created_at.desc,id.asc")) out.add(map(row));
            return out;
        } catch (SupabaseException e) { throw SupabaseErrors.translate(e); }
    }

    @Override public ReceiptPage findPage(ReceiptQuery query, int offset, int limit) {
        if (offset < 0 || limit < 1 || limit > 100) {
            throw new IllegalArgumentException("Receipt pages must use an offset of zero or more and a limit from 1 to 100.");
        }
        ReceiptQuery q = query == null ? ReceiptQuery.all() : query;
        Map<String, Object> input = new LinkedHashMap<>();
        input.put("p_text", q.text());
        input.put("p_from", q.from() == null ? null : q.from().toString());
        input.put("p_to", q.to() == null ? null : q.to().toString());
        input.put("p_supplier_id", q.supplierId() == null ? null : q.supplierId().toString());
        input.put("p_project_id", q.projectId() == null ? null : q.projectId().toString());
        input.put("p_page_size", limit);
        input.put("p_offset", offset);
        try {
            JsonNode result = rest.rpc("search_receipts_page", input);
            JsonNode rows = result.path("receipts");
            if (!rows.isArray() || !result.path("total_count").canConvertToLong()) {
                throw new RepositoryException("The server returned an invalid receipt page.", false);
            }
            List<Receipt> page = new ArrayList<>();
            rows.forEach(row -> page.add(map(row)));
            return new ReceiptPage(page, result.path("total_count").asLong());
        } catch (SupabaseException e) {
            throw SupabaseErrors.translate(e);
        }
    }

    @Override public Optional<Receipt> findById(UUID id) {
        try {
            JsonNode rows = rest.select("receipts", "id=eq." + id + "&" + SELECT);
            return rows.isArray() && rows.size() > 0 ? Optional.of(map(rows.get(0))) : Optional.empty();
        } catch (SupabaseException e) { throw SupabaseErrors.translate(e); }
    }

    @Override public Receipt save(Receipt r) {
        return saveUsingRpc(r, "save_receipt");
    }

    @Override public InvoicePayment recordInvoicePayment(UUID receiptId, BigDecimal amount, LocalDate paymentDate,
                                                         String paymentMethod, String otherMethod, String reference, UUID requestKey) {
        Map<String, Object> input = new LinkedHashMap<>();
        input.put("p_receipt_id", receiptId.toString());
        input.put("p_amount", amount);
        input.put("p_payment_date", paymentDate.toString());
        input.put("p_payment_method", paymentMethod);
        input.put("p_other_method", otherMethod == null ? "" : otherMethod);
        input.put("p_reference", reference == null ? "" : reference);
        input.put("p_request_key", requestKey.toString());
        return invokePaymentRpc("record_invoice_payment", input);
    }

    @Override public InvoicePayment updateInvoicePayment(UUID receiptId, UUID paymentId, BigDecimal amount,
                                                         LocalDate paymentDate, String paymentMethod, String otherMethod,
                                                         String reference) {
        Map<String, Object> input = new LinkedHashMap<>();
        input.put("p_receipt_id", receiptId.toString());
        input.put("p_payment_id", paymentId.toString());
        input.put("p_amount", amount);
        input.put("p_payment_date", paymentDate.toString());
        input.put("p_payment_method", paymentMethod);
        input.put("p_other_method", otherMethod == null ? "" : otherMethod);
        input.put("p_reference", reference == null ? "" : reference);
        return invokePaymentRpc("update_invoice_payment", input);
    }

    @Override public void deleteInvoicePayment(UUID receiptId, UUID paymentId) {
        try {
            rest.rpc("delete_invoice_payment", Map.of(
                    "p_receipt_id", receiptId.toString(), "p_payment_id", paymentId.toString()));
        } catch (SupabaseException e) {
            throw SupabaseErrors.translate(e);
        }
    }

    private InvoicePayment invokePaymentRpc(String function, Map<String, Object> input) {
        try {
            JsonNode result = rest.rpc(function, input);
            UUID paymentId = UUID.fromString(result.asText());
            JsonNode rows = rest.select("invoice_payments", "id=eq." + paymentId);
            if (!rows.isArray() || rows.isEmpty()) {
                throw new RepositoryException("Payment was saved but could not be read back.", false);
            }
            return mapPayment(rows.get(0));
        } catch (SupabaseException e) {
            throw SupabaseErrors.translate(e);
        }
    }

    @Override public Receipt saveApprovedImport(Receipt r) {
        if (r.id() != null) {
            throw new RepositoryException("AI receipt imports can only create new receipts.", false);
        }
        Map<String, Object> p = payload(r);
        p.put("attachments", List.of());
        p.remove("company_id");
        return invokeSaveRpc(p, "approve_ai_import_receipt");
    }

    @Override public Receipt saveApprovedImportAttachments(Receipt r) {
        if (r.id() == null) {
            throw new RepositoryException("Save the imported receipt before linking attachments.", false);
        }
        Map<String, Object> p = payload(r);
        p.put("operation", "attachments");
        return invokeSaveRpc(p, "approve_ai_import_receipt");
    }

    private Receipt saveUsingRpc(Receipt r, String rpcName) {
        return invokeSaveRpc(payload(r), rpcName);
    }

    private Receipt invokeSaveRpc(Map<String, Object> p, String rpcName) {
        try {
            JsonNode id = rest.rpc(rpcName, Map.of("p", p));
            UUID savedId = UUID.fromString(id.asText());
            try {
                return findById(savedId).orElseThrow(() ->
                        new RepositoryException("The receipt was saved but could not be read back.", false));
            } catch (RuntimeException e) {
                throw new SavedReceiptReadbackException(savedId, e);
            }
        } catch (SupabaseException e) { throw SupabaseErrors.translate(e); }
    }

    private static Map<String, Object> payload(Receipt r) {
        Map<String, Object> p = new LinkedHashMap<>();
        if (r.id() != null) p.put("id", r.id().toString());
        p.put("receipt_no", r.receiptNo().trim());
        p.put("receipt_date", r.date().toString());
        p.put("receipt_type", r.type().dbValue());
        p.put("supplier_id", r.supplierId().toString());
        p.put("project_id", r.projectId() == null ? null : r.projectId().toString());
        p.put("discount", r.discount());
        p.put("vat", r.vat());
        p.put("additional_charges", r.additionalCharges());
        p.put("notes", r.notes());
        p.put("payment_method", r.paymentMethod());
        p.put("ewt_rate", r.ewtRate());
        p.put("classification", r.classification());
        p.put("supplier_tax_classification", r.supplierTaxClassification());
        List<Map<String, Object>> items = new ArrayList<>();
        for (ReceiptItem i : r.items()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("description", i.description());
            m.put("quantity", i.quantity());
            m.put("unit", i.unit());
            m.put("unit_price", i.unitPrice());
            items.add(m);
        }
        p.put("items", items);
        List<Map<String, Object>> atts = new ArrayList<>();
        for (Attachment a : r.attachments()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("file_name", a.fileName());
            m.put("storage_path", a.storagePath());
            atts.add(m);
        }
        p.put("attachments", atts);
        return p;
    }

    @Override public List<String> delete(UUID id) {
        try {
            JsonNode paths = rest.rpc("delete_receipt", Map.of("p_id", id.toString()));
            List<String> out = new ArrayList<>();
            if (paths.isArray()) paths.forEach(n -> out.add(n.asText()));
            return out;
        } catch (SupabaseException e) { throw SupabaseErrors.translate(e); }
    }

    private static Receipt map(JsonNode row) {
        List<JsonNode> itemRows = new ArrayList<>();
        row.path("receipt_items").forEach(itemRows::add);
        itemRows.sort(Comparator.comparingInt(n -> n.path("line_no").asInt()));
        List<ReceiptItem> items = new ArrayList<>();
        for (JsonNode n : itemRows) items.add(new ReceiptItem(Json.text(n, "description"), Json.decimal(n, "quantity"),
                n.hasNonNull("unit") ? Json.text(n, "unit") : "pc", Json.decimal(n, "unit_price")));
        List<Attachment> atts = new ArrayList<>();
        for (JsonNode n : row.path("receipt_attachments")) atts.add(new Attachment(Json.text(n, "file_name"), Json.text(n, "storage_path")));
        List<InvoicePayment> payments = new ArrayList<>();
        for (JsonNode n : row.path("invoice_payments")) payments.add(mapPayment(n));
        return new Receipt(Json.uuid(row, "id"), Json.text(row, "receipt_no"), Json.date(row, "receipt_date"),
                ReceiptType.fromDb(Json.text(row, "receipt_type")), Json.uuid(row, "supplier_id"), Json.uuid(row, "project_id"),
                items, Json.decimal(row, "discount"), Json.decimal(row, "vat"), Json.decimal(row, "additional_charges"),
                atts, Json.uuid(row, "encoded_by"), Json.instant(row, "created_at"), Json.instant(row, "modified_at"),
                Json.uuid(row, "company_id"), Json.text(row, "notes"),
                row.hasNonNull("payment_method") ? Json.text(row, "payment_method") : "Cash",
                Json.decimal(row, "ewt_rate"),
                row.hasNonNull("classification") ? Json.text(row, "classification") : "Unclassified",
                row.hasNonNull("supplier_tax_classification")
                        ? Json.text(row, "supplier_tax_classification") : "UNCLASSIFIED", payments,
                row.path("sync_version").asLong(1));
    }

    private static InvoicePayment mapPayment(JsonNode row) {
        return new InvoicePayment(Json.uuid(row, "id"), Json.uuid(row, "receipt_id"),
                Json.decimal(row, "amount"), Json.date(row, "payment_date"),
                Json.text(row, "payment_method"), Json.text(row, "reference"),
                Json.uuid(row, "recorded_by"), Json.instant(row, "recorded_at"), Json.uuid(row, "request_key"),
                row.path("other_method").asText(""));
    }
}
