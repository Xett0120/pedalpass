-- The installed locks do not report battery levels. Use fleet status for availability.
create or replace function start_ride(p_bike_id text, p_qr_token text) returns rides
language plpgsql security definer set search_path = public as $$
declare
  b bikes;
  r rides;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if not exists (select 1 from profiles where id = auth.uid() and verification_status = 'approved') then
    raise exception 'Your account is waiting for identity approval';
  end if;
  if coalesce(p_qr_token, '') = '' then raise exception 'Scan the QR code on the bike to unlock it'; end if;
  if not exists (select 1 from private.bike_qr q where q.bike_id = p_bike_id and q.token = p_qr_token) then
    raise exception 'This QR code is no longer valid. Ask an admin for a new QR code for %', p_bike_id;
  end if;

  select * into b from bikes where id = p_bike_id for update;
  if not found then raise exception 'Bike % not found', p_bike_id; end if;
  if b.status <> 'available' then raise exception '% is not available right now', p_bike_id; end if;

  update bikes set status = 'in_use', updated_at = now() where id = p_bike_id;
  insert into rides (user_id, bike_id, from_location)
  values (auth.uid(), p_bike_id, b.station)
  returning * into r;
  return r;
end $$;
