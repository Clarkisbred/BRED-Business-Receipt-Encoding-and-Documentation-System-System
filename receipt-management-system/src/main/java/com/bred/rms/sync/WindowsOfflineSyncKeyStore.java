package com.bred.rms.sync;

import com.sun.jna.Memory;
import com.sun.jna.Native;
import com.sun.jna.Pointer;
import com.sun.jna.Structure;
import com.sun.jna.WString;
import com.sun.jna.ptr.PointerByReference;
import com.sun.jna.win32.StdCallLibrary;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;

/** Keeps the local queue encryption key in the signed-in Windows user's Credential Manager. */
public final class WindowsOfflineSyncKeyStore implements OfflineSyncKeyStore {
    private static final String TARGET = "BRED/OfflineSync/QueueKeyV1";
    private static final int CRED_TYPE_GENERIC = 1;
    private static final int CRED_PERSIST_LOCAL_MACHINE = 2;
    private static final int ERROR_NOT_FOUND = 1168;

    private final Advapi32 api = Native.load("Advapi32", Advapi32.class);

    @Override
    public byte[] loadOrCreate() throws IOException {
        byte[] existing = read();
        if (existing != null) return existing;

        byte[] key = new byte[32];
        new SecureRandom().nextBytes(key);
        String encoded = Base64.getEncoder().encodeToString(key);
        byte[] encodedBytes = encoded.getBytes(StandardCharsets.UTF_8);
        Memory blob = new Memory(encodedBytes.length);
        try {
            blob.write(0, encodedBytes, 0, encodedBytes.length);
            Credential credential = new Credential();
            credential.Type = CRED_TYPE_GENERIC;
            credential.TargetName = new WString(TARGET);
            credential.CredentialBlobSize = encodedBytes.length;
            credential.CredentialBlob = blob;
            credential.Persist = CRED_PERSIST_LOCAL_MACHINE;
            credential.UserName = new WString("BRED");
            credential.write();
            if (!api.CredWriteW(credential, 0)) {
                Arrays.fill(key, (byte) 0);
                throw new IOException("Windows Credential Manager could not protect the receipt synchronization key.");
            }
            return key;
        } finally {
            blob.clear();
            blob.close();
            Arrays.fill(encodedBytes, (byte) 0);
        }
    }

    private byte[] read() throws IOException {
        PointerByReference result = new PointerByReference();
        if (!api.CredReadW(new WString(TARGET), CRED_TYPE_GENERIC, 0, result)) {
            if (Native.getLastError() == ERROR_NOT_FOUND) return null;
            throw new IOException("Windows Credential Manager could not read the receipt synchronization key.");
        }
        Pointer pointer = result.getValue();
        try {
            Credential credential = new Credential(pointer);
            credential.read();
            if (credential.CredentialBlobSize <= 0 || credential.CredentialBlob == null) {
                throw new IOException("The saved receipt synchronization key is invalid.");
            }
            byte[] encodedBytes = credential.CredentialBlob.getByteArray(0, credential.CredentialBlobSize);
            try {
                byte[] key = Base64.getDecoder().decode(new String(encodedBytes, StandardCharsets.UTF_8));
                if (key.length != 32) {
                    Arrays.fill(key, (byte) 0);
                    throw new IOException("The saved receipt synchronization key is invalid.");
                }
                return key;
            } catch (IllegalArgumentException invalid) {
                throw new IOException("The saved receipt synchronization key is invalid.", invalid);
            } finally {
                Arrays.fill(encodedBytes, (byte) 0);
                credential.CredentialBlob.clear(credential.CredentialBlobSize);
            }
        } finally {
            api.CredFree(pointer);
        }
    }

    private interface Advapi32 extends StdCallLibrary {
        boolean CredReadW(WString target, int type, int flags, PointerByReference credential);
        boolean CredWriteW(Credential credential, int flags);
        void CredFree(Pointer credential);
    }

    @Structure.FieldOrder({"Flags", "Type", "TargetName", "Comment", "LastWrittenLow", "LastWrittenHigh",
            "CredentialBlobSize", "CredentialBlob", "Persist", "AttributeCount", "Attributes", "TargetAlias",
            "UserName"})
    public static class Credential extends Structure {
        public int Flags;
        public int Type;
        public WString TargetName;
        public WString Comment;
        public int LastWrittenLow;
        public int LastWrittenHigh;
        public int CredentialBlobSize;
        public Pointer CredentialBlob;
        public int Persist;
        public int AttributeCount;
        public Pointer Attributes;
        public WString TargetAlias;
        public WString UserName;

        public Credential() { }
        public Credential(Pointer pointer) { super(pointer); }
    }
}
