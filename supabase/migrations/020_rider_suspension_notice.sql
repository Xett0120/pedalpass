create function public.my_suspension_notice()
returns table (ends_at timestamptz, reason text)
language sql stable security definer set search_path = public as $$
  select (s.ends_on + 1)::timestamp at time zone 'Asia/Manila', s.reason
  from profiles p
  join rider_suspensions s
    on (s.rider_id = p.id or s.school_key = private.rider_school_key(p.student_id))
  where p.id = auth.uid()
    and (now() at time zone 'Asia/Manila')::date between s.starts_on and s.ends_on
  order by s.ends_on desc, s.id desc
  limit 1
$$;
revoke execute on function public.my_suspension_notice() from public, anon;
grant execute on function public.my_suspension_notice() to authenticated;
