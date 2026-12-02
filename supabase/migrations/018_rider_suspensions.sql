create table public.rider_suspensions (
  id bigint generated always as identity primary key,
  rider_id uuid references public.profiles(id) on delete set null,
  school_key text not null,
  starts_on date not null,
  ends_on date not null check (ends_on >= starts_on),
  reason text not null check (length(trim(reason)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index rider_suspensions_school on public.rider_suspensions(school_key);
alter table public.rider_suspensions enable row level security;
create policy "Admins read suspensions" on public.rider_suspensions
  for select to authenticated using ((select public.my_role()) = 'admin');
revoke all on public.rider_suspensions from anon, authenticated;
grant select on public.rider_suspensions to authenticated;

create function private.rider_school_key(school_id text) returns text
language sql immutable set search_path = '' as $$
  select upper(regexp_replace(coalesce(school_id, ''), '[^[:alnum:]]', '', 'g'))
$$;

create function public.suspend_rider(p_rider_id uuid, p_starts_on date, p_ends_on date, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  school_key text;
begin
  if my_role() is distinct from 'admin' then raise exception 'Only admins can suspend riders'; end if;
  select private.rider_school_key(student_id) into school_key from profiles
  where id = p_rider_id and role = 'user' and verification_status = 'approved';
  if coalesce(school_key, '') = '' then raise exception 'An approved rider with a school ID is required'; end if;
  if p_starts_on is null or p_ends_on is null or p_ends_on < p_starts_on
    or p_ends_on < (now() at time zone 'Asia/Manila')::date
  then raise exception 'Choose a valid suspension period'; end if;

  insert into rider_suspensions (rider_id, school_key, starts_on, ends_on, reason)
    values (p_rider_id, school_key, p_starts_on, p_ends_on, trim(p_reason));
  perform log_activity('rider_suspended', 'Suspended', null, p_rider_id,
    p_starts_on || ' to ' || p_ends_on || ': ' || trim(p_reason));
end $$;
revoke execute on function public.suspend_rider(uuid, date, date, text) from public, anon;
grant execute on function public.suspend_rider(uuid, date, date, text) to authenticated;

create function private.prevent_suspended_ride() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  through_date date;
  campus_today date := (now() at time zone 'Asia/Manila')::date;
begin
  if new.status = 'active' then
    select max(s.ends_on) into through_date
    from rider_suspensions s
    where (s.rider_id = new.user_id or s.school_key = (
      select private.rider_school_key(p.student_id) from profiles p where p.id = new.user_id
    )) and campus_today between s.starts_on and s.ends_on;
    if through_date is not null then
      raise exception 'Borrowing is suspended through %. Contact PedalPass staff.', through_date;
    end if;
  end if;
  return new;
end $$;

create trigger prevent_suspended_ride before insert on public.rides
  for each row execute function private.prevent_suspended_ride();
