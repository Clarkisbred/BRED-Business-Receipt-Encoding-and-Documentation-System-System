package com.bred.rms.sync;

import com.bred.rms.models.User;
import com.bred.rms.repositories.AttachmentException;
import com.bred.rms.repositories.AttachmentRules;
import com.bred.rms.repositories.supabase.SupabaseAttachmentStore;
import com.bred.rms.supabase.RestClient;
import com.bred.rms.supabase.SupabaseException;
import com.bred.rms.supabase.SupabaseHttp;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.io.IOException;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import java.util.logging.Level;
import java.util.logging.Logger;

/** Durable desktop outbox for receipt creates and updates; invoice payments are never queued here. */
public final class OfflineReceiptSyncService implements AutoCloseable {
    public record Status(
            String idempotencyKey,
            String operation,
            String status,
            int syncAttempts,
            boolean retryable,
            Instant updatedAt,
            String lastError,
            UUID receiptId,
            UUID serverRecordId,
            Long serverVersion
    ) { }

    private record UploadInput(String fileName, byte[] contents) { }

    private static final Logger LOGGER = Logger.getLogger(OfflineReceiptSyncService.class.getName());
    private static final int MAX_PENDING_OPERATIONS = 100;
    private static final long MAX_ATTACHMENT_BYTES = AttachmentRules.MAX_BYTES;
    private final EncryptedOfflineQueueStore store;
    private final RestClient rest;
    private final SupabaseAttachmentStore attachments;
    private final Supplier<User> currentUser;
    private final ScheduledExecutorService worker;
    private final java.util.Set<String> inFlight = java.util.concurrent.ConcurrentHashMap.newKeySet();

    public OfflineReceiptSyncService(EncryptedOfflineQueueStore store, RestClient rest,
                                    SupabaseAttachmentStore attachments, Supplier<User> currentUser)
            throws IOException {
        this.store = store;
        this.rest = rest;
        this.attachments = attachments;
        this.currentUser = currentUser;
        recoverInterruptedOperations();
        worker = Executors.newSingleThreadScheduledExecutor(task -> {
            Thread thread = new Thread(task, "bred-receipt-sync");
            thread.setDaemon(true);
            return thread;
        });
        worker.scheduleWithFixedDelay(this::processDueSafely, 0, 10, TimeUnit.SECONDS);
    }

    /** Creates a durable operation from validated form data and schedules its synchronization. */
    public synchronized Status enqueue(User actor, String receiptIdText, JsonNode values, JsonNode retainedAttachments)
            throws IOException {
        requireActor(actor);
        if (values == null || !values.isObject()) {
            throw new IllegalArgumentException("The receipt data is incomplete.");
        }
        boolean update = receiptIdText != null && !receiptIdText.isBlank();
        UUID receiptId = update ? parseUuid(receiptIdText, "Choose a receipt to edit.") : UUID.randomUUID();
        long expectedVersion = update ? values.path("expectedVersion").asLong(0) : 0;
        if (update && expectedVersion < 1) {
            throw new IllegalArgumentException("Refresh this receipt before saving it offline.");
        }

        List<EncryptedOfflineQueueStore.Operation> operations = new ArrayList<>(store.read());
        operations.removeIf(operation -> List.of("Synced", "Cancelled").contains(operation.status()));
        if (operations.size() >= MAX_PENDING_OPERATIONS) {
            throw new IllegalStateException("The receipt queue is full. Connect to the Cloud Database before adding more.");
        }
        if (update && operations.stream().anyMatch(operation ->
                operation.userId().equals(actor.id()) && operation.companyId().equals(actor.companyId())
                        && operation.receiptId().equals(receiptId)
                        && List.of("Queued", "Syncing").contains(operation.status()))) {
            throw new IllegalStateException("This receipt already has a pending change. Wait for it to sync before editing again.");
        }

        String key = UUID.randomUUID().toString();
        ObjectNode payload = toDatabasePayload(values, receiptId, update, expectedVersion, retainedAttachments);
        List<EncryptedOfflineQueueStore.PendingAttachment> pendingAttachments =
                readUploads(values.path("attachments"), receiptId, key, payload.withArray("attachments"),
                        payload.withArray("pending_attachment_paths"));
        Instant now = Instant.now();
        EncryptedOfflineQueueStore.Operation operation = new EncryptedOfflineQueueStore.Operation(
                key, actor.id(), actor.companyId(), receiptId, update ? "update" : "create",
                payload, pendingAttachments, "Queued", 0, true, now, now, null, null, null);
        operations.add(operation);
        store.write(operations);
        worker.execute(this::processDueSafely);
        return toStatus(operation);
    }

