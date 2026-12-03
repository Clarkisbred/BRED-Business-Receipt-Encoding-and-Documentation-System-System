alter table invoice_payments
  add column if not exists other_method text not null default '';

alter table invoice_payments
  drop constraint if exists invoice_payments_payment_method_check;

alter table invoice_payments
  drop constraint if exists invoice_payments_method_details_check;

alter table invoice_payments
  add constraint invoice_payments_method_details_check check (
    payment_method in (
      'Cash', 'Bank Transfer', 'Check', 'Manager''s Check', 'Credit Card',
      'Debit Card', 'E-Wallet', 'Over-the-Counter', 'Other', 'Card', 'E-wallet'
    )
    and char_length(other_method) <= 100
    and (payment_method <> 'Other' or char_length(btrim(other_method)) > 0)
  );

drop function if exists record_invoice_payment(uuid, numeric, date, text, text, uuid);
drop function if exists update_invoice_payment(uuid, uuid, numeric, date, text, text);

create or replace function record_invoice_payment(
  p_receipt_id uuid,
  p_amount numeric,
  p_payment_date date,
  p_payment_method text,
  p_other_method text,
  p_reference text,
  p_request_key uuid
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_receipt receipts%rowtype;
  v_paid numeric;
  v_balance numeric;
  v_other_method text := coalesce(btrim(p_other_method), '');
  v_id uuid;
begin
  if not is_active_user() then raise exception 'Not allowed.'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter a payment amount greater than zero with no more than two decimal places.';
  end if;
  if p_payment_date is null then raise exception 'Payment date is required.'; end if;
  if p_payment_method not in (
    'Cash', 'Bank Transfer', 'Check', 'Manager''s Check', 'Credit Card',
    'Debit Card', 'E-Wallet', 'Over-the-Counter', 'Other', 'Card', 'E-wallet'
  ) then raise exception 'Choose a valid payment method.'; end if;
  if p_payment_method = 'Other' and char_length(v_other_method) = 0 then
    raise exception 'Enter an Other payment method.';
  end if;
  if char_length(v_other_method) > 100 then raise exception 'Other payment method can be up to 100 characters.'; end if;
  if char_length(coalesce(p_reference, '')) > 200 then raise exception 'Payment reference can be up to 200 characters.'; end if;
  if p_request_key is null then raise exception 'Refresh the payment form and try again.'; end if;
  select * into v_receipt from receipts where id = p_receipt_id for update;
  if not found or v_receipt.receipt_type not in ('sales_invoice', 'cash_invoice')
    or (not is_creator() and v_receipt.company_id <> current_company_id()) then
    raise exception 'That invoice is no longer available or you are not allowed to access it.';
  end if;
  select id into v_id from invoice_payments where request_key = p_request_key;
  if found then
    if exists (select 1 from invoice_payments where id = v_id and receipt_id = p_receipt_id
      and amount = p_amount and payment_date = p_payment_date and payment_method = p_payment_method
      and other_method = case when p_payment_method = 'Other' then v_other_method else '' end
      and reference = coalesce(btrim(p_reference), '')) then
      return v_id;
    end if;
    raise exception 'This payment request was already used with different details.';
  end if;
  v_balance := invoice_net_payable(p_receipt_id);
  select coalesce(sum(amount), 0) into v_paid from invoice_payments where receipt_id = p_receipt_id;
  v_balance := round(v_balance - v_paid, 2);
  if v_balance <= 0 then raise exception 'This invoice has no outstanding balance.'; end if;
  if p_amount > v_balance then
    raise exception 'Payment cannot exceed the latest outstanding balance of %.',
      to_char(v_balance, 'FM999999999999990.00');
  end if;
  insert into invoice_payments(
    receipt_id, amount, payment_date, payment_method, other_method, reference, request_key, recorded_by
  )
  values (
    p_receipt_id, p_amount, p_payment_date, p_payment_method,
    case when p_payment_method = 'Other' then v_other_method else '' end,
    coalesce(btrim(p_reference), ''), p_request_key, auth.uid()
  )
  returning id into v_id;
  insert into activity_log(user_id, user_name, company_id, action, detail)
    select auth.uid(), full_name, v_receipt.company_id, 'invoice.payment.create',
      v_receipt.receipt_no || ' · ' || to_char(p_amount, 'FM999999999999990.00')
    from profiles where id = auth.uid();
  return v_id;
end $$;

create or replace function update_invoice_payment(
  p_receipt_id uuid,
  p_payment_id uuid,
  p_amount numeric,
  p_payment_date date,
  p_payment_method text,
  p_other_method text,
  p_reference text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_receipt receipts%rowtype;
  v_existing invoice_payments%rowtype;
  v_paid_other numeric;
  v_balance numeric;
  v_other_method text := coalesce(btrim(p_other_method), '');
begin
  if not is_active_user() or not is_admin() then
    raise exception 'Only a company administrator can edit invoice payments.';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter a payment amount greater than zero with no more than two decimal places.';
  end if;
  if p_payment_date is null then raise exception 'Payment date is required.'; end if;
  if p_payment_method not in (
    'Cash', 'Bank Transfer', 'Check', 'Manager''s Check', 'Credit Card',
    'Debit Card', 'E-Wallet', 'Over-the-Counter', 'Other', 'Card', 'E-wallet'
  ) then raise exception 'Choose a valid payment method.'; end if;
  if p_payment_method = 'Other' and char_length(v_other_method) = 0 then
    raise exception 'Enter an Other payment method.';
  end if;
  if char_length(v_other_method) > 100 then raise exception 'Other payment method can be up to 100 characters.'; end if;
  if char_length(coalesce(p_reference, '')) > 200 then raise exception 'Payment reference can be up to 200 characters.'; end if;
  select * into v_receipt from receipts where id = p_receipt_id for update;
  if not found or (not is_creator() and v_receipt.company_id <> current_company_id()) then raise exception 'Not allowed.'; end if;
  if v_receipt.receipt_type not in ('sales_invoice', 'cash_invoice') then raise exception 'Payments can only be changed on invoices.'; end if;
  select * into v_existing from invoice_payments where id = p_payment_id and receipt_id = p_receipt_id for update;
  if not found then raise exception 'That payment is no longer available.'; end if;
  select coalesce(sum(amount), 0) into v_paid_other from invoice_payments
    where receipt_id = p_receipt_id and id <> p_payment_id;
  v_balance := round(invoice_net_payable(p_receipt_id) - v_paid_other, 2);
  if v_balance <= 0 then raise exception 'This payment is no longer within the latest outstanding balance.'; end if;
  if p_amount > v_balance then raise exception 'Payment cannot exceed the latest outstanding balance.'; end if;
  update invoice_payments set amount = p_amount, payment_date = p_payment_date,
    payment_method = p_payment_method,
    other_method = case when p_payment_method = 'Other' then v_other_method else '' end,
    reference = coalesce(btrim(p_reference), ''),
    modified_by = auth.uid(), modified_at = now()
    where id = p_payment_id;
  insert into activity_log(user_id, user_name, company_id, action, detail)
    select auth.uid(), full_name, v_receipt.company_id, 'invoice.payment.update', v_receipt.receipt_no || ' · ' || p_payment_id
    from profiles where id = auth.uid();
  return p_payment_id;
end $$;

create or replace function record_invoice_payment(
  p_receipt_id uuid,
  p_amount numeric,
  p_payment_date date,
  p_payment_method text,
  p_reference text default '',
  p_request_key uuid default null
) returns uuid
language sql security definer set search_path = public as $$
  select record_invoice_payment(
    p_receipt_id, p_amount, p_payment_date, p_payment_method, '', p_reference, p_request_key
  );
$$;

create or replace function update_invoice_payment(
  p_receipt_id uuid,
  p_payment_id uuid,
  p_amount numeric,
  p_payment_date date,
  p_payment_method text,
  p_reference text default ''
) returns uuid
language sql security definer set search_path = public as $$
  select update_invoice_payment(
    p_receipt_id, p_payment_id, p_amount, p_payment_date, p_payment_method, '', p_reference
  );
$$;

revoke all on function record_invoice_payment(uuid, numeric, date, text, text, text, uuid) from public, anon;
revoke all on function update_invoice_payment(uuid, uuid, numeric, date, text, text, text) from public, anon;
revoke all on function record_invoice_payment(uuid, numeric, date, text, text, uuid) from public, anon;
revoke all on function update_invoice_payment(uuid, uuid, numeric, date, text, text) from public, anon;
grant execute on function record_invoice_payment(uuid, numeric, date, text, text, text, uuid) to authenticated;
grant execute on function update_invoice_payment(uuid, uuid, numeric, date, text, text, text) to authenticated;
grant execute on function record_invoice_payment(uuid, numeric, date, text, text, uuid) to authenticated;
grant execute on function update_invoice_payment(uuid, uuid, numeric, date, text, text) to authenticated;

notify pgrst, 'reload schema';
