package com.bred.rms.sync;

import com.bred.rms.models.Role;
import com.bred.rms.models.User;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertThrows;

class OfflineReceiptSyncServiceTest {
    @TempDir
    Path directory;

    @Test
    void recoversInterruptedSyncAndKeepsQueueBoundToItsOwner() throws Exception {
        byte[] key = new byte[32];
        Path file = directory.resolve("receipt-sync.enc");
        EncryptedOfflineQueueStore store = new EncryptedOfflineQueueStore(file, () -> key.clone());
        UUID userId = UUID.randomUUID();
        UUID companyId = UUID.randomUUID();
        Instant now = Instant.now();
        store.write(List.of(new EncryptedOfflineQueueStore.Operation(
                UUID.randomUUID().toString(), userId, companyId, UUID.randomUUID(), "create",
                JsonNodeFactory.instance.objectNode().put("receipt_no", "R-INTERRUPTED"),
                List.of(), "Syncing", 2, false, Instant.MAX, now, null, null, null)));
        User owner = new User(userId, "Queue Owner", "owner@example.test", Role.ENCODER, true,
                null, now, "Test Company", companyId);
        User otherUser = new User(UUID.randomUUID(), "Other User", "other@example.test", Role.ENCODER, true,
                null, now, "Test Company", companyId);

        try (OfflineReceiptSyncService service = new OfflineReceiptSyncService(
                store, null, null, () -> null)) {
            OfflineReceiptSyncService.Status recovered = service.statuses(owner).get(0);
            assertEquals("Queued", recovered.status());
            assertEquals(2, recovered.syncAttempts());
            assertTrue(recovered.retryable());
            assertTrue(recovered.lastError().contains("closed during synchronization"));
            assertTrue(service.statuses(otherUser).isEmpty());
        }
    }

    @Test
    void retriesTheSameFailedPayloadWithoutChangingItsIdempotencyKey() throws Exception {
        byte[] key = new byte[32];
        EncryptedOfflineQueueStore store = new EncryptedOfflineQueueStore(
                directory.resolve("retry-queue.enc"), () -> key.clone());
        UUID userId = UUID.randomUUID();
        UUID companyId = UUID.randomUUID();
        String idempotencyKey = UUID.randomUUID().toString();
        var payload = JsonNodeFactory.instance.objectNode().put("receipt_no", "R-RETRY");
        Instant now = Instant.now();
        store.write(List.of(new EncryptedOfflineQueueStore.Operation(
                idempotencyKey, userId, companyId, UUID.randomUUID(), "create",
                payload, List.of(), "Failed", 3, true, Instant.MAX, now,
                "The database could not confirm the save.", null, null)));
        User owner = new User(userId, "Queue Owner", "owner@example.test", Role.ENCODER, true,
                null, now, "Test Company", companyId);

        try (OfflineReceiptSyncService service = new OfflineReceiptSyncService(
                store, null, null, () -> null)) {
            service.retry(owner, idempotencyKey);
            EncryptedOfflineQueueStore.Operation retried = store.read().get(0);
            assertEquals(idempotencyKey, retried.idempotencyKey());
            assertEquals("Queued", retried.status());
            assertEquals(3, retried.syncAttempts());
            assertEquals(payload, retried.payload());
            assertTrue(retried.retryable());
            assertThrows(IllegalArgumentException.class, () -> service.retry(
                    new User(UUID.randomUUID(), "Other User", "other@example.test", Role.ENCODER, true,
                            null, now, "Test Company", companyId), idempotencyKey));
        }
    }

