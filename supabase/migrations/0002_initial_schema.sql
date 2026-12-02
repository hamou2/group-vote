-- Groups Vote: initial Supabase schema matching the Base44 entity contracts.
-- IDs remain TEXT so migrated Base44 IDs can be preserved exactly.
-- No legacy data is copied or deleted by this migration.
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.admin_users (
  id text primary key, created_at timestamptz not null default now(), created_date text,
  username text not null, "group" text, password_hash text not null, salt text not null,
  must_change_password boolean not null default true, failed_attempts numeric not null default 0,
  locked_until_ms numeric not null default 0
);
create unique index if not exists admin_users_username_uidx on public.admin_users (lower(username));

create table if not exists public.admin_sessions (
  id text primary key, created_at timestamptz not null default now(), created_date text,
  admin_id text not null, token_hash text not null, expires_at_ms numeric
);
create unique index if not exists admin_sessions_token_hash_uidx on public.admin_sessions(token_hash);

create table if not exists public.admin_audit_logs (
  id text primary key, created_at timestamptz not null default now(), created_date text,
  admin_id text, admin_username text, action text, record_ref text, details text, at_iso text
);
create table if not exists public.admin_login_logs (
  id text primary key, created_at timestamptz not null default now(), created_date text,
  admin_id text, admin_username text, "group" text, at_iso text, ip text, device text,
  location text, user_agent text, success boolean not null default true, note text
);
create table if not exists public.admin_password_requests (
  id text primary key, created_at timestamptz not null default now(), created_date text,
  admin_id text not null, admin_username text, "group" text, status text not null default 'pending',
  new_username text, password_change boolean not null default false, password_hash text,
  salt text, requested_at text, decided_at text, decided_by text
);

create table if not exists public.participants (
  id text primary key, created_at timestamptz not null default now(), created_date text,
  full_name text not null, "group" text, gender text not null, photo_url text,
  personal_code text, recovery_code text, password_hash text, password_salt text,
  last_attempt_ms numeric, last_seen_at text, deleted_at text, deleted_by text
);
create index if not exists participants_group_idx on public.participants("group");
create index if not exists participants_full_name_lower_idx on public.participants(lower(full_name));

create table if not exists public.participant_sessions (
  id text primary key, created_at timestamptz not null default now(), created_date text,
  participant_id text, token_hash text, recovery_code_hash text, expires_at_ms numeric
);
create unique index if not exists participant_sessions_token_hash_uidx on public.participant_sessions(token_hash);

create table if not exists public.polls (
  id text primary key, created_at timestamptz not null default now(), created_date text,
  title text not null, "group" text, visibility text not null default 'public',
  month numeric not null, year numeric not null, start_at timestamptz not null, end_at timestamptz not null,
  timezone text, status text not null default 'draft', results_public boolean not null default true,
  capacities_visible boolean not null default true, instructions text, total_capacity numeric not null default 0,
  total_reserved numeric not null default 0, admin_id text, closed_at text, completed_at timestamptz
);

create table if not exists public.departments (
  id text primary key, created_at timestamptz not null default now(), created_date text,
  poll_id text not null, name text not null, description text, icon text,
  capacity numeric not null, "order" numeric
);
create index if not exists departments_poll_id_idx on public.departments(poll_id);

create table if not exists public.reservations (
  id text primary key, created_at timestamptz not null default now(), created_date text,
  poll_id text not null, department_id text not null, participant_id text not null,
  sequence numeric, reserved_at timestamptz, reserved_at_ms numeric, changed_at timestamptz,
  changed_at_ms numeric, is_admin boolean not null default false, admin_label text
);
create index if not exists reservations_poll_id_idx on public.reservations(poll_id);
create index if not exists reservations_department_idx on public.reservations(poll_id, department_id);
create unique index if not exists reservations_participant_poll_uidx
  on public.reservations(poll_id, participant_id) where not is_admin;

create table if not exists public.group_settings (
  id text primary key, created_at timestamptz not null default now(), created_date text,
  "group" text not null, registration_open boolean not null default true, join_code text,
  closed_at text, closed_by text
);
create unique index if not exists group_settings_group_uidx on public.group_settings("group");

create table if not exists public.roster_schedules (
  id text primary key, created_at timestamptz not null default now(), created_date text,
  "group" text not null, month numeric not null, year numeric not null, department text,
  status text not null default 'draft', schedule jsonb, satisfaction jsonb,
  overall_satisfaction numeric not null default 0, locked_cells jsonb, notes text,
  generated_at text, approved_at text, deleted_at text, deleted_by text, admin_id text
);
create table if not exists public.roster_people (
  id text primary key, created_at timestamptz not null default now(), created_date text,
  schedule_id text not null, participant_id text, name text not null, priority text not null default 'normal',
  prev_satisfaction numeric not null default 0, preferred_shift text, note text,
  "order" numeric not null default 0, allow_extra_shifts boolean not null default false,
  is_expat boolean not null default false
);
create index if not exists roster_people_schedule_idx on public.roster_people(schedule_id);

create table if not exists public.roster_settings (
  id text primary key, created_at timestamptz not null default now(), created_date text,
  schedule_id text not null, "group" text, days_count numeric not null default 30,
  codes jsonb, shifts_per_person numeric not null default 12, max_consecutive numeric not null default 3,
  rest_after_night boolean not null default true, max_per_code numeric not null default 8,
  weekend_days jsonb, weekend_effect text not null default 'none', weekend_coverage jsonb,
  default_coverage jsonb, holidays jsonb, coverage jsonb, signers jsonb, flexibility jsonb,
  wish_target numeric not null default 75
);
create unique index if not exists roster_settings_schedule_uidx on public.roster_settings(schedule_id);

create table if not exists public.roster_wishes (
  id text primary key, created_at timestamptz not null default now(), created_date text,
  schedule_id text not null, person_id text not null, person_name text,
  kind text not null, dates jsonb, shift text, text text
);
create index if not exists roster_wishes_schedule_idx on public.roster_wishes(schedule_id);

-- Default-deny browser access. Privileged application operations must use
-- verified server-side functions/RPCs; never expose the service-role key.
do $$
declare t text;
begin
  foreach t in array array[
    'admin_users','admin_sessions','admin_audit_logs','admin_login_logs',
    'admin_password_requests','participants','participant_sessions','polls',
    'departments','reservations','group_settings','roster_schedules',
    'roster_people','roster_settings','roster_wishes'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
