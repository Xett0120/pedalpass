-- PedalPass — admin-configurable ride time limit (run AFTER 011)
--
-- Admins choose the limit in the web portal. Each ride keeps the limit that was active when it
-- started, so a later policy change never shortens an in-progress ride.

create table app_settings (
  key text primary key,
  value_int int not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references profiles (id) on delete set null,
  constraint app_settings_positive_value check (value_int > 0)
);

insert into app_settings (key, value_int) values ('ride_limit_minutes', 45);

alter table app_settings enable row level security;
create policy "app_settings: authenticated read" on app_settings
  for select to authenticated using (true);
-- No direct write policy. The validated admin-only function below is the only way clients update it.

create function set_ride_limit(p_minutes int) returns int
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(my_role() <> 'admin', true) then
    raise exception 'Only admins can change the ride limit';
  end if;
  if p_minutes < 15 or p_minutes > 240 then
    raise exception 'Ride limit must be between 15 and 240 minutes';
  end if;

  update app_settings
  set value_int = p_minutes, updated_at = now(), updated_by = auth.uid()
  where key = 'ride_limit_minutes';

  perform log_activity('ride_limit_changed', p_minutes || ' minutes', null, null,
    'New rides now have a ' || p_minutes || '-minute limit');
  return p_minutes;
end $$;

revoke execute on function set_ride_limit(int) from public, anon;
grant execute on function set_ride_limit(int) to authenticated;

alter table rides add column limit_minutes int;
update rides set limit_minutes = 45 where limit_minutes is null;
alter table rides alter column limit_minutes set not null;
alter table rides add constraint rides_limit_minutes_range check (limit_minutes between 15 and 240);

create function set_new_ride_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.limit_minutes := coalesce(
    (select value_int from app_settings where key = 'ride_limit_minutes'),
    45
  );
  return new;
end $$;

create trigger rides_set_limit
  before insert on rides
  for each row execute function set_new_ride_limit();
