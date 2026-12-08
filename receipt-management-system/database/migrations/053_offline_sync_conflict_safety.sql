-- RMS 053: make offline receipt synchronization conflict-aware and versioned.

alter table public.receipts
  add column if not exists sync_version bigint not null default 1;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'receipts_sync_version_positive'
      and conrelid = 'public.receipts'::regclass
  ) then
    alter table public.receipts
      add constraint receipts_sync_version_positive check (sync_version > 0);
  end if;
end
$$;

alter table public.offline_queue
  add column if not exists server_version bigint;

alter table public.offline_queue
  drop constraint if exists offline_queue_status_check,
  add constraint offline_queue_status_check
    check (status in ('Queued','Syncing','Synced','Failed','Conflict','Cancelled'));

update public.offline_queue q
set server_version = r.sync_version
from public.receipts r
where q.status = 'Synced'
  and q.server_record_id = r.id
  and q.company_id = r.company_id;

update public.offline_queue q
set status = 'Conflict',
    server_record_id = case
      when exists (
        select 1 from public.receipts r
        where r.id = q.server_record_id and r.company_id = q.company_id
      ) then q.server_record_id
      else null
    end,
    server_version = case
      when exists (
        select 1 from public.receipts r
        where r.id = q.server_record_id and r.company_id = q.company_id
      ) then (
        select r.sync_version from public.receipts r
        where r.id = q.server_record_id and r.company_id = q.company_id
      )
      else null
    end,
    last_error = 'Previous synchronization could not be verified. Review this operation before resubmitting.'
where q.status = 'Synced'
  and (q.server_record_id is null or q.server_version is null);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'offline_queue_server_version_positive'
      and conrelid = 'public.offline_queue'::regclass
  ) then
    alter table public.offline_queue
      add constraint offline_queue_server_version_positive
      check (server_version is null or server_version > 0);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'offline_queue_synced_reference_required'
      and conrelid = 'public.offline_queue'::regclass
  ) then
    alter table public.offline_queue
      add constraint offline_queue_synced_reference_required
      check (status <> 'Synced' or (server_record_id is not null and server_version is not null));
  end if;
end
$$;

create or replace function public.track_receipt_sync_version()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if row(
    new.company_id, new.receipt_no, new.receipt_date, new.receipt_type, new.supplier_id, new.project_id,
    new.discount, new.vat, new.additional_charges, new.notes, new.payment_method,
    new.ewt_rate, new.classification, new.supplier_tax_classification
  ) is distinct from row(
    old.company_id, old.receipt_no, old.receipt_date, old.receipt_type, old.supplier_id, old.project_id,
    old.discount, old.vat, old.additional_charges, old.notes, old.payment_method,
    old.ewt_rate, old.classification, old.supplier_tax_classification
  ) then
    new.sync_version := old.sync_version + 1;
  end if;
  return new;
end
$$;

drop trigger if exists receipt_sync_version_update on public.receipts;
create trigger receipt_sync_version_update
before update on public.receipts
for each row execute function public.track_receipt_sync_version();

create or replace function public.bump_receipt_sync_version_from_child()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_old_receipt_id uuid;
  v_new_receipt_id uuid;
begin
  if tg_op <> 'INSERT' then v_old_receipt_id := old.receipt_id; end if;
  if tg_op <> 'DELETE' then v_new_receipt_id := new.receipt_id; end if;

  if v_old_receipt_id is not null then
    update public.receipts
    set sync_version = sync_version + 1,
        modified_at = clock_timestamp()
    where id = v_old_receipt_id;
  end if;
  if v_new_receipt_id is not null
     and v_new_receipt_id is distinct from v_old_receipt_id then
    update public.receipts
    set sync_version = sync_version + 1,
        modified_at = clock_timestamp()
    where id = v_new_receipt_id;
  end if;
  return null;
end
$$;

drop trigger if exists receipt_items_sync_version on public.receipt_items;
create trigger receipt_items_sync_version
after insert or update or delete on public.receipt_items
for each row execute function public.bump_receipt_sync_version_from_child();

drop trigger if exists receipt_attachments_sync_version on public.receipt_attachments;
create trigger receipt_attachments_sync_version
after insert or update or delete on public.receipt_attachments
for each row execute function public.bump_receipt_sync_version_from_child();

