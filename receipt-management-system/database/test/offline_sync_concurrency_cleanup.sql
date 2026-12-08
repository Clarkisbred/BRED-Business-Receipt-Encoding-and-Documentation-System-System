begin;

drop trigger if exists bred_sync_concurrency_pause on public.receipts;
drop function if exists public.bred_sync_concurrency_pause();

delete from public.invoice_payments
where receipt_id in (
  select id from public.receipts
  where company_id = 'f5300000-0000-4000-8000-000000000003'
);
delete from public.receipts
where company_id = 'f5300000-0000-4000-8000-000000000003';
delete from public.offline_queue
where company_id = 'f5300000-0000-4000-8000-000000000003';
delete from public.activity_log
where company_id = 'f5300000-0000-4000-8000-000000000003';
delete from public.suppliers
where id = 'f5300000-0000-4000-8000-000000000304';
delete from public.profiles
where id = 'f5300000-0000-4000-8000-000000000104';
delete from auth.users
where id = 'f5300000-0000-4000-8000-000000000104';
delete from public.companies
where id = 'f5300000-0000-4000-8000-000000000003';

commit;

select
  (select count(*) from public.companies
   where id = 'f5300000-0000-4000-8000-000000000003') as companies,
  (select count(*) from auth.users
   where id = 'f5300000-0000-4000-8000-000000000104') as users,
  (select count(*) from public.suppliers
   where id = 'f5300000-0000-4000-8000-000000000304') as suppliers,
  (select count(*) from public.receipts
   where company_id = 'f5300000-0000-4000-8000-000000000003') as receipts,
  (select count(*) from public.offline_queue
   where company_id = 'f5300000-0000-4000-8000-000000000003') as queue_rows;
