# Base44 to Cloudflare Pages + Supabase migration

## Current branch
`migration/base44-to-cloudflare-supabase`

## Completed in this branch
- Cloudflare Pages build configuration (`wrangler.toml`).
- Safe public Supabase environment template (`.env.example`).
- Supabase JS client dependency and isolated client bootstrap (`src/lib/supabase.js`).
- Initial schema migration for all known Base44 entity families, preserving IDs as TEXT and enabling RLS with default-deny browser access (`0002_initial_schema.sql`).
- Atomic participant reservation RPC migration (`0003_participant_reserve_rpc.sql`): validates the SHA-256 participant session, poll state/group/time, department membership and capacity; serializes reservations by locking the poll; recalculates queue rank and poll totals; grants EXECUTE only to service_role.

## Confirmed remaining Base44 dependencies
- `vite.config.js` still loads `@base44/vite-plugin`.
- `src/api/base44Client.js` still creates the Base44 SDK client.
- `src/lib/AuthContext.jsx` still relies on Base44 app settings and user auth.
- `src/lib/api.js` still invokes Base44 functions for participant auth, poll state, reservations, admin and roster.
- Participant reservation now validates the token and performs the actual booking entirely through Supabase RPC. The read-only poll display and other application features still depend on Base44.

## Not yet migrated
- Participant registration, login, recovery, session restore, profile updates and account deletion.
- Admin login, sessions, group authorization, password requests, audit and login logs.
- Poll/department/group-settings administration and poll-state reads.
- Roster management, wishes, generation and approval workflows.
- Frontend API/context rewiring and removal of Base44 SDK/plugin dependencies.
- Automated build, lint, SQL migration and end-to-end verification against a real Supabase project.

## Important data compatibility notes
- The current schema is a structural baseline, not a verified full export of every Base44 entity field. Compare it against the complete entity definitions before importing data.
- Keep the original Base44 IDs and existing records unchanged during import.
- Do not apply migrations to the production Supabase project until the current live schema has been inspected and the SQL has been tested on a disposable project.
- Never put the Supabase service-role key in browser code or a `VITE_*` variable. Browser code must use the anon/publishable key with explicit RLS policies. Privileged operations belong in verified server-side functions/RPCs.

## Cloudflare Pages reservation endpoint configuration\nSet these as Cloudflare Pages server-side variables/secrets (not as \`VITE_\` variables): \`SUPABASE_URL\` and \`SUPABASE_SERVICE_ROLE_KEY\`. The service-role key must never be sent to the browser.\n\n## Deployment gate
Do not switch production traffic or delete Base44 data until all listed workflows are migrated, the app builds without Base44 dependencies, and participant/admin/roster workflows pass end-to-end tests.
\n## Deployment smoke check\nAfter deploying this branch to a Cloudflare Pages preview, open \`/api/health\`. A successful response is \`{ ok: true, code: \\\"connected\\\" }\`. The endpoint reveals no credentials or database records.\n