create or replace function public.guard_offline_queue_status_transition()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.status = old.status then return new; end if;

  if old.status = 'Queued' and new.status in ('Syncing', 'Cancelled') then return new; end if;
  if old.status = 'Failed' and new.status in ('Syncing', 'Cancelled') then return new; end if;
  if old.status = 'Syncing' and new.status in ('Syncing', 'Synced', 'Failed', 'Conflict') then return new; end if;

  raise exception 'Invalid offline queue status transition.';
end
$$;

drop trigger if exists offline_queue_status_transition on public.offline_queue;
create trigger offline_queue_status_transition
before update of status on public.offline_queue
for each row execute function public.guard_offline_queue_status_transition();

create or replace function public.receipt_sync_payload_matches(
  p_payload jsonb,
  p_receipt_id uuid
) returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.receipts r
    where r.id = p_receipt_id
      and r.receipt_no = btrim(coalesce(p_payload->>'receipt_no', ''))
      and r.receipt_date = nullif(p_payload->>'receipt_date', '')::date
      and r.receipt_type = coalesce(nullif(p_payload->>'receipt_type', ''), 'official_receipt')::public.receipt_type
      and r.supplier_id = nullif(p_payload->>'supplier_id', '')::uuid
      and r.project_id is not distinct from nullif(p_payload->>'project_id', '')::uuid
      and r.discount = coalesce(nullif(p_payload->>'discount', '')::numeric, 0)
      and r.vat = coalesce(nullif(p_payload->>'vat', '')::numeric, 0)
      and r.additional_charges = coalesce(nullif(p_payload->>'additional_charges', '')::numeric, 0)
      and r.notes = coalesce(p_payload->>'notes', '')
      and r.payment_method = coalesce(nullif(p_payload->>'payment_method', ''), 'Cash')
      and r.ewt_rate = coalesce(nullif(p_payload->>'ewt_rate', '')::numeric, 0)
      and r.classification = upper(btrim(coalesce(nullif(p_payload->>'classification', ''), 'UNCLASSIFIED')))
      and r.supplier_tax_classification = upper(btrim(coalesce(
        nullif(p_payload->>'supplier_tax_classification', ''), 'UNCLASSIFIED'
      )))
      and coalesce((
        select jsonb_agg(jsonb_build_object(
          'description', i.description, 'quantity', i.quantity,
          'unit', coalesce(i.unit, 'pc'), 'unit_price', i.unit_price
        ) order by i.line_no)
        from public.receipt_items i
        where i.receipt_id = r.id
      ), '[]'::jsonb) = coalesce((
        select jsonb_agg(jsonb_build_object(
          'description', btrim(coalesce(item.value->>'description', '')),
          'quantity', (item.value->>'quantity')::numeric,
          'unit', coalesce(nullif(btrim(item.value->>'unit'), ''), 'pc'),
          'unit_price', (item.value->>'unit_price')::numeric
        ) order by item.ordinality)
        from jsonb_array_elements(coalesce(p_payload->'items', '[]'::jsonb))
          with ordinality as item(value, ordinality)
      ), '[]'::jsonb)
      and coalesce((
        select jsonb_agg(jsonb_build_object('file_name', a.file_name, 'storage_path', a.storage_path)
          order by a.file_name, a.storage_path)
        from public.receipt_attachments a
        where a.receipt_id = r.id
      ), '[]'::jsonb) = coalesce((
        select jsonb_agg(jsonb_build_object(
          'file_name', item.value->>'file_name',
          'storage_path', item.value->>'storage_path'
        ) order by item.value->>'file_name', item.value->>'storage_path')
        from jsonb_array_elements(coalesce(p_payload->'attachments', '[]'::jsonb)) item(value)
      ), '[]'::jsonb)
  )
$$;

revoke all on function public.receipt_sync_payload_matches(jsonb, uuid)
  from public, anon, authenticated;

