package com.bred.rms.services;

import com.bred.rms.models.User;
import com.bred.rms.models.AccountStatus;
import com.bred.rms.repositories.RepositoryException;
import com.bred.rms.repositories.UserRepository;
import com.bred.rms.supabase.AuthClient;
import com.bred.rms.supabase.Session;
import com.bred.rms.supabase.SessionManager;
import com.bred.rms.supabase.SupabaseException;

import java.util.regex.Pattern;

/** Signs users in with Supabase Auth (email + password) and loads their profile and role. */
public final class AuthService implements AuthApi {
    private static final Pattern EMAIL = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");
    private final AuthClient auth;
    private final SessionManager sessions;
    private final UserRepository users;
    private volatile User current;

    public AuthService(AuthClient auth, SessionManager sessions, UserRepository users) {
        this.auth = auth;
        this.sessions = sessions;
        this.users = users;
    }

    public User login(String email, char[] password) throws AuthException {
        if (email == null || email.isBlank() || password == null || password.length == 0) {
            throw new AuthException("Enter your email and password.");
        }
        Session session;
        try {
            session = auth.signIn(email.trim(), new String(password));
        } catch (SupabaseException e) {
            throw new AuthException(signInMessage(e));
        }
        try {
            sessions.set(session);
        } catch (IllegalStateException storageFailure) {
            throw new AuthException("BRED could not securely save this session. Check Windows Credential Manager and try again.");
        }
        try {
            return loadProfile(session);
        } catch (RepositoryException e) {
            throw fail(e.getMessage());
        }
    }

    @Override
    public void requestPasswordReset(String email) throws AuthException {
        String normalizedEmail = email == null ? "" : email.trim();
        if (normalizedEmail.length() > 254 || !EMAIL.matcher(normalizedEmail).matches()) {
            throw new AuthException("Enter a valid email address.");
        }
        try {
            auth.requestPasswordRecovery(normalizedEmail);
        } catch (SupabaseException error) {
            if (error.status() == 0) {
                throw new AuthException("Can't reach the server. Check your internet connection.");
            }
            if (error.status() == 429) {
                throw new AuthException("Too many reset requests. Please wait a moment and try again.");
            }
            if (error.status() == 400 || error.status() == 401 || error.status() == 403 || error.status() == 404) {
                throw new AuthException("The BRED reset service is outdated or not deployed. Deploy the latest "
                        + "admin-send-password-reset function and Supabase config.");
            }
            if (error.status() == 503) {
                throw new AuthException("The BRED reset service is not ready. Apply migration 048 and redeploy "
                        + "admin-send-password-reset.");
            }
            if (error.status() == 502) {
                throw new AuthException("BRED could not deliver the reset email. Check the Resend API key and "
                        + "verified EMAIL_FROM sender.");
            }
            throw new AuthException("BRED could not send the reset email. Check the password reset function "
                    + "configuration and try again.");
        }
    }

    @Override
    public synchronized User restoreSession() throws AuthException {
        if (current != null) return current;
        if (!sessions.hasStoredSession()) return null;

        Session session;
        try {
            session = sessions.restore();
        } catch (SupabaseException error) {
            if (error.isNetworkError() || error.status() < 0) {
                throw new AuthException("Can't reach the server. Check your internet connection.");
            }
            return null;
        } catch (IllegalStateException storageFailure) {
            throw new AuthException("BRED could not securely restore this session. Check Windows Credential Manager.");
        }
        if (session == null) return null;
        try {
            return loadProfile(session);
        } catch (RepositoryException error) {
            throw new AuthException(error.getMessage());
        }
    }

    private User loadProfile(Session session) throws RepositoryException, AuthException {
        User user = users.findById(session.userId()).orElse(null);
        if (user == null) throw fail("This account has no profile yet. Ask an administrator to set it up.");
        if (user.accountStatus() == AccountStatus.PENDING) {
            throw fail("Your registration is pending administrator approval.");
        }
        if (user.accountStatus() == AccountStatus.REJECTED) {
            throw fail("Your registration was rejected. Please contact an administrator.");
        }
        if (!user.active()) throw fail("This account is inactive.");
        current = user;
        return user;
    }

