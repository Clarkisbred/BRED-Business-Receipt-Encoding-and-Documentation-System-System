# Architecture

## Layers
```
Swing UI (com.bred.rms.ui)         screens, dialogs, no network code
   ↓
Services (…services)               rules: validation, permissions, totals, reports
   ↓
Repository interfaces (…repositories)
   ↓
Supabase implementations (…repositories.supabase) → RestClient / AuthClient (…supabase)
```
The UI only talks to services, services only to repository interfaces, so all Supabase code lives in two packages and
the rest can be tested with in-memory fakes.

## Storage mode
The desktop app requires a configured Supabase project. Local storage classes remain for compatibility and automated tests,
but startup does not fall back to local data if configuration is missing. Administrators can import a previous local
`RMS-Data` folder from Settings.

## Data and security (Supabase mode)
- **Supabase is the app's data store.**
- **Auth:** Supabase Auth (email + password). The role (`creator`, `admin` or `encoder`) comes from the `profiles` table, never from the client.
- **Row Level Security is the real security boundary.** Admins and Encoders are scoped to their company; the Creator can see and manage data across companies. Receipts and their items are written only through RPCs. Deleting needs Admin or Creator. The activity log is company-scoped for Admins and global for the Creator.
- **RPCs** (`save_receipt`, `delete_receipt`, `admin_update_profile`) run as `SECURITY DEFINER`: a receipt and its items are saved atomically, duplicates (same receipt number + same supplier, ignoring case and spaces) are refused, the last active admin cannot be demoted or deactivated, and every change is written to `activity_log`.
- **AI receipt approval** uses `approve_ai_import_receipt`, which requires an active approved company Admin, derives company context from the authenticated profile, verifies the selected supplier and saved receipt server-side, and delegates data writes to `save_receipt`. Imported source files are uploaded only after the receipt save and linked through this same gate.
- **Ducky document workflows** extract supported PDF, image, Excel, Word, PowerPoint, text, Markdown, CSV, and JSON files locally (maximum 10 files and 20 MiB per file, 50 MiB total). Original files are not copied into BRED. Sending extracted text to Groq follows Ducky's existing consent prompt. Receipt, supplier, and project creation uses the existing services and only saves after a complete preview and explicit confirmation.
- **Attachments** go to the private Storage bucket `receipts` under `<record id>/<uuid>-<file name>` and are downloaded with the user's own token. `receipt-storage-cleanup` is a server-only Edge Function for aged orphaned objects. Its database RPC defaults to a 30-day grace period (never accepts less than 30 days), checks every public table/view for an exact object-path reference, and skips objects when a reference check or age check is uncertain. It rechecks each candidate before deleting through the Storage API, limits each run to at most 100 candidates, and records run counts plus SHA-256 path identities without storing raw paths in the audit tables. Preview is the default. Only `service_role` can call the cleanup RPCs; no client delete policy is added. Schedule the worker only after reviewing a preview, following `docs/BACKUP_AND_RESTORE.md`.
- **Creating users** goes through the `admin-create-user` Edge Function. The service-role key exists only there; the desktop app holds just the public anon key and refuses a secret key at start-up.
- **Public registration** uses `register-account`: Encoders apply to an existing company and wait for approval; Admins create a company and an immediately active account. `review-account` approves or rejects Encoder applications.
- **Account access** is limited by RLS to approved, active users. Users can read their own profile to receive the pending/rejected sign-in message; only approved admins can read other profiles. Profile writes and status changes are never granted to desktop clients.
- **Local import** upserts suppliers and projects by ID, saves receipts through `save_receipt`, uploads attachments to the private bucket, and imports activity through the admin-only `admin-import-activity` Edge Function. The source data is not changed. Auth accounts/password hashes cannot be transferred; recreate accounts in Supabase. Imported receipts are attributed to the importing administrator.

## Money
Amounts are `BigDecimal` with two decimals, rounded half-up. Subtotal = Σ quantity × unit price. Grand total = subtotal − discount + VAT + additional charges. VAT defaults to 12% of (subtotal − discount) and can be overridden by hand.

## Layout
| Path | What is there |
|---|---|
| `src/main/java/com/bred/rms/models` | Plain records (Receipt, Supplier, Project, User…) and money maths |
| `…/services` | ReceiptService, SupplierService, ProjectService, UserService, ReportService, AuthService |
| `…/repositories` | Interfaces plus `supabase/` implementations |
| `…/supabase` | HTTP client, session handling, Auth client, config |
| `…/ui` | Shell (sidebar + header), panels per module, theme |
| `database/migrations` | Ordered SQL schema and security migrations |
| `database/test`, `database/validate.sh` | SQL assertions run on a throwaway PostgreSQL |
| `supabase/functions/` | Registration, account review, admin account creation and activity import Edge Functions |

Creator bug reports are submitted from Settings → Contacts. Optional images are kept in the private `bug-reports` Storage bucket. The Creator profile image can be added at `src/main/resources/com/bred/rms/ui/logo/breducklogo.png`.
