-- Keep standard tax deductions tied to the contract amount; royalty and
-- withholding calculations remain based on their configured billing bases.

alter function public.save_royalty_record(uuid, jsonb)
  rename to save_royalty_record_pre_contract_deductions;

revoke all on function public.save_royalty_record_pre_contract_deductions(uuid, jsonb)
  from public, anon, authenticated;

create function public.save_royalty_record(p_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
  v_record_id uuid;
  v_idempotency_key uuid;
  v_legacy_payload jsonb;
  v_record public.royalty_records%rowtype;
  v_additional_rate numeric(9,6);
  v_ewt_rate numeric(9,6);
  v_retention_rate numeric(9,6);
  v_additional_amount numeric(18,2);
  v_ewt_amount numeric(18,2);
  v_retention_amount numeric(18,2);
  v_total_deductions numeric(18,2);
  v_initial_net numeric(18,2);
begin
  v_idempotency_key := nullif(p_payload->>'idempotency_key', '')::uuid;
  if p_id is null and v_idempotency_key is not null and exists (
    select 1 from public.royalty_records
    where company_id = public.current_company_id()
      and idempotency_key = v_idempotency_key
  ) then
    v_legacy_payload := p_payload;
  else
    v_legacy_payload := p_payload || jsonb_build_object(
      'additional_withholding_rate', '0',
      'ewt_rate', '0',
      'retention_rate', '0'
    );
  end if;

  v_result := public.save_royalty_record_pre_contract_deductions(p_id, v_legacy_payload);
  if not (v_result ? 'id') then
    return v_result;
  end if;

  v_record_id := (v_result->>'id')::uuid;
  select * into v_record
  from public.royalty_records
  where id = v_record_id
    and company_id = public.current_company_id()
  for update;
  if not found then
    raise exception 'The royalty record was not found in your company.';
  end if;

  v_additional_rate := nullif(p_payload->>'additional_withholding_rate', '')::numeric;
  v_ewt_rate := nullif(p_payload->>'ewt_rate', '')::numeric;
  v_retention_rate := nullif(p_payload->>'retention_rate', '')::numeric;
  v_additional_amount := case when v_additional_rate is null then 0
    else round((v_record.contract_amount / 1.12)
      * v_additional_rate / 100, 2) end;
  v_ewt_amount := case when v_ewt_rate is null then 0
    else round((v_record.contract_amount / 1.12) * v_ewt_rate / 100, 2) end;
  v_retention_amount := case when v_retention_rate is null then 0
    else round(v_record.contract_amount * v_retention_rate / 100, 2) end;
  v_total_deductions := round(v_record.royalty_amount + v_record.withholding_amount
    + v_additional_amount + v_ewt_amount + v_retention_amount, 2);
  if v_record.royalty_amount + v_record.withholding_amount > v_record.gross_billing_amount then
    raise exception 'Royalty and withholding cannot exceed the gross billing amount.';
  end if;
  v_initial_net := round(v_record.gross_billing_amount
    - v_record.royalty_amount - v_record.withholding_amount, 2);

  update public.royalty_records
  set additional_withholding_rate = v_additional_rate,
      ewt_rate = v_ewt_rate,
      retention_rate = v_retention_rate,
      additional_withholding_amount = v_additional_amount,
      ewt_amount = v_ewt_amount,
      retention_amount = v_retention_amount,
      total_deductions = v_total_deductions,
      initial_net_amount = v_initial_net,
      final_net_amount = round(v_initial_net + returned_amount, 2),
      updated_at = now()
  where id = v_record_id
    and company_id = public.current_company_id()
  returning * into v_record;

  return to_jsonb(v_record);
end $$;

revoke all on function public.save_royalty_record(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_royalty_record(uuid, jsonb) to authenticated;
