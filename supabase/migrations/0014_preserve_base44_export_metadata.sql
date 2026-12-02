-- Preserve Base44 export metadata during the one-time import.
-- This is additive only: it does not rewrite or delete existing rows.
do $$
declare
  t text;
begin
  foreach t in array array[
    'admin_users','admin_sessions','admin_audit_logs','admin_login_logs',
    'admin_password_requests','participants','participant_sessions','polls',
    'departments','reservations','group_settings','roster_schedules',
    'roster_people','roster_settings','roster_wishes'
  ] loop
    execute format('alter table public.%I add column if not exists updated_date text', t);
    execute format('alter table public.%I add column if not exists created_by_id text', t);
    execute format('alter table public.%I add column if not exists is_sample boolean', t);
  end loop;
end $$;
