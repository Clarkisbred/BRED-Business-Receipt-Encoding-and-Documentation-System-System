package com.bred.rms.api;

import com.bred.rms.models.User;
import com.bred.rms.models.Company;
import com.bred.rms.models.Role;
import com.bred.rms.services.AuthException;
import com.bred.rms.security.Module;
import com.fasterxml.jackson.databind.JsonNode;
import com.bred.rms.sync.OfflineReceiptSyncService;

import java.util.List;

interface LocalApiBackend {
    User login(String email, char[] password) throws AuthException;
    User current();
    default User restoreSession() throws AuthException { return current(); }
    default User updateAccountName(String fullName) throws AuthException {
        throw new AuthException("Account details cannot be changed.");
    }
    void logout();
    default List<Company> availableCompanies() {
        throw new UnsupportedOperationException("Company applications are unavailable.");
    }
    default void registerAccount(String fullName, String email, Role role, java.util.UUID companyId,
                                String companyName, char[] password) throws AuthException {
        throw new AuthException("Account registration is not available.");
    }
    default void requestPasswordReset(String email) throws AuthException {
        throw new AuthException("Password recovery email is only available for Cloud Database accounts. "
                + "For local accounts, contact your Creator.");
    }
    LocalApiServer.DashboardData dashboard();
    default LocalApiServer.ModulePageData modulePage(Module module) {
        throw new UnsupportedOperationException("React workspace data is unavailable.");
    }
    default LocalApiServer.ModulePageData modulePage(Module module, String table) {
        return modulePage(module);
    }
    default LocalApiServer.ModulePageData moduleAction(Module module, String action, String id, JsonNode values) {
        throw new UnsupportedOperationException("React workspace actions are unavailable.");
    }
    default List<LocalApiServer.MapSearchResult> mapSearch(String query) {
        throw new UnsupportedOperationException("Project location search is unavailable.");
    }
    default LocalApiServer.ThemeData theme() {
        return LocalApiServer.ThemeData.from(com.bred.rms.ui.theme.ThemeManager.reactTheme());
    }
    default List<OfflineReceiptSyncService.Status> receiptSyncStatuses() {
        return List.of();
    }
    default OfflineReceiptSyncService.Status enqueueReceiptSync(String id, JsonNode values) {
        throw new UnsupportedOperationException("Offline receipt synchronization is unavailable.");
    }
    default void retryReceiptSync(String idempotencyKey) {
        throw new UnsupportedOperationException("Offline receipt synchronization is unavailable.");
    }
    default void close() { }
}
