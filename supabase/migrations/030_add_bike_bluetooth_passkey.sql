create function public.add_or_restore_bike(
  p_bike_id text, p_model text, p_node_id text, p_bluetooth_passkey text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  saved jsonb;
begin
  if public.is_staff() is not true then
    raise exception 'Only staff can add bikes' using errcode = '42501';
  end if;

  if p_bluetooth_passkey is null or p_bluetooth_passkey !~ '^[0-9]{6}$' then
    raise exception 'Enter a six-digit Bluetooth pairing code' using errcode = '22023';
  end if;

  saved := public.add_or_restore_bike(p_bike_id, p_model, p_node_id);

  insert into private.lock_keys (bike_id, bluetooth_passkey)
  values (p_bike_id, p_bluetooth_passkey)
  on conflict (bike_id) do update
    set bluetooth_passkey = excluded.bluetooth_passkey;

  return saved;
end $$;

revoke execute on function public.add_or_restore_bike(text, text, text, text) from public, anon;
grant execute on function public.add_or_restore_bike(text, text, text, text) to authenticated;
