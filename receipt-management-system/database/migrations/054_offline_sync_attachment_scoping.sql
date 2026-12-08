-- RMS 054: bind queued receipt attachments to their receipt and authorize safe pre-create uploads.

alter table public.offline_queue
  add column if not exists created_by uuid;

alter table public.offline_queue
  alter column created_by set default auth.uid();

create or replace function public.guard_receipt_sync_attachment_paths()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_receipt_id uuid;
  v_attachment jsonb;
  v_pending jsonb;
  v_path text;
  v_prefix text;
  v_operation text;
  v_pending_paths jsonb;
  v_seen_paths text[] := '{}'::text[];
begin
  if tg_op = 'UPDATE'
     and new.payload is not distinct from old.payload
     and new.entity_type is not distinct from old.entity_type
     and new.company_id is not distinct from old.company_id
     and new.created_by is not distinct from old.created_by
     and new.idempotency_key is not distinct from old.idempotency_key then
    return new;
  end if;
  if new.entity_type <> 'receipt' then
    return new;
  end if;

  if auth.uid() is null
     or new.created_by is distinct from auth.uid()
     or new.company_id is distinct from public.current_company_id() then
    raise exception 'A receipt synchronization operation must belong to the authenticated user and company.';
  end if;

  if new.payload ? 'pending_attachment_paths'
     and jsonb_typeof(new.payload->'pending_attachment_paths') is distinct from 'array' then
    raise exception 'Pending attachment paths must be an array.';
  end if;
  v_pending_paths := coalesce(new.payload->'pending_attachment_paths', '[]'::jsonb);

  v_operation := lower(coalesce(
    nullif(btrim(new.payload->>'operation'), ''),
    case when new.payload ? 'id' then 'update' else 'create' end
  ));
  if v_operation not in ('create', 'update') then
    raise exception 'Receipt synchronization metadata must identify a create or update operation.';
  end if;

  if tg_op = 'INSERT' and exists (
    select 1
    from public.offline_queue q
    where q.company_id = new.company_id
      and q.idempotency_key = new.idempotency_key
      and q.entity_type = new.entity_type
      and q.payload = new.payload
      and (
        q.created_by = auth.uid()
        or (q.created_by is null and jsonb_array_length(v_pending_paths) = 0)
      )
  ) then
    return new;
  end if;

  if nullif(btrim(new.payload->>'id'), '') is null then
    if v_operation <> 'create'
       or jsonb_array_length(v_pending_paths) > 0
       or (jsonb_typeof(new.payload->'attachments') = 'array'
           and jsonb_array_length(new.payload->'attachments') > 0) then
      raise exception 'Receipt synchronization metadata must include a valid receipt ID.';
    end if;
    return new;
  end if;

  begin
    v_receipt_id := nullif(btrim(new.payload->>'id'), '')::uuid;
  exception when invalid_text_representation then
    raise exception 'Receipt synchronization metadata must include a valid receipt ID.';
  end;
  if v_receipt_id is null then
    raise exception 'Receipt synchronization metadata must include a valid receipt ID.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_receipt_id::text, 0));
  if v_operation = 'create' then
    if exists (select 1 from public.receipts r where r.id = v_receipt_id) then
      raise exception 'A receipt with this ID already exists.';
    end if;
    if exists (
      select 1
      from public.offline_queue q
      where q.entity_type = 'receipt'
        and q.payload->>'operation' = 'create'
        and q.payload->>'id' = v_receipt_id::text
        and q.status in ('Queued', 'Syncing', 'Failed')
        and (q.company_id, q.idempotency_key) is distinct from (new.company_id, new.idempotency_key)
    ) then
      raise exception 'This receipt ID is already reserved by another synchronization operation.';
    end if;
  elsif exists (
    select 1
    from public.receipts r
    where r.id = v_receipt_id
      and r.company_id is distinct from new.company_id
  ) and jsonb_array_length(v_pending_paths) > 0 then
    raise exception 'The receipt belongs to a different company.';
  end if;

  if jsonb_typeof(new.payload->'attachments') is distinct from 'array' then
    if jsonb_array_length(v_pending_paths) > 0 then
      raise exception 'Pending attachment paths must match receipt attachment metadata.';
    end if;
    return new;
  end if;

  v_prefix := v_receipt_id::text || '/';

  for v_attachment in
    select value from jsonb_array_elements(new.payload->'attachments')
  loop
    v_path := nullif(v_attachment->>'storage_path', '');
    if v_path is null
       or left(v_path, length(v_prefix)) <> v_prefix
       or substring(v_path from length(v_prefix) + 1) = ''
       or v_path !~ '^[A-Za-z0-9._/-]+$'
       or v_path ~ '(^|/)\.\.?(/|$)' then
      raise exception 'Each receipt attachment must use a safe path scoped to its receipt.';
    end if;
  end loop;

  for v_pending in
    select value from jsonb_array_elements(v_pending_paths)
  loop
    if jsonb_typeof(v_pending) <> 'string' then
      raise exception 'Pending attachment paths must be strings.';
    end if;
    v_path := v_pending #>> '{}';
    if v_path is null
       or left(v_path, length(v_prefix)) <> v_prefix
       or substring(v_path from length(v_prefix) + 1) = ''
       or v_path !~ '^[A-Za-z0-9._/-]+$'
       or v_path ~ '(^|/)\.\.?(/|$)'
       or v_path = any(v_seen_paths)
       or not exists (
         select 1
         from jsonb_array_elements(new.payload->'attachments') attachment(value)
         where attachment.value->>'storage_path' = v_path
       ) then
      raise exception 'Each pending attachment must match one unique, safe receipt attachment path.';
    end if;

    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_path, 0));
    if exists (
      select 1 from storage.objects o
      where o.bucket_id = 'receipts' and o.name = v_path
    ) or exists (
      select 1
      from public.offline_queue q
      cross join lateral jsonb_array_elements_text(
        coalesce(q.payload->'pending_attachment_paths', '[]'::jsonb)
      ) pending(path)
      where q.entity_type = 'receipt'
        and q.status in ('Queued', 'Syncing', 'Failed')
        and pending.path = v_path
        and (q.company_id, q.idempotency_key) is distinct from (new.company_id, new.idempotency_key)
    ) then
      raise exception 'This attachment path is already in use.';
    end if;
    v_seen_paths := array_append(v_seen_paths, v_path);
  end loop;
  return new;
