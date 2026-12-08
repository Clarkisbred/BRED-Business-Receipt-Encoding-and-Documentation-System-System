package com.bred.rms.sync;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;

import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

/** Stores pending receipt operations as authenticated ciphertext, replacing the file atomically. */
public final class EncryptedOfflineQueueStore {
    private static final int FORMAT_VERSION = 1;
    private static final int NONCE_BYTES = 12;
    private static final int GCM_TAG_BITS = 128;
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final ObjectMapper JSON = new ObjectMapper().findAndRegisterModules()
            .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);

    public record PendingAttachment(String fileName, String storagePath, byte[] contents) {
        public PendingAttachment {
            contents = contents == null ? new byte[0] : contents.clone();
        }

        @Override public byte[] contents() { return contents.clone(); }
    }

    public record Operation(
            String idempotencyKey,
            UUID userId,
            UUID companyId,
            UUID receiptId,
            String operation,
            JsonNode payload,
            List<PendingAttachment> attachments,
            String status,
            int syncAttempts,
            boolean retryable,
            Instant nextAttemptAt,
            Instant updatedAt,
            String lastError,
            UUID serverRecordId,
            Long serverVersion
    ) {
        public Operation {
            payload = payload == null ? null : payload.deepCopy();
            attachments = attachments == null ? List.of() : List.copyOf(attachments);
            if (syncAttempts < 0) throw new IllegalArgumentException("Sync attempts cannot be negative.");
        }

        @Override public JsonNode payload() { return payload == null ? null : payload.deepCopy(); }
    }

    private final Path file;
    private final OfflineSyncKeyStore keyStore;

    public EncryptedOfflineQueueStore(Path file, OfflineSyncKeyStore keyStore) {
        this.file = file.toAbsolutePath().normalize();
        this.keyStore = keyStore;
    }

    public synchronized List<Operation> read() throws IOException {
        if (!Files.exists(file)) return List.of();
        if (Files.size(file) > 25L * 1024 * 1024) {
            throw new IOException("The local receipt queue is too large to open safely. Its contents were left unchanged.");
        }
        byte[] envelope = Files.readAllBytes(file);
        try {
            JsonNode root = JSON.readTree(envelope);
            if (root == null || root.path("version").asInt(-1) != FORMAT_VERSION) {
                throw new IOException("The local receipt queue has an unsupported format.");
            }
            byte[] nonce = java.util.Base64.getDecoder().decode(root.path("nonce").asText());
            byte[] ciphertext = java.util.Base64.getDecoder().decode(root.path("ciphertext").asText());
            if (nonce.length != NONCE_BYTES || ciphertext.length < 16) {
                throw new IOException("The local receipt queue is damaged.");
            }
            byte[] plaintext = decrypt(nonce, ciphertext);
            try {
                List<Operation> operations = JSON.readValue(plaintext, new TypeReference<>() { });
                return List.copyOf(operations);
            } finally {
                Arrays.fill(plaintext, (byte) 0);
            }
        } catch (AEADBadTagException invalid) {
            throw new IOException("The local receipt queue could not be authenticated. Its contents were left unchanged.", invalid);
        } catch (IllegalArgumentException invalid) {
            throw new IOException("The local receipt queue is damaged. Its contents were left unchanged.", invalid);
        } finally {
            Arrays.fill(envelope, (byte) 0);
        }
    }

    public synchronized void write(List<Operation> operations) throws IOException {
        byte[] plaintext;
        try {
            plaintext = JSON.writeValueAsBytes(new ArrayList<>(operations));
        } catch (com.fasterxml.jackson.core.JsonProcessingException invalid) {
            throw new IOException("The receipt queue could not be serialized.", invalid);
        }
        if (plaintext.length > 20L * 1024 * 1024) {
            Arrays.fill(plaintext, (byte) 0);
            throw new IOException("The local receipt queue is full. Sync pending receipts before adding more.");
        }

        byte[] nonce = new byte[NONCE_BYTES];
        RANDOM.nextBytes(nonce);
        byte[] ciphertext = encrypt(nonce, plaintext);
        Arrays.fill(plaintext, (byte) 0);
        byte[] envelope;
        try {
            envelope = JSON.createObjectNode()
                    .put("version", FORMAT_VERSION)
                    .put("nonce", java.util.Base64.getEncoder().encodeToString(nonce))
                    .put("ciphertext", java.util.Base64.getEncoder().encodeToString(ciphertext))
                    .toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
        } finally {
            Arrays.fill(nonce, (byte) 0);
            Arrays.fill(ciphertext, (byte) 0);
        }

        Path parent = file.getParent();
        if (parent == null) throw new IOException("The local receipt queue path is invalid.");
        Files.createDirectories(parent);
        Path temporary = Files.createTempFile(parent, "receipt-queue-", ".tmp");
        try {
            try (FileChannel channel = FileChannel.open(temporary, StandardOpenOption.WRITE,
                    StandardOpenOption.TRUNCATE_EXISTING)) {
                channel.write(ByteBuffer.wrap(envelope));
                channel.force(true);
            }
            try {
                Files.move(temporary, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException unsupported) {
                Files.move(temporary, file, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Arrays.fill(envelope, (byte) 0);
            Files.deleteIfExists(temporary);
        }
    }

    private byte[] encrypt(byte[] nonce, byte[] plaintext) throws IOException {
        return crypt(Cipher.ENCRYPT_MODE, nonce, plaintext);
    }

    private byte[] decrypt(byte[] nonce, byte[] ciphertext) throws IOException, AEADBadTagException {
        try {
            return crypt(Cipher.DECRYPT_MODE, nonce, ciphertext);
        } catch (QueueAuthenticationException invalid) {
            throw (AEADBadTagException) invalid.getCause();
        }
    }

    private byte[] crypt(int mode, byte[] nonce, byte[] input) throws IOException {
        byte[] key = keyStore.loadOrCreate();
        if (key == null || key.length != 32) {
            if (key != null) Arrays.fill(key, (byte) 0);
            throw new IOException("A secure local key is not available for receipt synchronization.");
        }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(mode, new SecretKeySpec(key, "AES"), new GCMParameterSpec(GCM_TAG_BITS, nonce));
            cipher.updateAAD(ByteBuffer.allocate(Integer.BYTES).putInt(FORMAT_VERSION).array());
            return cipher.doFinal(input);
        } catch (AEADBadTagException invalid) {
            if (mode == Cipher.DECRYPT_MODE) throw new QueueAuthenticationException(invalid);
            throw new IOException("The receipt queue could not be encrypted.", invalid);
        } catch (GeneralSecurityException invalid) {
            throw new IOException("The receipt queue encryption service is unavailable.", invalid);
        } finally {
            Arrays.fill(key, (byte) 0);
        }
    }

    private static final class QueueAuthenticationException extends IOException {
        QueueAuthenticationException(AEADBadTagException cause) { super(cause); }
    }
}
