create table if not exists public.password_reset_rate_limits (
  key_hash text primary key check (key_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0)
);

create index if not exists password_reset_rate_limits_window_idx
  on public.password_reset_rate_limits (window_started_at);

alter table public.password_reset_rate_limits enable row level security;
revoke all on public.password_reset_rate_limits from public, anon, authenticated;
grant all on public.password_reset_rate_limits to service_role;

create or replace function public.consume_password_reset_rate_limit(
  p_key_hash text,
  p_max_requests integer,
  p_window_seconds integer
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request_count integer;
begin
  if p_key_hash is null
    or p_key_hash !~ '^[0-9a-f]{64}$'
    or p_max_requests is null
    or p_max_requests < 1
    or p_window_seconds is null
    or p_window_seconds < 1
    or p_window_seconds > 86400 then
    raise exception 'Invalid password reset rate limit arguments.';
  end if;

  delete from public.password_reset_rate_limits
  where window_started_at < now() - interval '24 hours';

  insert into public.password_reset_rate_limits as current_limit
    (key_hash, window_started_at, request_count)
  values (p_key_hash, now(), 1)
  on conflict (key_hash) do update
  set window_started_at = case
        when current_limit.window_started_at <= now() - make_interval(secs => p_window_seconds::double precision)
          then now()
        else current_limit.window_started_at
      end,
      request_count = case
        when current_limit.window_started_at <= now() - make_interval(secs => p_window_seconds::double precision)
          then 1
        else current_limit.request_count + 1
      end
  returning request_count into v_request_count;

  return v_request_count <= p_max_requests;
end;
$$;

revoke all on function public.consume_password_reset_rate_limit(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.consume_password_reset_rate_limit(text, integer, integer)
  to service_role;
