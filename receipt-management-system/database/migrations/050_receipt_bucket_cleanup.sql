-- Receipt objects are removed only by the server-side cleanup worker through
-- the Storage API. The database functions below only identify and audit them.
create extension if not exists pgcrypto;

create table public.receipt_storage_cleanup_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  grace_days integer not null check (grace_days between 30 and 3650),
  batch_limit integer not null check (batch_limit between 1 and 100),
  dry_run boolean not null,
  status text not null check (status in ('running', 'completed', 'failed')),
  candidate_count integer not null default 0 check (candidate_count >= 0),
  deleted_count integer not null default 0 check (deleted_count >= 0),
  skipped_count integer not null default 0 check (skipped_count >= 0),
  failure_code text
);

create table public.receipt_storage_cleanup_items (
  run_id uuid not null references public.receipt_storage_cleanup_runs(id) on delete cascade,
  object_path_hash text not null check (object_path_hash ~ '^[0-9a-f]{64}$'),
  outcome text not null check (outcome in ('candidate', 'deleted', 'skipped')),
  skip_reason text,
  recorded_at timestamptz not null default now(),
  primary key (run_id, object_path_hash),
  check ((outcome = 'skipped') = (skip_reason is not null))
);

create table public.receipt_storage_cleanup_claims (
  object_name text primary key,
  run_id uuid not null references public.receipt_storage_cleanup_runs(id) on delete cascade,
  expires_at timestamptz not null
);

create index receipt_storage_cleanup_runs_started_idx
  on public.receipt_storage_cleanup_runs(started_at desc);

alter table public.receipt_storage_cleanup_runs enable row level security;
alter table public.receipt_storage_cleanup_items enable row level security;
alter table public.receipt_storage_cleanup_claims enable row level security;
revoke all on public.receipt_storage_cleanup_runs, public.receipt_storage_cleanup_items,
  public.receipt_storage_cleanup_claims
  from public, anon, authenticated;

create or replace function public.guard_receipt_storage_cleanup_claim()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_new_row text := pg_catalog.to_jsonb(new)::text;
begin
  -- The shared lock orders attachment writes against the cleanup worker's
  -- short exclusive recheck-and-claim transaction.
  perform pg_catalog.pg_advisory_xact_lock_shared(18473, 49001);

  if exists (
    select 1
    from public.receipt_storage_cleanup_claims c
    where c.expires_at > clock_timestamp()
      and pg_catalog.strpos(v_new_row, pg_catalog.to_jsonb(c.object_name)::text) > 0
  ) then
    raise exception 'This Storage object is being cleaned up; retry the attachment operation.';
  end if;

  return new;
end;
$$;

do $$
declare
  v_relation record;
begin
  for v_relation in
    select n.nspname, c.relname
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and c.relname not in (
        'receipt_storage_cleanup_runs',
        'receipt_storage_cleanup_items',
        'receipt_storage_cleanup_claims'
      )
      and not exists (select 1 from pg_catalog.pg_inherits i where i.inhrelid = c.oid)
  loop
    execute pg_catalog.format(
      'create trigger guard_receipt_storage_cleanup_claim before insert or update on %I.%I for each row execute function public.guard_receipt_storage_cleanup_claim()',
      v_relation.nspname,
      v_relation.relname
    );
  end loop;
end;
$$;

