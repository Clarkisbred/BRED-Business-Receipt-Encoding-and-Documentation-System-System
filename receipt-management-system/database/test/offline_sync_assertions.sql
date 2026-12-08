-- Isolated regression tests for migrations 053 and 054. Synthetic fixtures are rolled back.
begin;

create temp table offline_sync_results(
  test_name text primary key,
  passed boolean not null,
  details text not null
) on commit preserve rows;
grant select, insert on table pg_temp.offline_sync_results to authenticated;

insert into public.companies(id, name) values
  ('f5300000-0000-4000-8000-000000000001', 'BRED Sync Test Company A'),
  ('f5300000-0000-4000-8000-000000000002', 'BRED Sync Test Company B');
insert into auth.users(id, email) values
  ('f5300000-0000-4000-8000-000000000101', 'sync-encoder-a@bred.invalid'),
  ('f5300000-0000-4000-8000-000000000102', 'sync-admin-a@bred.invalid'),
  ('f5300000-0000-4000-8000-000000000103', 'sync-encoder-b@bred.invalid'),
  ('f5300000-0000-4000-8000-000000000104', 'sync-encoder-a2@bred.invalid');
insert into public.profiles(id, full_name, email, role, is_active, account_status, company_id) values
  ('f5300000-0000-4000-8000-000000000101', 'Sync Test Encoder A', 'sync-encoder-a@bred.invalid', 'encoder', true, 'APPROVED', 'f5300000-0000-4000-8000-000000000001'),
  ('f5300000-0000-4000-8000-000000000102', 'Sync Test Admin A', 'sync-admin-a@bred.invalid', 'admin', true, 'APPROVED', 'f5300000-0000-4000-8000-000000000001'),
  ('f5300000-0000-4000-8000-000000000103', 'Sync Test Encoder B', 'sync-encoder-b@bred.invalid', 'encoder', true, 'APPROVED', 'f5300000-0000-4000-8000-000000000002'),
  ('f5300000-0000-4000-8000-000000000104', 'Sync Test Encoder A2', 'sync-encoder-a2@bred.invalid', 'encoder', true, 'APPROVED', 'f5300000-0000-4000-8000-000000000001');
insert into public.suppliers(id, company_id, business_name, tin) values
  ('f5300000-0000-4000-8000-000000000301', 'f5300000-0000-4000-8000-000000000001', 'Sync Test Supplier A', 'SYNC-TIN-A-053'),
  ('f5300000-0000-4000-8000-000000000302', 'f5300000-0000-4000-8000-000000000002', 'Sync Test Supplier B', 'SYNC-TIN-B-053');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'f5300000-0000-4000-8000-000000000103', true);
do $foreign_attachment_fixture$
begin
  perform public.save_receipt(jsonb_build_object(
    'id', 'f5300000-0000-4000-8000-000000000402',
    'receipt_no', 'SYNC-FOREIGN-054',
    'receipt_date', '2026-12-01',
    'receipt_type', 'official_receipt',
    'supplier_id', 'f5300000-0000-4000-8000-000000000302',
    'items', jsonb_build_array(jsonb_build_object(
      'description', 'Foreign attachment fixture', 'quantity', 1, 'unit_price', 1)),
    'attachments', '[]'::jsonb
  ));
  insert into storage.objects(bucket_id, name, owner)
  values ('receipts', 'f5300000-0000-4000-8000-000000000402/foreign.pdf', auth.uid());
end
$foreign_attachment_fixture$;
select set_config('request.jwt.claim.sub', 'f5300000-0000-4000-8000-000000000101', true);

do $attachment_scope$
declare
  v_receipt_id uuid := 'f5300000-0000-4000-8000-000000000401';
  v_queue_id uuid;
  v_count integer;
  v_queue_owner uuid;
  v_queue_company uuid;
