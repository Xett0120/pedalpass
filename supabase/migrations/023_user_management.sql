-- PedalPass — admin user management and auditable suspension cancellation.
-- Run after 022_bike_service_intervals.sql.

alter table public.rider_suspensions
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid references public.profiles(id) on delete set null,
  add column if not exists cancel_reason text;

alter table public.rider_suspensions
  drop constraint if exists rider_suspensions_cancel_reason_check;
alter table public.rider_suspensions
  add constraint rider_suspensions_cancel_reason_check
  check (cancel_reason is null or length(trim(cancel_reason)) between 1 and 500);

-- Admins need offense history on the user-management page.
create policy "Admins read return offenses" on public.return_offenses
  for select to authenticated using ((select public.my_role()) = 'admin');
grant select on public.return_offenses to authenticated;

-- The RPC already verifies the caller is an admin. Restore its grant so admins can
-- create a custom suspension as well as an automatic offense suspension.
grant execute on function public.suspend_rider(uuid, date, date, text) to authenticated;

create or replace function public.cancel_rider_suspension(p_suspension_id bigint, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  target public.rider_suspensions%rowtype;
  campus_today date := (now() at time zone 'Asia/Manila')::date;
begin
  if my_role() is distinct from 'admin' then raise exception 'Only admins can lift suspensions'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 1 and 500 then
    raise exception 'Enter a reason for lifting the suspension';
  end if;

  select * into target from rider_suspensions where id = p_suspension_id for update;
  if not found then raise exception 'Suspension not found'; end if;
  if target.cancelled_at is not null then raise exception 'Suspension has already been lifted'; end if;
  if target.ends_on < campus_today then raise exception 'A completed suspension cannot be lifted'; end if;

  update rider_suspensions set
    cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = trim(p_reason)
  where id = p_suspension_id;

  perform log_activity('rider_suspension_lifted', 'Suspension lifted', null, target.rider_id,
    target.starts_on || ' to ' || target.ends_on || ': ' || trim(p_reason));
end $$;
revoke execute on function public.cancel_rider_suspension(bigint, text) from public, anon;
grant execute on function public.cancel_rider_suspension(bigint, text) to authenticated;

-- Ignore lifted suspensions when scheduling the next offense suspension.
create or replace function public.record_return_offense(p_rider_id uuid, p_reason text)
returns integer language plpgsql security definer set search_path = public as $$
declare
  school text;
  step integer;
  days integer;
  today date := (now() at time zone 'Asia/Manila')::date;
  suspension_start date;
  suspension_key bigint;
begin
  if my_role() is distinct from 'admin' then raise exception 'Only admins can record offenses'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 1 and 500 then raise exception 'Enter an offense reason'; end if;
  select private.rider_school_key(student_id) into school from profiles
  where id = p_rider_id and role = 'user' and verification_status = 'approved';
  if coalesce(school, '') = '' then raise exception 'An approved rider with a school ID is required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('return-offense:' || school, 0));
  select coalesce(max(offense_number), 0) + 1 into step from return_offenses where school_key = school;
  if step > 3 then raise exception 'This rider already has a third offense. Refer the case to OSA.'; end if;

  if step < 3 then
    select value_int into strict days from app_settings
    where key = case when step = 1 then 'first_offense_days' else 'second_offense_days' end;
    select greatest(today, max(ends_on) + 1) into suspension_start
    from rider_suspensions where school_key = school and cancelled_at is null;
    insert into rider_suspensions (rider_id, school_key, starts_on, ends_on, reason)
    values (p_rider_id, school, suspension_start, suspension_start + days - 1, trim(p_reason))
    returning id into suspension_key;
  end if;

  insert into return_offenses (school_key, rider_id, offense_number, reason, suspension_id)
  values (school, p_rider_id, step, trim(p_reason), suspension_key);
  perform log_activity('return_offense_recorded', case
    when step = 3 then 'OSA referral'
    when suspension_start > today then 'Suspension scheduled'
    else 'Suspended' end,
    null, p_rider_id, 'Offense ' || step || ': ' || trim(p_reason));
  return step;
end $$;
revoke execute on function public.record_return_offense(uuid, text) from public, anon;
grant execute on function public.record_return_offense(uuid, text) to authenticated;

-- Cancelled suspensions no longer block borrowing or appear in rider notices.
create or replace function private.prevent_suspended_ride() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  through_date date;
  campus_today date := (now() at time zone 'Asia/Manila')::date;
begin
  if new.status = 'active' then
    select max(s.ends_on) into through_date
    from rider_suspensions s
    where s.cancelled_at is null
      and (s.rider_id = new.user_id or s.school_key = (
        select private.rider_school_key(p.student_id) from profiles p where p.id = new.user_id
      )) and campus_today between s.starts_on and s.ends_on;
    if through_date is not null then
      raise exception 'Borrowing is suspended through %. Contact PedalPass staff.', through_date;
    end if;
  end if;
  return new;
end $$;

create or replace function public.my_suspension_end() returns date
language sql stable security definer set search_path = public as $$
  select max(s.ends_on)
  from public.profiles p
  join public.rider_suspensions s
    on (s.rider_id = p.id or s.school_key = private.rider_school_key(p.student_id))
  where p.id = auth.uid()
    and s.cancelled_at is null
    and (now() at time zone 'Asia/Manila')::date between s.starts_on and s.ends_on
$$;
revoke execute on function public.my_suspension_end() from public, anon;
grant execute on function public.my_suspension_end() to authenticated;

create or replace function public.my_suspension_notice()
returns table (ends_at timestamptz, reason text)
language sql stable security definer set search_path = public as $$
  select (s.ends_on + 1)::timestamp at time zone 'Asia/Manila', s.reason
  from profiles p
  join rider_suspensions s
    on (s.rider_id = p.id or s.school_key = private.rider_school_key(p.student_id))
  where p.id = auth.uid()
    and s.cancelled_at is null
    and (now() at time zone 'Asia/Manila')::date between s.starts_on and s.ends_on
  order by s.ends_on desc, s.id desc
  limit 1
$$;
revoke execute on function public.my_suspension_notice() from public, anon;
grant execute on function public.my_suspension_notice() to authenticated;
