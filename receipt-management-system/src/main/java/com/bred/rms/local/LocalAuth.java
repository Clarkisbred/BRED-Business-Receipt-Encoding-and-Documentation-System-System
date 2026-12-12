package com.bred.rms.local;

import com.bred.rms.models.User;
import com.bred.rms.repositories.RepositoryException;
import com.bred.rms.services.AuthApi;
import com.bred.rms.services.AuthException;

import java.util.Arrays;

/** Sign-in against the accounts stored on this computer. */
public final class LocalAuth implements AuthApi {
    private final LocalDatabase db;
    private volatile User current;

    /** Creates the sign-in service over the local database. */
    public LocalAuth(LocalDatabase db) { this.db = db; }

    @Override
    public User login(String email, char[] password) throws AuthException {
        if (email == null || email.isBlank() || password == null || password.length == 0) {
            throw new AuthException("Enter your email and password.");
        }
        try {
            User u = db.authenticate(email, password).orElseThrow(() -> new AuthException("Invalid email or password."));
            if (!u.active()) throw new AuthException("This account is inactive.");
            current = u;
            return u;
        } finally {
            Arrays.fill(password, '\0');
        }
    }

    @Override public User current() { return current; }

    @Override public void logout() { current = null; }

    @Override
    public synchronized User updateFullName(String fullName) throws AuthException {
        User user = current;
        if (user == null) throw new AuthException("Please sign in again.");
        String normalizedName = fullName == null ? "" : fullName.trim();
        if (normalizedName.isEmpty()) throw new AuthException("Full name is required.");
        if (normalizedName.length() > 200) throw new AuthException("Full name cannot exceed 200 characters.");
        try {
            db.users().updateOwnFullName(normalizedName);
        } catch (RepositoryException error) {
            throw new AuthException(error.getMessage() == null
                    ? "Your account name could not be saved." : error.getMessage());
        }
        current = new User(user.id(), normalizedName, user.email(), user.role(), user.active(),
                user.accountStatus(), user.createdAt(), user.companyName(), user.companyId());
        return current;
    }

    @Override
    public void changePassword(String newPassword) throws AuthException {
        if (newPassword == null || newPassword.length() < 6) throw new AuthException("The new password must be at least 6 characters.");
        User me = current;
        if (me == null) throw new AuthException("Please sign in again.");
        db.setPassword(me.id(), newPassword);
    }

    @Override public void onSessionExpired(Runnable callback) { /* local sessions never expire */ }
}