begin
  v_queue_id := public.enqueue_offline_operation(
    'sync-attachment-path-valid-054',
    'receipt',
    jsonb_build_object(
      'operation', 'create',
      'id', v_receipt_id,
      'attachments', jsonb_build_array(jsonb_build_object(
        'file_name', 'scan.pdf',
        'storage_path', v_receipt_id::text || '/scan.pdf'
      )),
      'pending_attachment_paths', jsonb_build_array(v_receipt_id::text || '/scan.pdf')
    )
  );
  if public.enqueue_offline_operation(
      'sync-attachment-path-valid-054',
      'receipt',
      jsonb_build_object(
        'operation', 'create',
        'id', v_receipt_id,
        'attachments', jsonb_build_array(jsonb_build_object(
          'file_name', 'scan.pdf',
          'storage_path', v_receipt_id::text || '/scan.pdf'
        )),
        'pending_attachment_paths', jsonb_build_array(v_receipt_id::text || '/scan.pdf')
      )
    ) <> v_queue_id then
    raise exception 'FAIL identical attachment retry changed its queue record';
  end if;
  if not public.is_pending_receipt_sync_attachment(v_receipt_id::text || '/scan.pdf') then
    select created_by, company_id into v_queue_owner, v_queue_company
    from public.offline_queue where id = v_queue_id;
    raise exception 'FAIL queued attachment reservation was not available to its owner (queue user %, current user %, queue company %, current company %)',
      v_queue_owner, auth.uid(), v_queue_company, public.current_company_id();
  end if;
  if public.is_pending_receipt_sync_attachment(
      'f5300000-0000-4000-8000-000000000402/scan.pdf') then
    raise exception 'FAIL queued attachment reservation crossed receipt/company scope';
  end if;
  begin
    perform public.enqueue_offline_operation(
      'sync-attachment-path-duplicate-054',
      'receipt',
      jsonb_build_object(
        'operation', 'create',
        'id', v_receipt_id,
        'attachments', jsonb_build_array(jsonb_build_object(
          'file_name', 'scan.pdf',
          'storage_path', v_receipt_id::text || '/scan.pdf'
        )),
        'pending_attachment_paths', jsonb_build_array(v_receipt_id::text || '/scan.pdf')
      )
    );
    raise exception 'FAIL queue accepted a duplicate pending attachment reservation';
  exception when others then
    if sqlerrm = 'FAIL queue accepted a duplicate pending attachment reservation' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', 'f5300000-0000-4000-8000-000000000104', true);
  if public.is_pending_receipt_sync_attachment(v_receipt_id::text || '/scan.pdf')
     or (select count(*) from storage.objects
         where name = v_receipt_id::text || '/scan.pdf') <> 0 then
    raise exception 'FAIL pending attachment reservation was visible to another same-company user';
  end if;
  begin
    insert into storage.objects(bucket_id, name, owner)
    values ('receipts', v_receipt_id::text || '/scan.pdf', auth.uid());
    raise exception 'FAIL another same-company user inserted a reserved pending attachment';
  exception when others then
    if sqlerrm = 'FAIL another same-company user inserted a reserved pending attachment' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', 'f5300000-0000-4000-8000-000000000103', true);
  if public.is_pending_receipt_sync_attachment(v_receipt_id::text || '/scan.pdf') then
    raise exception 'FAIL pending attachment reservation crossed company boundaries';
  end if;
  perform set_config('request.jwt.claim.sub', 'f5300000-0000-4000-8000-000000000101', true);
  if (select count(*) from storage.objects
      where name = 'f5300000-0000-4000-8000-000000000402/foreign.pdf') <> 0 then
    raise exception 'FAIL foreign-company receipt attachment was visible';
  end if;
  update storage.objects set owner = auth.uid()
  where bucket_id = 'receipts' and name = 'f5300000-0000-4000-8000-000000000402/foreign.pdf';
  get diagnostics v_count = row_count;
  if v_count <> 0 then
    raise exception 'FAIL another company replaced a receipt attachment';
  end if;
  insert into storage.objects(bucket_id, name, owner)
  values ('receipts', v_receipt_id::text || '/scan.pdf', auth.uid());
  update storage.objects set owner = auth.uid()
  where bucket_id = 'receipts' and name = v_receipt_id::text || '/scan.pdf';
  get diagnostics v_count = row_count;
  if v_count <> 1 then
    raise exception 'FAIL reservation owner could not retry an attachment upload';
  end if;

  begin
    perform public.enqueue_offline_operation(
      'sync-attachment-path-foreign-054',
      'receipt',
      jsonb_build_object(
        'operation', 'create',
        'id', v_receipt_id,
        'attachments', jsonb_build_array(jsonb_build_object(
          'file_name', 'scan.pdf',
          'storage_path', 'f5300000-0000-4000-8000-000000000402/scan.pdf'
        )),
        'pending_attachment_paths', jsonb_build_array(
          'f5300000-0000-4000-8000-000000000402/scan.pdf')
      )
    );
    raise exception 'FAIL queue accepted an attachment path owned by another receipt';
  exception when others then
    if sqlerrm = 'FAIL queue accepted an attachment path owned by another receipt' then raise; end if;
  end;
  begin
    perform public.enqueue_offline_operation(
      'sync-attachment-foreign-receipt-054',
      'receipt',
      jsonb_build_object(
        'operation', 'update',
        'id', 'f5300000-0000-4000-8000-000000000402',
        'expected_version', 1,
        'attachments', jsonb_build_array(jsonb_build_object(
          'file_name', 'foreign.pdf',
          'storage_path', 'f5300000-0000-4000-8000-000000000402/foreign.pdf'
        )),
        'pending_attachment_paths', jsonb_build_array(
          'f5300000-0000-4000-8000-000000000402/foreign.pdf')
      )
    );
    raise exception 'FAIL queue reserved an attachment for another company receipt';
  exception when others then
    if sqlerrm = 'FAIL queue reserved an attachment for another company receipt' then raise; end if;
  end;
  insert into pg_temp.offline_sync_results values
    ('Owner-bound attachment reservations', true, 'Only the reserving user could access or retry the pending path; cross-user, cross-company, foreign-receipt, and duplicate reservations were rejected.');
