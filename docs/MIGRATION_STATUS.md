# Base44 to Cloudflare Pages + Supabase migration

## Repository assessment

The application source is present at the repository root. The current app is still Base44-backed.

Confirmed from source:
- `vite.config.js` imports and configures `@base44/vite-plugin`.
- `src/api/base44Client.js` creates the Base44 SDK client.
- `src/lib/AuthContext.jsx` calls Base44 app settings and Base44 auth.
- `src/lib/api.js` invokes Base44 functions for participant auth, reservations, admin, polls, and roster.
- `base44/functions/participantReserve/entry.ts` forwards participant reservation requests to the Supabase RPC, but still uses Base44 for participant session validation and poll/department reads.
- `base44/functions/participantAuth/entry.ts` still creates and validates participant accounts/sessions in Base44, then mirrors participant session hashes into Supabase.

## Important: migration is not complete

Do not deploy this branch as the production replacement yet. The browser app still depends on Base44 SDK/functions and Base44 auth. Cloudflare Pages static hosting alone will not provide those backend functions.

## Target architecture

- Cloudflare Pages: Vite frontend hosting.
- Supabase: database, Auth, Realtime, and server-side RPC/Edge Functions.
- GitHub: source control and migration history.

## Migration sequence

1. Inventory every Base44 entity, function, and frontend call.
2. Create/verify Supabase schema and RLS policies without dropping or overwriting existing data.
3. Migrate participant and admin authentication, preserving account recovery and role/group rules.
4. Move participant registration, restore, recovery, profile, and account deletion flows to Supabase.
5. Move admin login, permissions, poll management, participant management, audit logs, and roster workflows.
6. Move poll state reads and subscriptions to Supabase Realtime.
7. Keep the existing atomic `participant_reserve` RPC as the sole participant reservation writer; verify its authorization and return contract.
8. Replace Base44 SDK imports/functions in the frontend and remove the Base44 Vite plugin only after all dependencies are migrated.
9. Run production build and targeted security/data-integrity checks.
10. Configure Cloudflare Pages environment variables and deploy a preview before changing the production domain.

## Security rules

- Never expose the Supabase service-role key in browser code or any `VITE_*` variable.
- Use the anon/publishable key in the browser with strict RLS.
- Put privileged writes behind verified RPCs or Supabase Edge Functions.
- Do not delete or mutate legacy Base44 data during the migration until reconciliation and rollback plans are approved.
