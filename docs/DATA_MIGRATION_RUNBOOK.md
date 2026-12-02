# Groups Vote — Base44 data migration runbook

## Purpose and safety

This runbook is for a one-time, auditable copy from Base44 into a staging Supabase project. It does not run an import and does not modify Base44. Keep Base44 production available as the rollback source until the production cutover is explicitly approved.

**Do not import into production first.** Create a separate Supabase staging project and use Cloudflare Pages Preview with staging credentials.

## Current verified scope

The target schema in `supabase/migrations/0002_initial_schema.sql` contains these application tables:

- Admin: `admin_users`, `admin_sessions`, `admin_password_requests`, `admin_login_logs`, `admin_audit_logs`
- Participants: `participants`, `participant_sessions`
- Voting: `polls`, `departments`, `reservations`, `group_settings`
- Rosters: `roster_schedules`, `roster_settings`, `roster_people`, `roster_wishes`

A Base44 CSV export has now been received and inspected at the file/column/count level. It contains 12 AdminUser, 1 Participant, 5 ParticipantSession, 5 AdminSession, 10 RosterPerson, 2 RosterSchedule, 2 RosterSettings, 109 AdminAuditLog, and 1 AdminLoginLog rows. Department, Poll, Reservation, RosterWish, and AdminPasswordRequest exports are empty. This is a source snapshot only: no import or reconciliation has been run, and field-level authentication compatibility and legacy group ownership still require validation. The export includes Base44 metadata columns (updated_date, created_by_id, is_sample); migration 0014 adds matching target columns so those fields can be retained.

## Required source snapshot

1. Export each source entity/table from Base44 as CSV or JSON without deleting or editing source records.
2. Record the export timestamp, entity name, row count, and SHA-256 checksum for each export file.
3. Save an immutable copy of the exports outside the application repository. Never commit participant personal data, password hashes, session tokens, recovery codes, or photos to GitHub.
4. Keep the source IDs exactly as exported. The Supabase target uses text IDs specifically so Base44 IDs can be retained.
5. Keep a separate secure mapping file only if a source entity cannot preserve its original ID. Document every mapping; do not silently generate replacement IDs.

## Import order

Import parent records before dependent records. Use the same original IDs and preserve source timestamps, Base44 metadata columns, and soft-delete markers.

1. `admin_users`
2. `participants`
3. `polls`
4. `group_settings`
5. `departments`
6. `participant_sessions` and `admin_sessions` (only if session compatibility and expiry are verified)
7. `admin_password_requests`, `admin_login_logs`, `admin_audit_logs`
8. `reservations`
9. `roster_schedules`
10. `roster_settings`
11. `roster_people`
12. `roster_wishes`

For every entity, map source fields explicitly to target columns, including `created_date`, `updated_date`, `created_by_id`, and `is_sample`. Do not assume similarly named fields have identical meaning or units. In particular verify timestamps, millisecond expiry fields, group labels, reservation ordering, admin-seat flags, soft-deletion fields, and roster JSON structures and approved/deleted schedule state.

## Sensitive authentication fields

- Never place raw passwords, session tokens, or recovery codes in CSV exports shared with developers or in GitHub.
- Preserve password hash and salt only if the Base44 hashing algorithm and parameters are confirmed compatible with `functions/_shared/crypto.js`. If they are not compatible, use a controlled password-reset/re-enrollment plan; do not copy hashes and claim login compatibility.
- Import active session token hashes only after confirming the source hashing format and expiry units. Otherwise invalidate sessions in a controlled way and require re-login.
- Recovery-code hashes must be normalized and hashed exactly as the Cloudflare participant-auth endpoint expects. Do not import raw recovery codes into logs or tickets.
- Keep the Supabase service-role key in Cloudflare server-side secrets only.

## Reconciliation

Run `supabase/verification/001_data_reconciliation.sql` in the Supabase SQL editor after import. Save its results alongside the source export manifest.

The import is not accepted until:
- Every table's source and target row counts match, with explained exclusions only.
- Primary IDs match exactly; compare sorted ID checksums per entity, not just totals.
- All orphan checks return zero.
- Duplicate admin usernames and duplicate participant reservations are explained and resolved before relying on unique indexes.
- Reservation counts do not exceed department capacities, including admin seats.
- Every participant, poll, admin, and roster schedule has the expected group scope; approved rosters remain immutable and deleted rosters retain their restore state.
- Soft-deleted participants remain soft-deleted and their retention window is preserved.
- A sample from every entity is checked against the source, including edge cases and null/legacy fields.

## Cutover and rollback

1. Apply reviewed SQL migrations to staging in numeric order.
2. Import the staging snapshot and run reconciliation.
3. Deploy Cloudflare Pages Preview with staging Supabase credentials.
4. Exercise participant login/recovery, admin permissions, poll lifecycle, concurrent reservations, and all roster workflows.
5. Take a fresh source backup and a staging backup; rehearse rollback.
6. Obtain explicit owner approval before production import or DNS/domain switch.
7. Keep Base44 read-only and available for rollback until production data and workflows are verified.

**No production cutover is authorized by this runbook.**