    /** Returns status metadata for the active user's company without exposing queued receipt payloads. */
    public List<Status> statuses(User actor) throws IOException {
        requireActor(actor);
        return store.read().stream()
                .filter(operation -> operation.userId().equals(actor.id())
                        && operation.companyId().equals(actor.companyId()))
                .sorted(Comparator.comparing(EncryptedOfflineQueueStore.Operation::updatedAt).reversed())
                .map(OfflineReceiptSyncService::toStatus)
                .toList();
    }

    /** Retries a recoverable failed operation using its original immutable payload and idempotency key. */
    public synchronized void retry(User actor, String idempotencyKey) throws IOException {
        requireActor(actor);
        List<EncryptedOfflineQueueStore.Operation> operations = new ArrayList<>(store.read());
        int index = findOwnedOperation(operations, actor, idempotencyKey);
        EncryptedOfflineQueueStore.Operation prior = operations.get(index);
        if (!"Failed".equals(prior.status()) || !prior.retryable()) {
            throw new IllegalArgumentException("This receipt change cannot be retried automatically. Review the current receipt first.");
        }
        operations.set(index, copy(prior, "Queued", prior.syncAttempts(), true, Instant.now(),
                Instant.now(), prior.lastError(), prior.serverRecordId(), prior.serverVersion(),
                prior.payload(), prior.attachments()));
        store.write(operations);
        worker.execute(this::processDueSafely);
    }

    private void processDueSafely() {
        try {
            processDue();
        } catch (IOException error) {
            LOGGER.log(Level.WARNING, "The local receipt queue could not be read or updated.", error);
        }
    }

    private void processDue() throws IOException {
        User actor = currentUser.get();
        if (actor == null || !actor.active() || actor.companyId() == null) return;
        List<EncryptedOfflineQueueStore.Operation> operations = store.read();
        for (EncryptedOfflineQueueStore.Operation operation : operations) {
            if (!operation.userId().equals(actor.id()) || !operation.companyId().equals(actor.companyId())) continue;
            if (!"Queued".equals(operation.status())
                    && !("Failed".equals(operation.status()) && operation.retryable()
                    && !operation.nextAttemptAt().isAfter(Instant.now()))) continue;
            if (inFlight.add(operation.idempotencyKey())) {
                try {
                    process(operation);
                } finally {
                    inFlight.remove(operation.idempotencyKey());
                }
            }
        }
    }