    /** Validates and submits a registration request without creating a local sign-in session. */
    @Override public void registerAccount(String fullName, String email, com.bred.rms.models.Role role,
                                          java.util.UUID companyId, String companyName, char[] password) throws AuthException {
        if (fullName == null || fullName.isBlank()) throw new AuthException("Full name is required.");
        if (email == null || !EMAIL.matcher(email.trim()).matches()) throw new AuthException("Enter a valid email address.");
        if (role == null || role == com.bred.rms.models.Role.CREATOR) throw new AuthException("Choose a valid registration type.");
        if (role == com.bred.rms.models.Role.ENCODER && companyId == null) throw new AuthException("Choose a company to apply to.");
        if (role == com.bred.rms.models.Role.ADMIN && (companyName == null || companyName.isBlank())) {
            throw new AuthException("Enter the company name to create.");
        }
        if (password == null || password.length < 8) throw new AuthException("Password must be at least 8 characters.");
        boolean letter = false;
        boolean digit = false;
        for (char c : password) {
            letter |= Character.isLetter(c);
            digit |= Character.isDigit(c);
        }
        if (!letter || !digit) throw new AuthException("Password must contain at least one letter and one number.");
        try {
            users.registerAccount(fullName.trim(), email.trim(), role, companyId,
                    companyName == null ? null : companyName.trim(), password);
        } catch (RuntimeException e) {
            throw new AuthException(e.getMessage() == null ? "Registration could not be submitted." : e.getMessage());
        }
    }

    /** Registers a callback for when the session can no longer be refreshed (the user must sign in again). */
    public void onSessionExpired(Runnable callback) { sessions.onExpired(callback); }

    /** Changes the signed-in user's own password (minimum 6 characters). */
    public void changePassword(String newPassword) throws AuthException {
        if (newPassword == null || newPassword.length() < 6) throw new AuthException("The new password must be at least 6 characters.");
        try {
            auth.updatePassword(sessions.accessToken(), newPassword);
        } catch (SupabaseException e) {
            if (e.status() == 0) throw new AuthException("Can't reach the server. Check your internet connection.");
            if (e.status() == 401 || e.status() == 403) throw new AuthException("Your session has expired. Please sign in again.");
            throw new AuthException(e.getMessage() == null || e.getMessage().isBlank() ? "Could not change the password." : e.getMessage());
        }
    }

    @Override
    public synchronized User updateFullName(String fullName) throws AuthException {
        User user = current;
        if (user == null) throw new AuthException("Please sign in again.");
        String normalizedName = fullName == null ? "" : fullName.trim();
        if (normalizedName.isEmpty()) throw new AuthException("Full name is required.");
        if (normalizedName.length() > 200) throw new AuthException("Full name cannot exceed 200 characters.");
        try {
            users.updateOwnFullName(normalizedName);
        } catch (RepositoryException error) {
            throw new AuthException(error.getMessage() == null
                    ? "Your account name could not be saved." : error.getMessage());
        }
        current = new User(user.id(), normalizedName, user.email(), user.role(), user.active(),
                user.accountStatus(), user.createdAt(), user.companyName(), user.companyId());
        return current;
    }

    private AuthException fail(String message) {
        sessions.clear();
        current = null;
        return new AuthException(message);
    }

    /** The signed-in user, or null. */
    public User current() { return current; }

    public void logout() {
        String token = sessions.current().map(Session::accessToken).orElse(null);
        sessions.clear();
        current = null;
        try {
            if (token != null) auth.signOut(token);
        } catch (SupabaseException ignored) { /* signing out locally is what matters */ }
    }

    private static String signInMessage(SupabaseException e) {
        if (e.status() == 0) return "Can't reach the server. Check your internet connection.";
        if (e.status() < 0) return e.getMessage();
        if (e.status() == 400 || e.status() == 401 || e.status() == 422) return "Invalid email or password.";
        if (e.status() == 429) return "Too many attempts. Please wait a moment and try again.";
        return "Sign-in failed (HTTP " + e.status() + "). Please try again.";
    }
}
