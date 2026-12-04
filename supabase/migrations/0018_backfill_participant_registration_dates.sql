-- Backfill participant registration dates from the earliest known session.
-- New registrations also write created_date in participant-auth.js.
update public.participants p
set created_date = coalesce(
  nullif(btrim(p.created_date), ''),
  (
    select nullif(btrim(s.created_date), '')
    from public.participant_sessions s
    where s.participant_id = p.id
      and nullif(btrim(s.created_date), '') is not null
    order by s.created_date asc
    limit 1
  ),
  nullif(btrim(p.last_seen_at), ''),
  now()::text
)
where nullif(btrim(p.created_date), '') is null;

alter table public.participants
  alter column created_date set default (now()::text);

notify pgrst, 'reload schema';
