-- Limit scheduled poll creation globally across all admin accounts and groups.
-- Four polls may share a time; a fifth must be at least 15 minutes away.
create or replace function public.enforce_global_poll_time_capacity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_conflicts integer;
begin
  if new.status <> 'scheduled' then
    return new;
  end if;

  -- Serialize all schedule writes so concurrent admins cannot bypass the cap.
  perform pg_advisory_xact_lock(73190420261204);

  select count(*)::integer
    into v_conflicts
  from public.polls p
  where p.status = 'scheduled'
    and p.id <> coalesce(new.id, '')
    and p.start_at > new.start_at - interval '15 minutes'
    and p.start_at < new.start_at + interval '15 minutes';

  if v_conflicts >= 4 then
    raise exception using
      errcode = 'P0001',
      message = 'POLL_TIME_CAPACITY_REACHED',
      detail = 'Four polls are already scheduled in this 15-minute time window.';
  end if;

  return new;
end;
$function$;

drop trigger if exists polls_global_time_capacity_guard on public.polls;
create trigger polls_global_time_capacity_guard
before insert or update of start_at, status on public.polls
for each row
execute function public.enforce_global_poll_time_capacity();

revoke all on function public.enforce_global_poll_time_capacity() from public, anon, authenticated;
grant execute on function public.enforce_global_poll_time_capacity() to service_role;

notify pgrst, 'reload schema';
