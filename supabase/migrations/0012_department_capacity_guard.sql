-- Serialize department capacity changes/deletions with participant_reserve,
-- which takes a FOR UPDATE lock on the parent poll row before counting seats.
create or replace function public.guard_department_capacity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_poll_id text;
  v_reserved integer;
begin
  v_poll_id := case when tg_op = 'DELETE' then old.poll_id else new.poll_id end;

  perform 1 from public.polls where id = v_poll_id for update;
  if not found then
    raise exception 'Department parent poll does not exist';
  end if;

  select count(*)::integer into v_reserved
  from public.reservations
  where department_id = case when tg_op = 'DELETE' then old.id else new.id end;

  if tg_op = 'DELETE' then
    if v_reserved > 0 then
      raise exception 'Cannot delete a department that still has reservations';
    end if;
    return old;
  end if;

  if new.capacity < v_reserved then
    raise exception 'Department capacity cannot be lower than its current reservations';
  end if;

  return new;
end;
$function$;

drop trigger if exists departments_guard_capacity on public.departments;
create trigger departments_guard_capacity
before update of capacity or delete
on public.departments
for each row execute function public.guard_department_capacity();

revoke all on function public.guard_department_capacity() from public, anon, authenticated;
