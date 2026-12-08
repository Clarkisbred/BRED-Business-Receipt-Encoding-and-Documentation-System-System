begin;

insert into public.companies(id, name) values
  ('f5300000-0000-4000-8000-000000000003', 'BRED Sync Concurrency Test Company');
insert into auth.users(id, email) values
  ('f5300000-0000-4000-8000-000000000104', 'sync-concurrency@bred.invalid');
insert into public.profiles(id, full_name, email, role, is_active, account_status, company_id) values
  ('f5300000-0000-4000-8000-000000000104', 'Sync Concurrency Encoder',
   'sync-concurrency@bred.invalid', 'encoder', true, 'APPROVED',
   'f5300000-0000-4000-8000-000000000003');
insert into public.suppliers(id, company_id, business_name, tin) values
  ('f5300000-0000-4000-8000-000000000304',
   'f5300000-0000-4000-8000-000000000003',
   'Sync Concurrency Supplier', 'SYNC-TIN-CONCURRENT-053');

create function public.bred_sync_concurrency_pause()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  perform pg_sleep(3);
  return new;
end
$$;

create trigger bred_sync_concurrency_pause
before insert on public.receipts
for each row
when (new.receipt_no = 'SYNC-CONCURRENT-053')
execute function public.bred_sync_concurrency_pause();

set local role authenticated;
select set_config('request.jwt.claim.sub', 'f5300000-0000-4000-8000-000000000104', true);
select public.enqueue_offline_operation(
  'sync-concurrent-053',
  'receipt',
  jsonb_build_object(
    'operation', 'create',
    'receipt_no', 'SYNC-CONCURRENT-053',
    'receipt_date', '2026-12-08',
    'receipt_type', 'official_receipt',
    'supplier_id', 'f5300000-0000-4000-8000-000000000304',
    'notes', 'concurrent worker test',
    'items', jsonb_build_array(jsonb_build_object(
      'description', 'Concurrency test item',
      'quantity', 1,
      'unit', 'pc',
      'unit_price', 10
    )),
    'attachments', '[]'::jsonb
  )
);
commit;
