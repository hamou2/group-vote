-- Enforce approved-roster immutability at the database boundary, not only in
-- request handlers. Row locks serialize edits against approval/generation.
create or replace function public.guard_approved_roster_schedule()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if old.status = 'approved' then
    if new.status = 'draft'
       and (to_jsonb(new) - 'status' - 'approved_at') =
           (to_jsonb(old) - 'status' - 'approved_at') then
      return new;
    end if;

    if new.deleted_at is not null
       and old.deleted_at is null
       and (to_jsonb(new) - 'deleted_at' - 'deleted_by') =
           (to_jsonb(old) - 'deleted_at' - 'deleted_by') then
      return new;
    end if;

    if old.deleted_at is not null
       and new.deleted_at is null
       and (to_jsonb(new) - 'deleted_at' - 'deleted_by') =
           (to_jsonb(old) - 'deleted_at' - 'deleted_by') then
      return new;
    end if;

    raise exception 'Approved roster is immutable; reopen it before editing';
  end if;

  return new;
end;
$function$;

create or replace function public.guard_approved_roster_child()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_schedule_id text;
  v_status text;
  v_deleted_at text;
begin
  if tg_op = 'DELETE' then
    v_schedule_id := old.schedule_id;
  else
    v_schedule_id := new.schedule_id;
  end if;

  if tg_op = 'UPDATE' and old.schedule_id is distinct from new.schedule_id then
    raise exception 'Roster child records cannot be moved between schedules';
  end if;

  select status, deleted_at
    into v_status, v_deleted_at
  from public.roster_schedules
  where id = v_schedule_id
  for update;

  if not found then
    raise exception 'Roster schedule does not exist';
  end if;

  -- Explicitly soft-deleted schedules may have their children purged.
  if tg_op = 'DELETE' and v_deleted_at is not null then
    return old;
  end if;

  if v_status = 'approved' or v_deleted_at is not null then
    raise exception 'Approved or deleted roster cannot be changed';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$function$;

drop trigger if exists roster_schedules_approved_guard on public.roster_schedules;
create trigger roster_schedules_approved_guard
before update on public.roster_schedules
for each row execute function public.guard_approved_roster_schedule();

drop trigger if exists roster_settings_approved_guard on public.roster_settings;
create trigger roster_settings_approved_guard
before insert or update or delete on public.roster_settings
for each row execute function public.guard_approved_roster_child();

drop trigger if exists roster_people_approved_guard on public.roster_people;
create trigger roster_people_approved_guard
before insert or update or delete on public.roster_people
for each row execute function public.guard_approved_roster_child();

drop trigger if exists roster_wishes_approved_guard on public.roster_wishes;
create trigger roster_wishes_approved_guard
before insert or update or delete on public.roster_wishes
for each row execute function public.guard_approved_roster_child();

revoke all on function public.guard_approved_roster_schedule() from public, anon, authenticated;
revoke all on function public.guard_approved_roster_child() from public, anon, authenticated;