create or replace function public.enqueue_offline_operation(
  p_idempotency_key text,
  p_entity_type text,
  p_payload jsonb
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
  v_company_id uuid := public.current_company_id();
begin
  if not public.is_active_user() then raise exception 'An active account is required.'; end if;
  if v_company_id is null then raise exception 'A company is required.'; end if;
  if p_idempotency_key is null or char_length(btrim(p_idempotency_key)) = 0
     or char_length(p_idempotency_key) > 200 then
    raise exception 'A valid synchronization idempotency key is required.';
  end if;
  if p_entity_type is null or char_length(btrim(p_entity_type)) = 0
     or char_length(p_entity_type) > 100 then
    raise exception 'A valid synchronization entity type is required.';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Synchronization payload must be a JSON object.';
  end if;

  insert into public.offline_queue(
    company_id, idempotency_key, entity_type, payload, payload_hash, status
  )
  values (
    v_company_id, btrim(p_idempotency_key), btrim(p_entity_type),
    p_payload, md5(p_payload::text), 'Queued'
  )
  on conflict (company_id, idempotency_key) do nothing
  returning id into v_id;

  if v_id is null then
    select q.id into v_id
    from public.offline_queue q
    where q.company_id = v_company_id
      and q.idempotency_key = btrim(p_idempotency_key)
      and q.payload = p_payload;

    if v_id is null then
      raise exception 'This idempotency key was already used with a different payload.';
    end if;
  end if;

  return v_id;
end
$$;

revoke all on function public.enqueue_offline_operation(text, text, jsonb)
  from public, anon;
grant execute on function public.enqueue_offline_operation(text, text, jsonb)
  to authenticated;

create or replace function public.sync_offline_receipt(
  p_idempotency_key text
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_entry public.offline_queue%rowtype;
  v_receipt public.receipts%rowtype;
  v_supplier_tin text;
  v_company_id uuid := public.current_company_id();
  v_receipt_id uuid;
  v_operation text;
  v_expected_version bigint;
  v_error text;
  v_sqlstate text;
  v_payload_matches boolean;
begin
  if not public.is_active_user() then raise exception 'An active account is required.'; end if;
  if v_company_id is null then raise exception 'A company is required.'; end if;
  if p_idempotency_key is null or char_length(btrim(p_idempotency_key)) = 0 then
    raise exception 'A valid synchronization idempotency key is required.';
  end if;

  select q.*
  into v_entry
  from public.offline_queue q
  where q.company_id = v_company_id
    and q.idempotency_key = btrim(p_idempotency_key)
  for update;

  if not found then raise exception 'Synchronization operation was not found.'; end if;
  if v_entry.entity_type <> 'receipt' then
    raise exception 'This synchronization operation is not a receipt.';
  end if;
  if v_entry.status = 'Synced' then
    if v_entry.server_record_id is null or v_entry.server_version is null then
      raise exception 'The prior synchronization result is incomplete. Review this operation.';
    end if;
    return v_entry.server_record_id;
  end if;
  if v_entry.status in ('Conflict', 'Cancelled') then return null; end if;
  if v_entry.status not in ('Queued', 'Failed', 'Syncing') then
    raise exception 'This synchronization operation cannot be retried.';
  end if;

  update public.offline_queue
  set status = 'Syncing',
      sync_attempts = sync_attempts + 1,
      updated_at = clock_timestamp()
  where id = v_entry.id;

  begin
    if jsonb_typeof(v_entry.payload->'items') is distinct from 'array'
       or jsonb_array_length(v_entry.payload->'items') = 0
       or (v_entry.payload ? 'attachments'
           and jsonb_typeof(v_entry.payload->'attachments') is distinct from 'array') then
      update public.offline_queue
      set status = 'Failed',
          last_error = 'Receipt data is incomplete. Review its items and attachments, then retry.',
          updated_at = clock_timestamp()
      where id = v_entry.id;
      return null;
    end if;

    if jsonb_typeof(v_entry.payload->'attachments') = 'array'
       and exists (
         select 1
         from jsonb_array_elements(v_entry.payload->'attachments') attachment
         where nullif(attachment->>'storage_path', '') is null
           or not exists (
             select 1
             from storage.objects object
             where object.bucket_id = 'receipts'
               and object.name = attachment->>'storage_path'
           )
       ) then
      update public.offline_queue
      set status = 'Failed',
          last_error = 'Required receipt attachments are not available in private storage. Retry after upload.',
          updated_at = clock_timestamp()
      where id = v_entry.id;
      return null;
    end if;

    v_operation := lower(coalesce(
      nullif(v_entry.payload->>'operation', ''),
      case when v_entry.payload ? 'id' then 'update' else 'create' end
    ));

    if v_operation = 'update' then
      if nullif(v_entry.payload->>'id', '') is null then
        update public.offline_queue
        set status = 'Conflict',
            last_error = 'An offline receipt update is missing its stable receipt ID.',
            updated_at = clock_timestamp()
        where id = v_entry.id;
        return null;
      end if;

      v_receipt_id := (v_entry.payload->>'id')::uuid;
      select r.* into v_receipt
      from public.receipts r
      where r.id = v_receipt_id
        and r.company_id = v_company_id
      for update;

      if not found then
        update public.offline_queue
        set status = 'Conflict',
            server_record_id = null,
            server_version = null,
            last_error = 'The target receipt is unavailable in this company; review before resubmitting.',
            updated_at = clock_timestamp()
        where id = v_entry.id;
        return null;
      end if;

      if public.receipt_sync_payload_matches(v_entry.payload, v_receipt.id) then
        update public.offline_queue
        set status = 'Synced',
            synced_at = clock_timestamp(),
            server_record_id = v_receipt.id,
            server_version = v_receipt.sync_version,
            last_error = null,
            updated_at = clock_timestamp()
        where id = v_entry.id;
        return v_receipt.id;
      end if;

      if coalesce(v_entry.payload->>'expected_version', '') !~ '^[1-9][0-9]*$' then
        update public.offline_queue
        set status = 'Conflict',
            server_record_id = v_receipt.id,
            server_version = v_receipt.sync_version,
            last_error = 'The offline update has no valid last-known receipt version. Refresh and review it.',
            updated_at = clock_timestamp()
        where id = v_entry.id;
        return null;
      end if;
      v_expected_version := (v_entry.payload->>'expected_version')::bigint;

      if v_receipt.sync_version <> v_expected_version then
        update public.offline_queue
        set status = 'Conflict',
            server_record_id = v_receipt.id,
            server_version = v_receipt.sync_version,
            last_error = 'The receipt changed on the server. Review the current record before resubmitting.',
            updated_at = clock_timestamp()
        where id = v_entry.id;
        return null;
      end if;

      if exists (select 1 from public.invoice_payments p where p.receipt_id = v_receipt.id) then
        update public.offline_queue
        set status = 'Conflict',
            server_record_id = v_receipt.id,
            server_version = v_receipt.sync_version,
            last_error = 'This receipt has payment history and cannot be changed through offline synchronization.',
            updated_at = clock_timestamp()
        where id = v_entry.id;
        return null;
      end if;

      v_receipt_id := public.save_receipt(v_entry.payload);
    elsif v_operation = 'create' then
      if nullif(v_entry.payload->>'receipt_no', '') is null
         or nullif(v_entry.payload->>'supplier_id', '') is null then
        update public.offline_queue
        set status = 'Failed',
            last_error = 'Receipt number and supplier are required. Correct the record and retry.',
            updated_at = clock_timestamp()
        where id = v_entry.id;
        return null;
      end if;

      select lower(btrim(s.tin)) into v_supplier_tin
      from public.suppliers s
      where s.id = (v_entry.payload->>'supplier_id')::uuid
        and s.company_id = v_company_id;
      if v_supplier_tin is null then
        update public.offline_queue
        set status = 'Failed',
            last_error = 'The selected supplier is unavailable in this company. Review and retry.',
            updated_at = clock_timestamp()
        where id = v_entry.id;
        return null;
      end if;

      perform pg_advisory_xact_lock(
        hashtext(v_company_id::text),
        hashtext(v_supplier_tin || ':' || lower(btrim(v_entry.payload->>'receipt_no')))
      );

      select r.* into v_receipt
      from public.receipts r
      join public.suppliers s on s.id = r.supplier_id
      where r.company_id = v_company_id
        and lower(btrim(r.receipt_no)) = lower(btrim(v_entry.payload->>'receipt_no'))
        and lower(btrim(s.tin)) = v_supplier_tin
      limit 1
      for update of r;

      if found then
        if public.receipt_sync_payload_matches(v_entry.payload, v_receipt.id) then
          update public.offline_queue
          set status = 'Synced',
              synced_at = clock_timestamp(),
              server_record_id = v_receipt.id,
              server_version = v_receipt.sync_version,
              last_error = null,
              updated_at = clock_timestamp()
          where id = v_entry.id;
          return v_receipt.id;
        end if;

        update public.offline_queue
        set status = 'Conflict',
            server_record_id = v_receipt.id,
            server_version = v_receipt.sync_version,
            last_error = 'A receipt with this supplier and number already exists with different details.',
            updated_at = clock_timestamp()
        where id = v_entry.id;
        return null;
      end if;

      if nullif(v_entry.payload->>'id', '') is not null
         and exists (
           select 1 from public.receipts r
           where r.id = (v_entry.payload->>'id')::uuid
         ) then
        update public.offline_queue
        set status = 'Conflict',
            server_record_id = null,
            server_version = null,
            last_error = 'The requested receipt ID is already in use or unavailable. Review before resubmitting.',
            updated_at = clock_timestamp()
        where id = v_entry.id;
        return null;
      end if;

      v_receipt_id := public.save_receipt(v_entry.payload);
    else
      update public.offline_queue
      set status = 'Failed',
          last_error = 'The receipt operation is invalid. Correct it and retry.',
          updated_at = clock_timestamp()
      where id = v_entry.id;
      return null;
    end if;
  exception when others then
    get stacked diagnostics
      v_error = message_text,
      v_sqlstate = returned_sqlstate;

    if v_operation = 'create'
       and (v_sqlstate = '23505' or lower(v_error) like 'duplicate receipt:%')
       and nullif(v_entry.payload->>'supplier_id', '') is not null then
      select r.* into v_receipt
      from public.receipts r
      join public.suppliers s on s.id = r.supplier_id
      where r.company_id = v_company_id
        and lower(btrim(r.receipt_no)) = lower(btrim(v_entry.payload->>'receipt_no'))
        and lower(btrim(s.tin)) = (
          select lower(btrim(supplier.tin))
          from public.suppliers supplier
          where supplier.id = (v_entry.payload->>'supplier_id')::uuid
            and supplier.company_id = v_company_id
        )
      limit 1
      for update of r;

      if found then
        begin
          v_payload_matches := public.receipt_sync_payload_matches(v_entry.payload, v_receipt.id);
        exception when others then
          v_payload_matches := false;
        end;

        if v_payload_matches then
          update public.offline_queue
          set status = 'Synced',
              synced_at = clock_timestamp(),
              server_record_id = v_receipt.id,
              server_version = v_receipt.sync_version,
              last_error = null,
              updated_at = clock_timestamp()
          where id = v_entry.id;
          return v_receipt.id;
        end if;

        update public.offline_queue
        set status = 'Conflict',
            server_record_id = v_receipt.id,
            server_version = v_receipt.sync_version,
            last_error = 'A receipt with this supplier and number was saved with different details.',
            updated_at = clock_timestamp()
        where id = v_entry.id;
        return null;
      end if;
    end if;

    if v_operation = 'update' and v_receipt.id is not null then
      update public.offline_queue
      set status = 'Conflict',
          server_record_id = v_receipt.id,
          server_version = v_receipt.sync_version,
          last_error = 'The receipt could not be updated without a conflict. Review the current record.',
          updated_at = clock_timestamp()
      where id = v_entry.id;
      return null;
    end if;

    if v_sqlstate = '23505' or lower(v_error) like 'duplicate receipt:%' then
      update public.offline_queue
      set status = 'Conflict',
          last_error = 'A receipt with conflicting unique details already exists. Review before resubmitting.',
          updated_at = clock_timestamp()
      where id = v_entry.id;
      return null;
    end if;

    update public.offline_queue
    set status = 'Failed',
        last_error = 'Receipt synchronization did not complete. Review the data and retry.',
        updated_at = clock_timestamp()
    where id = v_entry.id;
    return null;
  end;

  select r.sync_version into v_expected_version
  from public.receipts r
  where r.id = v_receipt_id
    and r.company_id = v_company_id;
  if v_expected_version is null then
    update public.offline_queue
    set status = 'Failed',
        last_error = 'The saved receipt could not be verified in this company. Retry after review.',
        updated_at = clock_timestamp()
    where id = v_entry.id;
    return null;
  end if;

  update public.offline_queue
  set status = 'Synced',
      synced_at = clock_timestamp(),
      server_record_id = v_receipt_id,
      server_version = v_expected_version,
      last_error = null,
      updated_at = clock_timestamp()
  where id = v_entry.id;

  return v_receipt_id;
end
$$;

revoke all on function public.sync_offline_receipt(text)
  from public, anon;
grant execute on function public.sync_offline_receipt(text)
  to authenticated;