    @Test
    void allowsAReviewedNewUpdateAfterThePriorOperationConflicts() throws Exception {
        byte[] key = new byte[32];
        EncryptedOfflineQueueStore store = new EncryptedOfflineQueueStore(
                directory.resolve("conflict-queue.enc"), () -> key.clone());
        UUID userId = UUID.randomUUID();
        UUID companyId = UUID.randomUUID();
        UUID receiptId = UUID.randomUUID();
        Instant now = Instant.now();
        store.write(List.of(new EncryptedOfflineQueueStore.Operation(
                UUID.randomUUID().toString(), userId, companyId, receiptId, "update",
                JsonNodeFactory.instance.objectNode().put("notes", "stale edit"),
                List.of(), "Conflict", 1, false, Instant.MAX, now,
                "The receipt changed on the server.", receiptId, 3L)));
        User owner = new User(userId, "Queue Owner", "owner@example.test", Role.ENCODER, true,
                null, now, "Test Company", companyId);
        var values = JsonNodeFactory.instance.objectNode()
                .put("expectedVersion", 3)
                .put("receiptNo", "R-CONFLICT")
                .put("date", "2026-12-08")
                .put("type", "official_receipt")
                .put("supplierId", UUID.randomUUID().toString())
                .put("projectId", "")
                .put("discount", "0")
                .put("vat", "0")
                .put("additionalCharges", "0")
                .put("notes", "reviewed edit")
                .put("paymentMethod", "Cash")
                .put("ewtRate", "0")
                .put("classification", "UNCLASSIFIED")
                .put("supplierTaxClassification", "UNCLASSIFIED");
        values.putArray("items").addObject()
                .put("description", "Reviewed line")
                .put("quantity", "1")
                .put("unit", "pc")
                .put("unitPrice", "5");
        values.putArray("attachments");
        var retained = values.putArray("retainedAttachments");

        try (OfflineReceiptSyncService service = new OfflineReceiptSyncService(
                store, null, null, () -> null)) {
            OfflineReceiptSyncService.Status next = service.enqueue(owner, receiptId.toString(), values, retained);
            assertEquals("Queued", next.status());
            assertEquals(2, store.read().size());
            assertEquals("Conflict", store.read().get(0).status());
            assertEquals("reviewed edit", store.read().get(1).payload().path("notes").asText());
        }
    }

    @Test
    void marksOnlyNewUploadsAsPendingAttachmentPaths() throws Exception {
        byte[] key = new byte[32];
        EncryptedOfflineQueueStore store = new EncryptedOfflineQueueStore(
                directory.resolve("attachment-queue.enc"), () -> key.clone());
        UUID userId = UUID.randomUUID();
        UUID companyId = UUID.randomUUID();
        UUID receiptId = UUID.randomUUID();
        Instant now = Instant.now();
        User actor = new User(userId, "Queue Owner", "owner@example.test", Role.ENCODER, true,
                null, now, "Test Company", companyId);
        var values = JsonNodeFactory.instance.objectNode()
                .put("expectedVersion", 2)
                .put("receiptNo", "R-ATTACHMENT")
                .put("date", "2026-12-08")
                .put("type", "official_receipt")
                .put("supplierId", UUID.randomUUID().toString())
                .put("projectId", "")
                .put("discount", "0")
                .put("vat", "0")
                .put("additionalCharges", "0")
                .put("notes", "attachment sync")
                .put("paymentMethod", "Cash")
                .put("ewtRate", "0")
                .put("classification", "UNCLASSIFIED")
                .put("supplierTaxClassification", "UNCLASSIFIED");
        values.putArray("items").addObject()
                .put("description", "Receipt item")
                .put("quantity", "1")
                .put("unit", "pc")
                .put("unitPrice", "5");
        values.putArray("retainedAttachments").addObject()
                .put("fileName", "existing.pdf")
                .put("storagePath", receiptId + "/existing.pdf");
        values.putArray("attachments").addObject()
                .put("name", "scan.pdf")
                .put("data", Base64.getEncoder().encodeToString(new byte[]{1, 2, 3}));

        try (OfflineReceiptSyncService service = new OfflineReceiptSyncService(
                store, null, null, () -> null)) {
            service.enqueue(actor, receiptId.toString(), values, values.path("retainedAttachments"));
            EncryptedOfflineQueueStore.Operation operation = store.read().get(0);
            String pendingPath = operation.payload().path("pending_attachment_paths").get(0).asText();

            assertEquals(1, operation.payload().path("pending_attachment_paths").size());
            assertEquals(receiptId + "/existing.pdf",
                    operation.payload().path("attachments").get(0).path("storage_path").asText());
            assertEquals(pendingPath,
                    operation.payload().path("attachments").get(1).path("storage_path").asText());
            assertEquals(pendingPath, operation.attachments().get(0).storagePath());
        }
    }
}
