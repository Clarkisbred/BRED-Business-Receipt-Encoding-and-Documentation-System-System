alter table receipts
  add column if not exists supplier_tax_classification text not null default 'UNCLASSIFIED'
    check (supplier_tax_classification in ('VAT_REGISTERED', 'NON_VAT', 'VAT_EXEMPT', 'UNCLASSIFIED'));

update receipts r set supplier_tax_classification = upper(coalesce(s.tax_classification, 'UNCLASSIFIED'))
from suppliers s where s.id = r.supplier_id
  and r.supplier_tax_classification = 'UNCLASSIFIED';

create table if not exists invoice_payments (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references receipts(id) on delete cascade,
  amount numeric(14, 2) not null check (amount > 0),
  payment_date date not null,
  payment_method text not null check (payment_method in ('Cash', 'Card', 'E-wallet')),
  reference text not null default '' check (char_length(reference) <= 200),
  request_key uuid not null unique,
  recorded_by uuid references profiles(id) on delete set null,
  recorded_at timestamptz not null default now(),
  modified_by uuid references profiles(id) on delete set null,
  modified_at timestamptz
);

create index if not exists invoice_payments_receipt_date_idx
  on invoice_payments(receipt_id, payment_date, recorded_at);

alter table invoice_payments enable row level security;
drop policy if exists invoice_payments_read on invoice_payments;
create policy invoice_payments_read on invoice_payments for select to authenticated
  using (is_active_user() and exists (
    select 1 from receipts r
    where r.id = receipt_id and (is_creator() or r.company_id = current_company_id())
  ));
grant select on invoice_payments to authenticated;

create or replace function invoice_net_payable(p_receipt_id uuid) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare
  v_receipt receipts%rowtype;
  v_subtotal numeric;
  v_gross numeric;
begin
  select * into v_receipt from receipts where id = p_receipt_id;
  if not found then raise exception 'That invoice is no longer available.'; end if;
  if v_receipt.receipt_type not in ('sales_invoice', 'cash_invoice') then
    raise exception 'Payments can only be recorded against Sales or Cash Invoices.';
  end if;
  select coalesce(sum(round(quantity * unit_price, 2)), 0) into v_subtotal
    from receipt_items where receipt_id = p_receipt_id;
  v_gross := round(v_subtotal - v_receipt.discount + v_receipt.vat + v_receipt.additional_charges, 2);
  return round(v_gross - round(
    (case when v_receipt.supplier_tax_classification = 'VAT_REGISTERED'
      then greatest(v_gross - v_receipt.vat, 0)
      else greatest(v_gross, 0) end) * v_receipt.ewt_rate / 100, 2), 2);
end $$;

create or replace function validate_invoice_payment_balance() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_receipt_id uuid;
  v_paid numeric;
  v_net numeric;
begin
  if tg_table_name = 'receipts' then
    v_receipt_id := new.id;
  elsif tg_op = 'DELETE' then
    v_receipt_id := old.receipt_id;
  else
    v_receipt_id := new.receipt_id;
  end if;
  if exists (select 1 from receipts where id = v_receipt_id
      and receipt_type in ('sales_invoice', 'cash_invoice')) then
    select coalesce(sum(amount), 0) into v_paid from invoice_payments where receipt_id = v_receipt_id;
    v_net := invoice_net_payable(v_receipt_id);
    if v_paid > v_net then
      raise exception 'Invoice Net Payable cannot be reduced below its recorded payments.';
    end if;
  elsif exists (select 1 from invoice_payments where receipt_id = v_receipt_id) then
    raise exception 'An invoice with payment history cannot be changed to another document type.';
  end if;
  return null;
end $$;

drop trigger if exists invoice_payment_balance_receipt_guard on receipts;
create constraint trigger invoice_payment_balance_receipt_guard
  after update on receipts deferrable initially deferred
  for each row execute function validate_invoice_payment_balance();
