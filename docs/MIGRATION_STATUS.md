# Groups Vote — Base44 to Cloudflare Pages + Supabase

## Current migration branch
`migration/base44-to-cloudflare-supabase`

## Implemented
- Cloudflare Pages configuration and server-side reservation endpoint: `functions/api/reserve.js`.
- Safe connectivity diagnostic: `GET /api/health`.
- Supabase browser client bootstrap: `src/lib/supabase.js`.
- Initial structural schema: `supabase/migrations/0002_initial_schema.sql`.
- Atomic reservation RPC: `supabase/migrations/0003_participant_reserve_rpc.sql`.
- GitHub Actions production-build workflow: `.github/workflows/validate-migration.yml`.

## Still running on Base44
- Vite plugin and SDK: `vite.config.js`, `src/api/base44Client.js`.
- App/user authentication context: `src/lib/AuthContext.jsx`.
- Participant registration, login, recovery, session restore, profile editing and deletion.
- Admin login, sessions, group authorization, password requests, audit and login logs.
- Poll reads and poll/department/group-settings administration.
- Roster management, wishes, generation and approval.
- `src/lib/api.js` still invokes Base44 for all these workflows except participant reservation.

## Data and security gates
- The schema is a structural baseline, not a verified export of every Base44 entity field.
- Preserve Base44 record IDs during import; do not delete or modify source records during migration.
- Compare SQL tables and columns against the complete Base44 entity definitions before importing.
- Never expose `SUPABASE_SERVICE_ROLE_KEY` to browser code or any `VITE_*` variable.
- Do not switch production traffic or delete Base44 data until participant, admin, poll and roster workflows pass end-to-end tests.

## Cloudflare Pages secrets
Configure `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` as server-side variables/secrets.

## Preview smoke check
After deploying the branch to Cloudflare Pages Preview, open `/api/health`. Expected success: `{ "ok": true, "code": "connected" }`. The endpoint must not expose credentials or database rows.

## Next implementation order
1. Migrate participant auth and session lifecycle while preserving existing accounts.
2. Migrate admin auth and authorization.
3. Migrate poll reads and admin poll/department/group-setting operations.
4. Migrate roster workflows.
5. Remove Base44 SDK/plugin only after all callers are migrated.
6. Verify data import, build, RLS and end-to-end workflows before production cutover.
