-- Add an atomic, capacity-safe admin-seat operation and restore all
-- server-side service-role table privileges after the Base44 migration.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;

create or replace function public.admin_manage_poll_seat(
  p_poll_id text,
  p_department_id text,
  p_admin_id text,
  p_admin_label text,
  p_action text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_poll public.polls%rowtype;
  v_department public.departments%rowtype;
  v_existing public.reservations%rowtype;
  v_participants integer;
  v_total integer;
  v_now timestamptz := clock_timestamp();
  v_now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  if coalesce(p_poll_id, '') = '' or coalesce(p_admin_id, '') = ''
     or p_action not in ('reserve', 'release') then
    return jsonb_build_object('ok', false, 'message', 'طلب مقعد المسؤول غير صالح.');
  end if;

  select * into v_poll from public.polls where id = p_poll_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'التصويت غير موجود.');
  end if;

  select * into v_existing
  from public.reservations
  where poll_id = p_poll_id and is_admin = true
  order by created_at
  limit 1
  for update;

  if p_action = 'release' then
    delete from public.reservations where poll_id = p_poll_id and is_admin = true;
  else
    select * into v_department
    from public.departments
    where id = p_department_id and poll_id = p_poll_id
    for update;
    if not found then
      return jsonb_build_object('ok', false, 'message', 'القسم غير موجود في التصويت ده.');
    end if;

    if v_existing.id is not null and v_existing.department_id = p_department_id then
      return jsonb_build_object('ok', true, 'unchanged', true);
    end if;

    select count(*)::integer into v_participants
    from public.reservations
    where poll_id = p_poll_id and department_id = p_department_id
      and is_admin = false;

    if v_participants >= coalesce(v_department.capacity, 0) then
      return jsonb_build_object('ok', false, 'message', 'القسم اتملى، مش ممكن حجز مقعد المسؤول فيه.');
    end if;

    -- Replace the old seat only after the target capacity has been verified.
    delete from public.reservations where poll_id = p_poll_id and is_admin = true;
    insert into public.reservations(
      id, poll_id, department_id, participant_id, sequence,
      reserved_at, reserved_at_ms, is_admin, admin_label
    ) values (
      gen_random_uuid()::text, p_poll_id, p_department_id,
      'admin:' || p_admin_id, 0, v_now, v_now_ms, true,
      coalesce(nullif(p_admin_label, ''), 'المسؤول')
    );
  end if;

  select count(*)::integer into v_total
  from public.reservations where poll_id = p_poll_id;
  update public.polls set total_reserved = v_total where id = p_poll_id;

  return jsonb_build_object('ok', true, 'total_reserved', v_total);
end;
$function$;

revoke all on function public.admin_manage_poll_seat(text, text, text, text, text)
from public, anon, authenticated;
grant execute on function public.admin_manage_poll_seat(text, text, text, text, text)
to service_role;
notify pgrst, 'reload schema';
