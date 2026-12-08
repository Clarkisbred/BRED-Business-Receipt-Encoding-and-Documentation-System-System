alter table custom_messages
  drop constraint if exists custom_messages_distinct_participants;

alter table custom_messages
  add constraint custom_messages_distinct_participants
  check (is_broadcast or sender_id <> recipient_id);

create or replace function creator_broadcast(p_recipient_ids uuid[], p_body text)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_sender profiles;
  v_body text := btrim(coalesce(p_body, ''));
  v_inserted integer;
begin
  select * into v_sender from profiles
  where id = auth.uid() and role = 'creator' and is_active and account_status = 'APPROVED';
  if not found then raise exception 'An active Creator account is required.'; end if;
  if v_body = '' or char_length(v_body) > 4000 then
    raise exception 'Broadcast messages must contain 1 to 4000 characters.';
  end if;
  if p_recipient_ids is null or cardinality(p_recipient_ids) = 0 then
    raise exception 'Choose at least one recipient.';
  end if;
  if cardinality(p_recipient_ids) <> (
    select count(distinct requested.id) from unnest(p_recipient_ids) as requested(id)
  ) then
    raise exception 'The recipient list contains duplicates.';
  end if;
  if exists (
    select 1
    from unnest(p_recipient_ids) requested(id)
    left join profiles p on p.id = requested.id
    where p.id is null or not p.is_active or p.account_status <> 'APPROVED'
  ) then
    raise exception 'Every recipient must be an active, approved account.';
  end if;

  insert into custom_messages (sender_id, recipient_id, sender_name, sender_email, recipient_name, body, is_broadcast)
  select v_sender.id, p.id, v_sender.full_name, v_sender.email, p.full_name, v_body, true
  from profiles p
  where p.id = any(p_recipient_ids);
  get diagnostics v_inserted = row_count;
  return v_inserted;
end $$;
