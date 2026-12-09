-- Configure the passkey printed by each lock in the ESP32 Serial Monitor.
-- Run as the project owner, substituting the bike ID and its actual passkey:
-- update private.lock_keys set bluetooth_passkey = '<six digits>' where bike_id = 'BP-001';

alter table private.lock_keys
  add column if not exists bluetooth_passkey text check (bluetooth_passkey ~ '^[0-9]{6}$');

create or replace function public.get_bluetooth_pairing_passkey(p_ride_id uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select k.bluetooth_passkey
  from public.rides r
  join private.lock_keys k on k.bike_id = r.bike_id
  where r.id = p_ride_id
    and r.user_id = auth.uid()
    and r.status = 'active'
    and r.started_at >= now() - interval '5 minutes';
$$;

revoke execute on function public.get_bluetooth_pairing_passkey(uuid) from public, anon;
grant execute on function public.get_bluetooth_pairing_passkey(uuid) to authenticated;
