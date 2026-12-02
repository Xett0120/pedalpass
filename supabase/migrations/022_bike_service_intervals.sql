insert into public.app_settings (key, value_int)
values ('maintenance_ride_interval', 5) on conflict (key) do nothing;

create table public.bike_services (
  id bigint generated always as identity primary key,
  bike_id text not null,
  serviced_at timestamptz not null default now(),
  notes text not null check (length(trim(notes)) between 1 and 500),
  recorded_by uuid references public.profiles(id) on delete set null
);
create index bike_services_history on public.bike_services (bike_id, serviced_at desc);
alter table public.bike_services enable row level security;
revoke all on public.bike_services from anon, authenticated;
grant select on public.bike_services to authenticated;
create policy "Admins read bike services" on public.bike_services
  for select to authenticated using ((select public.my_role()) = 'admin');

create function public.set_maintenance_ride_interval(p_rides integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if my_role() is distinct from 'admin' then raise exception 'Only admins can set the maintenance interval'; end if;
  if p_rides is null or p_rides not between 5 and 10 then raise exception 'Choose between 5 and 10 rides'; end if;
  update app_settings set value_int = p_rides, updated_at = now(), updated_by = auth.uid()
  where key = 'maintenance_ride_interval';
end $$;

create function public.bike_service_usage()
returns table (bike_id text, rides_since_service bigint, ride_interval integer)
language sql stable security invoker set search_path = public as $$
  select b.id, count(r.id), settings.value_int
  from bikes b
  cross join app_settings settings
  left join lateral (
    select max(s.serviced_at) as serviced_at from bike_services s where s.bike_id = b.id
  ) last_service on true
  left join rides r on r.bike_id = b.id
    and r.status in ('Completed', 'Issue Reported')
    and r.ended_at > coalesce(last_service.serviced_at, '-infinity'::timestamptz)
  where settings.key = 'maintenance_ride_interval' and (select my_role()) = 'admin'
  group by b.id, settings.value_int
$$;

create function public.record_bike_service(p_bike_id text, p_notes text)
returns void language plpgsql security definer set search_path = public as $$
declare
  bike bikes;
begin
  if my_role() is distinct from 'admin' then raise exception 'Only admins can record maintenance'; end if;
  select * into bike from bikes where id = p_bike_id for update;
  if not found then raise exception 'Bike not found'; end if;
  if bike.status = 'in_use' or exists (select 1 from rides where bike_id = p_bike_id and status = 'active') then
    raise exception 'Wait until the active ride has ended';
  end if;
  insert into bike_services (bike_id, serviced_at, notes, recorded_by)
  values (bike.id, clock_timestamp(), trim(p_notes), auth.uid());
  perform log_activity('bike_serviced', 'Maintenance completed', bike.id, null, trim(p_notes));
end $$;

revoke execute on function public.set_maintenance_ride_interval(integer) from public, anon;
revoke execute on function public.bike_service_usage() from public, anon;
revoke execute on function public.record_bike_service(text, text) from public, anon;
grant execute on function public.set_maintenance_ride_interval(integer) to authenticated;
grant execute on function public.bike_service_usage() to authenticated;
grant execute on function public.record_bike_service(text, text) to authenticated;
