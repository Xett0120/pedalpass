-- PedalPass has one parking and return station: Elida Covered Court.
-- Rename the existing station, move every bike there, and enforce it for future bikes.

begin;

insert into stations (id, name, code, total_bays, node_id, status, status_message)
values ('st-cc', 'Elida Covered Court', 'CC-01', 0, 'ESP32 Node 01', 'optimal', null)
on conflict (id) do update
set name = excluded.name,
    code = excluded.code,
    total_bays = excluded.total_bays;

update bikes
set station = 'Elida Covered Court',
    updated_at = now()
where station <> 'Elida Covered Court';

update work_orders
set station = 'Elida Covered Court'
where station <> 'Elida Covered Court';

delete from stations where id <> 'st-cc';

alter table bikes alter column station set default 'Elida Covered Court';
alter table bikes drop constraint if exists bikes_elida_covered_court_station;
alter table bikes
  add constraint bikes_elida_covered_court_station
  check (station = 'Elida Covered Court');

commit;
