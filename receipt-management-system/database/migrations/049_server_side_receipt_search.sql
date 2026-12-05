-- RMS 049: server-side filtering and bounded receipt-directory pages.
create or replace function public.search_receipts_page(
  p_text text default null,
  p_from date default null,
  p_to date default null,
  p_supplier_id uuid default null,
  p_project_id uuid default null,
  p_page_size integer default 50,
  p_offset integer default 0
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_term text := lower(btrim(coalesce(p_text, '')));
begin
  if not public.is_active_user() then
    raise exception 'An active account is required.';
  end if;
  if p_page_size is null or p_offset is null
      or p_page_size < 1 or p_page_size > 100 or p_offset < 0 then
    raise exception 'Receipt page size must be from 1 to 100 and offset cannot be negative.';
  end if;

  return (
    with filtered as materialized (
      select r.*
      from public.receipts r
      join public.suppliers s on s.id = r.supplier_id
      left join public.projects p on p.id = r.project_id
      where (p_from is null or r.receipt_date >= p_from)
        and (p_to is null or r.receipt_date <= p_to)
        and (p_supplier_id is null or r.supplier_id = p_supplier_id)
        and (p_project_id is null or r.project_id = p_project_id)
        and (
          v_term = ''
          or position(v_term in lower(r.receipt_no)) > 0
          or position(v_term in lower(s.tin)) > 0
          or position(v_term in lower(s.business_name)) > 0
          or position(v_term in lower(coalesce(p.name, ''))) > 0
          or position(v_term in lower(coalesce(p.code, ''))) > 0
          or exists (
            select 1 from public.receipt_items i
            where i.receipt_id = r.id
              and position(v_term in lower(i.description)) > 0
          )
        )
    ),
    page_rows as (
      select f.*
      from filtered f
      order by f.receipt_date desc, f.created_at desc, f.id asc
      limit p_page_size offset p_offset
    )
    select jsonb_build_object(
      'total_count', (select count(*) from filtered),
      'receipts', coalesce((
        select jsonb_agg(
          to_jsonb(r) || jsonb_build_object(
            'receipt_items', coalesce((
              select jsonb_agg(to_jsonb(i) order by i.line_no)
              from public.receipt_items i where i.receipt_id = r.id
            ), '[]'::jsonb),
            'receipt_attachments', coalesce((
              select jsonb_agg(to_jsonb(a) order by a.id)
              from public.receipt_attachments a where a.receipt_id = r.id
            ), '[]'::jsonb),
            'invoice_payments', coalesce((
              select jsonb_agg(to_jsonb(ip) order by ip.payment_date, ip.recorded_at, ip.id)
              from public.invoice_payments ip where ip.receipt_id = r.id
            ), '[]'::jsonb)
          )
          order by r.receipt_date desc, r.created_at desc, r.id asc
        )
        from page_rows r
      ), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function public.search_receipts_page(text, date, date, uuid, uuid, integer, integer)
  from public, anon;
grant execute on function public.search_receipts_page(text, date, date, uuid, uuid, integer, integer)
  to authenticated;
