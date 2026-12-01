package com.bred.rms.supabase;

import com.sun.jna.Memory;
import com.sun.jna.Native;
import com.sun.jna.Pointer;
import com.sun.jna.Structure;
import com.sun.jna.WString;
import com.sun.jna.ptr.PointerByReference;
import com.sun.jna.win32.StdCallLibrary;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;

/** Stores a Supabase refresh token in the current Windows user's Credential Manager. */
final class WindowsRefreshTokenStore implements RefreshTokenStore {
    private static final String TARGET = "BRED/Auth/RefreshToken";
    private static final int CRED_TYPE_GENERIC = 1;
    private static final int CRED_PERSIST_LOCAL_MACHINE = 2;
    private static final int ERROR_NOT_FOUND = 1168;

    private final Advapi32 api = Native.load("Advapi32", Advapi32.class);

    @Override
    public String read() {
        PointerByReference result = new PointerByReference();
        if (!api.CredReadW(new WString(TARGET), CRED_TYPE_GENERIC, 0, result)) {
            if (Native.getLastError() == ERROR_NOT_FOUND) return null;
            throw failure("read");
        }
        Pointer pointer = result.getValue();
        try {
            Credential credential = new Credential(pointer);
            credential.read();
            if (credential.CredentialBlobSize <= 0 || credential.CredentialBlob == null) return null;
            byte[] bytes = credential.CredentialBlob.getByteArray(0, credential.CredentialBlobSize);
            try {
                return new String(bytes, StandardCharsets.UTF_8);
            } finally {
                Arrays.fill(bytes, (byte) 0);
                credential.CredentialBlob.clear(credential.CredentialBlobSize);
            }
        } finally {
            api.CredFree(pointer);
        }
    }

    @Override
    public void save(String refreshToken) {
        byte[] bytes = refreshToken.getBytes(StandardCharsets.UTF_8);
        Memory blob = new Memory(bytes.length);
        try {
            blob.write(0, bytes, 0, bytes.length);
            Credential credential = new Credential();
            credential.Type = CRED_TYPE_GENERIC;
            credential.TargetName = new WString(TARGET);
            credential.CredentialBlobSize = bytes.length;
            credential.CredentialBlob = blob;
            credential.Persist = CRED_PERSIST_LOCAL_MACHINE;
            credential.UserName = new WString("BRED");
            credential.write();
            if (!api.CredWriteW(credential, 0)) throw failure("save");
        } finally {
            blob.clear();
            blob.close();
            Arrays.fill(bytes, (byte) 0);
        }
    }

    @Override
    public void clear() {
        if (!api.CredDeleteW(new WString(TARGET), CRED_TYPE_GENERIC, 0)
                && Native.getLastError() != ERROR_NOT_FOUND) {
            throw failure("remove");
        }
    }

    private static IllegalStateException failure(String action) {
        return new IllegalStateException("Windows Credential Manager could not " + action + " the BRED session.");
    }

    private interface Advapi32 extends StdCallLibrary {
        boolean CredReadW(WString target, int type, int flags, PointerByReference credential);
        boolean CredWriteW(Credential credential, int flags);
        boolean CredDeleteW(WString target, int type, int flags);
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

        public Credential(Pointer pointer) {
            super(pointer);
        }
    }
}
