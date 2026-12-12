create or replace function update_own_profile_name(p_full_name text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_actor profiles;
begin
  if auth.uid() is null then raise exception 'Sign in to update your account name.'; end if;
  if btrim(coalesce(p_full_name, '')) = '' then raise exception 'Full name is required.'; end if;
  if length(btrim(p_full_name)) > 200 then raise exception 'Full name cannot exceed 200 characters.'; end if;

  select * into v_actor from profiles
    where id = auth.uid() and is_active and account_status = 'APPROVED'
    for update;
  if not found then raise exception 'This account cannot be updated.'; end if;

  update profiles set full_name = btrim(p_full_name) where id = auth.uid();
  insert into activity_log (user_id, user_name, company_id, action, detail)
  values (auth.uid(), v_actor.full_name, v_actor.company_id, 'account.name.update', 'Profile name updated');
end $$;

revoke all on function update_own_profile_name(text) from public, anon;
grant execute on function update_own_profile_name(text) to authenticated;
