-- Per-IP, per-action rate limits for public participant authentication endpoints.
create table if not exists public.participant_auth_rate_limits (
  key_hash text primary key,
  window_started_ms numeric not null,
  attempts integer not null default 0
);
create index if not exists participant_auth_rate_limits_window_idx
  on public.participant_auth_rate_limits(window_started_ms);
alter table public.participant_auth_rate_limits enable row level security;
revoke all on public.participant_auth_rate_limits from public, anon, authenticated;
grant all privileges on public.participant_auth_rate_limits to service_role;

create or replace function public.consume_participant_auth_attempt(
  p_key_hash text,
  p_now_ms numeric,
  p_window_ms numeric,
  p_max_attempts integer
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.participant_auth_rate_limits%rowtype;
begin
  if coalesce(length(p_key_hash), 0) <> 64
     or p_window_ms < 1000
     or p_window_ms > 3600000
     or p_max_attempts < 1
     or p_max_attempts > 100 then
    raise exception 'Invalid participant auth rate-limit parameters';
  end if;

  -- Bound table growth by pruning expired keys opportunistically.
  delete from public.participant_auth_rate_limits
  where window_started_ms < p_now_ms - 86400000;

  insert into public.participant_auth_rate_limits(key_hash, window_started_ms, attempts)
  values (p_key_hash, p_now_ms, 1)
  on conflict (key_hash) do update
  set window_started_ms = case
        when public.participant_auth_rate_limits.window_started_ms + p_window_ms <= p_now_ms
          then p_now_ms
        else public.participant_auth_rate_limits.window_started_ms
      end,
      attempts = case
        when public.participant_auth_rate_limits.window_started_ms + p_window_ms <= p_now_ms
          then 1
        else public.participant_auth_rate_limits.attempts + 1
      end
  returning * into v_row;

  return jsonb_build_object(
    'allowed', v_row.attempts <= p_max_attempts,
    'attempts', v_row.attempts,
    'retry_after_ms', greatest(0, v_row.window_started_ms + p_window_ms - p_now_ms)
  );
end;
$function$;

revoke all on function public.consume_participant_auth_attempt(text, numeric, numeric, integer) from public, anon, authenticated;
grant execute on function public.consume_participant_auth_attempt(text, numeric, numeric, integer) to service_role;
