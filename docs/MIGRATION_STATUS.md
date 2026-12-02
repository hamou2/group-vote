# Base44 to Cloudflare Pages + Supabase migration

## Current branch
`migration/base44-to-cloudflare-supabase`

## Completed in this branch
- Added Cloudflare Pages `wrangler.toml`.
- Added safe browser environment template `.env.example`.
- Added `@supabase/supabase-js`.
- Added `src/lib/supabase.js` as a client bootstrap; it is intentionally not wired into the live app yet.
- Added `supabase/migrations/0002_initial_schema.sql` for all Base44 entity families: admin accounts/sessions/audit logs/password requests, participants/sessions, polls/departments/reservations, group settings, and roster data.
- The schema preserves Base44 IDs as TEXT and enables RLS with no browser policies by default. It does not copy, update, or delete existing data.

## Confirmed remaining Base44 dependencies
- `vite.config.js` still loads `@base44/vite-plugin`.
- `src/api/base44Client.js` still creates the Base44 SDK client.
- `src/lib/AuthContext.jsx` still uses Base44 public settings and user auth.
- `src/lib/api.js` still invokes Base44 functions for participant auth, poll state, reservations, admin, and roster.
- Base44 server functions still implement admin and participant business logic. The participant reservation function calls the Supabase RPC, but still validates participants through Base44 and reads poll/department metadata from Base44.

## Not yet migrated
- Participant registration, login, recovery, session restore, profile updates and account deletion.
- Admin authentication, session handling, permissions, password requests, audit and login logs.
- Poll, department and group-setting administration.
- Roster management and generation.
- Poll-state reads and Supabase Realtime subscriptions.
- Frontend API/context rewiring and removal of Base44 SDK/plugin dependencies.

## Safety / deployment
Do not switch production traffic or delete Base44 data yet. The app is not a Base44-free replacement until all remaining functions and frontend calls are migrated and a clean production build passes.

Never put the Supabase service-role key in browser code or a `VITE_*` variable. Browser code must use the anon/publishable key with explicit RLS policies. Privileged writes belong in verified RPCs or Edge Functions.
