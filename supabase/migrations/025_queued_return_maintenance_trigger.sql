-- The sync marker identifies returns submitted by sync_ride_return.
alter table public.rides add column return_synced_at timestamptz;

create function private.create_synced_return_ticket() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into work_orders (bike_id, station, bay, priority, issue_title, reported_by, reporter_id, node_id)
  select b.id, b.station, b.bay,
    case when new.feedback_unsafe then 'P1'::ticket_priority else 'P3'::ticket_priority end,
    'Ride feedback: ' || array_to_string(new.feedback_problems, ', ')
      || case when new.feedback_unsafe then ' (may be unsafe)' else '' end
      || coalesce(' — ' || new.feedback_note, ''),
    p.name, p.id, b.node_id
  from bikes b
  join profiles p on p.id = new.user_id
  where b.id = new.bike_id;

  return new;
end $$;

revoke execute on function private.create_synced_return_ticket() from public, anon, authenticated;

create trigger rides_create_synced_return_ticket
after update of return_synced_at on public.rides
for each row
when (
  old.return_synced_at is null
  and new.return_synced_at is not null
  and new.status = 'Issue Reported'
  and cardinality(new.feedback_problems) > 0
)
execute function private.create_synced_return_ticket();

create or replace function public.sync_ride_return(
  p_ride_id uuid,
  p_feedback_problems text[],
  p_feedback_note text,
  p_feedback_unsafe boolean
) returns public.rides
language plpgsql security definer set search_path = public as $$
declare
  r rides;
  has_problems boolean := coalesce(cardinality(p_feedback_problems), 0) > 0;
begin
  select * into r from rides where id = p_ride_id and user_id = auth.uid() for update;
  if not found then raise exception 'Ride not found'; end if;
  if r.status <> 'active' then return r; end if;

  perform record_ride_lock_tap(r.id, 'return');
  perform end_ride_with_feedback(r.id,
    case when p_feedback_unsafe then 'damaged' when has_problems then 'minor' else 'good' end,
    p_feedback_problems, p_feedback_note, p_feedback_unsafe);

  update rides set return_synced_at = now()
  where id = r.id
  returning * into r;

  return r;
end $$;
