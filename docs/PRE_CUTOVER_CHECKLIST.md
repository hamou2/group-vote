# Groups Vote — Pre-cutover checklist

This checklist reflects the migration branch at the current checkpoint. A successful build is not proof that live Supabase data and every workflow are ready.

## Verified from the migration branch source
- `src/lib/api.js` routes poll state, participant auth, reservations, admin auth, admin polls, admin data, roster administration, and roster generation to Cloudflare Pages `/api/*` endpoints.
- The frontend participant photo upload uses `POST /api/participant-photo`; the endpoint validates an application-managed participant session and the image bytes before uploading with the server-only service key.
- `src/hooks/usePollState.js` subscribes to Supabase Realtime changes on `poll_change_events` and falls back to periodic refresh.
- Cloudflare Functions exist for participant auth, admin auth/data/polls, poll state, reservation, roster management, roster generation, health, and participant photo upload.
- The participant-auth endpoint contains handlers for registration, password login, recovery-code login, recovery-code rotation, session restore, profile update, logout, and account deletion. Their live Supabase behavior and legacy-data compatibility still require staging end-to-end verification.
- Supabase SQL migrations define the initial schema, atomic reservation RPC, poll-change events, photo bucket and upload policy lockdown, transactional recovery-code use and rotation, atomic admin lockout, participant-auth rate limiting, reservation group enforcement, capacity-change serialization, and database-level approved-roster immutability (migrations `0002`–`0013`), and a database-level global scheduled-poll time guard (migration `0020`): at most four scheduled polls in any 15-minute window, with concurrent creation serialized by an advisory transaction lock.

## Participant authentication — remaining work
- Confirm the frontend registration, recovery-code login, password recovery/reset, profile update, account deletion, and recovery-code rotation all have complete Cloudflare implementations and no hidden legacy Base44 path.
- Preserve Base44 IDs, participant groups, soft-delete state, profile fields, active sessions and expiry timestamps during data import.
- Verify password hash/salt compatibility and recovery-code normalization against actual legacy records.
- Recovery codes are consumed, rotated, and replaced with a new login session through the transactional Supabase RPC in migration `0007_participant_recover_rpc.sql`; the operation rolls back as a unit and rejects replayed or expired codes. CI checks the endpoint and migration wiring.
- Recovery-code rotation for an already signed-in participant now updates the participant's displayed code and session hash through the transactional RPC in migration `0009_participant_rotate_recovery_rpc.sql`; this prevents partial updates from invalidating the code. CI checks the API and migration wiring.
- Admin login lockout attempts are updated atomically through migration `0008_atomic_admin_login_lockout.sql`; CI checks that the API calls the RPC instead of using a read-modify-write counter.
- Test session creation, restore, logout, profile update, account deletion, expiry, revocation, recovery-code replay rejection, and concurrent requests against a staging Supabase project.
- Participant registration, password login, and recovery now consume server-side per-IP/per-action rate limits through migration `0010_participant_auth_rate_limit.sql`; requests over the configured limits receive HTTP 429. CI checks the RPC and endpoint wiring. Validate thresholds against real traffic in staging.
- Keep service-role credentials server-only.

## Admin authentication and authorization — remaining work
- Preserve admin IDs, group scopes, password hashes/salts, lockout state, password-change flags, active sessions, password requests, and audit/login logs.
- Admin dashboard counts, participant lists/history, poll list/detail/export, public poll-state admin detail access, and destructive actions now enforce group ownership.
- Admin-data authorization no longer defaults a missing admin group to owner scope `3B`; unassigned admins fail closed and must receive an explicit group assignment during migration.
- Admin poll detail now excludes legacy reservations whose participant does not belong to the admin's visible group (while retaining admin-seat reservations), so cross-group legacy rows are not counted or shown as anonymous participants. Dashboard recent-activity participant lookups explicitly fetch the participant group before applying group visibility, preventing valid non-owner participants from being hidden as legacy ungrouped records. Legacy records without a group are visible/manageable only in the owner scope (group 3B) or by their recorded poll creator; ungrouped participant deletion/restoration is owner-scope only. CI checks these boundaries. Continue reviewing every admin action, including password requests and owner-only actions, against staging.
- Test lockout, password change/reset, session revocation, password requests, and audit logging against staging data.
- Admin failed-login attempts now increment and trigger lockout through the transactional Supabase RPC in migration `0008_atomic_admin_login_lockout.sql`, preventing concurrent requests from losing increments. Verify this under staging load.

## Data and schema migration — remaining work
- Compare every Supabase table and column with the actual Base44 entities and all fields read/written by the UI and server endpoints.
- A Base44 CSV export is now available; preserve its original IDs, timestamps, soft-delete state, and metadata columns (`created_date`, `updated_date`, `created_by_id`, `is_sample`). No import has been performed.
- Import source data without modifying Base44 production records.
- Preserve IDs, timestamps, soft-delete markers, session expiry, group scopes, and relationships.
- Reconcile row counts and ID-level checksums for admins, participants, sessions, polls, departments, reservations, group settings, roster schedules, roster settings, roster people, and roster wishes.
- Verify uniqueness constraints and foreign-key-like relationships do not reject valid legacy records.

## Functional and security tests
- Participant: register, login, recovery, restore session, logout, profile edit, photo upload, account deletion, and recovery-code rotation.
- Admin: login, group permissions, owner-only actions, password requests, lockout, audit history, and session revocation.
- Polls: create/edit/publish/close, visibility, group restrictions, realtime updates, and result display. Migration `0020` enforces no more than four scheduled polls whose start times fall within a 15-minute window, across all admin groups; a fifth conflicting poll returns a clear HTTP 409 message. Apply and verify this migration in the target Supabase project.
- Reservations: create/change, admin seats, full capacity, duplicate requests, concurrent requests, exact participant/poll group matching, and atomic capacity enforcement. Migration `0011` blocks cross-group and unscoped legacy bookings; migration `0012` serializes capacity reductions/deletions with the reservation RPC and rejects capacity below existing reservations.
- Approved roster schedules are now locked at both the API and database layers: parent schedule changes, settings, people, wishes, and generation are blocked until explicitly reopened. Migration `0013` serializes child edits against approval and permits safe reopen/soft-delete/restore flows; CI checks the database triggers and API path. Rosters: create/edit/copy, settings, people, wishes, generation, validation, approval/reopen, export, delete/restore/purge.
- Storage: authenticated upload, MIME/signature/size checks, cooldown, public read behavior, and photo cleanup.
- Realtime: event filtering, anonymous read exposure, reconnection, and polling fallback.

## Cutover gate
Do not switch the production domain, merge the migration branch, delete Base44 data, or remove Base44 integration until:
1. All SQL migrations have been reviewed and applied to a staging Supabase project.
2. Cloudflare Pages Preview works with production-like secrets and `GET /api/health` passes.
3. All end-to-end tests above pass.
4. Complete export/import has row counts and ID-level reconciliation.
5. A fresh backup and a tested rollback procedure are available.
6. The owner explicitly approves the production cutover.

## Current release status
- The migration branch has a successful CI run on commit `ff4f3980c0d90d983fb137606cb8c9e6acdfe280` (2026-12-04), including build, lint, auth tests, and dependency audit. The workflow has since been strengthened to assert migration `0020` and its API conflict handling; wait for that new run to pass before treating the updated branch as validated.
- CI covers dependency installation, static assertions, auth cryptography tests, and production build only; it does not connect to the live Supabase project or run browser end-to-end tests.
- Pull Request #1 remains open and draft. The migration branch is not the production branch.
- Do not describe this migration as complete until the staging integration and data reconciliation gates pass.