    private void process(EncryptedOfflineQueueStore.Operation queued) throws IOException {
        EncryptedOfflineQueueStore.Operation running = changeStatus(queued.idempotencyKey(),
                "Syncing", queued.syncAttempts() + 1, false, Instant.now(), null,
                queued.serverRecordId(), queued.serverVersion(), queued.payload(), queued.attachments());
        try {
            rest.rpc("enqueue_offline_operation", Map.of(
                    "p_idempotency_key", running.idempotencyKey(),
                    "p_entity_type", "receipt",
                    "p_payload", running.payload()));

            for (EncryptedOfflineQueueStore.PendingAttachment attachment : running.attachments()) {
                byte[] contents = attachment.contents();
                try {
                    this.attachments.uploadAtPath(running.receiptId(), attachment.storagePath(),
                            attachment.fileName(), contents);
                } finally {
                    java.util.Arrays.fill(contents, (byte) 0);
                }
            }

            rest.rpc("sync_offline_receipt", Map.of("p_idempotency_key", running.idempotencyKey()));
            JsonNode rows = rest.select("offline_queue",
                    "select=status,last_error,server_record_id,server_version,sync_attempts"
                            + "&idempotency_key=eq." + running.idempotencyKey());
            if (!rows.isArray() || rows.isEmpty()) {
                throw new SupabaseException(SupabaseHttp.BAD_RESPONSE,
                        "The synchronization result could not be read.");
            }
            JsonNode remote = rows.get(0);
            String remoteStatus = remote.path("status").asText("Failed");
            String error = remote.path("last_error").isTextual() ? remote.path("last_error").asText() : null;
            UUID serverId = uuidOrNull(remote.path("server_record_id").asText(null));
            Long serverVersion = remote.path("server_version").canConvertToLong()
                    ? remote.path("server_version").asLong() : null;
            if ("Synced".equals(remoteStatus)) {
                if (serverId == null || serverVersion == null || serverVersion < 1) {
                    throw new SupabaseException(SupabaseHttp.BAD_RESPONSE,
                            "The synchronization result could not be verified.");
                }
                changeStatus(running.idempotencyKey(), "Synced", remote.path("sync_attempts").asInt(running.syncAttempts()),
                        false, Instant.MAX, null, serverId, serverVersion, null, List.of());
            } else if ("Conflict".equals(remoteStatus)) {
                changeStatus(running.idempotencyKey(), "Conflict", remote.path("sync_attempts").asInt(running.syncAttempts()),
                        false, Instant.MAX, safeError(error), serverId, serverVersion,
                        running.payload(), running.attachments());
            } else {
                changeStatus(running.idempotencyKey(), "Failed",
                        remote.path("sync_attempts").asInt(running.syncAttempts()), true,
                        Instant.MAX, safeError(error), serverId, serverVersion,
                        running.payload(), running.attachments());
            }
        } catch (AttachmentException failure) {
            fail(running, failure.isNetwork(), failure.isNetwork()
                    ? "Waiting for a connection. BRED will retry this receipt automatically."
                    : failure.getMessage());
        } catch (SupabaseException failure) {
            boolean retryable = failure.status() == 0 || failure.status() >= 500 || failure.status() == 401;
            String message = failure.status() == 0
                    ? "Waiting for a connection. BRED will retry this receipt automatically."
                    : failure.status() == 401
                    ? "Sign in again to continue syncing this receipt."
                    : failure.status() >= 500
                    ? "The Cloud Database is temporarily unavailable. BRED will retry this receipt."
                    : "The Cloud Database rejected this receipt. Review it before resubmitting.";
            fail(running, retryable, message);
        }
    }

    private void fail(EncryptedOfflineQueueStore.Operation operation, boolean retryable, String message)
            throws IOException {
        Instant next = retryable ? Instant.now().plusSeconds(backoffSeconds(operation.syncAttempts())) : Instant.MAX;
        changeStatus(operation.idempotencyKey(), "Failed", operation.syncAttempts(), retryable, next,
                safeError(message), operation.serverRecordId(), operation.serverVersion(),
                operation.payload(), operation.attachments());
    }

    private synchronized EncryptedOfflineQueueStore.Operation changeStatus(
            String key, String status, int attempts, boolean retryable, Instant nextAttemptAt,
            String error, UUID serverRecordId, Long serverVersion, JsonNode payload,
            List<EncryptedOfflineQueueStore.PendingAttachment> attachments) throws IOException {
        List<EncryptedOfflineQueueStore.Operation> operations = new ArrayList<>(store.read());
        int index = -1;
        for (int i = 0; i < operations.size(); i++) {
            if (operations.get(i).idempotencyKey().equals(key)) {
                index = i;
                break;
            }
        }
        if (index < 0) throw new IOException("A queued receipt operation disappeared before its status was saved.");
        EncryptedOfflineQueueStore.Operation prior = operations.get(index);
        EncryptedOfflineQueueStore.Operation updated = copy(prior, status, attempts, retryable,
                nextAttemptAt, Instant.now(), error, serverRecordId, serverVersion, payload, attachments);
        operations.set(index, updated);
        store.write(operations);
        return updated;
    }

    private void recoverInterruptedOperations() throws IOException {
        List<EncryptedOfflineQueueStore.Operation> operations = new ArrayList<>(store.read());
        boolean changed = false;
        for (int i = 0; i < operations.size(); i++) {
            EncryptedOfflineQueueStore.Operation operation = operations.get(i);
            if ("Syncing".equals(operation.status())) {
                operations.set(i, copy(operation, "Queued", operation.syncAttempts(), true,
                        Instant.now(), Instant.now(),
                        "BRED closed during synchronization. The receipt is queued to retry safely.",
                        operation.serverRecordId(), operation.serverVersion(),
                        operation.payload(), operation.attachments()));
                changed = true;
            }
        }
        if (changed) store.write(operations);
    }

