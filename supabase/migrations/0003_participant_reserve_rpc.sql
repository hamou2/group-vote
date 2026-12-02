-- Atomic participant reservation RPC.
-- Called only by trusted server code using the Supabase service-role key.
-- The participant token is hashed exactly as participantAuth.ts hashes it.
create or replace function public.participant_reserve(
  p_token text,
  p_poll_id text,
  p_department_id text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $function$
declare
  v_participant public.participants%rowtype;
  v_poll public.polls%rowtype;
  v_department public.departments%rowtype;
  v_existing public.reservations%rowtype;
  v_now timestamptz := clock_timestamp();
  v_now_ms bigint;
  v_admin_seats integer;
  v_participant_count integer;
  v_total integer;
  v_rank integer;
  v_all_full boolean;
  v_completed_at timestamptz;
  v_changed boolean := false;
  v_reservation_id text;
begin
  if coalesce(length(p_token), 0) < 20
     or coalesce(p_poll_id, '') = ''
     or coalesce(p_department_id, '') = '' then
    return jsonb_build_object('ok', false, 'code', 'invalid', 'message', 'طلب غير صالح.');
  end if;

  select p.* into v_participant
  from public.participant_sessions s
  join public.participants p on p.id = s.participant_id
  where s.token_hash = encode(digest(p_token, 'sha256'), 'hex')
    and s.expires_at_ms > (extract(epoch from v_now) * 1000)::bigint
    and p.deleted_at is null
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'unauthorized', 'message', 'انتهت الجلسة، سجّل بياناتك من جديد.');
  end if;

  select * into v_poll from public.polls where id = p_poll_id for update;
  if not found or v_poll.status = 'draft' then
    return jsonb_build_object('ok', false, 'code', 'no_poll', 'message', 'مفيش تصويت متاح حاليًا.');
  end if;
  if coalesce(v_poll."group", '') <> '' and v_participant."group" is distinct from v_poll."group" then
    return jsonb_build_object('ok', false, 'code', 'private_poll', 'message', 'التصويت ده خاص بمجموعة تانية.');
  end if;
  if v_poll.status = 'closed' or v_poll.completed_at is not null or v_now >= v_poll.end_at then
    return jsonb_build_object('ok', false, 'code', 'closed', 'message', 'انتهى وقت التصويت.');
  end if;
  if v_now < v_poll.start_at then
    return jsonb_build_object('ok', false, 'code', 'not_started', 'message', 'التصويت لم يبدأ بعد.');
  end if;

  select * into v_department
  from public.departments
  where id = p_department_id and poll_id = p_poll_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'invalid', 'message', 'القسم غير موجود.');
  end if;

  select * into v_existing from public.reservations
  where poll_id = p_poll_id and participant_id = v_participant.id and not is_admin
  for update;

  if found and v_existing.department_id = p_department_id then
    return jsonb_build_object('ok', false, 'code', 'already_reserved',
      'department_name', v_department.name,
      'message', 'أنت حجزت بالفعل قسم ' || v_department.name || '.');
  end if;
  v_changed := found;
  v_now_ms := (extract(epoch from v_now) * 1000)::bigint;

  select count(*)::integer into v_admin_seats
  from public.reservations
  where poll_id = p_poll_id and department_id = p_department_id and is_admin;

  select count(*)::integer into v_participant_count
  from public.reservations
  where poll_id = p_poll_id and department_id = p_department_id
    and not is_admin
    and (not v_changed or id <> v_existing.id);

  if v_participant_count >= greatest(0, v_department.capacity - v_admin_seats) then
    return jsonb_build_object('ok', false, 'code', 'full', 'message', 'القسم اتملى، شوف غيره.');
  end if;

  if v_changed then
    update public.reservations
    set department_id = p_department_id,
        reserved_at = v_now, reserved_at_ms = v_now_ms,
        changed_at = v_now, changed_at_ms = v_now_ms, sequence = 0
    where id = v_existing.id
    returning id into v_reservation_id;
  else
    insert into public.reservations
      (poll_id, department_id, participant_id, reserved_at, reserved_at_ms, sequence)
    values (p_poll_id, p_department_id, v_participant.id, v_now, v_now_ms, 0)
    returning id into v_reservation_id;
  end if;

  select count(*)::integer into v_total
  from public.reservations where poll_id = p_poll_id;

  select ranked.rn into v_rank
  from (
    select id, row_number() over (
      order by coalesce(reserved_at_ms, 0), coalesce(sequence, 0), created_at, id
    )::integer as rn
    from public.reservations where poll_id = p_poll_id
  ) ranked
  where ranked.id = v_reservation_id;

  select not exists (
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
  ) and exists (select 1 from public.departments where poll_id = p_poll_id)
  into v_all_full;

  v_completed_at := case when v_all_full then coalesce(v_poll.completed_at, v_now) else v_poll.completed_at end;
  update public.polls
  set total_reserved = v_total, completed_at = v_completed_at
  where id = p_poll_id;

  return jsonb_build_object(
    'ok', true,
    'code', case when v_changed then 'changed' else 'reserved' end,
    'department_name', v_department.name,
    'sequence', v_rank,
    'reserved_at', v_now,
    'changed_at', case when v_changed then v_now else null end,
    'completed', v_all_full,
    'status', case when v_all_full then 'completed' else 'active' end,
    'message', case when v_all_full then 'تم الانتهاء من التصويت.'
                    when v_changed then 'تم تغيير قسمك إلى ' || v_department.name || '.'
                    else 'تم حجز قسمك بنجاح!' end
  );
end;
$function$;

revoke all on function public.participant_reserve(text, text, text) from public, anon, authenticated;
grant execute on function public.participant_reserve(text, text, text) to service_role;
