# Supabase backup and restore runbook

BRED's production database and private Storage objects contain business and personal data. Backups must be encrypted,
access-controlled, kept outside this repository, and never uploaded as GitHub Actions artifacts. This runbook covers
the database and the `receipts` and `bug-reports` Storage buckets separately; Supabase database backups do not include
the bytes of Storage objects.

## Schedule and retention

- **Database:** retain at least 30 days. Supabase's daily managed-backup retention depends on the plan: Pro retains
  7 days, Team 14 days, and Enterprise up to 30 days. Confirm the current plan and retention in the Supabase Dashboard.
  If it does not meet 30 days, make nightly logical exports and keep them on an encrypted external drive with a
  second encrypted copy stored separately.
- **Storage objects:** make a weekly copy of every object in both private buckets to the same protected backup
  destination. Keep at least 30 days of copies. Do not assume database backups contain the files.
- **Restore drill:** every quarter, restore a recent database backup and its corresponding Storage copy into an
  isolated, non-production Supabase project. Never test by overwriting production.
- **Repository CI:** `database/validate.sh` creates and restores a disposable PostgreSQL backup and verifies that sample
  data, the receipt mutation RPC, and RLS survive. This tests the database backup/restore mechanics; it does not
  connect to or back up production.

## Nightly database export

For an off-platform logical backup, install the Supabase CLI, connect to the production project, and use the database
connection details from the Supabase Dashboard. Put the generated files directly in the encrypted backup destination,
not in the repository. Use a protected operator account and avoid putting database passwords in shell history or logs.

From the project directory, create a date-named folder in the encrypted destination. In a protected operator session,
set `SUPABASE_DB_URL` from the OS credential store; do not paste the connection string into a command or save it in a
script. Set `$BackupDir` to that folder and run:

```powershell
supabase db dump --remote="$env:SUPABASE_DB_URL" -f "$BackupDir\roles.sql" --role-only
supabase db dump --remote="$env:SUPABASE_DB_URL" -f "$BackupDir\schema.sql"
supabase db dump --remote="$env:SUPABASE_DB_URL" -f "$BackupDir\data.sql" --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vector_indexes"
```

Keep all three files together. Restrict access to the destination and use the operating system's encryption (for
example, BitLocker on Windows). Keep daily exports for 30 days, then remove only expired backup folders. Supabase
managed daily backups remain the primary fast recovery option when available; the logical export provides a separate
copy and longer retention. A CLI logical dump does not reproduce every platform-managed Auth, Storage, or project
setting. For a full project recovery, use Supabase's managed backup/restore or project-duplication options where
available, and separately restore or reconfigure the platform settings described below.

## Weekly Storage copy

Enable the S3 connection under Supabase **Storage → Settings**, then generate the server-side S3 credentials. These
credentials bypass RLS and have access to every bucket: use them only on a protected operator machine and do not put
them in GitHub Actions, source files, command history, or the backup archive. Configure them as temporary
`AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` environment variables in the operator session. Obtain the endpoint and
region from the Supabase S3 configuration page.

For each weekly backup, create a new date-named folder on the encrypted destination and copy both buckets with AWS CLI:

```powershell
aws s3 sync "s3://receipts" "$BackupDir\storage\receipts" --endpoint-url $SupabaseS3Endpoint --region $SupabaseS3Region
aws s3 sync "s3://bug-reports" "$BackupDir\storage\bug-reports" --endpoint-url $SupabaseS3Endpoint --region $SupabaseS3Region
```

Keep the date-named snapshots separate; do not use `--delete`. Preserve bucket names and full object paths. Record a
manifest with bucket, object path, byte size, and backup timestamp. Compare the copied object count and total bytes
with the source before considering the run complete. Keep the matching database export from that week.

Keep the S3 access keys only in the protected local operator session; never paste them into commands, commit them, put
them in a workflow, or store them alongside the backup. A failed or partial copy is not a valid backup; report the
error and rerun it.

## Orphaned `receipts` object cleanup

The private `receipts` bucket is cleaned only by the `receipt-storage-cleanup` Edge Function, which uses the server-side
service-role key and the Storage API. Do not delete `storage.objects` rows directly: doing so does not reliably remove
the stored bytes. The cleanup RPCs are not executable by `anon` or `authenticated`; no service-role key belongs in the
desktop application, repository, or CI.

The database checks the exact object path against every public table and view, which covers receipt
`receipt_attachments`, billing `project_billing_attachments`, and other stored attachment/document fields. A reference
match, missing creation timestamp, or any reference-scan error is skipped. A candidate is rechecked immediately before
the Storage API call. The default grace period is 30 days and the database refuses a shorter period; each invocation
processes at most 100 candidates. Audit rows keep counts and a SHA-256 path identity, not the raw object path.

