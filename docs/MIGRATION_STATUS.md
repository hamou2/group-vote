# Groups Vote — Base44 to Cloudflare Pages + Supabase

## Current checkpoint
- Migration branch: `migration/base44-to-cloudflare-supabase`
- Pull request: #1 (open; not merged into `main`).
- Latest verified branch commit at this checkpoint: `50bd8e0e7349cc4c75c7dc4291e375cad97d1a0d`.
- GitHub Actions build workflow: successful on this commit.
- The workflow runs dependency installation, static migration/security assertions, participant-auth crypto tests, and `npm run build`. It does not connect to the live Supabase project or run browser end-to-end tests.

## Present in the migration branch
- Cloudflare Pages configuration and API endpoints for health, participant authentication, admin authentication/data/polls, poll state, reservation, roster management, and roster generation.
- Supabase browser client bootstrap and server-side access through Cloudflare environment bindings.
- SQL baseline schema, participant reservation RPC, poll-change event table/triggers, and participant photo storage bucket configuration.
- Frontend API facade routes the migrated workflows to `/api/*`.
- `package.json` no longer declares the Base44 SDK or Vite plugin; Vite config uses the React plugin and local source alias.

## Important limits — not yet proven complete
- A green CI build proves the source compiles and the configured checks pass; it does not prove the live Supabase schema matches every Base44 entity or that all admin, participant, poll, reservation, and roster workflows behave correctly against production data.
- The photo-storage migration creates a public bucket and a broad anonymous insert policy for `photos/*`. Before production use, add abuse protection and verify the frontend upload path and ownership/cleanup behavior.
- The realtime migration publishes minimal poll-change events. Confirm the client subscription, group/poll authorization, event filtering, and reconnection behavior in a deployed preview before relying on it.
- The existing participant/admin authentication uses application-managed session tables and server endpoints. Do not describe this as a completed migration to Supabase Auth without a separate verified implementation.
- Verify every SQL migration against the actual Supabase project before applying it. Never expose `SUPABASE_SERVICE_ROLE_KEY` to browser code or any `VITE_*` variable.
- Preserve Base44 IDs and source data during import. Do not delete or modify Base44 production records during migration.

## Required environment
Cloudflare Pages server-side secrets:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

Frontend build variables:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Never put the service-role key in a `VITE_*` variable.

## Remaining release gates
1. Inspect and apply the SQL migrations to the intended Supabase project; verify table/column compatibility with all Base44 entities.
2. Deploy the migration branch to Cloudflare Pages Preview and verify `GET /api/health`.
3. Run end-to-end tests for participant registration/login/session restore/logout/profile deletion, admin login/permissions, poll lifecycle, reservation/change/full-capacity/concurrent requests, and all roster create/edit/copy/generate/approve/restore flows.
4. Verify photo upload restrictions and realtime authorization/filtering in the deployed environment.
5. Import and reconcile real data, preserving IDs and counts; compare admins, participants, sessions, polls, departments, reservations, and roster records.
6. Only after all gates pass, merge the PR and configure Cloudflare Pages production deployment from `main`. Keep Base44 available as rollback until production verification is complete.

## Deployment status
The repository default branch is still `main`; the migration work is on a separate branch and PR #1 is open. It is therefore not yet the production branch and must not be treated as an automatic production deployment.
