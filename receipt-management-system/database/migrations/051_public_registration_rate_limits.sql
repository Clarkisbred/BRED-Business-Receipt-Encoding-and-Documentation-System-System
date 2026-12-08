-- RMS 051: public Edge Function abuse controls and high-value query indexes.

create table if not exists public.edge_function_rate_limits (
  key_hash text primary key check (key_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0)
);

create index if not exists edge_function_rate_limits_window_idx
  on public.edge_function_rate_limits (window_started_at);

alter table public.edge_function_rate_limits enable row level security;
revoke all on public.edge_function_rate_limits from public, anon, authenticated;
grant all on public.edge_function_rate_limits to service_role;

create or replace function public.consume_edge_function_rate_limit(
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
    or p_max_requests is null or p_max_requests < 1
    or p_window_seconds is null or p_window_seconds < 1
    or p_window_seconds > 86400 then
    raise exception 'Invalid Edge Function rate limit arguments.';
  end if;

  delete from public.edge_function_rate_limits
  where window_started_at < now() - interval '24 hours';

  insert into public.edge_function_rate_limits as current_limit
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

revoke all on function public.consume_edge_function_rate_limit(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.consume_edge_function_rate_limit(text, integer, integer)
  to service_role;

create index if not exists receipts_company_date_idx
  on public.receipts(company_id, receipt_date desc);
create index if not exists receipts_supplier_date_idx
  on public.receipts(supplier_id, receipt_date desc);
create index if not exists receipts_project_date_idx
  on public.receipts(project_id, receipt_date desc);
create index if not exists receipt_items_receipt_line_idx
  on public.receipt_items(receipt_id, line_no);
create index if not exists receipt_attachments_receipt_idx
  on public.receipt_attachments(receipt_id);
create index if not exists invoice_payments_receipt_date_idx
  on public.invoice_payments(receipt_id, payment_date desc);
create index if not exists suppliers_company_name_idx
  on public.suppliers(company_id, business_name);
create index if not exists projects_company_name_idx
  on public.projects(company_id, name);