end
$attachment_scope$;

do $tests$
declare
  v_payload jsonb := jsonb_build_object(
    'operation', 'create',
    'receipt_no', 'SYNC-BASE-053',
    'receipt_date', '2026-12-01',
    'receipt_type', 'official_receipt',
    'supplier_id', 'f5300000-0000-4000-8000-000000000301',
    'project_id', null,
    'discount', 0,
    'vat', 0,
    'additional_charges', 0,
    'notes', 'initial offline receipt',
    'payment_method', 'Cash',
    'ewt_rate', 0,
    'classification', 'UNCLASSIFIED',
    'supplier_tax_classification', 'UNCLASSIFIED',
    'items', jsonb_build_array(jsonb_build_object(
      'description', 'Steel', 'quantity', 2, 'unit', 'kg', 'unit_price', 10)),
    'attachments', '[]'::jsonb
  );
  v_queue_id uuid;
  v_receipt_id uuid;
  v_other_receipt_id uuid;
  v_payment_id uuid;
  v_retry_payment_id uuid;
  v_sync_result uuid;
  v_version bigint;
  v_attempts integer;
  v_count integer;
  v_item_count integer;
  v_amount numeric;
  v_status text;
  v_error text;
  v_stored_payload jsonb;
  v_attempts_before integer;
