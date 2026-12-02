# Groups Vote — Cloudflare Pages + Supabase migration

This branch contains the migration work from Base44 to Cloudflare Pages and Supabase.

> **Migration checkpoint, not production cutover.** The repository default branch is still `main`. The migration is on `migration/base44-to-cloudflare-supabase` and tracked in [Pull Request #1](https://github.com/hamou2/group-vote/pull/1). Do not merge or switch production traffic until the release gates in [docs/MIGRATION_STATUS.md](docs/MIGRATION_STATUS.md) pass.

## Stack
- Frontend hosting: Cloudflare Pages
- Server endpoints: Cloudflare Pages Functions in `functions/api/`
- Database, RPC, Realtime events and Storage: Supabase
- Source control and CI: GitHub

## Local development
Requirements: Node.js 22+ and npm.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Set the public browser variables in `.env.local`:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Never place `SUPABASE_SERVICE_ROLE_KEY` in a `VITE_*` variable or browser code.

## Cloudflare Pages configuration
- Build command: `npm run build`
- Build output directory: `dist`
- Functions directory: `functions/`
- Compatibility date: see `wrangler.toml`

Configure these as server-side Cloudflare Pages variables/secrets:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

Configure these as build-time public variables:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

## Supabase migrations
SQL files are in `supabase/migrations/`. Review them against the target Supabase project and apply them in order. Do not assume that a green frontend build means the live database has been migrated.

## Validation
GitHub Actions runs dependency installation, migration/security assertions, auth crypto tests and a production build on pushes to the migration branch and PRs targeting `main`.

A successful workflow is necessary but not sufficient. Follow [docs/MIGRATION_STATUS.md](docs/MIGRATION_STATUS.md) for the remaining live Supabase, data reconciliation, authorization and end-to-end checks.

## Rollout and rollback
1. Deploy the migration branch to Cloudflare Pages Preview.
2. Set environment variables/secrets and apply reviewed Supabase migrations.
3. Run the complete smoke and data reconciliation checklist.
4. Merge PR #1 only after the checks pass.
5. Keep Base44 and its source data available until the new production deployment has been verified and rollback is no longer needed.

