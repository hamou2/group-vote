-- Serialize failed admin login attempts in PostgreSQL to prevent concurrent
-- requests from losing increments or bypassing the lockout threshold.
create or replace function public.record_admin_failed_login(
  p_admin_id text,
  p_now_ms numeric,
  p_max_attempts integer,
  p_lock_window_ms numeric
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_admin public.admin_users%rowtype;
begin
  if p_max_attempts < 1 or p_lock_window_ms < 1 then
    raise exception 'Invalid lockout policy';
  end if;

  update public.admin_users
  set failed_attempts = case
        when coalesce(locked_until_ms, 0) > p_now_ms then coalesce(failed_attempts, 0)
        when coalesce(failed_attempts, 0) + 1 >= p_max_attempts then 0
        else coalesce(failed_attempts, 0) + 1
      end,
      locked_until_ms = case
        when coalesce(locked_until_ms, 0) > p_now_ms then locked_until_ms
        when coalesce(failed_attempts, 0) + 1 >= p_max_attempts then p_now_ms + p_lock_window_ms
        else coalesce(locked_until_ms, 0)
      end
  where id = p_admin_id
  returning * into v_admin;

  if not found then
    return jsonb_build_object('locked_until_ms', 0, 'failed_attempts', 0);
  end if;

  return jsonb_build_object(
    'locked_until_ms', coalesce(v_admin.locked_until_ms, 0),
    'failed_attempts', coalesce(v_admin.failed_attempts, 0)
  );
end;
$function$;

revoke all on function public.record_admin_failed_login(text, numeric, integer, numeric) from public, anon, authenticated;
grant execute on function public.record_admin_failed_login(text, numeric, integer, numeric) to service_role;
