insert into public.app_settings (key, value_int) values
  ('first_offense_days', 3), ('second_offense_days', 7)
on conflict (key) do nothing;

create table public.return_offenses (
  id bigint generated always as identity primary key,
  school_key text not null,
  rider_id uuid references public.profiles(id) on delete set null,
  offense_number integer not null check (offense_number between 1 and 3),
  reason text not null check (length(trim(reason)) between 1 and 500),
  suspension_id bigint references public.rider_suspensions(id),
  unique (school_key, offense_number)
);
alter table public.return_offenses enable row level security;
revoke all on public.return_offenses from anon, authenticated;

create function public.set_offense_policy(p_first_days integer, p_second_days integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if my_role() is distinct from 'admin' then raise exception 'Only admins can set offense policy'; end if;
  if p_first_days is null or p_second_days is null
    or p_first_days not between 1 and 365 or p_second_days not between p_first_days and 365
  then raise exception 'Choose 1–365 days, with the second offense at least as long as the first'; end if;
  update app_settings set
    value_int = case when key = 'first_offense_days' then p_first_days else p_second_days end,
    updated_at = now(), updated_by = auth.uid()
  where key in ('first_offense_days', 'second_offense_days');
end $$;
revoke execute on function public.set_offense_policy(integer, integer) from public, anon;
grant execute on function public.set_offense_policy(integer, integer) to authenticated;

create function public.record_return_offense(p_rider_id uuid, p_reason text)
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
  select private.rider_school_key(student_id) into school from profiles
  where id = p_rider_id and role = 'user' and verification_status = 'approved';
  if coalesce(school, '') = '' then raise exception 'An approved rider with a school ID is required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('return-offense:' || school, 0));
  select coalesce(max(offense_number), 0) + 1 into step
  from return_offenses where school_key = school;
  if step > 3 then raise exception 'This rider already has a third offense. Refer the case to OSA.'; end if;

  if step < 3 then
    select value_int into strict days from app_settings
    where key = case when step = 1 then 'first_offense_days' else 'second_offense_days' end;
    select greatest(today, max(ends_on) + 1) into suspension_start
    from rider_suspensions where school_key = school;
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
revoke execute on function public.suspend_rider(uuid, date, date, text) from authenticated;

create function public.my_return_offense_notice()
returns table (ends_at timestamptz, reason text, offense_number integer, offense_reason text)
language sql stable security definer set search_path = public as $$
  select active.ends_at, active.reason, latest.offense_number, latest.reason
  from profiles p
  left join lateral (select * from my_suspension_notice()) active on true
  left join lateral (
    select o.offense_number, o.reason from return_offenses o
    where o.school_key = private.rider_school_key(p.student_id)
    order by o.offense_number desc limit 1
  ) latest on true
  where p.id = auth.uid() and (active.ends_at is not null or latest.offense_number is not null)
$$;
revoke execute on function public.my_return_offense_notice() from public, anon;
grant execute on function public.my_return_offense_notice() to authenticated;