create or replace function public.receipt_storage_cleanup_path_referenced(p_object_name text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_relation record;
  v_found boolean;
  v_json_path text := pg_catalog.to_jsonb(p_object_name)::text;
begin
  if p_object_name is null or p_object_name = '' then
    return null;
  end if;

  -- Search every persisted public table and view, not only today's named
  -- attachment columns. Exact JSON-string matching covers text and JSON data;
  -- any scan error is uncertainty and therefore prevents deletion.
  for v_relation in
    select n.nspname, c.relname
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p', 'v', 'm')
      and c.relname not in (
        'receipt_storage_cleanup_runs',
        'receipt_storage_cleanup_items',
        'receipt_storage_cleanup_claims'
      )
  loop
    begin
      execute pg_catalog.format(
        'select exists (select 1 from %I.%I as row_data where pg_catalog.strpos(pg_catalog.to_jsonb(row_data)::text, $1) > 0)',
        v_relation.nspname,
        v_relation.relname
      )
      into v_found
      using v_json_path;
    exception when others then
      return null;
    end;

    if v_found then
      return true;
    end if;
  end loop;

  return false;
exception when others then
  return null;
end;
$$;

create or replace function public.begin_receipt_storage_cleanup(
  p_grace_days integer default 30,
  p_batch_limit integer default 100,
  p_dry_run boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions, storage
as $$
declare
  v_run_id uuid;
  v_started_at timestamptz := clock_timestamp();
  v_cutoff timestamptz;
  v_object record;
  v_referenced boolean;
  v_path_hash text;
  v_candidates jsonb := '[]'::jsonb;
  v_verified_candidates jsonb := '[]'::jsonb;
  v_candidate_hashes jsonb := '[]'::jsonb;
  v_verified_hashes jsonb := '[]'::jsonb;
  v_candidate_count integer := 0;
  v_skipped_count integer := 0;
  v_verified_count integer := 0;
begin
  if p_grace_days is null or p_grace_days < 30 or p_grace_days > 3650 then
    raise exception 'Grace period must be between 30 and 3650 days.';
  end if;
  if p_batch_limit is null or p_batch_limit < 1 or p_batch_limit > 100 then
    raise exception 'Batch limit must be between 1 and 100 objects.';
  end if;
  if p_dry_run is null then
    raise exception 'Dry-run mode must be explicitly true or false.';
  end if;

  v_cutoff := v_started_at - pg_catalog.make_interval(days => p_grace_days);
  insert into public.receipt_storage_cleanup_runs(
    id, started_at, grace_days, batch_limit, dry_run, status
  )
  values (
    gen_random_uuid(), v_started_at, p_grace_days, p_batch_limit, p_dry_run, 'running'
  )
  returning id into v_run_id;

  begin
    for v_object in
      select o.name, o.created_at
      from storage.objects o
      where o.bucket_id = 'receipts'
        and (o.created_at is null or o.created_at < v_cutoff)
      order by o.created_at asc nulls first, o.name
    loop
      v_path_hash := pg_catalog.encode(digest(v_object.name, 'sha256'), 'hex');

      if v_object.created_at is null then
        insert into public.receipt_storage_cleanup_items(
          run_id, object_path_hash, outcome, skip_reason
        ) values (v_run_id, v_path_hash, 'skipped', 'missing_created_at');
        v_skipped_count := v_skipped_count + 1;
        continue;
      end if;

      v_referenced := public.receipt_storage_cleanup_path_referenced(v_object.name);
      if v_referenced is distinct from false then
        insert into public.receipt_storage_cleanup_items(
          run_id, object_path_hash, outcome, skip_reason
        ) values (
          v_run_id,
          v_path_hash,
          'skipped',
          case when v_referenced then 'referenced' else 'reference_check_uncertain' end
        );
        v_skipped_count := v_skipped_count + 1;
        continue;
      end if;

      if v_candidate_count >= p_batch_limit then
        exit;
      end if;

      insert into public.receipt_storage_cleanup_items(
        run_id, object_path_hash, outcome
      ) values (v_run_id, v_path_hash, 'candidate');
      v_candidate_count := v_candidate_count + 1;
      v_candidate_hashes := v_candidate_hashes || pg_catalog.jsonb_build_array(v_path_hash);
      if not p_dry_run then
        v_candidates := v_candidates || pg_catalog.jsonb_build_array(v_object.name);
      end if;
    end loop;

    if not p_dry_run and v_candidate_count > 0 then
      perform pg_catalog.pg_advisory_xact_lock(18473, 49001);
      for v_object in
        select candidate.value #>> '{}' as name
        from pg_catalog.jsonb_array_elements(v_candidates) as candidate(value)
      loop
        v_path_hash := pg_catalog.encode(digest(v_object.name, 'sha256'), 'hex');
        v_referenced := public.receipt_storage_cleanup_path_referenced(v_object.name);
        if v_referenced is distinct from false then
          update public.receipt_storage_cleanup_items
          set outcome = 'skipped',
              skip_reason = case
                when v_referenced then 'referenced_at_claim'
                else 'reference_check_uncertain'
              end
          where run_id = v_run_id and object_path_hash = v_path_hash and outcome = 'candidate';
          v_skipped_count := v_skipped_count + 1;
          continue;
        end if;

        if exists (
          select 1 from public.receipt_storage_cleanup_claims
          where object_name = v_object.name and expires_at > clock_timestamp()
        ) then
          update public.receipt_storage_cleanup_items
          set outcome = 'skipped', skip_reason = 'already_claimed'
          where run_id = v_run_id and object_path_hash = v_path_hash and outcome = 'candidate';
          v_skipped_count := v_skipped_count + 1;
          continue;
        end if;

        insert into public.receipt_storage_cleanup_claims(object_name, run_id, expires_at)
        values (v_object.name, v_run_id, clock_timestamp() + interval '1 hour')
        on conflict (object_name) do update
        set run_id = excluded.run_id, expires_at = excluded.expires_at;
        v_verified_candidates := v_verified_candidates || pg_catalog.jsonb_build_array(v_object.name);
        v_verified_hashes := v_verified_hashes || pg_catalog.jsonb_build_array(v_path_hash);
        v_verified_count := v_verified_count + 1;
      end loop;
      v_candidates := v_verified_candidates;
      v_candidate_hashes := v_verified_hashes;
      v_candidate_count := v_verified_count;
    end if;

    update public.receipt_storage_cleanup_runs
    set candidate_count = v_candidate_count,
        skipped_count = v_skipped_count,
        status = case when p_dry_run or v_candidate_count = 0 then 'completed' else 'running' end,
        completed_at = case when p_dry_run or v_candidate_count = 0 then clock_timestamp() else null end
    where id = v_run_id;
  exception when others then
    update public.receipt_storage_cleanup_runs
    set status = 'failed',
        completed_at = clock_timestamp(),
        skipped_count = 1,
        failure_code = 'inventory_scan_failed'
    where id = v_run_id;
    return pg_catalog.jsonb_build_object(
      'run_id', v_run_id,
      'dry_run', p_dry_run,
      'candidate_count', 0,
      'deleted_count', 0,
      'skipped_count', 1,
      'status', 'failed',
      'failure_code', 'inventory_scan_failed'
    );
  end;

  return pg_catalog.jsonb_build_object(
    'run_id', v_run_id,
    'dry_run', p_dry_run,
    'candidate_count', v_candidate_count,
    'deleted_count', 0,
    'skipped_count', v_skipped_count,
    'status', case when p_dry_run or v_candidate_count = 0 then 'completed' else 'running' end,
    'candidate_hashes', v_candidate_hashes,
    'candidates', v_candidates
  );
end;
$$;

create or replace function public.recheck_receipt_storage_cleanup_candidate(
  p_run_id uuid,
  p_object_name text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, extensions, storage
as $$
declare
  v_run public.receipt_storage_cleanup_runs%rowtype;
  v_item_hash text;
  v_created_at timestamptz;
  v_referenced boolean;
  v_reason text;
begin
  select * into v_run
  from public.receipt_storage_cleanup_runs
  where id = p_run_id and status = 'running' and not dry_run;
  if not found or p_object_name is null then
    return false;
  end if;

  v_item_hash := pg_catalog.encode(digest(p_object_name, 'sha256'), 'hex');
  if not exists (
    select 1
    from public.receipt_storage_cleanup_items
    where run_id = p_run_id and object_path_hash = v_item_hash and outcome = 'candidate'
  ) then
    return false;
  end if;

  update public.receipt_storage_cleanup_claims
  set expires_at = clock_timestamp() + interval '1 hour'
  where object_name = p_object_name
    and run_id = p_run_id
    and expires_at > clock_timestamp();
  if not found then
    v_reason := 'claim_expired';
  end if;

  select o.created_at into v_created_at
  from storage.objects o
  where o.bucket_id = 'receipts' and o.name = p_object_name;

  if v_reason is not null then
    null;
  elsif not found then
    v_reason := 'object_missing';
  elsif v_created_at is null
    or v_created_at >= v_run.started_at - pg_catalog.make_interval(days => v_run.grace_days) then
    v_reason := 'age_check_failed';
  else
    v_referenced := public.receipt_storage_cleanup_path_referenced(p_object_name);
    if v_referenced is true then
      v_reason := 'referenced';
    elsif v_referenced is null then
      v_reason := 'reference_check_uncertain';
    end if;
  end if;

  if v_reason is not null then
    update public.receipt_storage_cleanup_items
    set outcome = 'skipped', skip_reason = v_reason, recorded_at = clock_timestamp()
    where run_id = p_run_id and object_path_hash = v_item_hash and outcome = 'candidate';
    return false;
  end if;

  return true;
exception when others then
  if p_run_id is not null and p_object_name is not null then
    update public.receipt_storage_cleanup_items
    set outcome = 'skipped',
        skip_reason = 'recheck_failed',
        recorded_at = clock_timestamp()
    where run_id = p_run_id
      and object_path_hash = pg_catalog.encode(digest(p_object_name, 'sha256'), 'hex')
      and outcome = 'candidate';
  end if;
  return false;
end;
$$;

create or replace function public.record_receipt_storage_cleanup_result(
  p_run_id uuid,
  p_object_name text,
  p_deleted boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions, storage
as $$
declare
  v_path_hash text;
  v_outcome text;
  v_deleted integer;
  v_skipped integer;
begin
  if p_deleted is null or p_object_name is null then
    raise exception 'Cleanup result is invalid.';
  end if;

  if not exists (
    select 1 from public.receipt_storage_cleanup_runs
    where id = p_run_id and status = 'running' and not dry_run
  ) then
    raise exception 'Cleanup run is unavailable.';
  end if;

  v_path_hash := pg_catalog.encode(digest(p_object_name, 'sha256'), 'hex');
  select i.outcome into v_outcome
  from public.receipt_storage_cleanup_items i
  where i.run_id = p_run_id and i.object_path_hash = v_path_hash
  for update;
  if not found or v_outcome not in ('candidate', 'deleted', 'skipped') then
    raise exception 'Cleanup result does not match the candidate batch.';
  end if;

  if p_deleted then
    if exists (
      select 1 from storage.objects
      where bucket_id = 'receipts' and name = p_object_name
    ) then
      raise exception 'Storage still contains the object.';
    end if;
    if not exists (
      select 1 from public.receipt_storage_cleanup_claims
      where object_name = p_object_name and run_id = p_run_id
        and expires_at > clock_timestamp()
    ) then
      raise exception 'Cleanup claim is no longer active.';
    end if;
    if v_outcome = 'candidate' then
      update public.receipt_storage_cleanup_items
      set outcome = 'deleted', skip_reason = null, recorded_at = clock_timestamp()
      where run_id = p_run_id and object_path_hash = v_path_hash;
    end if;
  elsif v_outcome = 'candidate' then
    update public.receipt_storage_cleanup_items
    set outcome = 'skipped', skip_reason = 'storage_delete_failed', recorded_at = clock_timestamp()
    where run_id = p_run_id and object_path_hash = v_path_hash;
  end if;

  select count(*) filter (where outcome = 'deleted'),
         count(*) filter (where outcome = 'skipped')
  into v_deleted, v_skipped
  from public.receipt_storage_cleanup_items
  where run_id = p_run_id;
  update public.receipt_storage_cleanup_runs
  set deleted_count = v_deleted, skipped_count = v_skipped
  where id = p_run_id;

  return pg_catalog.jsonb_build_object(
    'run_id', p_run_id,
    'deleted_count', v_deleted,
    'skipped_count', v_skipped
  );
end;
$$;

create or replace function public.finish_receipt_storage_cleanup(
  p_run_id uuid,
  p_deleted_paths text[] default '{}'::text[],
  p_skipped_paths text[] default '{}'::text[]
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_deleted integer;
  v_skipped integer;
begin
  if p_deleted_paths is null or p_skipped_paths is null
    or exists (
      select 1 from pg_catalog.unnest(p_deleted_paths) as d(path)
      join pg_catalog.unnest(p_skipped_paths) as s(path) on s.path = d.path
    ) then
    raise exception 'Cleanup result paths are invalid.';
  end if;

  if not exists (
    select 1 from public.receipt_storage_cleanup_runs
    where id = p_run_id and status = 'running' and not dry_run
  ) then
    raise exception 'Cleanup run is unavailable.';
  end if;

  if exists (
    select 1
    from (
      select pg_catalog.encode(digest(path, 'sha256'), 'hex') as object_path_hash
      from pg_catalog.unnest(p_deleted_paths || p_skipped_paths) as paths(path)
    ) supplied
    where not exists (
      select 1 from public.receipt_storage_cleanup_items i
      where i.run_id = p_run_id
        and i.object_path_hash = supplied.object_path_hash
        and i.outcome in ('candidate', 'deleted', 'skipped')
    )
  ) then
    raise exception 'Cleanup result does not match the candidate batch.';
  end if;

  if exists (
    select 1
    from pg_catalog.unnest(p_deleted_paths) as paths(path)
    join storage.objects o on o.bucket_id = 'receipts' and o.name = paths.path
  ) then
    raise exception 'Storage still contains a reported deleted object.';
  end if;

  update public.receipt_storage_cleanup_items i
  set outcome = 'deleted', skip_reason = null, recorded_at = clock_timestamp()
  where i.run_id = p_run_id
    and i.outcome = 'candidate'
    and i.object_path_hash in (
      select pg_catalog.encode(digest(path, 'sha256'), 'hex')
      from pg_catalog.unnest(p_deleted_paths) as paths(path)
    );

  update public.receipt_storage_cleanup_items i
  set outcome = 'skipped', skip_reason = 'storage_delete_failed', recorded_at = clock_timestamp()
  where i.run_id = p_run_id
    and i.outcome = 'candidate'
    and i.object_path_hash in (
      select pg_catalog.encode(digest(path, 'sha256'), 'hex')
      from pg_catalog.unnest(p_skipped_paths) as paths(path)
    );

  update public.receipt_storage_cleanup_items
  set outcome = 'skipped', skip_reason = 'not_processed', recorded_at = clock_timestamp()
  where run_id = p_run_id and outcome = 'candidate';

  select count(*) filter (where outcome = 'deleted'),
         count(*) filter (where outcome = 'skipped')
  into v_deleted, v_skipped
  from public.receipt_storage_cleanup_items
  where run_id = p_run_id;

  update public.receipt_storage_cleanup_runs
  set deleted_count = v_deleted,
      skipped_count = v_skipped,
      status = 'completed',
      completed_at = clock_timestamp()
  where id = p_run_id;
  delete from public.receipt_storage_cleanup_claims where run_id = p_run_id;

  return pg_catalog.jsonb_build_object(
    'run_id', p_run_id,
    'candidate_count', (select candidate_count from public.receipt_storage_cleanup_runs where id = p_run_id),
    'deleted_count', v_deleted,
    'skipped_count', v_skipped,
    'status', 'completed'
  );
end;
$$;

revoke all on function public.receipt_storage_cleanup_path_referenced(text) from public, anon, authenticated;
revoke all on function public.guard_receipt_storage_cleanup_claim() from public, anon, authenticated;
revoke all on function public.begin_receipt_storage_cleanup(integer, integer, boolean) from public, anon, authenticated;
revoke all on function public.recheck_receipt_storage_cleanup_candidate(uuid, text) from public, anon, authenticated;
revoke all on function public.record_receipt_storage_cleanup_result(uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.finish_receipt_storage_cleanup(uuid, text[], text[]) from public, anon, authenticated;
grant execute on function public.begin_receipt_storage_cleanup(integer, integer, boolean) to service_role;
grant execute on function public.recheck_receipt_storage_cleanup_candidate(uuid, text) to service_role;
grant execute on function public.record_receipt_storage_cleanup_result(uuid, text, boolean) to service_role;
grant execute on function public.finish_receipt_storage_cleanup(uuid, text[], text[]) to service_role;
