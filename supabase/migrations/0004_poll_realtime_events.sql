-- Publish a minimal, non-sensitive event row so anonymous clients can
-- subscribe to changes without granting them SELECT access to reservations,
-- participants, polls, or departments.
create table if not exists public.poll_change_events (
  id bigint generated always as identity primary key,
  poll_id text not null,
  changed_at timestamptz not null default now()
);

alter table public.poll_change_events enable row level security;

drop policy if exists poll_change_events_public_read on public.poll_change_events;
create policy poll_change_events_public_read
  on public.poll_change_events
  for select
  to anon, authenticated
  using (true);

grant select on public.poll_change_events to anon, authenticated;

create or replace function public.emit_poll_change_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_poll_id text;
begin
  if TG_OP = 'DELETE' then
    if TG_TABLE_NAME = 'polls' then
      v_poll_id := OLD.id;
    else
      v_poll_id := OLD.poll_id;
    end if;
  else
    if TG_TABLE_NAME = 'polls' then
      v_poll_id := NEW.id;
    else
      v_poll_id := NEW.poll_id;
    end if;
  end if;

  if v_poll_id is not null then
    insert into public.poll_change_events (poll_id) values (v_poll_id);
  end if;

  return null;
end;
$$;

drop trigger if exists polls_emit_change_event on public.polls;
create trigger polls_emit_change_event
  after insert or update or delete on public.polls
  for each row execute function public.emit_poll_change_event();

drop trigger if exists departments_emit_change_event on public.departments;
create trigger departments_emit_change_event
  after insert or update or delete on public.departments
  for each row execute function public.emit_poll_change_event();

drop trigger if exists reservations_emit_change_event on public.reservations;
create trigger reservations_emit_change_event
  after insert or update or delete on public.reservations
  for each row execute function public.emit_poll_change_event();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'poll_change_events'
     ) then
    alter publication supabase_realtime add table public.poll_change_events;
  end if;
end;
$$;
