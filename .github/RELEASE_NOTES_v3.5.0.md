# BRED v3.5.0

This release updates the Java runtime target and adds safer, encrypted offline receipt synchronization for supported Windows desktop installations.

## What's new

### Offline receipt synchronization

- Queue supported receipt creates and updates when the Cloud Database connection is unavailable.
- Protect queued receipt data and attachment bytes with encryption at rest; keep the encryption key in the signed-in Windows user's Credential Manager.
- Track queued, syncing, synced, failed, and conflicted operations in the workspace, with retry for retryable failures.
- Upload and scope new receipt attachments to the authenticated user and company.
- Use idempotency keys and receipt versions to prevent duplicate writes and detect stale edits. Conflicts preserve the queued payload for review instead of overwriting newer server data.

Offline synchronization is currently limited to Windows Cloud Database desktop builds. It does not provide offline receipt browsing, cloud-to-device synchronization, automatic conflict merging, or offline invoice payments. Database migrations 051–054 must be reviewed and applied in the intended environment before enabling the related functionality. Local tests do not establish production or multi-device readiness.

### Security and compatibility

- Target Java 25.
- Upgrade Jackson Databind and Java Time modules to 2.18.11.
- Add server-side registration rate limiting and trusted-proxy client IP handling.
- Scope receipt attachment authorization and synchronization conflicts to the authenticated company.
- Add database and application regression coverage for retries, stale edits, duplicate operations, attachment access, and cross-company boundaries.

### Interface and documentation

- Restore the BreDuck artwork beside the BRED sidebar wordmark and the Ducky avatar in navigation.
- Expand the public feature overview and refresh setup and operations guidance.

## Before publishing

- Attach the versioned Windows installer after building and validating it.
- Review the migration ledger and deploy required database migrations through the approved staging/production process; this source release does not mean they have been applied to a live project.
- Complete the documented isolated staging and existing-install upgrade checks before treating the release as production-ready.