drop trigger if exists invoice_payment_balance_item_guard on receipt_items;
create constraint trigger invoice_payment_balance_item_guard
  after insert or update or delete on receipt_items deferrable initially deferred
  for each row execute function validate_invoice_payment_balance();

create or replace function save_receipt(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  v_company_id uuid;
  v_existing boolean;
  v_no text := btrim(coalesce(p->>'receipt_no', ''));
  v_supplier uuid := nullif(p->>'supplier_id', '')::uuid;
  v_project uuid := nullif(p->>'project_id', '')::uuid;
  v_discount numeric := coalesce((p->>'discount')::numeric, 0);
  v_vat numeric := coalesce((p->>'vat')::numeric, 0);
  v_charges numeric := coalesce((p->>'additional_charges')::numeric, 0);
  v_ewt_rate numeric := coalesce((p->>'ewt_rate')::numeric, 0);
  v_payment_method text := coalesce(nullif(p->>'payment_method', ''), 'Cash');
  v_classification text := upper(btrim(coalesce(nullif(p->>'classification', ''), 'UNCLASSIFIED')));
  v_supplier_tax_classification text := upper(btrim(coalesce(nullif(p->>'supplier_tax_classification', ''), 'UNCLASSIFIED')));
  v_subtotal numeric := 0;
  v_item jsonb;
  v_att jsonb;
  v_line integer := 0;
begin
  if not is_active_user() then raise exception 'Not allowed.'; end if;
  if v_no = '' then raise exception 'Receipt number is required.'; end if;
  if p->>'receipt_date' is null then raise exception 'Receipt date is required.'; end if;
  if v_supplier is null then raise exception 'Choose a supplier.'; end if;
  if v_ewt_rate < 0 or v_ewt_rate > 100 then raise exception 'EWT percentage must be from 0 to 100.'; end if;
  if v_payment_method not in ('Cash', 'Card', 'E-wallet') then raise exception 'Choose Cash, Card, or E-wallet.'; end if;
  if v_classification = '' then raise exception 'Enter a category.'; end if;
  if v_supplier_tax_classification not in ('VAT_REGISTERED', 'NON_VAT', 'VAT_EXEMPT', 'UNCLASSIFIED') then
    raise exception 'Choose a valid supplier tax classification.';
  end if;

  v_existing := v_id is not null and exists (select 1 from receipts where id = v_id);
  if v_existing then
    select company_id into v_company_id from receipts where id = v_id;
    if not is_creator() and v_company_id <> current_company_id() then raise exception 'Not allowed.'; end if;
  else
    select company_id into v_company_id from suppliers where id = v_supplier;
    if v_company_id is null then raise exception 'Choose a supplier in your company.'; end if;
    if not is_creator() and v_company_id <> current_company_id() then raise exception 'Not allowed.'; end if;
  end if;
  if not exists (select 1 from suppliers where id = v_supplier and company_id = v_company_id) then
    raise exception 'Choose a supplier in the receipt''s company.';
  end if;
  if v_project is not null and not exists (
    select 1 from projects where id = v_project and company_id = v_company_id
  ) then raise exception 'Choose a project in the receipt''s company.'; end if;
  if exists (
    select 1 from receipts r
      join suppliers existing_supplier on existing_supplier.id = r.supplier_id
      join suppliers selected_supplier on selected_supplier.id = v_supplier
    where r.company_id = v_company_id
      and lower(btrim(r.receipt_no)) = lower(btrim(v_no))
      and lower(btrim(existing_supplier.tin)) = lower(btrim(selected_supplier.tin))
      and (not v_existing or r.id <> v_id)
  ) then raise exception 'Duplicate receipt: % already exists for this supplier.', v_no; end if;
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'Add at least one item.';
  end if;
  if v_discount < 0 or v_vat < 0 or v_charges < 0 then raise exception 'Discount, VAT and additional charges cannot be negative.'; end if;
  for v_item in select * from jsonb_array_elements(p->'items') loop
    if btrim(coalesce(v_item->>'description', '')) = '' then raise exception 'Every item needs a description.'; end if;
    if coalesce((v_item->>'quantity')::numeric, 0) <= 0 then raise exception 'Item quantity must be greater than zero.'; end if;
    if coalesce((v_item->>'unit_price')::numeric, -1) < 0 then raise exception 'Item unit price cannot be negative.'; end if;
    v_subtotal := v_subtotal + round((v_item->>'quantity')::numeric * (v_item->>'unit_price')::numeric, 2);
  end loop;
  if v_discount > v_subtotal then raise exception 'Discount cannot be more than the subtotal.'; end if;
  begin
    if v_existing then
      update receipts set receipt_no = v_no, receipt_date = (p->>'receipt_date')::date,
        receipt_type = coalesce(nullif(p->>'receipt_type', ''), 'official_receipt')::receipt_type,
        supplier_id = v_supplier, project_id = v_project, discount = v_discount, vat = v_vat,
        additional_charges = v_charges, notes = coalesce(p->>'notes', ''),
        payment_method = v_payment_method, ewt_rate = v_ewt_rate, classification = v_classification,
        supplier_tax_classification = v_supplier_tax_classification, modified_at = now()
        where id = v_id;
    else
      insert into receipts (id, company_id, receipt_no, receipt_date, receipt_type, supplier_id, project_id,
        discount, vat, additional_charges, notes, payment_method, ewt_rate, classification,
        supplier_tax_classification, encoded_by)
      values (coalesce(v_id, gen_random_uuid()), v_company_id, v_no, (p->>'receipt_date')::date,
        coalesce(nullif(p->>'receipt_type', ''), 'official_receipt')::receipt_type, v_supplier, v_project,
        v_discount, v_vat, v_charges, coalesce(p->>'notes', ''), v_payment_method, v_ewt_rate, v_classification,
        v_supplier_tax_classification, auth.uid())
        returning id into v_id;
    end if;
  exception when unique_violation then
    raise exception 'Duplicate receipt: % already exists for this supplier.', v_no;
  end;
  delete from receipt_items where receipt_id = v_id;
  for v_item in select * from jsonb_array_elements(p->'items') loop
    v_line := v_line + 1;
    insert into receipt_items (receipt_id, line_no, description, quantity, unit, unit_price)
    values (v_id, v_line, btrim(v_item->>'description'), (v_item->>'quantity')::numeric,
      coalesce(nullif(btrim(v_item->>'unit'), ''), 'pc'), (v_item->>'unit_price')::numeric);
  end loop;
  delete from receipt_attachments where receipt_id = v_id;
  for v_att in select * from jsonb_array_elements(coalesce(p->'attachments', '[]'::jsonb)) loop
    insert into receipt_attachments (receipt_id, file_name, storage_path)
    values (v_id, v_att->>'file_name', v_att->>'storage_path');
  end loop;
  insert into activity_log (user_id, user_name, company_id, action, detail)
  select auth.uid(), full_name, v_company_id, case when v_existing then 'receipt.update' else 'receipt.create' end, v_no
  from profiles where id = auth.uid();
  return v_id;
end $$;

create or replace function record_invoice_payment(
  p_receipt_id uuid, p_amount numeric, p_payment_date date, p_payment_method text,
  p_reference text default '', p_request_key uuid default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_receipt receipts%rowtype;
  v_paid numeric;
  v_balance numeric;
  v_id uuid;
begin
  if not is_active_user() then raise exception 'Not allowed.'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter a payment amount greater than zero with no more than two decimal places.';
  end if;
  if p_payment_date is null then raise exception 'Payment date is required.'; end if;
  if p_payment_method not in ('Cash', 'Card', 'E-wallet') then raise exception 'Choose Cash, Card, or E-wallet.'; end if;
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
      and reference = coalesce(btrim(p_reference), '')) then
      return v_id;
    end if;
    raise exception 'This payment request was already used with different details.';
  end if;
  v_balance := invoice_net_payable(p_receipt_id);
  select coalesce(sum(amount), 0) into v_paid from invoice_payments where receipt_id = p_receipt_id;
  v_balance := round(v_balance - v_paid, 2);
  if v_balance <= 0 then raise exception 'This invoice has no outstanding balance.'; end if;
  if p_amount > v_balance then raise exception 'Payment cannot exceed the latest outstanding balance of %.', to_char(v_balance, 'FM999999999999990.00'); end if;
  insert into invoice_payments(receipt_id, amount, payment_date, payment_method, reference, request_key, recorded_by)
    values(p_receipt_id, p_amount, p_payment_date, p_payment_method, coalesce(btrim(p_reference), ''), p_request_key, auth.uid())
    returning id into v_id;
  insert into activity_log(user_id, user_name, company_id, action, detail)
    select auth.uid(), full_name, v_receipt.company_id, 'invoice.payment.create',
      v_receipt.receipt_no || ' · ' || to_char(p_amount, 'FM999999999999990.00')
    from profiles where id = auth.uid();
  return v_id;
end $$;

create or replace function update_invoice_payment(
  p_receipt_id uuid, p_payment_id uuid, p_amount numeric, p_payment_date date,
  p_payment_method text, p_reference text default ''
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_receipt receipts%rowtype;
  v_existing invoice_payments%rowtype;
  v_paid_other numeric;
  v_balance numeric;
begin
  if not is_active_user() or not is_admin() then raise exception 'Only a company administrator can edit invoice payments.'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter a payment amount greater than zero with no more than two decimal places.';
  end if;
  if p_payment_date is null then raise exception 'Payment date is required.'; end if;
  if p_payment_method not in ('Cash', 'Card', 'E-wallet') then raise exception 'Choose Cash, Card, or E-wallet.'; end if;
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
    payment_method = p_payment_method, reference = coalesce(btrim(p_reference), ''),
    modified_by = auth.uid(), modified_at = now()
    where id = p_payment_id;
  insert into activity_log(user_id, user_name, company_id, action, detail)
    select auth.uid(), full_name, v_receipt.company_id, 'invoice.payment.update', v_receipt.receipt_no || ' · ' || p_payment_id
    from profiles where id = auth.uid();
  return p_payment_id;
end $$;

create or replace function delete_invoice_payment(p_receipt_id uuid, p_payment_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_receipt receipts%rowtype;
begin
  if not is_active_user() or not is_admin() then raise exception 'Only a company administrator can delete invoice payments.'; end if;
  select * into v_receipt from receipts where id = p_receipt_id for update;
  if not found or (not is_creator() and v_receipt.company_id <> current_company_id()) then raise exception 'Not allowed.'; end if;
  if v_receipt.receipt_type not in ('sales_invoice', 'cash_invoice') then raise exception 'Payments can only be changed on invoices.'; end if;
  delete from invoice_payments where id = p_payment_id and receipt_id = p_receipt_id;
  if not found then raise exception 'That payment is no longer available.'; end if;
  insert into activity_log(user_id, user_name, company_id, action, detail)
    select auth.uid(), full_name, v_receipt.company_id, 'invoice.payment.delete', v_receipt.receipt_no || ' · ' || p_payment_id
    from profiles where id = auth.uid();
end $$;

revoke all on function invoice_net_payable(uuid) from public, anon, authenticated;
revoke all on function validate_invoice_payment_balance() from public, anon, authenticated;
revoke all on function record_invoice_payment(uuid, numeric, date, text, text, uuid) from public, anon;
revoke all on function update_invoice_payment(uuid, uuid, numeric, date, text, text) from public, anon;
revoke all on function delete_invoice_payment(uuid, uuid) from public, anon;
grant execute on function record_invoice_payment(uuid, numeric, date, text, text, uuid) to authenticated;
grant execute on function update_invoice_payment(uuid, uuid, numeric, date, text, text) to authenticated;
grant execute on function delete_invoice_payment(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
