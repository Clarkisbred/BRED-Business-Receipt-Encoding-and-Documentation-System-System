package com.bred.rms.sync;

import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;

class EncryptedOfflineQueueStoreTest {
    @TempDir
    Path directory;

    @Test
    void persistsEncryptedPayloadAndAttachmentAcrossStoreInstances() throws Exception {
        byte[] key = new byte[32];
        java.util.Arrays.fill(key, (byte) 7);
        Path file = directory.resolve("receipt-sync.enc");
        EncryptedOfflineQueueStore first = new EncryptedOfflineQueueStore(file, () -> key.clone());
        UUID userId = UUID.randomUUID();
        UUID companyId = UUID.randomUUID();
        UUID receiptId = UUID.randomUUID();
        Instant now = Instant.now();
        EncryptedOfflineQueueStore.Operation operation = new EncryptedOfflineQueueStore.Operation(
                UUID.randomUUID().toString(), userId, companyId, receiptId, "create",
                JsonNodeFactory.instance.objectNode().put("notes", "private-receipt-payload"),
                List.of(new EncryptedOfflineQueueStore.PendingAttachment(
                        "scan.pdf", receiptId + "/scan.pdf", "private-file-content".getBytes())),
                "Queued", 0, true, now, now, null, null, null);

        first.write(List.of(operation));
        byte[] encryptedFile = Files.readAllBytes(file);
        assertFalse(new String(encryptedFile).contains("private-receipt-payload"));
        assertFalse(new String(encryptedFile).contains("private-file-content"));

        EncryptedOfflineQueueStore restarted = new EncryptedOfflineQueueStore(file, () -> key.clone());
        EncryptedOfflineQueueStore.Operation restored = restarted.read().get(0);
        assertEquals(operation.idempotencyKey(), restored.idempotencyKey());
        assertEquals(operation.payload(), restored.payload());
        assertArrayEquals("private-file-content".getBytes(), restored.attachments().get(0).contents());
    }

    @Test
    void rejectsTamperedQueueWithoutReplacingItsContents() throws Exception {
        byte[] key = new byte[32];
        EncryptedOfflineQueueStore store = new EncryptedOfflineQueueStore(
                directory.resolve("receipt-sync.enc"), () -> key.clone());
        Instant now = Instant.now();
        store.write(List.of(new EncryptedOfflineQueueStore.Operation(
                UUID.randomUUID().toString(), UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(),
                "create", JsonNodeFactory.instance.objectNode().put("receipt_no", "R-1"),
                List.of(), "Queued", 0, true, now, now, null, null, null)));
        Path file = directory.resolve("receipt-sync.enc");
        byte[] tampered = Files.readAllBytes(file);
        tampered[tampered.length - 3] ^= 1;
        Files.write(file, tampered);

        assertThrows(IOException.class, store::read);
        assertArrayEquals(tampered, Files.readAllBytes(file));
    }
}
