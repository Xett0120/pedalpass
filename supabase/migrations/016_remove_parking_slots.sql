-- Elida Covered Court has no assigned parking slots.
-- Keep the legacy non-null bay columns only for compatibility, with a fixed internal value.

begin;

update bikes set bay = 'N/A' where bay <> 'N/A';
update work_orders set bay = 'N/A' where bay <> 'N/A';
update stations set total_bays = 0 where id = 'st-cc';
update rides
set from_location = 'Elida Covered Court',
    to_location = case when to_location is null then null else 'Elida Covered Court' end
where from_location <> 'Elida Covered Court'
   or (to_location is not null and to_location <> 'Elida Covered Court');

alter table bikes alter column bay set default 'N/A';
alter table bikes drop constraint if exists bikes_no_parking_slots;
alter table bikes add constraint bikes_no_parking_slots check (bay = 'N/A');

alter table work_orders alter column bay set default 'N/A';
alter table work_orders drop constraint if exists work_orders_no_parking_slots;
alter table work_orders add constraint work_orders_no_parking_slots check (bay = 'N/A');

-- The current start-ride function records only the station name in ride history.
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
  if b.battery < min_ride_battery() then
    raise exception '% has a low lock battery. Please choose another bike.', p_bike_id;
  end if;

  update bikes set status = 'in_use', updated_at = now() where id = p_bike_id;
  insert into rides (user_id, bike_id, from_location)
  values (auth.uid(), p_bike_id, b.station)
  returning * into r;
  return r;
end $$;

commit;