    private int findOwnedOperation(List<EncryptedOfflineQueueStore.Operation> operations,
                                  User actor, String key) {
        for (int i = 0; i < operations.size(); i++) {
            EncryptedOfflineQueueStore.Operation operation = operations.get(i);
            if (operation.idempotencyKey().equals(key) && operation.userId().equals(actor.id())
                    && operation.companyId().equals(actor.companyId())) return i;
        }
        throw new IllegalArgumentException("That queued receipt is no longer available.");
    }

    private static ObjectNode toDatabasePayload(JsonNode values, UUID receiptId, boolean update,
                                                long expectedVersion, JsonNode retainedAttachments) {
        ObjectNode payload = com.fasterxml.jackson.databind.node.JsonNodeFactory.instance.objectNode();
        payload.put("operation", update ? "update" : "create");
        payload.put("id", receiptId.toString());
        if (update) payload.put("expected_version", expectedVersion);
        payload.put("receipt_no", required(values, "receiptNo"));
        payload.put("receipt_date", required(values, "date"));
        payload.put("receipt_type", required(values, "type"));
        payload.put("supplier_id", required(values, "supplierId"));
        putNullable(payload, "project_id", values.path("projectId").asText(""));
        payload.put("discount", numeric(values, "discount"));
        payload.put("vat", numeric(values, "vat"));
        payload.put("additional_charges", numeric(values, "additionalCharges"));
        payload.put("notes", values.path("notes").asText(""));
        payload.put("payment_method", required(values, "paymentMethod"));
        payload.put("ewt_rate", numeric(values, "ewtRate"));
        payload.put("classification", required(values, "classification"));
        payload.put("supplier_tax_classification", required(values, "supplierTaxClassification"));
        payload.putArray("pending_attachment_paths");

        JsonNode items = values.path("items");
        if (!items.isArray() || items.isEmpty()) {
            throw new IllegalArgumentException("Add at least one receipt item before saving offline.");
        }
        ArrayNode savedItems = payload.putArray("items");
        for (JsonNode item : items) {
            ObjectNode saved = savedItems.addObject();
            saved.put("description", required(item, "description"));
            saved.put("quantity", numeric(item, "quantity"));
            saved.put("unit", item.path("unit").asText("pc"));
            saved.put("unit_price", numeric(item, "unitPrice"));
        }

        ArrayNode savedAttachments = payload.putArray("attachments");
        if (retainedAttachments != null && !retainedAttachments.isMissingNode()) {
            if (!retainedAttachments.isArray()) {
                throw new IllegalArgumentException("Receipt attachments must be a list.");
            }
            if (!update && !retainedAttachments.isEmpty()) {
                throw new IllegalArgumentException("A new receipt cannot retain existing attachments.");
            }
            for (JsonNode attachment : retainedAttachments) {
                ObjectNode saved = savedAttachments.addObject();
                saved.put("file_name", required(attachment, "fileName"));
                saved.put("storage_path", required(attachment, "storagePath"));
            }
        }
        return payload;
    }

