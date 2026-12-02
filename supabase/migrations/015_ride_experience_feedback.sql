-- Save the rider's end-of-ride experience with the ride so it appears in My Rides.

alter table rides
  add column if not exists experience text
    check (experience is null or experience in ('no_problems', 'problem')),
  add column if not exists feedback_problems text[] not null default '{}'::text[],
  add column if not exists feedback_note text,
  add column if not exists feedback_unsafe boolean not null default false;

create or replace function end_ride_with_feedback(
  p_ride_id uuid,
  p_condition text,
  p_feedback_problems text[] default '{}'::text[],
  p_feedback_note text default null,
  p_feedback_unsafe boolean default false,
  p_to_location text default null
) returns rides
language plpgsql security definer set search_path = public as $$
declare
  r rides;
  mins int;
begin
  select * into r
  from rides
  where id = p_ride_id and user_id = auth.uid() and status = 'active'
  for update;

  if not found then raise exception 'No active ride found'; end if;

  mins := greatest(1, round(extract(epoch from (now() - r.started_at)) / 60)::int);

  update rides set
    ended_at = now(),
    to_location = coalesce(p_to_location, r.from_location),
    duration_min = mins,
    distance_km = round(mins * 0.25, 1),
    status = case when p_condition = 'good' then 'Completed'::ride_status else 'Issue Reported'::ride_status end,
    note = case p_condition
      when 'minor' then 'Problem reported by rider'
      when 'damaged' then 'Rider reported: bike may be unsafe'
    end,
    experience = case
      when coalesce(array_length(p_feedback_problems, 1), 0) = 0 then 'no_problems'
      else 'problem'
    end,
    feedback_problems = coalesce(p_feedback_problems, '{}'::text[]),
    feedback_note = nullif(trim(coalesce(p_feedback_note, '')), ''),
    feedback_unsafe = p_feedback_unsafe
  where id = p_ride_id
  returning * into r;

  update bikes
  set status = case
        when p_condition = 'damaged' then 'maintenance'::bike_status
        when p_condition = 'minor'
          or exists (select 1 from work_orders w where w.bike_id = r.bike_id and w.status <> 'Resolved')
          then 'inspection'::bike_status
        else 'available'::bike_status
      end,
      updated_at = now()
  where id = r.bike_id;

  return r;
end $$;

revoke execute on function end_ride_with_feedback(uuid, text, text[], text, boolean, text) from anon, public;
grant execute on function end_ride_with_feedback(uuid, text, text[], text, boolean, text) to authenticated;
