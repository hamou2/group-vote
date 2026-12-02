-- Read-only reconciliation checks for a completed staging import.
-- Run after all reviewed migrations and data imports. No rows are modified.

select 'admin_users' as entity, count(*)::bigint as rows from public.admin_users
union all select 'admin_sessions', count(*) from public.admin_sessions
union all select 'admin_password_requests', count(*) from public.admin_password_requests
union all select 'admin_login_logs', count(*) from public.admin_login_logs
union all select 'admin_audit_logs', count(*) from public.admin_audit_logs
union all select 'participants', count(*) from public.participants
union all select 'participant_sessions', count(*) from public.participant_sessions
union all select 'polls', count(*) from public.polls
union all select 'departments', count(*) from public.departments
union all select 'reservations', count(*) from public.reservations
union all select 'group_settings', count(*) from public.group_settings
union all select 'roster_schedules', count(*) from public.roster_schedules
union all select 'roster_settings', count(*) from public.roster_settings
union all select 'roster_people', count(*) from public.roster_people
union all select 'roster_wishes', count(*) from public.roster_wishes
order by entity;

-- All of the following orphan/consistency counts should be zero.
select 'participant_sessions_without_participant' as check_name, count(*)::bigint as violations
from public.participant_sessions s left join public.participants p on p.id=s.participant_id where p.id is null
union all
select 'admin_sessions_without_admin', count(*) from public.admin_sessions s left join public.admin_users a on a.id=s.admin_id where a.id is null
union all
select 'departments_without_poll', count(*) from public.departments d left join public.polls p on p.id=d.poll_id where p.id is null
union all
select 'reservations_without_poll', count(*) from public.reservations r left join public.polls p on p.id=r.poll_id where p.id is null
union all
select 'reservations_without_department', count(*) from public.reservations r left join public.departments d on d.id=r.department_id where d.id is null
union all
select 'reservations_without_participant', count(*) from public.reservations r left join public.participants p on p.id=r.participant_id where p.id is null and not r.is_admin
union all
select 'roster_settings_without_schedule', count(*) from public.roster_settings x left join public.roster_schedules s on s.id=x.schedule_id where s.id is null
union all
select 'roster_people_without_schedule', count(*) from public.roster_people x left join public.roster_schedules s on s.id=x.schedule_id where s.id is null
union all
select 'roster_wishes_without_schedule', count(*) from public.roster_wishes x left join public.roster_schedules s on s.id=x.schedule_id where s.id is null
union all
select 'roster_wishes_without_person', count(*) from public.roster_wishes w left join public.roster_people p on p.id=w.person_id where p.id is null;

-- These duplicate checks must be reviewed before cutover.
select 'duplicate_admin_usernames' as check_name, count(*)::bigint as duplicate_groups
from (select lower(username) from public.admin_users group by lower(username) having count(*)>1) d
union all
select 'duplicate_participant_poll_reservations', count(*)
from (select poll_id,participant_id from public.reservations where not is_admin group by poll_id,participant_id having count(*)>1) d;

-- Capacity must never be lower than the number of existing reservations.
select d.id as department_id, d.name, d.capacity,
       count(r.id)::bigint as reserved
from public.departments d
left join public.reservations r on r.department_id=d.id
group by d.id,d.name,d.capacity
having count(r.id)>d.capacity;
