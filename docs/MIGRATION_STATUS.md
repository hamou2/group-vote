# Groups Vote — Base44 to Cloudflare Pages + Supabase

## Current checkpoint
- Migration branch: `migration/base44-to-cloudflare-supabase`
- Pull request: #1 (open; not merged into `main`).
- Latest changes include authenticated participant-photo uploads, transactional participant recovery, atomic admin lockout and auth throttling, stricter legacy admin group isolation, reservation group enforcement, database-level department capacity guards, database-level approved-roster immutability, and a dashboard recent-activity fix that retains participant group data for authorization filtering.
- GitHub Actions validates the migration branch on every push and pull request.
- CI runs dependency installation, static migration/security assertions (including the global four-polls/15-minute guard), participant-auth crypto tests, lint, type-check (non-blocking), production build, and a high-severity dependency audit. It does not connect to the live Supabase project or run browser end-to-end tests.

## Latest code review — 2026-12-02
- Admin authentication, poll administration, and poll-state admin access now fail closed when an admin has no explicit valid group; no implicit fallback to owner group 3B.
- Admin poll detail and poll-state participant reservations are filtered to the poll/admin group, with ungrouped legacy participants visible only in owner scope.
- CI includes static assertions for these authorization boundaries. The dependency audit step was moved after static assertions, auth tests, and the production build so a dependency-audit failure does not skip those diagnostics.
- The last observed GitHub Actions run (PR merge commit for the previous head) failed at `npm audit --omit=dev --audit-level=high`: Zod is below the patched 4.6.6 release. The Quill 2.0.3 advisory is also reported. Later code commits do not yet have a confirmed green run.
- Cloudflare's last observed preview attempt for commit `6a75f0f` failed and was not deployed. No successful preview for the latest code is confirmed.

## Present in the migration branch
- Cloudflare Pages configuration and API endpoints for health, participant authentication, admin authentication/data/polls, poll state, reservation, roster management, and roster generation.
- Supabase browser client bootstrap and server-side access through Cloudflare environment bindings.
- SQL baseline schema, participant reservation RPC, poll-change event table/triggers, participant photo storage bucket configuration, transactional auth functions, reservation group-scope trigger (`0011`), serialized capacity/deletion guard (`0012`), approved-roster parent/child guards (`0013`), and Base44 export metadata columns (`0014`).
- Frontend API facade routes the migrated workflows to `/api/*`.
- `package.json` no longer declares the Base44 SDK or Vite plugin; Vite config uses the React plugin and local source alias.

## Important limits — not yet proven complete
- A green CI build proves the source compiles and configured static checks pass; it does not prove the live Supabase schema matches every Base44 entity or that all admin, participant, poll, reservation, and roster workflows behave correctly against production data. The latest admin-scope and reservation-guard changes still require the current workflow run and staging validation.
- Participant photo uploads now pass through a Cloudflare endpoint that verifies the participant session, checks file size, MIME type, and file signature, then uploads with the server-side key. Migration `0006` removes the earlier anonymous insert policy. The bucket remains publicly readable by design; verify deletion/cleanup behavior and add operational abuse monitoring before production.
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
1. Inspect and apply the SQL migrations through `0020_global_poll_time_capacity.sql` to the intended Supabase project; verify table/column compatibility with all Base44 entities. In particular, confirm the `polls_global_time_capacity_guard` trigger exists before relying on the four-polls/15-minute limit.
2. Deploy the migration branch to Cloudflare Pages Preview and verify `GET /api/health`.
3. Run end-to-end tests for participant registration/login/session restore/logout/profile deletion, admin login/permissions, poll lifecycle, reservation/change/full-capacity/concurrent requests, and all roster create/edit/copy/generate/approve/reopen/restore flows.
4. Verify authenticated photo uploads, public photo reads, photo cleanup, and realtime authorization/filtering in the deployed environment.
5. Import and reconcile real data, preserving IDs and counts; compare admins, participants, sessions, polls, departments, reservations, and roster records.
6. Only after all gates pass, merge the PR and configure Cloudflare Pages production deployment from `main`. Keep Base44 available as rollback until production verification is complete.

## Deployment status
The repository default branch is still `main`; the migration work is on a separate branch and PR #1 remains a draft. It is therefore not yet the production branch and must not be treated as an automatic production deployment. Keep Cloudflare changes Preview-only until the owner explicitly approves cutover.
