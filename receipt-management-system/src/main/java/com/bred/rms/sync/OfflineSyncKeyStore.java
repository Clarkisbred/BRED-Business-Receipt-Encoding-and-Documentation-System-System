package com.bred.rms.sync;

import java.io.IOException;

/** Provides the encryption key used for the durable desktop synchronization queue. */
public interface OfflineSyncKeyStore {
    byte[] loadOrCreate() throws IOException;
}