1. Apply migration `050_receipt_bucket_cleanup.sql` and deploy the `receipt-storage-cleanup` Edge Function.
2. Before enabling automatic deletion, call the function with `dry_run: true` and review `candidate_count` and
   `skipped_count`. The function defaults to dry-run. Use a protected operator session; set the URL and service-role
   key in the local environment rather than pasting credentials into a command or saving them in a script:
   ```powershell
   $headers = @{
     Authorization = "Bearer $env:SUPABASE_SERVICE_ROLE_KEY"
     apikey = $env:SUPABASE_ANON_KEY
   }
   Invoke-RestMethod -Method Post `
     -Uri "$env:SUPABASE_URL/functions/v1/receipt-storage-cleanup" `
     -Headers $headers -ContentType "application/json" `
     -Body '{"dry_run":true,"grace_days":30,"batch_limit":100}'
   ```
3. If the preview is expected, repeat with `dry_run: false`. Check the returned run ID and counts. Keep an operator
   record of the run ID and counts without copying object paths or receipt data.
4. To schedule daily execution at 03:30 UTC, enable Supabase Cron and `pg_net`, store the project URL and service-role
   key in Supabase Vault as `project_url` and `service_role_key`, then create this job in the SQL editor. Store the
   actual secret values in Vault using the Dashboard; never replace the placeholders in this repository or commit
   secret-bearing SQL:
   ```sql
   select cron.schedule(
     'receipt-storage-orphan-cleanup',
     '30 3 * * *',
     $job$
       select net.http_post(
         url := (
           select decrypted_secret || '/functions/v1/receipt-storage-cleanup'
           from vault.decrypted_secrets where name = 'project_url'
         ),
         headers := jsonb_build_object(
           'Content-Type', 'application/json',
           'apikey', (
             select decrypted_secret from vault.decrypted_secrets
             where name = 'service_role_key'
           ),
           'Authorization', 'Bearer ' || (
             select decrypted_secret from vault.decrypted_secrets
             where name = 'service_role_key'
           )
         ),
         body := '{"dry_run":false,"grace_days":30,"batch_limit":100}'::jsonb
       );
     $job$
   );
   ```
   Confirm the response/audit counts after the first scheduled run and monitor failures. Do not configure this
   production schedule until the preview has been reviewed and the deployment is approved. The migration and code in
   this repository do not create or enable a production schedule.

## Quarterly restore drill

1. Create a separate temporary Supabase project. Confirm it is not the production project before restoring anything.
2. Select a recent managed backup or the matching logical export. For a logical export, use the temporary project's
   database connection string from the OS credential store as `$env:SUPABASE_RESTORE_DB_URL`, then run:
   ```powershell
   psql --single-transaction --variable ON_ERROR_STOP=1 --file "$BackupDir\roles.sql" --file "$BackupDir\schema.sql" --command "SET session_replication_role = replica" --file "$BackupDir\data.sql" --dbname "$env:SUPABASE_RESTORE_DB_URL"
   ```
   Use Supabase's current documented restore procedure for managed backups. CLI logical exports do not include
   production Auth users or all platform settings; configure the temporary project's Auth settings and create
   synthetic test users instead. Apply the repository's migrations only if needed to reproduce the intended schema;
   do not blindly reapply them over an already restored schema.
3. Generate new S3 credentials for the temporary project, then restore each bucket from its dated copy:
   ```powershell
   aws s3 sync "$BackupDir\storage\receipts" "s3://receipts" --endpoint-url $RestoreS3Endpoint --region $RestoreS3Region
   aws s3 sync "$BackupDir\storage\bug-reports" "s3://bug-reports" --endpoint-url $RestoreS3Endpoint --region $RestoreS3Region
   ```
   Create both buckets as private before restoring. Keep the test project private and delete it after validation.
4. Verify that representative companies, users, receipts, line items, and activity history exist. Confirm the
   `receipts` and `bug-reports` objects open for authorized test users and remain unavailable to unauthorized users.
   Verify that migrations, RPCs, RLS policies, and deployed Edge Functions/settings are present; database restoration
   does not restore all project settings or Edge Function secrets.
5. Record the backup date, restore duration, missing items, and corrective actions in the team's operational log.
   Do not include production credentials or receipt contents in that log.
6. Remove the temporary project and securely expire any local test copies.

If a production recovery is needed, preserve the current project first where possible, choose a restore point before the
incident, communicate expected downtime, and verify database and Storage recovery before users resume work.

## Supabase references

- [Supabase database backups](https://supabase.com/docs/guides/platform/backups)
- [Supabase CLI backup and restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
- [Supabase Storage S3 compatibility](https://supabase.com/docs/guides/storage/s3/compatibility)
- [Supabase Storage S3 authentication](https://supabase.com/docs/guides/storage/s3/authentication)