end
$$;

revoke all on function public.guard_receipt_sync_attachment_paths() from public, anon;
grant execute on function public.guard_receipt_sync_attachment_paths() to authenticated;

drop trigger if exists offline_queue_receipt_attachment_paths_insert on public.offline_queue;
create trigger offline_queue_receipt_attachment_paths_insert
before insert on public.offline_queue
for each row execute function public.guard_receipt_sync_attachment_paths();

drop trigger if exists offline_queue_receipt_attachment_paths_update on public.offline_queue;
create trigger offline_queue_receipt_attachment_paths_update
before update of entity_type, payload, company_id, created_by, idempotency_key
on public.offline_queue
for each row execute function public.guard_receipt_sync_attachment_paths();

create or replace function public.is_pending_receipt_sync_attachment(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.is_active_user()
    and exists (
      select 1
      from public.offline_queue q
      cross join lateral jsonb_array_elements(
        case
          when jsonb_typeof(q.payload->'attachments') = 'array' then q.payload->'attachments'
          else '[]'::jsonb
        end
      ) attachment(value)
      where q.company_id = public.current_company_id()
        and q.created_by = auth.uid()
        and q.entity_type = 'receipt'
        and q.status in ('Queued', 'Syncing', 'Failed')
        and q.payload->>'id' = split_part(p_object_name, '/', 1)
        and coalesce(q.payload->'pending_attachment_paths', '[]'::jsonb)
          @> jsonb_build_array(p_object_name)
        and attachment.value->>'storage_path' = p_object_name
    )
$$;

revoke all on function public.is_pending_receipt_sync_attachment(text) from public, anon;
grant execute on function public.is_pending_receipt_sync_attachment(text) to authenticated;

drop policy if exists receipts_files_read on storage.objects;
drop policy if exists receipts_files_insert on storage.objects;
drop policy if exists receipts_files_update on storage.objects;
create policy receipts_files_read on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and public.is_active_user() and (
    public.is_creator()
    or exists (
      select 1 from public.receipts r
      where r.id::text = split_part(storage.objects.name, '/', 1)
        and r.company_id = public.current_company_id()
    )
    or exists (
      select 1 from public.project_billings b
      where b.id::text = split_part(storage.objects.name, '/', 1)
        and b.company_id = public.current_company_id()
    )
    or public.is_pending_receipt_sync_attachment(storage.objects.name)
  ));
create policy receipts_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and public.is_active_user() and (
    public.is_creator()
    or exists (
      select 1 from public.receipts r
      where r.id::text = split_part(storage.objects.name, '/', 1)
        and r.company_id = public.current_company_id()
    )
    or exists (
      select 1 from public.project_billings b
      where b.id::text = split_part(storage.objects.name, '/', 1)
        and b.company_id = public.current_company_id()
    )
    or public.is_pending_receipt_sync_attachment(storage.objects.name)
  ));
create policy receipts_files_update on storage.objects for update to authenticated
  using (bucket_id = 'receipts' and public.is_active_user() and (
    public.is_creator()
    or (public.is_admin() and exists (
      select 1 from public.receipts r
      where r.id::text = split_part(storage.objects.name, '/', 1)
        and r.company_id = public.current_company_id()
    ))
    or (public.is_admin() and exists (
      select 1 from public.project_billings b
      where b.id::text = split_part(storage.objects.name, '/', 1)
        and b.company_id = public.current_company_id()
    ))
    or public.is_pending_receipt_sync_attachment(storage.objects.name)
  ))
  with check (bucket_id = 'receipts' and public.is_active_user() and (
    public.is_creator()
    or (public.is_admin() and exists (
      select 1 from public.receipts r
      where r.id::text = split_part(storage.objects.name, '/', 1)
        and r.company_id = public.current_company_id()
    ))
    or (public.is_admin() and exists (
      select 1 from public.project_billings b
      where b.id::text = split_part(storage.objects.name, '/', 1)
        and b.company_id = public.current_company_id()
    ))
    or public.is_pending_receipt_sync_attachment(storage.objects.name)
  ));
