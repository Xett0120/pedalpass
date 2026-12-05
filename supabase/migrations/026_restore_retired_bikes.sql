create or replace function public.add_or_restore_bike(
  p_bike_id text, p_model text, p_node_id text
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  saved bikes;
begin
  if not is_staff() then raise exception 'Only admins can add bikes'; end if;

  -- A retired row still owns its code and holds the links to its history.
  insert into bikes as b (id, model, node_id)
  values (p_bike_id, p_model, p_node_id)
  on conflict (id) do update set
    model = excluded.model,
    node_id = excluded.node_id,
    retired_at = null,
    status = case when exists (
      select 1 from work_orders w where w.bike_id = b.id and w.status <> 'Resolved'
    ) then 'maintenance'::bike_status else 'available'::bike_status end,
    updated_at = now()
  where b.retired_at is not null
  returning b.* into saved;

  if not found then
    raise exception '% already exists.', p_bike_id using errcode = '23505';
  end if;

  return to_jsonb(saved);
end $$;

revoke execute on function public.add_or_restore_bike(text, text, text) from public, anon;
grant execute on function public.add_or_restore_bike(text, text, text) to authenticated;
