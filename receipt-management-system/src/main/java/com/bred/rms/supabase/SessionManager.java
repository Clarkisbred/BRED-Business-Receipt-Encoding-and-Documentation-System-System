package com.bred.rms.supabase;

import java.util.Optional;

/** Holds the signed-in session in memory and securely persists its refresh token for desktop restarts. */
public final class SessionManager {
    private final AuthClient auth;
    private final RefreshTokenStore refreshTokens;
    private Session session;
    private String storedRefreshToken;
    private Runnable onExpired;

    /** Creates a session manager instance. */
    public SessionManager(AuthClient auth) { this(auth, RefreshTokenStore.inMemory()); }

    /** Creates a session manager with the supplied secure refresh-token storage. */
    public SessionManager(AuthClient auth, RefreshTokenStore refreshTokens) {
        this.auth = auth;
        this.refreshTokens = refreshTokens;
        this.storedRefreshToken = refreshTokens.read();
    }

    /** Stores the current authenticated session in memory and securely persists its refresh token. */
    public synchronized void set(Session s) {
        refreshTokens.save(s.refreshToken());
        this.session = s;
        this.storedRefreshToken = s.refreshToken();
    }
    /** Clears the current authenticated session. */
    public synchronized void clear() {
        refreshTokens.clear();
        this.session = null;
        this.storedRefreshToken = null;
    }
    /** Returns the current session, or null when signed out. */
    public synchronized Optional<Session> current() { return Optional.ofNullable(session); }
    /** Returns whether a stored refresh token is available to restore a session. */
    public synchronized boolean hasStoredSession() { return storedRefreshToken != null; }

    /** Restores the session by exchanging its stored refresh token. */
    public synchronized Session restore() throws SupabaseException {
        if (session != null) return session;
        if (storedRefreshToken == null) return null;
        try {
            Session restored = auth.refresh(storedRefreshToken);
            refreshTokens.save(restored.refreshToken());
            session = restored;
            storedRefreshToken = restored.refreshToken();
            return restored;
        } catch (SupabaseException error) {
            if (!error.isNetworkError() && error.status() >= 0) clear();
            throw error;
        }
    }

    /** Registers a callback run (on whatever thread detected it) when the session can no longer be refreshed. */
    public synchronized void onExpired(Runnable callback) { this.onExpired = callback; }

    /** Forces a token refresh (used after the server answered 401). Failure means the user must sign in again. */
    public synchronized void forceRefresh() throws SupabaseException {
        if (session == null) throw new SupabaseException(401, "Not signed in.");
        refreshOrExpire();
    }

    /** @return a valid JWT, or null when nobody is signed in (anonymous/guest requests). */
    public synchronized String accessToken() throws SupabaseException {
        if (session == null) return null;
        if (session.expiresWithin(60)) refreshOrExpire();
        return session.accessToken();
    }

    /** Refreshes the token. A rejected refresh token ends the session; a network failure keeps it. */
    private void refreshOrExpire() throws SupabaseException {
        try {
            Session refreshed = auth.refresh(session.refreshToken());
            refreshTokens.save(refreshed.refreshToken());
            session = refreshed;
            storedRefreshToken = refreshed.refreshToken();
        } catch (SupabaseException e) {
            if (e.isNetworkError() || e.status() < 0) throw e;
            clear();
            if (onExpired != null) onExpired.run();
            throw new SupabaseException(401, "Your session has expired.");
        }
    }
}
