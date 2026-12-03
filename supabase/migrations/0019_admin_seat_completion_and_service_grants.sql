-- Keep admin-seat changes synchronized with poll completion and restore
-- the server role's access to every application table/RPC.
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
  v_all_full boolean;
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

    -- A one-seat department can be reserved by the admin; it simply leaves
    -- zero participant places. Participant reservations use the same rule.
    if v_participants >= coalesce(v_department.capacity, 0) then
      return jsonb_build_object('ok', false, 'message', 'القسم اتملى، مش ممكن حجز مقعد المسؤول فيه.');
    end if;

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

  select exists (select 1 from public.departments where poll_id = p_poll_id)
    and not exists (
      select 1
      from public.departments d
      left join lateral (
        select count(*) filter (where r.is_admin)::integer as admins,
               count(*) filter (where not r.is_admin)::integer as participants
        from public.reservations r
        where r.poll_id = p_poll_id and r.department_id = d.id
      ) c on true
      where d.poll_id = p_poll_id
        and c.participants < greatest(0, d.capacity - c.admins)
    )
  into v_all_full;

  update public.polls
  set total_reserved = v_total,
      completed_at = case
        when v_all_full then coalesce(v_poll.completed_at, v_now)
        else null
      end
  where id = p_poll_id;

  return jsonb_build_object(
    'ok', true,
    'total_reserved', v_total,
    'completed', v_all_full
  );
end;
$function$;

revoke all on function public.admin_manage_poll_seat(text, text, text, text, text)
from public, anon, authenticated;
grant execute on function public.admin_manage_poll_seat(text, text, text, text, text)
to service_role;
grant execute on function public.consume_participant_auth_attempt(text, numeric, numeric, integer)
to service_role;
grant execute on function public.participant_rotate_recovery(text, text, text, text)
to service_role;
notify pgrst, 'reload schema';
