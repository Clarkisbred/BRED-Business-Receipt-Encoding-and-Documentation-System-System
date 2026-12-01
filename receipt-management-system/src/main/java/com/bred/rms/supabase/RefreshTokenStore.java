package com.bred.rms.supabase;

/** Secure storage for the refresh token used to restore a desktop session. */
public interface RefreshTokenStore {
    String read();
    void save(String refreshToken);
    void clear();

    static RefreshTokenStore inMemory() {
        return new RefreshTokenStore() {
            @Override public String read() { return null; }
            @Override public void save(String refreshToken) { }
            @Override public void clear() { }
        };
    }

    static RefreshTokenStore forCurrentPlatform() {
        if (System.getProperty("os.name", "").toLowerCase().startsWith("windows")) {
            return new WindowsRefreshTokenStore();
        }
        return inMemory();
    }
}
