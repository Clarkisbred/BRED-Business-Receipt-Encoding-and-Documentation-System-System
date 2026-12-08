# Offline receipt synchronization contract

## Status

Migrations 052–054 provide idempotent, conflict-aware receipt synchronization, monotonic receipt
versions, and receipt-scoped attachment authorization. The Windows Cloud Database desktop app has a
durable encrypted outbox and a React status/retry interface. The outbox key is stored in the signed-in
Windows user's Credential Manager; pending receipt data and attachment bytes are encrypted at rest.
This is a best-effort local-to-cloud create/update path, not a general bidirectional offline database.

The React form offers an explicit offline-queue action only after the local API reports a Cloud
Database network failure. It does not automatically retry an ambiguously completed save. Receipt
updates include `sync_version` as `expected_version`; stale or deleted targets become visible
conflicts and retain their original payload. Conflicts require a person to review the current receipt
and re-enter the intended change; automatic merge is not implemented.

Invoice payments are never queued. A new invoice with an initial payment cannot be queued offline,
and an invoice with payment history cannot be changed through the offline path. The app does not
provide offline receipt browsing or cloud-to-device synchronization while offline. The separate
`SupabaseLocalDataImporter` remains a one-way snapshot importer, not a continuous sync worker.
Offline queue support is currently limited to Windows Cloud Database desktop builds.

Successful unit/build tests do not establish multi-device production reliability. Complete the
staging scenarios in the production-readiness checklist with isolated synthetic fixtures before
relying on this feature.

## Desktop queue flow

The active desktop session and company scope each queued operation. No company ID is accepted from
the React payload. Receipt form data and attachment bytes are validated, stored in the encrypted
local outbox, then enqueued remotely with a stable idempotency key. The worker reserves the operation
in the company-scoped queue before uploading receipt-ID-prefixed objects. Migration 054 permits
pre-create object access only for an exact pending path reserved by the authenticated user and
company; paths for another receipt or another user's queue are rejected. The queue records new upload
paths separately from retained attachments. An encoder can retry only their own reserved upload;
replacing existing evidence requires a company administrator (or the existing privileged Creator
role). The worker calls `sync_offline_receipt` only after the attachment uploads complete and verifies
the returned server record ID and version.

When signed out, pending operations remain encrypted and are not processed. Re-authenticating as the
same user/company resumes them. Another user in the same Windows profile cannot read or retry them
through the local API. A corrupt queue or unavailable key fails closed and leaves the file unchanged.

## Operations

Both RPCs require an active authenticated user. Company identity comes from the authenticated profile;
payload company IDs are never trusted.

`enqueue_offline_operation(p_idempotency_key, 'receipt', p_payload)` stores an immutable JSON payload
and binds the queue row to the authenticated user and company. `pending_attachment_paths` contains only
new uploads from that operation and each path must exactly match an attachment entry. Retained
attachments are not reservations.
Reusing a key with identical JSON returns the existing queue ID. Reusing it with different JSON is
rejected. Corrected or conflict-resolved work must use a new key.

Create payloads use `operation: "create"` (or omit `operation` and `id`) and contain the fields accepted
by `save_receipt`, including `receipt_no`, `receipt_date`, `supplier_id`, `items`, and optional
`attachments`. If a company-scoped natural key already exists, synchronization compares the complete
saved receipt, item list, and attachment metadata. An exact match reuses the saved receipt; a mismatch
is `Conflict`, preserves the queued payload, and stores the existing same-company receipt ID/version
for review. It never replaces that receipt.

Update payloads use `operation: "update"`, a stable `id`, and `expected_version`, plus the complete
receipt state to save. The target is locked and must belong to the authenticated company. A missing,
foreign-company, or deleted target is a `Conflict` without returning a foreign record ID. A changed
server version is a `Conflict` with the same-company server ID/version. A matching version updates the
receipt and its items and attachments atomically through `save_receipt`.

`receipts.sync_version` is a monotonic compare-and-swap token, not a timestamp. It advances when
receipt fields, receipt items, or attachment metadata change. `modified_at` remains the human-facing
timestamp and must not be used as the update precondition. Updates to receipts with recorded invoice
payments are conflicted; this RPC never inserts, edits, or deletes invoice payment history.

## Queue states

`Queued` means pending. The server transitions work through `Syncing` to `Synced`, `Failed`, or
`Conflict`; `Cancelled` remains terminal. `Failed` can be retried with the same immutable payload.
`Conflict` is terminal for that key and retains the payload plus a safe error and, where permitted, a
same-company server reference/version. Review the current server state and enqueue a corrected
operation with a new idempotency key.

The worker locks the queue row with `FOR UPDATE`; retries of a completed key return its saved record
without another write. Create operations also take a transaction-scoped natural-key lock. A `Synced`
row is constrained to have both a server record ID and server version. Internal database error text
and receipt contents are not copied into `last_error`.

## Concurrent worker test

For an isolated local or staging project only, run `database/test/offline_sync_concurrency_setup.sql`,
then invoke `database/test/offline_sync_concurrency_worker.sql` from two separate connections at the
same time. Both calls must return the same receipt ID. The setup adds a temporary three-second delay
only for its synthetic receipt number so the requests overlap. Always run
`database/test/offline_sync_concurrency_cleanup.sql` afterward, even if a worker fails, and confirm all
reported fixture counts are zero. Do not run these scripts against production.

## Regression coverage

Run the local migration and database test pipeline with `database/validate.sh`. The isolated
`database/test/offline_sync_assertions.sql` checks create/update retries, natural-key conflicts,
company boundaries, version conflicts, item updates, deleted targets, missing-attachment rejection, queue state,
payment-history isolation, owner-bound pending paths, cross-company attachment denial, and restricted
replacement of existing receipt evidence. All synthetic rows and Storage metadata are inside one
transaction that the test rolls back.

These database tests do not establish multi-device client behavior, interrupted upload recovery,
application restart recovery, expired-session behavior, or staging Storage/RLS behavior. They must be
tested against the authorized staging project before claiming production readiness.
