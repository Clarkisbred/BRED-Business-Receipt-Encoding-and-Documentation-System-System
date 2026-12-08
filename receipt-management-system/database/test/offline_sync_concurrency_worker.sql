begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'f5300000-0000-4000-8000-000000000104', true);
select public.sync_offline_receipt('sync-concurrent-053') as server_record_id;
commit;
