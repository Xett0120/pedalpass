-- A rider action is audit evidence, independent of physical lock position.
create table private.ride_lock_taps (
  ride_id uuid not null references public.rides(id) on delete cascade,
  action text not null check (action in ('park', 'return')),
  primary key (ride_id, action)
);

create function public.record_ride_lock_tap(p_ride_id uuid, p_action text)
returns void language plpgsql security definer set search_path = public as $$
declare
  ride rides;
begin
  select * into ride from rides
  where id = p_ride_id and user_id = auth.uid() and status = 'active'
  for update;
  if not found then raise exception 'No active ride found'; end if;

  insert into private.ride_lock_taps values (ride.id, p_action)
  on conflict do nothing;

  perform log_activity('ride_lock_tapped', p_action, ride.bike_id, ride.user_id,
    'Rider requested lock. Ride ID: ' || ride.id);
end $$;

revoke execute on function public.record_ride_lock_tap(uuid, text) from public, anon;
grant execute on function public.record_ride_lock_tap(uuid, text) to authenticated;

create function public.audit_missing_return_lock_tap()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'active' and new.status::text in ('Completed', 'Issue Reported')
    and not exists (
      select 1 from private.ride_lock_taps where ride_id = new.id and action = 'return'
    )
  then
    perform log_activity('ride_return_lock_tap_missing', 'Review needed', new.bike_id, new.user_id,
      'Ride ended without a recorded return lock request. Ride ID: ' || new.id);
  end if;
  return new;
end $$;

revoke execute on function public.audit_missing_return_lock_tap() from public, anon, authenticated;

create trigger audit_missing_return_lock_tap
after update of status on public.rides
for each row execute function public.audit_missing_return_lock_tap();