begin
  v_queue_id := public.enqueue_offline_operation('sync-create-053', 'receipt', v_payload);
  if public.enqueue_offline_operation('sync-create-053', 'receipt', v_payload) <> v_queue_id then
    raise exception 'FAIL identical enqueue retry returned a different queue row';
  end if;
  v_receipt_id := public.sync_offline_receipt('sync-create-053');
  if v_receipt_id is null or public.sync_offline_receipt('sync-create-053') <> v_receipt_id then
    raise exception 'FAIL identical create retry did not return the original receipt';
  end if;
  select sync_attempts, status into v_attempts, v_status
  from public.offline_queue where id = v_queue_id;
  if v_status <> 'Synced' or v_attempts <> 1
     or (select count(*) from public.receipts where id = v_receipt_id) <> 1 then
    raise exception 'FAIL identical create retry duplicated or changed its result';
  end if;
  insert into pg_temp.offline_sync_results values
    ('Identical create retry', true, 'Reused one receipt and one completed queue row.');

  insert into storage.objects(bucket_id, name, owner)
  values ('receipts', v_receipt_id::text || '/existing.pdf', auth.uid());
  update storage.objects set owner = auth.uid()
  where bucket_id = 'receipts' and name = v_receipt_id::text || '/existing.pdf';
  get diagnostics v_count = row_count;
  if v_count <> 0 then
    raise exception 'FAIL ordinary company user replaced an existing receipt attachment';
  end if;
  perform set_config('request.jwt.claim.sub', 'f5300000-0000-4000-8000-000000000102', true);
  update storage.objects set owner = auth.uid()
  where bucket_id = 'receipts' and name = v_receipt_id::text || '/existing.pdf';
  get diagnostics v_count = row_count;
  if v_count <> 1 then
    raise exception 'FAIL company administrator could not replace an existing receipt attachment';
  end if;
  perform set_config('request.jwt.claim.sub', 'f5300000-0000-4000-8000-000000000101', true);
  insert into pg_temp.offline_sync_results values
    ('Storage replacement authorization', true, 'Existing evidence is not replaceable by an encoder; company administrators retain replacement access.');

  v_queue_id := public.enqueue_offline_operation('sync-create-equivalent-053', 'receipt', v_payload);
  if public.sync_offline_receipt('sync-create-equivalent-053') <> v_receipt_id
     or (select count(*) from public.receipts where company_id = 'f5300000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'FAIL identical natural-key payload did not resolve to the original receipt';
  end if;
  insert into pg_temp.offline_sync_results values
    ('Equivalent natural-key create retry', true, 'Exact payload reused the existing receipt without duplicating it.');

  begin
    perform public.enqueue_offline_operation(
      'sync-create-053', 'receipt', v_payload || jsonb_build_object('notes', 'changed payload'));
    raise exception 'FAIL idempotency key accepted a different payload';
  exception when others then
    if sqlerrm = 'FAIL idempotency key accepted a different payload' then raise; end if;
    insert into pg_temp.offline_sync_results values
      ('Same-key payload conflict', true, 'Rejected changed payload without replacing the original queue payload.');
  end;

  v_payload := v_payload || jsonb_build_object(
    'notes', 'different data under same natural key',
    'items', jsonb_build_array(jsonb_build_object(
      'description', 'Steel', 'quantity', 2, 'unit', 'kg', 'unit_price', 99)));
  v_queue_id := public.enqueue_offline_operation('sync-natural-conflict-053', 'receipt', v_payload);
  if public.sync_offline_receipt('sync-natural-conflict-053') is not null then
    raise exception 'FAIL different natural-key payload was reported as synced';
  end if;
  select status, server_record_id, payload, last_error
    into v_status, v_other_receipt_id, v_stored_payload, v_error
  from public.offline_queue where id = v_queue_id;
  if v_status <> 'Conflict' or v_other_receipt_id <> v_receipt_id
     or v_stored_payload <> v_payload or position('different details' in v_error) = 0 then
    raise exception 'FAIL natural-key conflict did not retain payload and server reference';
  end if;
  insert into pg_temp.offline_sync_results values
    ('Natural-key payload conflict', true, 'Conflict retained the payload, error, and company-scoped server reference.');

  v_version := (select sync_version from public.receipts where id = v_receipt_id);
  perform set_config('request.jwt.claim.sub', 'f5300000-0000-4000-8000-000000000103', true);
  v_payload := jsonb_build_object(
    'operation', 'update', 'id', v_receipt_id, 'expected_version', v_version,
    'receipt_no', 'SYNC-BASE-053', 'receipt_date', '2026-12-01',
    'receipt_type', 'official_receipt', 'supplier_id', 'f5300000-0000-4000-8000-000000000302',
    'project_id', null, 'discount', 0, 'vat', 0, 'additional_charges', 0,
    'notes', 'cross company attempt', 'payment_method', 'Cash', 'ewt_rate', 0,
    'classification', 'UNCLASSIFIED', 'supplier_tax_classification', 'UNCLASSIFIED',
    'items', jsonb_build_array(jsonb_build_object(
      'description', 'Steel', 'quantity', 2, 'unit', 'kg', 'unit_price', 10)),
    'attachments', '[]'::jsonb
  );
  v_queue_id := public.enqueue_offline_operation('sync-cross-company-id-053', 'receipt', v_payload);
  if public.sync_offline_receipt('sync-cross-company-id-053') is not null then
    raise exception 'FAIL cross-company update was reported as synced';
  end if;
  if (select status <> 'Conflict' or server_record_id is not null
      from public.offline_queue where id = v_queue_id)
     or (select count(*) from public.receipts where id = v_receipt_id) <> 0 then
    raise exception 'FAIL cross-company update exposed or changed a foreign receipt';
  end if;
  insert into pg_temp.offline_sync_results values
    ('Receipt ID from another company', true, 'Conflict returned no foreign record ID or receipt data.');

  perform set_config('request.jwt.claim.sub', 'f5300000-0000-4000-8000-000000000101', true);
  v_version := (select sync_version from public.receipts where id = v_receipt_id);
  v_payload := jsonb_build_object(
    'operation', 'update', 'id', v_receipt_id, 'expected_version', v_version,
    'receipt_no', 'SYNC-BASE-053', 'receipt_date', '2026-12-01',
    'receipt_type', 'official_receipt', 'supplier_id', 'f5300000-0000-4000-8000-000000000301',
    'project_id', null, 'discount', 0, 'vat', 0, 'additional_charges', 0,
    'notes', 'valid offline update', 'payment_method', 'Cash', 'ewt_rate', 0,
    'classification', 'UNCLASSIFIED', 'supplier_tax_classification', 'UNCLASSIFIED',
    'items', jsonb_build_array(jsonb_build_object(
      'description', 'Steel updated', 'quantity', 3, 'unit', 'kg', 'unit_price', 12)),
    'attachments', '[]'::jsonb
  );
  v_queue_id := public.enqueue_offline_operation('sync-valid-update-053', 'receipt', v_payload);
  if public.sync_offline_receipt('sync-valid-update-053') <> v_receipt_id then
    raise exception 'FAIL valid offline update did not synchronize';
  end if;
  if (select notes <> 'valid offline update' from public.receipts where id = v_receipt_id)
     or (select count(*) <> 1 from public.receipt_items
         where receipt_id = v_receipt_id and description = 'Steel updated' and quantity = 3 and unit_price = 12)
     or (select server_version <= v_version or status <> 'Synced'
         from public.offline_queue where id = v_queue_id) then
    raise exception 'FAIL valid offline update did not update receipt, items, or version';
  end if;
  v_version := (select sync_version from public.receipts where id = v_receipt_id);
  v_attempts := (select sync_attempts from public.offline_queue where id = v_queue_id);
  if public.sync_offline_receipt('sync-valid-update-053') <> v_receipt_id
     or (select sync_attempts from public.offline_queue where id = v_queue_id) <> v_attempts
     or (select sync_version from public.receipts where id = v_receipt_id) <> v_version then
    raise exception 'FAIL repeated update retry changed the already synchronized result';
  end if;
  insert into pg_temp.offline_sync_results values
    ('Valid update and repeated retry', true, 'Parent and item changes applied atomically; replay made no further change.');

  v_version := (select sync_version from public.receipts where id = v_receipt_id);
  v_payload := v_payload || jsonb_build_object(
    'expected_version', v_version, 'notes', 'stale offline edit',
    'items', jsonb_build_array(jsonb_build_object(
      'description', 'Stale item', 'quantity', 3, 'unit', 'kg', 'unit_price', 25)));
  v_queue_id := public.enqueue_offline_operation('sync-stale-update-053', 'receipt', v_payload);
  perform public.save_receipt(v_payload || jsonb_build_object(
    'notes', 'server-side change',
    'items', jsonb_build_array(jsonb_build_object(
      'description', 'Server item', 'quantity', 3, 'unit', 'kg', 'unit_price', 18))));
  if public.sync_offline_receipt('sync-stale-update-053') is not null then
    raise exception 'FAIL stale update was reported as synced';
  end if;
  select status, server_record_id, payload into v_status, v_other_receipt_id, v_stored_payload
  from public.offline_queue where id = v_queue_id;
  if v_status <> 'Conflict' or v_other_receipt_id <> v_receipt_id or v_stored_payload <> v_payload
     or (select notes <> 'server-side change' from public.receipts where id = v_receipt_id) then
    raise exception 'FAIL stale update did not retain a visible conflict';
  end if;
  insert into pg_temp.offline_sync_results values
    ('Update against changed server version', true, 'Stale edit remained conflicted; server state and queued payload were preserved.');

  v_version := (select sync_version from public.receipts where id = v_receipt_id);
  v_payload := v_payload || jsonb_build_object(
    'expected_version', v_version, 'notes', 'first item edit',
    'items', jsonb_build_array(jsonb_build_object(
      'description', 'First device item', 'quantity', 3, 'unit', 'kg', 'unit_price', 20)));
  perform public.enqueue_offline_operation('sync-item-edit-a-053', 'receipt', v_payload);
  perform public.enqueue_offline_operation('sync-item-edit-b-053', 'receipt',
    v_payload || jsonb_build_object(
      'notes', 'second item edit',
      'items', jsonb_build_array(jsonb_build_object(
        'description', 'Second device item', 'quantity', 3, 'unit', 'kg', 'unit_price', 30))));
  if public.sync_offline_receipt('sync-item-edit-a-053') <> v_receipt_id
     or public.sync_offline_receipt('sync-item-edit-b-053') is not null then
    raise exception 'FAIL competing receipt-item update did not detect the stale version';
  end if;
  v_attempts_before := (select sync_attempts from public.offline_queue
    where idempotency_key = 'sync-item-edit-b-053');
  if public.sync_offline_receipt('sync-item-edit-b-053') is not null
     or (select sync_attempts from public.offline_queue
         where idempotency_key = 'sync-item-edit-b-053') <> v_attempts_before then
    raise exception 'FAIL conflicted operation was retried or lost its terminal conflict state';
  end if;
  if (select status <> 'Conflict' or server_record_id <> v_receipt_id
      from public.offline_queue where idempotency_key = 'sync-item-edit-b-053')
     or (select count(*) <> 1 from public.receipt_items
         where receipt_id = v_receipt_id and description = 'First device item' and unit_price = 20) then
    raise exception 'FAIL conflicting receipt-item edit changed the winning server state';
  end if;
  insert into pg_temp.offline_sync_results values
    ('Conflicting receipt-item edits', true, 'First update applied; competing stale item payload remains a conflict.');

  v_payload := jsonb_build_object(
    'operation', 'create', 'receipt_no', 'SYNC-DELETE-053',
    'receipt_date', '2026-12-02', 'receipt_type', 'official_receipt',
    'supplier_id', 'f5300000-0000-4000-8000-000000000301',
    'notes', 'delete test', 'items', jsonb_build_array(jsonb_build_object(
      'description', 'Delete test item', 'quantity', 1, 'unit', 'pc', 'unit_price', 1)),
    'attachments', '[]'::jsonb
  );
  perform public.enqueue_offline_operation('sync-delete-create-053', 'receipt', v_payload);
  v_other_receipt_id := public.sync_offline_receipt('sync-delete-create-053');
  v_version := (select sync_version from public.receipts where id = v_other_receipt_id);
  v_payload := v_payload || jsonb_build_object(
    'operation', 'update', 'id', v_other_receipt_id, 'expected_version', v_version,
    'notes', 'edit after delete');
  v_queue_id := public.enqueue_offline_operation('sync-deleted-target-053', 'receipt', v_payload);
  perform set_config('request.jwt.claim.sub', 'f5300000-0000-4000-8000-000000000102', true);
  perform public.delete_receipt(v_other_receipt_id);
  perform set_config('request.jwt.claim.sub', 'f5300000-0000-4000-8000-000000000101', true);
  v_sync_result := public.sync_offline_receipt('sync-deleted-target-053');
  select status, server_record_id into v_status, v_other_receipt_id
  from public.offline_queue where id = v_queue_id;
  if v_sync_result is not null or v_status <> 'Conflict' or v_other_receipt_id is not null then
    raise exception 'FAIL update to deleted receipt: result %, status %, server reference %',
      v_sync_result, v_status, v_other_receipt_id;
  end if;
  insert into pg_temp.offline_sync_results values
    ('Update against deleted receipt', true, 'Deleted target is a company-safe conflict without a stale server reference.');

  v_payload := jsonb_build_object(
    'operation', 'create', 'receipt_no', 'SYNC-RETRY-053',
    'receipt_date', '2026-12-03', 'receipt_type', 'official_receipt',
    'supplier_id', 'f5300000-0000-4000-8000-000000000303',
    'notes', 'retry after supplier becomes available',
    'items', jsonb_build_array(jsonb_build_object(
      'description', 'Retry test', 'quantity', 1, 'unit', 'pc', 'unit_price', 1)),
    'attachments', '[]'::jsonb
  );
  v_queue_id := public.enqueue_offline_operation('sync-failed-retry-053', 'receipt', v_payload);
  if public.sync_offline_receipt('sync-failed-retry-053') is not null then
    raise exception 'FAIL operation with a missing supplier unexpectedly synchronized';
  end if;
  if (select status <> 'Failed' or sync_attempts <> 1 or payload <> v_payload
      from public.offline_queue where id = v_queue_id) then
    raise exception 'FAIL failed operation did not retain its payload and attempt state';
  end if;
  insert into pg_temp.offline_sync_results values
    ('Failed operation retained', true, 'Missing supplier kept the operation retryable with its full payload.');

  v_payload := jsonb_build_object(
    'operation', 'create', 'receipt_no', 'SYNC-INVOICE-053',
    'receipt_date', '2026-12-04', 'receipt_type', 'sales_invoice',
    'supplier_id', 'f5300000-0000-4000-8000-000000000301',
    'notes', 'payment integrity test',
    'items', jsonb_build_array(jsonb_build_object(
      'description', 'Invoice item', 'quantity', 1, 'unit', 'pc', 'unit_price', 100)),
    'attachments', '[]'::jsonb
  );
  perform public.enqueue_offline_operation('sync-invoice-create-053', 'receipt', v_payload);
  v_other_receipt_id := public.sync_offline_receipt('sync-invoice-create-053');
  v_payment_id := public.record_invoice_payment(
    v_other_receipt_id, 20, '2026-12-04', 'Cash', 'sync-test-payment',
    'f5300000-0000-4000-8000-000000000401');
  v_retry_payment_id := public.record_invoice_payment(
    v_other_receipt_id, 20, '2026-12-04', 'Cash', 'sync-test-payment',
    'f5300000-0000-4000-8000-000000000401');
  select count(*), coalesce(sum(amount), 0) into v_count, v_amount
  from public.invoice_payments where receipt_id = v_other_receipt_id;
  if v_payment_id <> v_retry_payment_id or v_count <> 1 or v_amount <> 20 then
    raise exception 'FAIL payment idempotency test produced duplicate financial history';
  end if;
  v_version := (select sync_version from public.receipts where id = v_other_receipt_id);
  v_payload := v_payload || jsonb_build_object(
    'operation', 'update', 'id', v_other_receipt_id, 'expected_version', v_version,
    'items', jsonb_build_array(jsonb_build_object(
      'description', 'Invoice item changed', 'quantity', 1, 'unit', 'pc', 'unit_price', 90)));
  v_queue_id := public.enqueue_offline_operation('sync-invoice-edit-053', 'receipt', v_payload);
  v_sync_result := public.sync_offline_receipt('sync-invoice-edit-053');
  select status into v_status from public.offline_queue where id = v_queue_id;
  select count(*), coalesce(sum(amount), 0) into v_count, v_amount
  from public.invoice_payments where receipt_id = v_other_receipt_id;
  select count(*) into v_item_count
  from public.receipt_items where receipt_id = v_other_receipt_id and unit_price = 100;
  if v_sync_result is not null or v_status <> 'Conflict'
     or v_count <> 1 or v_amount <> 20 or v_item_count <> 1 then
    raise exception 'FAIL offline invoice update: result %, status %, payments %, total %, original item rows %',
      v_sync_result, v_status, v_count, v_amount, v_item_count;
  end if;
  insert into pg_temp.offline_sync_results values
    ('Invoice payments remain independent', true, 'Idempotent payment stayed unique; offline invoice edit conflicted without changing payment or receipt totals.');

  v_payload := jsonb_build_object(
    'operation', 'create', 'receipt_no', 'SYNC-INTERRUPTED-053',
    'receipt_date', '2026-12-05', 'receipt_type', 'official_receipt',
    'supplier_id', 'f5300000-0000-4000-8000-000000000301',
    'notes', 'interrupted worker recovery',
    'items', jsonb_build_array(jsonb_build_object(
      'description', 'Recovery item', 'quantity', 1, 'unit', 'pc', 'unit_price', 5)),
    'attachments', '[]'::jsonb
  );
  perform public.enqueue_offline_operation('sync-interrupted-053', 'receipt', v_payload);

  if position('for update' in lower(pg_get_functiondef('public.sync_offline_receipt(text)'::regprocedure))) = 0 then
    raise exception 'FAIL sync worker no longer locks its queue row';
  end if;
  insert into pg_temp.offline_sync_results values
    ('Queue worker row-lock contract', true, 'Sync RPC serializes attempts with a queue-row FOR UPDATE lock.');
end
$tests$;

reset role;
insert into public.suppliers(id, company_id, business_name, tin) values
  ('f5300000-0000-4000-8000-000000000303',
   'f5300000-0000-4000-8000-000000000001',
   'Sync Retry Supplier', 'SYNC-TIN-RETRY-053');
set local role authenticated;
select set_config('request.jwt.claim.sub', 'f5300000-0000-4000-8000-000000000101', true);
do $retry$
declare
  v_receipt_id uuid;
  v_status text;
  v_attempts integer;
begin
  v_receipt_id := public.sync_offline_receipt('sync-failed-retry-053');
  select status, sync_attempts into v_status, v_attempts
  from public.offline_queue
  where idempotency_key = 'sync-failed-retry-053';
  if v_receipt_id is null or v_status <> 'Synced' or v_attempts <> 2
     or (select count(*) <> 1 from public.receipts
         where company_id = 'f5300000-0000-4000-8000-000000000001'
           and receipt_no = 'SYNC-RETRY-053') then
    raise exception 'FAIL failed operation could not retry after its supplier became available';
  end if;
  insert into pg_temp.offline_sync_results values
    ('Failed operation retry', true, 'Retry reused the original queued payload and created one receipt.');
end
$retry$;

reset role;
update public.offline_queue
set status = 'Syncing', sync_attempts = 1, last_error = 'simulated interrupted attempt'
where idempotency_key = 'sync-interrupted-053'
  and company_id = 'f5300000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub', 'f5300000-0000-4000-8000-000000000101', true);
do $recovery$
declare
  v_receipt_id uuid;
begin
  v_receipt_id := public.sync_offline_receipt('sync-interrupted-053');
  if v_receipt_id is null or not exists (
    select 1 from public.offline_queue
    where idempotency_key = 'sync-interrupted-053'
      and status = 'Synced'
      and sync_attempts = 2
      and server_record_id = v_receipt_id
      and last_error is null
  ) then
    raise exception 'FAIL interrupted synchronization did not recover from Syncing state';
  end if;
  insert into pg_temp.offline_sync_results values
    ('Interrupted synchronization recovery', true, 'A stale Syncing operation retried and completed with its original payload.');
end
$recovery$;
reset role;

select test_name, passed, details
from pg_temp.offline_sync_results
order by test_name;
rollback;
