-- Restore service-role access for admin credential requests and add the
-- atomic recovery-code rotation RPC expected by functions/api/participant-auth.js.

grant select, insert, update, delete
on table public.admin_password_requests
to service_role;

create or replace function public.participant_rotate_recovery(
  p_participant_id text,
  p_token_hash text,
  p_new_recovery_code text,
  p_new_recovery_hash text
) returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_session public.participant_sessions%rowtype;
begin
  if coalesce(length(p_participant_id), 0) = 0
     or coalesce(length(p_token_hash), 0) <> 64
     or coalesce(length(p_new_recovery_code), 0) < 6
     or coalesce(length(p_new_recovery_hash), 0) <> 64 then
    return false;
  end if;

  select * into v_session
  from public.participant_sessions
  where participant_id = p_participant_id
    and token_hash = p_token_hash
    and expires_at_ms > (extract(epoch from clock_timestamp()) * 1000)::bigint
  for update;

  if not found then
    return false;
  end if;

  update public.participants
  set recovery_code = p_new_recovery_code,
      last_seen_at = clock_timestamp()::text
  where id = p_participant_id
    and deleted_at is null;

  if not found then
    return false;
  end if;

  -- Invalidate previous recovery codes for this participant, then bind the
  -- replacement code to the currently authenticated session only.
  update public.participant_sessions
  set recovery_code_hash = null
  where participant_id = p_participant_id;

  update public.participant_sessions
  set recovery_code_hash = p_new_recovery_hash
  where id = v_session.id;

  return true;
end;
$function$;

revoke all on function public.participant_rotate_recovery(text, text, text, text)
from public, anon, authenticated;
grant execute on function public.participant_rotate_recovery(text, text, text, text)
to service_role;

notify pgrst, 'reload schema';
