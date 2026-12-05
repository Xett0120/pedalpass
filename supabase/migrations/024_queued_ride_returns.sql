-- Close the ride and create its maintenance ticket in one transaction. Retrying
-- after a lost response returns the existing ride without creating another ticket.
create function public.sync_ride_return(
  p_ride_id uuid,
  p_feedback_problems text[],
  p_feedback_note text,
  p_feedback_unsafe boolean
) returns public.rides
language plpgsql security definer set search_path = public as $$
declare
  r rides;
  b bikes;
  rider profiles;
  has_problems boolean := coalesce(cardinality(p_feedback_problems), 0) > 0;
begin
  select * into r from rides where id = p_ride_id and user_id = auth.uid() for update;
  if not found then raise exception 'Ride not found'; end if;
  if r.status <> 'active' then return r; end if;

  perform record_ride_lock_tap(r.id, 'return');
  r := end_ride_with_feedback(r.id,
    case when p_feedback_unsafe then 'damaged' when has_problems then 'minor' else 'good' end,
    p_feedback_problems, p_feedback_note, p_feedback_unsafe);

  if has_problems then
    select * into b from bikes where id = r.bike_id;
    select * into rider from profiles where id = r.user_id;
    insert into work_orders (bike_id, station, bay, priority, issue_title, reported_by, reporter_id, node_id)
    values (b.id, b.station, b.bay,
      case when p_feedback_unsafe then 'P1'::ticket_priority else 'P3'::ticket_priority end,
      'Ride feedback: ' || array_to_string(p_feedback_problems, ', ')
        || case when p_feedback_unsafe then ' (may be unsafe)' else '' end
        || coalesce(' — ' || nullif(btrim(p_feedback_note), ''), ''),
      rider.name, rider.id, b.node_id);
  end if;

  return r;
end $$;

revoke execute on function public.sync_ride_return(uuid, text[], text, boolean) from public, anon;
grant execute on function public.sync_ride_return(uuid, text[], text, boolean) to authenticated;
