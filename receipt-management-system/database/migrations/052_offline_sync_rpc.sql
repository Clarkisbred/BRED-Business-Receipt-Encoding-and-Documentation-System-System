-- RMS 052: atomic, idempotent cloud synchronization for queued local operations.

create extension if not exists pgcrypto;

alter table public.offline_queue
  add column if not exists payload_hash text,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists offline_queue_status_updated_idx
  on public.offline_queue(status, updated_at);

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
  v_hash text;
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

  v_hash := md5(p_payload::text);

  insert into public.offline_queue(
    company_id, idempotency_key, entity_type, payload, payload_hash, status
  )
  values (
    v_company_id, btrim(p_idempotency_key), btrim(p_entity_type),
    p_payload, v_hash, 'Queued'
  )
  on conflict (company_id, idempotency_key) do update
  set payload = public.offline_queue.payload
  where public.offline_queue.payload_hash = v_hash
  returning id into v_id;

  if v_id is null then
    select id into v_id
    from public.offline_queue
    where company_id = v_company_id
      and idempotency_key = btrim(p_idempotency_key);
    if exists (
      select 1
      from public.offline_queue
      where company_id = v_company_id
        and idempotency_key = btrim(p_idempotency_key)
        and payload_hash is distinct from v_hash
    ) then
      raise exception 'This idempotency key was already used with a different payload.';
    end if;
  end if;

  update public.offline_queue
  set updated_at = clock_timestamp()
  where id = v_id;

  return v_id;
end;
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
  v_receipt_id uuid;
begin
  if not public.is_active_user() then raise exception 'An active account is required.'; end if;
  if p_idempotency_key is null or char_length(btrim(p_idempotency_key)) = 0 then
    raise exception 'A valid synchronization idempotency key is required.';
  end if;

  select *
  into v_entry
  from public.offline_queue
  where company_id = public.current_company_id()
    and idempotency_key = btrim(p_idempotency_key)
  for update;

  if not found then raise exception 'Synchronization operation was not found.'; end if;
  if v_entry.entity_type <> 'receipt' then
    raise exception 'This synchronization operation is not a receipt.';
  end if;
  if v_entry.status = 'Synced' and v_entry.server_record_id is not null then
    return v_entry.server_record_id;
  end if;

  update public.offline_queue
  set status = 'Syncing',
      sync_attempts = sync_attempts + 1,
      last_error = null,
      updated_at = clock_timestamp()
  where id = v_entry.id;

  begin
    if jsonb_typeof(v_entry.payload->'attachments') = 'array' then
      if exists (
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
        raise exception 'Every attachment must be uploaded to the private receipts bucket first.';
      end if;
    end if;

    if v_entry.payload ? 'id' and nullif(v_entry.payload->>'id', '') is not null then
      v_receipt_id := nullif(v_entry.payload->>'id', '')::uuid;
    else
      select r.id
      into v_receipt_id
      from public.receipts r
      join public.suppliers s on s.id = r.supplier_id
      where r.company_id = v_entry.company_id
        and r.supplier_id = nullif(v_entry.payload->>'supplier_id', '')::uuid
        and lower(btrim(r.receipt_no)) = lower(btrim(v_entry.payload->>'receipt_no'))
      limit 1;
    end if;

    if v_receipt_id is null then
      v_receipt_id := public.save_receipt(v_entry.payload);
    else
      null;
    end if;
  exception when others then
    update public.offline_queue
    set status = 'Failed',
        last_error = left(sqlerrm, 500),
        updated_at = clock_timestamp()
    where id = v_entry.id;
    return null;
  end;

  update public.offline_queue
  set status = 'Synced',
      synced_at = clock_timestamp(),
      server_record_id = v_receipt_id,
      last_error = null,
      updated_at = clock_timestamp()
  where id = v_entry.id;

  return v_receipt_id;
end;
$$;

revoke all on function public.sync_offline_receipt(text)
  from public, anon;
grant execute on function public.sync_offline_receipt(text)
  to authenticated;
