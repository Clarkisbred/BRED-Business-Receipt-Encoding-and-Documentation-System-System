# BRED production operations

## Migration reconciliation

Supabase migrations are canonicalized under `receipt-management-system/supabase/migrations/`.
The staging database already contains migrations 001–051, but those migrations were applied before
CLI migration history existed. Do not rerun them.

Set `SUPABASE_DB_PASSWORD` only in the protected operator environment, never in source or CI logs.
Then run:

```powershell
cd receipt-management-system
npx supabase login
npx supabase link --project-ref STAGING_PROJECT_REF
npx supabase migration list --remote=STAGING_PROJECT_REF
npx supabase migration repair --status applied --remote=STAGING_PROJECT_REF --password "$env:SUPABASE_DB_PASSWORD" 20261124041500 20261124042000 20261124042100 ... 20261124051000
npx supabase migration list --remote=STAGING_PROJECT_REF
npx supabase db push --dry-run --remote=STAGING_PROJECT_REF
```

Replace the version list with the complete canonical versions. Verify the migration list reports every
version as applied and that the dry-run reports no migrations. Repeat on production only after a
separate production migration-history review and explicit release approval.

## Backup and restoration

Staging currently reports:

- WAL enabled
- PITR disabled
- No available backup rows

PITR availability must be confirmed in the Supabase Dashboard. A paid plan does not guarantee that PITR
is enabled for a project. If PITR is unavailable or disabled, enable it before production or use a
documented logical dump schedule.

Restoration procedure:

1. Preserve the existing project and choose an isolated restore point.
2. Create a separate staging Supabase project.
3. Restore the Supabase managed backup or logical export.
4. Restore private Storage buckets separately; database backups do not contain Storage objects.
5. Restore Edge Function secrets and project settings manually.
6. Run migrations only as pending; never run 001–051 over an existing restored schema.
7. Create synthetic users and verify RLS, receipts, payments, activity logs, and private file access.
8. Record restore duration, missing data, and corrective actions.

The repository local PostgreSQL dump/restore test is implemented, but it is not a live Supabase restoration.

## Edge Function secrets

| Secret | Required by | Purpose |
|---|---|---|
| `RESEND_API_KEY` | `admin-send-password-reset` | Sends branded reset email |
| `EMAIL_FROM` | `admin-send-password-reset` | Verified sender address |
| `PASSWORD_RESET_URL` | `admin-send-password-reset` | Optional static reset page |
| `GROQ_API_KEY` | `ducky-ai` | Groq server-side AI requests |
| `TRUSTED_PROXY_IPS` | `register-account`, `admin-send-password-reset` | Comma-separated verified proxy IP allowlist |

Set secrets only in Supabase:

```powershell
npx supabase secrets set --project-ref PROJECT_REF `
  RESEND_API_KEY=REPLACE_WITH_OPERATOR_VALUE `
  'EMAIL_FROM=BRED <reset@verified.example>' `
  PASSWORD_RESET_URL=https://verified.example/reset-password.html `
  GROQ_API_KEY=REPLACE_WITH_OPERATOR_VALUE `
  TRUSTED_PROXY_IPS=VERIFIED_PROXY_IP_1,VERIFIED_PROXY_IP_2
```

Never place secret values in source, workflows, logs, or chat.

## Monitoring

The repository includes a public, unauthenticated `system-health` Edge Function that reports only
`ok` or `degraded`. Configure a Supabase Log Drain or an approved external monitoring provider for:

- HTTP 5xx rates
- authentication failures
- failed Edge Function invocations
- database health
- Storage failures
- synchronization and financial operation errors

Do not transmit passwords, access/refresh tokens, service-role keys, or receipt contents. Supabase
Dashboard monitoring should provide alert contacts and an incident escalation path.

## Synchronization status

Migration 053 hardens the database RPC contract with immutable idempotent payloads, explicit conflicts,
receipt version tracking, company-scoped optimistic updates, and retryable failures. See
`OFFLINE_SYNC_CONTRACT.md` for the payload and queue-state contract.

The Windows Cloud Database desktop application has an encrypted local receipt outbox and a background
worker that calls `enqueue_offline_operation` and `sync_offline_receipt`. The React interface uses the
desktop local API; it is not a standalone browser sync client. The feature supports queued receipt
creation and updates, status, retry, and visible conflicts. It does not provide offline receipt
browsing, cloud-to-device synchronization, automatic conflict merging, or offline invoice payments.

The worker and database contract have local regression coverage, but that does not verify multi-device
behavior or production reliability. Complete isolated staging tests for reconnects, concurrent edits,
retries, interrupted transfers, attachment upload recovery, and financial consistency before relying
on the feature in production.