    private static List<EncryptedOfflineQueueStore.PendingAttachment> readUploads(
            JsonNode uploads, UUID receiptId, String key, ArrayNode payloadAttachments,
            ArrayNode pendingAttachmentPaths) {
        if (uploads == null || uploads.isMissingNode() || uploads.isNull()) return List.of();
        if (!uploads.isArray()) throw new IllegalArgumentException("Receipt attachments must be a list.");
        List<EncryptedOfflineQueueStore.PendingAttachment> pending = new ArrayList<>();
        long totalBytes = 0;
        for (JsonNode upload : uploads) {
            String fileName = required(upload, "name");
            if (AttachmentRules.contentType(fileName) == null) {
                throw new IllegalArgumentException("Attachments must be PNG, JPG, or PDF files.");
            }
            byte[] contents;
            try {
                contents = Base64.getDecoder().decode(required(upload, "data"));
            } catch (IllegalArgumentException invalid) {
                throw new IllegalArgumentException("An attachment could not be read. Please choose it again.");
            }
            totalBytes += contents.length;
            if (contents.length == 0 || contents.length > MAX_ATTACHMENT_BYTES || totalBytes > MAX_ATTACHMENT_BYTES) {
                java.util.Arrays.fill(contents, (byte) 0);
                throw new IllegalArgumentException("Receipt attachments must total 10 MB or less.");
            }
            String safeName = fileName.replaceAll("[^A-Za-z0-9._-]", "_");
            if (safeName.length() > 120) {
                int dot = safeName.lastIndexOf('.');
                String extension = dot > 0 ? safeName.substring(dot) : "";
                safeName = safeName.substring(0, Math.min(120 - extension.length(), safeName.length())) + extension;
            }
            String path = receiptId + "/" + key + "-" + safeName;
            if (path.length() > 400) {
                java.util.Arrays.fill(contents, (byte) 0);
                throw new IllegalArgumentException("Attachment file names must be shorter.");
            }
            ObjectNode metadata = payloadAttachments.addObject();
            metadata.put("file_name", fileName);
            metadata.put("storage_path", path);
            pendingAttachmentPaths.add(path);
            pending.add(new EncryptedOfflineQueueStore.PendingAttachment(fileName, path, contents));
            java.util.Arrays.fill(contents, (byte) 0);
        }
        return List.copyOf(pending);
    }

    private static void requireActor(User actor) {
        if (actor == null || !actor.active() || actor.companyId() == null) {
            throw new IllegalStateException("Sign in to a company account before saving a receipt offline.");
        }
    }

    private static String required(JsonNode node, String field) {
        String value = node.path(field).asText("").trim();
        if (value.isEmpty()) throw new IllegalArgumentException("Complete the receipt details before saving offline.");
        return value;
    }

    private static String numeric(JsonNode node, String field) {
        String value = node.path(field).asText("0").trim();
        try {
            return new BigDecimal(value.isEmpty() ? "0" : value).toPlainString();
        } catch (NumberFormatException invalid) {
            throw new IllegalArgumentException("Enter valid receipt amounts before saving offline.");
        }
    }

    private static void putNullable(ObjectNode target, String field, String value) {
        if (value == null || value.isBlank()) target.putNull(field);
        else target.put(field, value);
    }

    private static UUID parseUuid(String value, String message) {
        try {
            return UUID.fromString(value);
        } catch (IllegalArgumentException invalid) {
            throw new IllegalArgumentException(message);
        }
    }

    private static UUID uuidOrNull(String value) {
        if (value == null || value.isBlank()) return null;
        return UUID.fromString(value);
    }

    private static String safeError(String error) {
        if (error == null || error.isBlank()) return "BRED could not confirm the synchronization result.";
        String value = error.replaceAll("[\\r\\n\\t]", " ").trim();
        return value.length() > 300 ? value.substring(0, 300) : value;
    }

    private static int backoffSeconds(int attempts) {
        return Math.min(900, 15 * (1 << Math.min(Math.max(attempts - 1, 0), 5)));
    }

    private static EncryptedOfflineQueueStore.Operation copy(
            EncryptedOfflineQueueStore.Operation prior, String status, int attempts, boolean retryable,
            Instant nextAttemptAt, Instant updatedAt, String lastError, UUID serverRecordId,
            Long serverVersion, JsonNode payload,
            List<EncryptedOfflineQueueStore.PendingAttachment> attachments) {
        return new EncryptedOfflineQueueStore.Operation(prior.idempotencyKey(), prior.userId(),
                prior.companyId(), prior.receiptId(), prior.operation(), payload, attachments,
                status, attempts, retryable, nextAttemptAt, updatedAt, lastError, serverRecordId, serverVersion);
    }

    private static Status toStatus(EncryptedOfflineQueueStore.Operation operation) {
        return new Status(operation.idempotencyKey(), operation.operation(), operation.status(),
                operation.syncAttempts(), operation.retryable(), operation.updatedAt(),
                operation.lastError(), operation.receiptId(), operation.serverRecordId(),
                operation.serverVersion());
    }

    @Override public void close() {
        worker.shutdownNow();
    }
}
