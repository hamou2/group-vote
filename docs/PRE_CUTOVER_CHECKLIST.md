# Groups Vote — Pre-cutover checklist

This checklist is deliberately conservative. A successful frontend build is not proof that the application has been migrated off Base44.

## Verified from the migration branch source
- `src/lib/api.js` still imports `@/api/base44Client`.
- `pollState`, participant auth, admin auth, admin polls, admin data, roster administration and roster generation still invoke Base44 functions.
- Participant reservation alone calls the Cloudflare Pages route `/api/reserve`.
- `src/lib/supabase.js` creates a browser Supabase client using only the publishable/anon key.
- Supabase schema includes participant, session, admin, poll, reservation and roster tables.
- The reservation RPC validates the participant token hash against `participant_sessions`.

## Required before migrating participant authentication
- Inspect the complete Base44 participant entity and session entity definitions.
- Port the exact password derivation and verification algorithm; preserve existing hashes/salts without resetting user passwords.
- Port recovery-code normalization and hashing exactly.
- Preserve Base44 IDs, participant groups, soft-delete state, profile fields, active sessions and expiry timestamps during data import.
- Ensure new session creation, restore, logout, profile update, account deletion and recovery are atomic or safely retryable.
- Rate-limit login/recovery endpoints and return generic authentication errors.
- Keep service-role credentials server-only.
- Test old-account login and recovery against a staging copy before changing frontend calls.

## Required before admin migration
- Preserve admin IDs, group scopes, password hashes/salts, lockout state, password-change flags, active sessions, password requests and audit/login logs.
- Verify every admin action enforces authorization server-side, including group boundaries.
- Test lockout, password change/reset, session revocation and audit logging.

## Remaining Base44 dependencies
The following calls in `src/lib/api.js` must be migrated and tested before removing the Base44 SDK:
- `pollState` → `getPollState`
- `participant` → `participantAuth`
- `adminAuth` → `adminAuth`
- `adminPolls` → `adminPolls`
- `adminData` → `adminData`
- `roster` → `rosterAdmin`
- `rosterGenerate` → `rosterGenerate`

## Cutover gate
Do not switch the production domain, delete Base44 data, or remove the Base44 integration until:
1. A complete export/import has row counts and ID-level reconciliation.
2. Participant and admin workflows pass end-to-end tests.
3. Poll voting, admin seats, capacity concurrency and live updates pass.
4. Roster generation, editing, wishes and approval pass.
5. Cloudflare Pages Preview works with production-like secrets.
6. A rollback procedure and a fresh backup are verified.

## Participant authentication endpoint (in progress)
- A Cloudflare Pages endpoint now exists at `POST /api/participant-auth`.
- Implemented actions: `loginWithPassword` and `restore`, using the existing PBKDF2-SHA256 parameters and SHA-256 token hashes.
- The endpoint uses the server-only `SUPABASE_SERVICE_ROLE_KEY`; it does not expose the key to the browser.
- The frontend is intentionally NOT switched to this endpoint yet. Confirm participant rows and password hashes have been imported and reconciled first.
- Not yet implemented on Supabase: registration, recovery-code login, profile update, account deletion, and recovery-code rotation. These remain on Base44 until their equivalents are complete.
- Before cutover, add endpoint integration tests against a staging Supabase project, including invalid password, expired/missing session, deleted participant, and legacy password verification.
