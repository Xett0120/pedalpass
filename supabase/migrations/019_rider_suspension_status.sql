-- Only expose the signed-in rider's current suspension end date.
create function public.my_suspension_end() returns date
language sql stable security definer set search_path = public as $$
  select max(s.ends_on)
  from public.profiles p
  join public.rider_suspensions s
    on (s.rider_id = p.id or s.school_key = private.rider_school_key(p.student_id))
  where p.id = auth.uid()
    and (now() at time zone 'Asia/Manila')::date between s.starts_on and s.ends_on
$$;
revoke execute on function public.my_suspension_end() from public, anon;
grant execute on function public.my_suspension_end() to authenticated;
