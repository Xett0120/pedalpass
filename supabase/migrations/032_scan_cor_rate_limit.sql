-- Shared across Edge Function instances. Only the server can consume quota.
create table private.scan_cor_rate_buckets (
  bucket text primary key,
  window_start timestamptz not null,
  requests integer not null
);

alter table private.scan_cor_rate_buckets enable row level security;

create function public.consume_scan_cor_quota(p_client_ip inet)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_time_at_lock timestamptz;
  current_window timestamptz;
  client_bucket text := coalesce(host(p_client_ip), 'unknown');
begin
  -- Serialize quota updates so concurrent requests obey both limits.
  perform pg_advisory_xact_lock(23131574, 1);
  current_time_at_lock := clock_timestamp();
  current_window := date_bin(interval '10 minutes', current_time_at_lock, timestamptz '2000-01-01 00:00:00+00');

  if not exists (
    select 1 from private.scan_cor_rate_buckets
    where bucket = 'global' and window_start = current_window
  ) then
    delete from private.scan_cor_rate_buckets where window_start < current_window;
  end if;

  if exists (
    select 1 from private.scan_cor_rate_buckets
    where window_start = current_window
      and ((bucket = 'global' and requests >= 120)
        or (bucket = client_bucket and requests >= 30))
  ) then
    return greatest(1, ceil(extract(epoch from (current_window + interval '10 minutes' - current_time_at_lock)))::integer);
  end if;

  insert into private.scan_cor_rate_buckets as counters (bucket, window_start, requests)
  values ('global', current_window, 1), (client_bucket, current_window, 1)
  on conflict (bucket) do update set requests = counters.requests + 1;
  return 0;
end;
$$;

revoke execute on function public.consume_scan_cor_quota(inet) from public, anon, authenticated;
grant execute on function public.consume_scan_cor_quota(inet) to service_role;
