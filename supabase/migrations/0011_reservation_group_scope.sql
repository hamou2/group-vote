-- Fail closed for participant reservations on legacy polls with no explicit group.
-- Resolve the poll's group from its creator when possible, then require an exact
-- participant-group match. Admin seats remain exempt.
create or replace function public.enforce_reservation_group_scope()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_poll_group text;
  v_participant_group text;
begin
  if coalesce(new.is_admin, false) then
    return new;
  end if;

  select coalesce(nullif(p."group", ''), nullif(a."group", ''))
    into v_poll_group
  from public.polls p
  left join public.admin_users a on a.id = p.admin_id
  where p.id = new.poll_id;

  if v_poll_group is null then
    raise exception 'Reservation blocked: poll group is not assigned';
  end if;

  select nullif(p."group", '')
    into v_participant_group
  from public.participants p
  where p.id = new.participant_id
    and p.deleted_at is null;

  if v_participant_group is null or v_participant_group is distinct from v_poll_group then
    raise exception 'Reservation blocked: participant does not belong to poll group';
  end if;

  return new;
end;
$function$;

drop trigger if exists reservations_enforce_group_scope on public.reservations;
create trigger reservations_enforce_group_scope
before insert or update of poll_id, participant_id, is_admin
on public.reservations
for each row execute function public.enforce_reservation_group_scope();

revoke all on function public.enforce_reservation_group_scope() from public, anon, authenticated;
