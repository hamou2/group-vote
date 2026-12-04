-- Atomically consume a one-time participant recovery code, rotate it,
-- and create the replacement login session. Any error rolls back all changes.
create or replace function public.participant_recover(
  p_recovery_hash text,
  p_new_recovery_code text,
  p_new_recovery_hash text,
  p_new_token_hash text,
  p_expires_at_ms numeric
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_session public.participant_sessions%rowtype;
  v_participant public.participants%rowtype;
begin
  if coalesce(length(p_recovery_hash), 0) <> 64
     or coalesce(length(p_new_recovery_hash), 0) <> 64
     or coalesce(length(p_new_token_hash), 0) <> 64
     or coalesce(length(p_new_recovery_code), 0) < 6
     or p_expires_at_ms <= (extract(epoch from clock_timestamp()) * 1000)::bigint then
    return jsonb_build_object('ok', false);
  end if;

  select * into v_session
  from public.participant_sessions
  where recovery_code_hash = p_recovery_hash
    and expires_at_ms > (extract(epoch from clock_timestamp()) * 1000)::bigint
  for update;

  if not found then
    return jsonb_build_object('ok', false);
  end if;

  select * into v_participant
  from public.participants
  where id = v_session.participant_id
    and deleted_at is null
  for update;

  if not found then
    return jsonb_build_object('ok', false);
  end if;

  delete from public.participant_sessions where id = v_session.id;

  update public.participants
  set recovery_code = p_new_recovery_code,
      last_seen_at = clock_timestamp()::text
  where id = v_participant.id
  returning * into v_participant;

  insert into public.participant_sessions
    (id, participant_id, token_hash, recovery_code_hash, expires_at_ms)
  values
    (gen_random_uuid()::text, v_participant.id, p_new_token_hash,
     p_new_recovery_hash, p_expires_at_ms);

  return jsonb_build_object('ok', true, 'participant', to_jsonb(v_participant));
end;
$function$;

revoke all on function public.participant_recover(text, text, text, text, numeric) from public, anon, authenticated;
grant execute on function public.participant_recover(text, text, text, text, numeric) to service_role;
