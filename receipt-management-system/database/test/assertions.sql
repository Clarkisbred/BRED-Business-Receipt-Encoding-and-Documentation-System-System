-- Behavioural checks for the RMS schema. Every check prints "ok - ..." or aborts with an error.
create schema tests;
grant usage on schema tests to authenticated;

create function tests.expect_error(stmt text, needle text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if position(lower(needle) in lower(sqlerrm)) = 0 then
      raise exception 'FAIL expected error containing "%" but got "%" for: %', needle, sqlerrm, stmt;
    end if;
    raise notice 'ok - raises "%"', needle;
    return;
  end;
  raise exception 'FAIL no error raised (wanted "%") for: %', needle, stmt;
end $$;

create function tests.expect_true(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', msg; end if;
  raise notice 'ok - %', msg;
end $$;

create function tests.login(u uuid) returns void language sql as
$$ select set_config('request.jwt.claim.sub', coalesce(u::text, ''), false) $$;
grant execute on all functions in schema tests to authenticated;
grant usage on schema tests to service_role;
grant execute on all functions in schema tests to service_role;

delete from public.password_reset_rate_limits where key_hash = repeat('a', 64);

select tests.expect_true(
  public.consume_password_reset_rate_limit(repeat('a', 64), 1, 60),
  'password reset rate limit allows the first request'
);
select tests.expect_true(
  not public.consume_password_reset_rate_limit(repeat('a', 64), 1, 60),
  'password reset rate limit blocks repeated requests'
);
delete from public.password_reset_rate_limits where key_hash = repeat('a', 64);

delete from public.edge_function_rate_limits where key_hash = repeat('b', 64);
select tests.expect_true(
  public.consume_edge_function_rate_limit(repeat('b', 64), 2, 60),
  'Edge Function rate limit allows the first request'
);
select tests.expect_true(
  public.consume_edge_function_rate_limit(repeat('b', 64), 2, 60),
  'Edge Function rate limit allows a request within the configured allowance'
);
select tests.expect_true(
  not public.consume_edge_function_rate_limit(repeat('b', 64), 2, 60),
  'Edge Function rate limit blocks excess requests'
);
delete from public.edge_function_rate_limits where key_hash = repeat('b', 64);

-- fixtures (as superuser)
insert into auth.users(id, email) values
  ('a0000000-0000-0000-0000-000000000001', 'admin@x.test'),
  ('e0000000-0000-0000-0000-000000000002', 'enc@x.test'),
  ('f0000000-0000-0000-0000-000000000003', 'off@x.test'),
  ('70000000-0000-0000-0000-000000000004', 'pending@x.test'),
  ('80000000-0000-0000-0000-000000000005', 'reject@x.test'),
  ('90000000-0000-0000-0000-000000000006', 'new@x.test'),
  ('c0000000-0000-0000-0000-000000000007', 'creator@x.test'),
  ('d0000000-0000-0000-0000-000000000008', 'owner@newco.test');
insert into companies(id, name, is_active)
values ('11111111-0000-0000-0000-000000000001', 'Acme Ltd', true),
       ('33333333-0000-0000-0000-000000000003', 'Beta Ltd', true);
insert into profiles(id, full_name, email, role, is_active, account_status, company_id) values
  ('a0000000-0000-0000-0000-000000000001', 'Ada Admin', 'admin@x.test', 'admin', true, 'APPROVED', '11111111-0000-0000-0000-000000000001'),
  ('e0000000-0000-0000-0000-000000000002', 'Eli Encoder', 'enc@x.test', 'encoder', true, 'APPROVED', '11111111-0000-0000-0000-000000000001'),
  ('f0000000-0000-0000-0000-000000000003', 'Off Boarded', 'off@x.test', 'encoder', false, 'APPROVED', '11111111-0000-0000-0000-000000000001'),
  ('70000000-0000-0000-0000-000000000004', 'Pending Person', 'pending@x.test', 'encoder', false, 'PENDING', '11111111-0000-0000-0000-000000000001'),
  ('80000000-0000-0000-0000-000000000005', 'Rejected Person', 'reject@x.test', 'encoder', false, 'PENDING', '11111111-0000-0000-0000-000000000001'),
  ('c0000000-0000-0000-0000-000000000007', 'System Creator', 'creator@x.test', 'creator', true, 'APPROVED', '33333333-0000-0000-0000-000000000003');
insert into suppliers(id, business_name, tin, company_id) values
  ('11111111-0000-0000-0000-000000000001', 'Acme Hardware', '123-456-789-000', '11111111-0000-0000-0000-000000000001'),
  ('11111111-0000-0000-0000-000000000002', 'Beta Supplies', '987-654-321-000', '11111111-0000-0000-0000-000000000001'),
  ('33333333-0000-0000-0000-000000000003', 'Cross Company Supplies', '555-555-555-555', '33333333-0000-0000-0000-000000000003');
insert into projects(id, name, code, company_id)
values ('22222222-0000-0000-0000-000000000001', 'Bridge', 'BR-01', '11111111-0000-0000-0000-000000000001'),
       ('22222222-0000-0000-0000-000000000002', 'Beta Bridge', 'BB-01', '33333333-0000-0000-0000-000000000003');
insert into project_boq_items(
  id, company_id, project_id, item_code, description, unit, quantity, unit_price,
  estimated_cost, actual_cost
) values
  ('a6000000-0000-0000-0000-000000000001',
   '11111111-0000-0000-0000-000000000001',
   '22222222-0000-0000-0000-000000000001',
   'ACME-BOQ-1', 'Acme concrete', 'm3', 100, 1000, 100000, 112500),
  ('a6000000-0000-0000-0000-000000000002',
   '33333333-0000-0000-0000-000000000003',
   '22222222-0000-0000-0000-000000000002',
   'BETA-BOQ-1', 'Beta concrete', 'm3', 80, 1000, 80000, 75000);
insert into bids(id, company_id, bid_reference, agency_or_client, project_id)
values ('a3000000-0000-0000-0000-000000000001',
        '11111111-0000-0000-0000-000000000001', 'ACME-BASE', 'Acme Client',
        '22222222-0000-0000-0000-000000000001');
insert into cost_estimates(id, company_id, bid_id, project_id, name)
values ('a3000000-0000-0000-0000-000000000002',
        '11111111-0000-0000-0000-000000000001',
        'a3000000-0000-0000-0000-000000000001',
        '22222222-0000-0000-0000-000000000001', 'Acme Base Estimate');
insert into cost_estimate_items(company_id, estimate_id, description)
values ('11111111-0000-0000-0000-000000000001',
        'a3000000-0000-0000-0000-000000000002', 'Base Item');
insert into bids(id, company_id, bid_reference, agency_or_client, project_id)
values ('33333333-0000-0000-0000-000000000010',
        '33333333-0000-0000-0000-000000000003', 'BETA-01', 'Beta Client',
        '22222222-0000-0000-0000-000000000002');
insert into cost_estimates(id, company_id, bid_id, project_id, name)
values ('33333333-0000-0000-0000-000000000011',
        '33333333-0000-0000-0000-000000000003',
        '33333333-0000-0000-0000-000000000010',
        '22222222-0000-0000-0000-000000000002', 'Beta Estimate');
insert into project_activities(company_id, project_id, activity_name) values
  ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'Acme Activity'),
  ('33333333-0000-0000-0000-000000000003', '22222222-0000-0000-0000-000000000002', 'Beta Activity');
insert into project_accomplishments(company_id, project_id, accomplishment_date) values
  ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', '2026-11-01'),
  ('33333333-0000-0000-0000-000000000003', '22222222-0000-0000-0000-000000000002', '2026-11-01');
insert into project_milestones(company_id, project_id, milestone_name, due_date) values
  ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'Acme Milestone', '2026-12-01'),
  ('33333333-0000-0000-0000-000000000003', '22222222-0000-0000-0000-000000000002', 'Beta Milestone', '2026-12-01');
insert into project_schedule_snapshots(company_id, project_id, snapshot_date) values
  ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', '2026-11-01'),
  ('33333333-0000-0000-0000-000000000003', '22222222-0000-0000-0000-000000000002', '2026-11-01');
insert into project_inspections(company_id, project_id, request_date) values
  ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', '2026-11-01'),
  ('33333333-0000-0000-0000-000000000003', '22222222-0000-0000-0000-000000000002', '2026-11-01');
insert into project_documents(company_id, project_id, category, document_name) values
  ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'Plan', 'Acme Plan'),
  ('33333333-0000-0000-0000-000000000003', '22222222-0000-0000-0000-000000000002', 'Plan', 'Beta Plan');
insert into project_closeout_records(company_id, project_id, certificate_type) values
  ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'Completion'),
  ('33333333-0000-0000-0000-000000000003', '22222222-0000-0000-0000-000000000002', 'Completion');
insert into project_quality_ncr(company_id, project_id, ncr_number, description, raised_date) values
  ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'ACME-NCR-1', 'Acme issue', '2026-11-01'),
  ('33333333-0000-0000-0000-000000000003', '22222222-0000-0000-0000-000000000002', 'BETA-NCR-1', 'Beta issue', '2026-11-01');
insert into project_corrective_actions(company_id, project_id, action_description) values
  ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'Acme correction'),
  ('33333333-0000-0000-0000-000000000003', '22222222-0000-0000-0000-000000000002', 'Beta correction');
insert into project_closeout_checklist(company_id, project_id, item_name, category) values
  ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'Acme checklist', 'Documents'),
  ('33333333-0000-0000-0000-000000000003', '22222222-0000-0000-0000-000000000002', 'Beta checklist', 'Documents');
insert into project_punch_items(company_id, project_id, punch_number, description, identified_date) values
  ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'ACME-P-1', 'Acme punch item', '2026-11-01'),
  ('33333333-0000-0000-0000-000000000003', '22222222-0000-0000-0000-000000000002', 'BETA-P-1', 'Beta punch item', '2026-11-01');
insert into project_handover_records(company_id, project_id, handover_type) values
  ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'Final'),
  ('33333333-0000-0000-0000-000000000003', '22222222-0000-0000-0000-000000000002', 'Final');
insert into project_contracts(
  id, company_id, project_id, contract_number, contract_name, client_name, contract_amount
) values (
  'a4000000-0000-0000-0000-000000000001',
  '11111111-0000-0000-0000-000000000001',
  '22222222-0000-0000-0000-000000000001',
  'ACME-CONTRACT-1', 'Acme Contract', 'Acme Client', 5000
), (
  'a4000000-0000-0000-0000-000000000002',
  '33333333-0000-0000-0000-000000000003',
  '22222222-0000-0000-0000-000000000002',
  'BETA-CONTRACT-1', 'Beta Contract', 'Beta Client', 1000
);
insert into project_billings(
  id, company_id, project_id, contract_id, billing_number, billing_date,
  gross_amount, net_amount, collected_amount, vat_rate, vat_amount
) values (
  'a4000000-0000-0000-0000-000000000011',
  '11111111-0000-0000-0000-000000000001',
  '22222222-0000-0000-0000-000000000001',
  'a4000000-0000-0000-0000-000000000001',
  'ACME-BILL-1', '2026-11-15',
  112000, 112000, 25000, 12, 12000
), (
  'a4000000-0000-0000-0000-000000000012',
  '33333333-0000-0000-0000-000000000003',
  '22222222-0000-0000-0000-000000000002',
  'a4000000-0000-0000-0000-000000000002',
  'BETA-BILL-1', '2026-11-15',
  100000, 100000, 10000, 12, 10714.29
);
insert into project_billing_collections(
  company_id, billing_id, collection_date, amount
) values (
  '11111111-0000-0000-0000-000000000001',
  'a4000000-0000-0000-0000-000000000011',
  '2026-11-20', 25000
), (
  '33333333-0000-0000-0000-000000000003',
  'a4000000-0000-0000-0000-000000000012',
  '2026-11-20', 10000
);
insert into project_billing_attachments(
  company_id, billing_id, attachment_name, document_path, is_required
) values (
  '11111111-0000-0000-0000-000000000001',
  'a4000000-0000-0000-0000-000000000011',
  'Progress Billing', 'billing/acme-progress.pdf', true
), (
  '33333333-0000-0000-0000-000000000003',
  'a4000000-0000-0000-0000-000000000012',
  'Beta Progress Billing', 'billing/beta-progress.pdf', true
);
insert into billing_attachment_requirements(company_id, contract_type, requirement_name) values
  ('11111111-0000-0000-0000-000000000001', 'Design-Build', 'Acme Progress Report'),
  ('33333333-0000-0000-0000-000000000003', 'Lump Sum', 'Beta Progress Report');
insert into tax_calendar_items(company_id, name, frequency, due_date, status) values
  ('11111111-0000-0000-0000-000000000001', 'Expanded Withholding Tax', 'Monthly', '2026-12-15', 'Pending'),
  ('33333333-0000-0000-0000-000000000003', 'Quarterly Income Tax', 'Quarterly', '2026-10-15', 'Overdue');
insert into petty_cash_funds(id, company_id, project_id, fund_name, opening_balance) values
  ('a5000000-0000-0000-0000-000000000001',
   '11111111-0000-0000-0000-000000000001',
   '22222222-0000-0000-0000-000000000001', 'Acme Petty Cash', 5000),
  ('a5000000-0000-0000-0000-000000000002',
   '33333333-0000-0000-0000-000000000003',
   '22222222-0000-0000-0000-000000000002', 'Beta Petty Cash', 3000);
insert into petty_cash_transactions(company_id, fund_id, transaction_type, amount, transaction_date) values
  ('11111111-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000001', 'Expense', 500, '2026-11-20'),
  ('33333333-0000-0000-0000-000000000003',
   'a5000000-0000-0000-0000-000000000002', 'Expense', 300, '2026-11-20');
insert into withholding_tax_issued(
  company_id, supplier_id, tax_base, rate, amount_withheld, period_start, status
) values
  ('11111111-0000-0000-0000-000000000001',
   '11111111-0000-0000-0000-000000000001', 10000, 2, 200, '2026-11-01', 'Issued'),
  ('33333333-0000-0000-0000-000000000003',
   '33333333-0000-0000-0000-000000000003', 8000, 2, 160, '2026-11-01', 'Issued');
insert into project_workers(id, company_id, project_id, worker_name, worker_code) values
  ('a5000000-0000-0000-0000-000000000011',
   '11111111-0000-0000-0000-000000000001',
   '22222222-0000-0000-0000-000000000001', 'Acme Worker', 'ACME-W1'),
  ('a5000000-0000-0000-0000-000000000012',
   '33333333-0000-0000-0000-000000000003',
   '22222222-0000-0000-0000-000000000002', 'Beta Worker', 'BETA-W1');
insert into project_attendance(company_id, project_id, worker_id, attendance_date, regular_hours) values
  ('11111111-0000-0000-0000-000000000001',
   '22222222-0000-0000-0000-000000000001',
   'a5000000-0000-0000-0000-000000000011', '2026-11-20', 8),
  ('33333333-0000-0000-0000-000000000003',
   '22222222-0000-0000-0000-000000000002',
   'a5000000-0000-0000-0000-000000000012', '2026-11-20', 8);
insert into project_labor_costs(
  company_id, project_id, period_start, period_end, regular_pay, overtime_pay, holiday_pay, total_pay
) values
  ('11111111-0000-0000-0000-000000000001',
   '22222222-0000-0000-0000-000000000001', '2026-11-01', '2026-11-30', 8000, 1000, 500, 9500),
  ('33333333-0000-0000-0000-000000000003',
   '22222222-0000-0000-0000-000000000002', '2026-11-01', '2026-11-30', 7000, 500, 0, 7500);
insert into safety_records(company_id, project_id, record_date, description, severity, status) values
  ('11111111-0000-0000-0000-000000000001',
   '22222222-0000-0000-0000-000000000001', '2026-11-20', 'Acme safety issue', 'Medium', 'Open'),
  ('33333333-0000-0000-0000-000000000003',
   '22222222-0000-0000-0000-000000000002', '2026-11-20', 'Beta safety issue', 'High', 'Open');

create function tests.payload(no text, supplier uuid, price text default '100.00', discount text default '0') returns jsonb
language sql as $$
  select jsonb_build_object('receipt_no', no, 'receipt_date', '2026-11-01', 'receipt_type', 'official_receipt',
    'supplier_id', supplier, 'project_id', '22222222-0000-0000-0000-000000000001',
    'discount', discount::numeric, 'vat', 0, 'additional_charges', 0,
    'items', jsonb_build_array(jsonb_build_object('description', 'Nails', 'quantity', 2, 'unit_price', price::numeric),
                               jsonb_build_object('description', 'Hammer', 'quantity', 1, 'unit_price', 50)),
    'attachments', jsonb_build_array(jsonb_build_object('file_name', 'scan.pdf', 'storage_path', 'x/' || lower(btrim(no)) || '-' || supplier || '.pdf')))
$$;
grant execute on function tests.payload(text, uuid, text, text) to authenticated;

set role authenticated;

-- ===== encoder =====
select tests.login('e0000000-0000-0000-0000-000000000002');
select tests.expect_true((select count(*) from profiles) = 1, 'encoder can read only their own profile');
select tests.expect_true((select count(*) from bids) = 1
  and (select count(*) from cost_estimates) = 1
  and (select count(*) from cost_estimate_items) = 1,
  'encoder reads only their company bid and estimate records');
select tests.expect_true(
  (select count(*) from project_activities) = 1
  and (select count(*) from project_accomplishments) = 1
  and (select count(*) from project_milestones) = 1
  and (select count(*) from project_schedule_snapshots) = 1
  and (select count(*) from project_inspections) = 1
  and (select count(*) from project_documents) = 1
  and (select count(*) from project_closeout_records) = 1
  and (select count(*) from project_quality_ncr) = 1
  and (select count(*) from project_corrective_actions) = 1
  and (select count(*) from project_closeout_checklist) = 1
  and (select count(*) from project_punch_items) = 1
  and (select count(*) from project_handover_records) = 1,
  'encoder reads only same-company schedule, inspection, document and closeout records');
select tests.expect_error($$insert into bids(company_id, bid_reference, agency_or_client)
  values ('11111111-0000-0000-0000-000000000001', 'ENCODER-BID', 'Acme Client')$$,
  'row-level security');
select tests.expect_error($$insert into project_activities(company_id, project_id, activity_name)
  values ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'Encoder Activity')$$,
  'row-level security');
select tests.expect_error($$insert into project_inspections(company_id, project_id, request_date)
  values ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', '2026-11-02')$$,
  'row-level security');
select tests.expect_error($$insert into project_documents(company_id, project_id, category, document_name)
  values ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'Plan', 'Encoder Plan')$$,
  'row-level security');
select tests.expect_error($$insert into project_closeout_records(company_id, project_id, certificate_type)
  values ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'Encoder Certificate')$$,
  'row-level security');
select tests.expect_true(
  (select count(*) from petty_cash_funds) = 1
  and (select count(*) from petty_cash_transactions) = 1
  and (select count(*) from withholding_tax_issued) = 1
  and (select count(*) from project_workers) = 1
  and (select count(*) from project_attendance) = 1
  and (select count(*) from project_labor_costs) = 1
  and (select count(*) from safety_records) = 1,
  'encoder reads only same-company petty cash, tax, labor and safety records');
select tests.expect_true(
  (select count(*) from project_boq_cost_variance) = 1
  and (select estimated_total = 100000
       and actual_total = 112500
       and variance_peso = 12500
       and status = 'Over budget'
       from project_boq_cost_variance),
  'encoder sees only same-company BOQ cost variance');
select tests.expect_true(
  (select count(*) from tax_calendar_items) = 1
  and (select count(*) from project_billing_aging) = 1
  and (select outstanding_amount = 87000
       from project_billing_aging
       where billing_number = 'ACME-BILL-1'),
  'encoder sees only same-company tax calendar and billing aging records');
select tests.expect_error($$insert into tax_calendar_items(
  company_id, name, frequency, due_date, status
) values (
  '11111111-0000-0000-0000-000000000001',
  'Invalid tax item', 'Weekly', '2026-12-31', 'Pending'
)$$, 'row-level security');
select tests.expect_error($$insert into petty_cash_funds(company_id, project_id, fund_name)
  values ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'Encoder Petty Cash')$$,
  'row-level security');
select tests.expect_error($$insert into petty_cash_transactions(company_id, fund_id, transaction_type, amount, transaction_date)
  values ('11111111-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-000000000002', 'Expense', 1, '2026-11-21')$$,
  'row-level security');
select tests.expect_error($$insert into project_workers(company_id, project_id, worker_name)
  values ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'Encoder Worker')$$,
  'row-level security');
select tests.expect_error($$insert into safety_records(company_id, project_id, record_date, description, severity)
  values ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', '2026-11-21', 'Encoder issue', 'High')$$,
  'row-level security');
select tests.expect_true(
  (select count(*) from project_billings) = 1
  and (select count(*) from project_billing_collections) = 1
  and (select count(*) from project_billing_attachments) = 1
  and (select count(*) from billing_attachment_requirements) = 1,
  'encoder reads only same-company billing, receivable and attachment records');
select tests.expect_error($$insert into project_billings(company_id, project_id, billing_number, billing_date)
  values ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'ENC-BILL', '2026-11-21')$$,
  'permission denied');
select tests.expect_error($$insert into project_billing_collections(company_id, billing_id, collection_date, amount)
  values ('11111111-0000-0000-0000-000000000001', 'a4000000-0000-0000-0000-000000000011', '2026-11-21', 999)$$,
  'permission denied');
select tests.expect_true((select save_receipt(tests.payload('OR-001', '11111111-0000-0000-0000-000000000001'))) is not null, 'encoder can save a receipt');
select tests.expect_error($$select approve_ai_import_receipt(tests.payload('AI-ENC', '11111111-0000-0000-0000-000000000001'))$$,
  'administrator role required');
select tests.expect_true((select count(*) from receipt_items) = 2 and (select count(*) from receipt_attachments) = 1, 'items and attachment rows were stored with the receipt');
select tests.expect_true((select encoded_by from receipts where receipt_no = 'OR-001') = 'e0000000-0000-0000-0000-000000000002', 'encoded_by is the caller');
select tests.expect_true(
  (search_receipts_page('OR-001', null, null, '11111111-0000-0000-0000-000000000001', null, 10, 0)->>'total_count')::integer = 1
  and search_receipts_page('OR-001', null, null, '11111111-0000-0000-0000-000000000001', null, 10, 0)
    #>> '{receipts,0,receipt_no}' = 'OR-001'
  and jsonb_array_length(search_receipts_page('OR-001', null, null, '11111111-0000-0000-0000-000000000001', null, 10, 0)
    #> '{receipts,0,receipt_items}') = 2,
  'receipt page filters on the server and returns nested receipt data and an exact count');
select tests.expect_error($$select search_receipts_page(null, null, null, null, null, 101, 0)$$,
  'Receipt page size');
select tests.expect_error($$select search_receipts_page(null, null, null, null, null, null, 0)$$,
  'Receipt page size');
select tests.expect_true(
  (search_receipts_page('OR-001', null, null, '11111111-0000-0000-0000-000000000001', null, 10, 100)->>'total_count')::integer = 1
  and jsonb_array_length(search_receipts_page('OR-001', null, null, '11111111-0000-0000-0000-000000000001', null, 10, 100)
    ->'receipts') = 0,
  'an empty receipt page still returns the exact filtered count');
select tests.expect_true((select save_receipt(jsonb_set(tests.payload('OR-001', '11111111-0000-0000-0000-000000000001', '300'), '{id}', to_jsonb((select id from receipts where receipt_no = 'OR-001')::text)))) = (select id from receipts where receipt_no = 'OR-001'), 'editing a receipt keeps its id and does not clash with itself');
select tests.expect_true((select count(*) from receipt_items where receipt_id = (select id from receipts where receipt_no = 'OR-001')) = 2 and (select unit_price from receipt_items where description = 'Nails') = 300, 'editing replaces the items');
select tests.expect_error($$select save_receipt(tests.payload('  or-001 ', '11111111-0000-0000-0000-000000000001'))$$, 'Duplicate receipt');
select tests.expect_true((select save_receipt(tests.payload('OR-001', '11111111-0000-0000-0000-000000000002'))) is not null, 'same receipt no. is fine for a different supplier');
select tests.expect_error($$select save_receipt(tests.payload('OR-NEG', '11111111-0000-0000-0000-000000000001', '-5'))$$, 'negative');
select tests.expect_error($$select save_receipt(tests.payload('OR-DISC', '11111111-0000-0000-0000-000000000001', '100', '999'))$$, 'Discount');
select tests.expect_error($$select save_receipt(jsonb_set(tests.payload('OR-EMPTY', '11111111-0000-0000-0000-000000000001'), '{items}', '[]'))$$, 'at least one item');
select tests.expect_error($$select log_activity('receipt.delete', 'forged')$$, 'permission denied');
select tests.expect_error($$insert into receipts(receipt_no, receipt_date, supplier_id) values ('DIRECT', current_date, '11111111-0000-0000-0000-000000000001')$$, 'permission denied');
select tests.expect_error($$select delete_receipt((select id from receipts limit 1))$$, 'administrator');
select tests.expect_error($$select admin_update_profile('e0000000-0000-0000-0000-000000000002', 'X', 'admin', true)$$, 'administrator');
select tests.expect_true((select count(*) from activity_log) = 0, 'encoder cannot read the activity log');
select tests.expect_error($$select * from creator_message_history()$$, 'Creator role required');
select tests.expect_error($$select creator_broadcast(array['c0000000-0000-0000-0000-000000000007']::uuid[], 'Notice')$$,
  'active Creator account is required');
delete from suppliers where id = '11111111-0000-0000-0000-000000000002';
select tests.expect_true((select count(*) from suppliers) = 2, 'encoder delete of a supplier removes nothing');
select tests.expect_true((select count(*) from companies) = 1, 'encoder cannot see another company');
insert into bug_reports(title, description) values ('Missing button', 'The save button did not respond.');
select tests.expect_true((select count(*) from bug_reports) = 1, 'reporter can read their own submitted report');
insert into storage.objects(bucket_id, name) values ('bug-reports', auth.uid()::text || '/screen.png');
select tests.expect_true((select count(*) from storage.objects where bucket_id = 'bug-reports') = 1,
  'reporter can upload an optional image');
insert into suppliers(business_name, tin) values ('Gamma', ' 555 ');
select tests.expect_error($$insert into suppliers(business_name, tin) values ('Gamma 2', '555')$$, 'duplicate key');
insert into storage.objects(bucket_id, name)
values ('receipts', (select id::text || '/or-001.pdf' from receipts where receipt_no = 'OR-001' limit 1));
select tests.expect_true((select count(*) from storage.objects where bucket_id = 'receipts') = 1,
  'encoder can upload to the receipts bucket');
delete from storage.objects where bucket_id = 'receipts';
select tests.expect_true((select count(*) from storage.objects where bucket_id = 'receipts') = 1,
  'encoder cannot delete stored files');

-- ===== inactive user =====
select tests.login('f0000000-0000-0000-0000-000000000003');
select tests.expect_true((select count(*) from receipts) = 0, 'inactive user sees no receipts');
select tests.expect_error($$select save_receipt(tests.payload('OR-OFF', '11111111-0000-0000-0000-000000000001'))$$, 'not allowed');
select tests.expect_true((select count(*) from profiles) = 1, 'inactive user can still read only their own profile');

-- ===== pending user =====
select tests.login('70000000-0000-0000-0000-000000000004');
select tests.expect_true((select count(*) from profiles) = 1, 'pending user can read only their own profile');
select tests.expect_true((select count(*) from receipts) = 0, 'pending user sees no receipts');
select tests.expect_error($$select save_receipt(tests.payload('OR-PENDING', '11111111-0000-0000-0000-000000000001'))$$, 'not allowed');

-- Review operations are service-role-only and transactional.
reset role;
set role service_role;
select tests.expect_error($$select review_account('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'APPROVE')$$, 'cannot review their own');
select review_account('a0000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000004', 'APPROVE');
select review_account('a0000000-0000-0000-0000-000000000001', '80000000-0000-0000-0000-000000000005', 'REJECT');
select register_account_profile('90000000-0000-0000-0000-000000000006', 'New Applicant',
  'new@x.test', '11111111-0000-0000-0000-000000000001');
select tests.expect_true((select account_status = 'PENDING' and not is_active
  and company_id = '11111111-0000-0000-0000-000000000001' from profiles
  where id = '90000000-0000-0000-0000-000000000006'),
  'registration creates a pending encoder profile for the selected company');
reset role;

set role authenticated;
select tests.login('70000000-0000-0000-0000-000000000004');
select tests.expect_true((select account_status from profiles where id = auth.uid()) = 'APPROVED'
  and (select is_active from profiles where id = auth.uid()), 'approval activates the pending account');
select tests.expect_true((select count(*) from receipts) > 0, 'approved user can access receipts');

select tests.login('80000000-0000-0000-0000-000000000005');
select tests.expect_true((select account_status from profiles where id = auth.uid()) = 'REJECTED'
  and not (select is_active from profiles where id = auth.uid()), 'rejection preserves an inactive rejected account');
select tests.expect_true((select count(*) from receipts) = 0, 'rejected user sees no receipts');

-- ===== admin =====
select tests.login('a0000000-0000-0000-0000-000000000001');
select tests.expect_true((select count(*) from profiles) = 6, 'approved admin can list company account statuses');
select tests.expect_true((select count(*) from companies) = 1, 'admin can see only their own company');
select tests.expect_error($$insert into project_billings(
  company_id, project_id, billing_number, billing_date, gross_amount, net_amount
) values (
  '11111111-0000-0000-0000-000000000001',
  '22222222-0000-0000-0000-000000000001', 'BYPASS-BILL', current_date, 100, 100
)$$, 'permission denied');
select save_project_billing_configuration(
  '22222222-0000-0000-0000-000000000001',
  'a4000000-0000-0000-0000-000000000001',
  '{"mobilization_advance_amount":1000,"retention_cap_type":"percentage",
    "retention_cap_basis":"contract_amount","retention_cap_rate":10,
    "enabled_adjustments":{"mobilization_recovery":true,"retention":true,
      "previous_billing_adjustment":true,"materials_on_site":true}}'::jsonb
);
select create_project_billing('{
  "idempotency_key":"a4000000-0000-0000-0000-000000000021",
  "project_id":"22222222-0000-0000-0000-000000000001",
  "contract_id":"a4000000-0000-0000-0000-000000000001",
  "billing_date":"2026-11-25","gross_amount":1000,
  "adjustments":[{
    "idempotency_key":"a4000000-0000-0000-0000-000000000031",
    "adjustment_type":"mobilization_recovery","calculation_type":"manual",
    "calculation_basis":"current_period","amount":100,
    "details":{"description":"First mobilization recovery"}
  }]
}'::jsonb);
select create_project_billing('{
  "idempotency_key":"a4000000-0000-0000-0000-000000000021",
  "project_id":"22222222-0000-0000-0000-000000000001",
  "contract_id":"a4000000-0000-0000-0000-000000000001",
  "billing_date":"2026-11-25","gross_amount":1000,
  "adjustments":[{
    "idempotency_key":"a4000000-0000-0000-0000-000000000031",
    "adjustment_type":"mobilization_recovery","calculation_type":"manual",
    "calculation_basis":"current_period","amount":100,
    "details":{"description":"First mobilization recovery"}
  }]
}'::jsonb);
select tests.expect_true(
  (select count(*) = 1 from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000021')
  and (select count(*) = 1 from project_billing_adjustments where idempotency_key = 'a4000000-0000-0000-0000-000000000031')
  and (select net_amount = 1000 from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000021')
  and (select approval_status = 'Pending' from project_billing_adjustments
       where idempotency_key = 'a4000000-0000-0000-0000-000000000031'),
  'billing creation is idempotent and pending adjustments are excluded from payable totals');
select decide_project_billing_adjustment(
  (select id from project_billing_adjustments
   where idempotency_key = 'a4000000-0000-0000-0000-000000000031'),
  true, 'Approved recovery'
);
select tests.expect_true(
  (select net_amount = 900 and total_construction_deductions = 100
   from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000021')
  and (select approved_by = auth.uid() and approved_at is not null
   from project_billing_adjustments where idempotency_key = 'a4000000-0000-0000-0000-000000000031'),
  'approved adjustments update only their own billing and retain approver audit data');
select decide_project_billing(
  (select id from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000021'),
  true, 'Approved billing'
);
select create_project_billing('{
  "idempotency_key":"a4000000-0000-0000-0000-000000000024",
  "project_id":"22222222-0000-0000-0000-000000000001",
  "contract_id":"a4000000-0000-0000-0000-000000000001",
  "billing_date":"2026-11-26","billing_mode":"cumulative","gross_amount":1500
}'::jsonb);
select tests.expect_true(
  (select gross_amount = 500 and previous_billed = 1000
     and cumulative_gross_amount = 1500 and current_accomplishment = 500
   from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000024'),
  'cumulative billing subtracts previously approved billings exactly once');
select create_project_billing(jsonb_build_object(
  'idempotency_key','a4000000-0000-0000-0000-000000000025',
  'project_id','22222222-0000-0000-0000-000000000001',
  'contract_id','a4000000-0000-0000-0000-000000000001',
  'billing_date','2026-11-26','gross_amount',1000,
  'adjustments',jsonb_build_array(jsonb_build_object(
    'idempotency_key','a4000000-0000-0000-0000-000000000035',
    'adjustment_type','previous_billing_adjustment','calculation_type','fixed',
    'calculation_basis','not_applicable','amount',100,
    'details',jsonb_build_object(
      'description','Previous billing deduction',
      'previous_billing_id',(select id::text from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000021')
    )
  ))
));
select tests.expect_error($$select create_project_billing(jsonb_build_object(
  'idempotency_key','a4000000-0000-0000-0000-000000000026',
  'project_id','22222222-0000-0000-0000-000000000001',
  'contract_id','a4000000-0000-0000-0000-000000000001',
  'billing_date','2026-11-26','gross_amount',1000,
  'adjustments',jsonb_build_array(jsonb_build_object(
    'idempotency_key','a4000000-0000-0000-0000-000000000036',
    'adjustment_type','previous_billing_adjustment','calculation_type','fixed',
    'calculation_basis','not_applicable','amount',100,
    'details',jsonb_build_object(
      'description','Duplicate previous billing deduction',
      'previous_billing_id',(select id::text from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000021')
    )
  ))
))$$, 'duplicate key');
insert into storage.objects(bucket_id, name, owner)
select 'receipts', id::text || '/a4000000-0000-0000-0000-000000000071-progress.pdf', auth.uid()
from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000025';
select attach_project_billing_documents(
  (select id from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000025'),
  jsonb_build_array(jsonb_build_object(
    'name','progress.pdf',
    'document_path',(select id::text || '/a4000000-0000-0000-0000-000000000071-progress.pdf'
      from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000025'),
    'attachment_type','application/pdf',
    'idempotency_key','a4000000-0000-0000-0000-000000000071'
  ))
);
select attach_project_billing_documents(
  (select id from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000025'),
  jsonb_build_array(jsonb_build_object(
    'name','progress.pdf',
    'document_path',(select id::text || '/a4000000-0000-0000-0000-000000000071-progress.pdf'
      from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000025'),
    'attachment_type','application/pdf',
    'idempotency_key','a4000000-0000-0000-0000-000000000071'
  ))
);
select tests.expect_true((select count(*) = 1 from project_billing_attachments
  where idempotency_key = 'a4000000-0000-0000-0000-000000000071'),
  'billing document attachment is idempotent');
select tests.expect_true((select count(*) = 1 from project_billing_events
  where billing_id = (select id from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000025')
    and event_type = 'documents_attached'),
  'billing document attachment is recorded in activity history');
select tests.expect_error($$select attach_project_billing_documents(
  (select id from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000025'),
  '[{"name":"outside.pdf","document_path":"other-billing/outside.pdf","attachment_type":"application/pdf","idempotency_key":"a4000000-0000-0000-0000-000000000072"}]'::jsonb
)$$, 'invalid metadata or storage path');
select create_project_billing('{
  "idempotency_key":"a4000000-0000-0000-0000-000000000028",
  "project_id":"22222222-0000-0000-0000-000000000001",
  "contract_id":"a4000000-0000-0000-0000-000000000001",
  "billing_date":"2026-11-27","gross_amount":1000,
  "adjustments":[{
    "idempotency_key":"a4000000-0000-0000-0000-000000000038",
    "adjustment_type":"materials_on_site","calculation_type":"fixed",
    "calculation_basis":"current_period","amount":100,
    "details":{"description":"Approved site materials","quantity":2,"unit":"bag","unit_price":50}
  }]
}'::jsonb);
select tests.expect_error($$select decide_project_billing_adjustment(
  (select id from project_billing_adjustments where idempotency_key = 'a4000000-0000-0000-0000-000000000038'),
  true, 'Missing document'
)$$, 'supporting document');
insert into storage.objects(bucket_id, name, owner)
select 'receipts', id::text || '/a4000000-0000-0000-0000-000000000073-materials.pdf', auth.uid()
from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000028';
select attach_project_billing_documents(
  (select id from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000028'),
  jsonb_build_array(jsonb_build_object(
    'name','materials.pdf',
    'document_path',(select id::text || '/a4000000-0000-0000-0000-000000000073-materials.pdf'
      from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000028'),
    'attachment_type','application/pdf',
    'idempotency_key','a4000000-0000-0000-0000-000000000073'
  ))
);
select decide_project_billing_adjustment(
  (select id from project_billing_adjustments where idempotency_key = 'a4000000-0000-0000-0000-000000000038'),
  true, 'Documents reviewed'
);
select tests.expect_true((select approval_status = 'Approved'
  from project_billing_adjustments where idempotency_key = 'a4000000-0000-0000-0000-000000000038'),
  'materials on site remain pending until supported and individually approved');
select record_project_billing_payment(
  (select id from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000021'),
  400, '2026-11-26', 'Bank transfer', 'PAY-1', null, null, null,
  'a4000000-0000-0000-0000-000000000041'
);
select record_project_billing_payment(
  (select id from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000021'),
  400, '2026-11-26', 'Bank transfer', 'PAY-1', null, null, null,
  'a4000000-0000-0000-0000-000000000041'
);
select tests.expect_error($$select record_project_billing_payment(
  (select id from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000021'),
  501, '2026-11-26', 'Bank transfer', 'PAY-OVER', null, null, null,
  'a4000000-0000-0000-0000-000000000042'
)$$, 'exceeds the outstanding');
select tests.expect_true(
  (select count(*) = 1 from project_billing_collections
    where idempotency_key = 'a4000000-0000-0000-0000-000000000041')
  and (select collected_amount = 400 and payment_status = 'Partial'
    from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000021'),
  'payment requests are idempotent and cannot exceed receivables');
select tests.expect_error($$select reverse_project_billing(
  (select id from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000021'),
  'Attempted paid billing reversal'
)$$, 'payment records');
select create_project_billing('{
  "idempotency_key":"a4000000-0000-0000-0000-000000000027",
  "project_id":"22222222-0000-0000-0000-000000000001",
  "contract_id":"a4000000-0000-0000-0000-000000000001",
  "billing_date":"2026-11-26","gross_amount":1000
}'::jsonb);
select decide_project_billing(
  (select id from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000027'),
  true, 'Approved for reversal test'
);
select reverse_project_billing(
  (select id from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000027'),
  'Duplicate unpaid billing'
);
select tests.expect_true(
  (select status = 'Cancelled' and reversal_reason = 'Duplicate unpaid billing'
     and reversed_at is not null
   from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000027')
  and exists (select 1 from project_billing_events
    where billing_id = (select id from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000027')
      and event_type = 'billing_reversed'),
  'unpaid approved billing reversal retains reason and audit history');
select create_project_billing('{
  "idempotency_key":"a4000000-0000-0000-0000-000000000022",
  "project_id":"22222222-0000-0000-0000-000000000001",
  "contract_id":"a4000000-0000-0000-0000-000000000001",
  "billing_date":"2026-11-27","gross_amount":2000,
  "adjustments":[{
    "idempotency_key":"a4000000-0000-0000-0000-000000000032",
    "adjustment_type":"retention","calculation_type":"manual",
    "calculation_basis":"current_period","amount":300,
    "details":{"description":"Retention withheld"}
  }]
}'::jsonb);
select decide_project_billing_adjustment(
  (select id from project_billing_adjustments
   where idempotency_key = 'a4000000-0000-0000-0000-000000000032'),
  true, 'Approved retention'
);
select create_project_billing('{
  "idempotency_key":"a4000000-0000-0000-0000-000000000023",
  "project_id":"22222222-0000-0000-0000-000000000001",
  "contract_id":"a4000000-0000-0000-0000-000000000001",
  "billing_date":"2026-11-27","gross_amount":2000,
  "adjustments":[{
    "idempotency_key":"a4000000-0000-0000-0000-000000000033",
    "adjustment_type":"retention","calculation_type":"manual",
    "calculation_basis":"current_period","amount":201,
    "details":{"description":"Retention above percentage cap"}
  }]
}'::jsonb);
select tests.expect_error($$select decide_project_billing_adjustment(
  (select id from project_billing_adjustments
   where idempotency_key = 'a4000000-0000-0000-0000-000000000033'),
  true, 'Must exceed configured cap'
)$$, 'exceeds the configured cap');
select decide_project_billing(
  (select id from project_billings where idempotency_key = 'a4000000-0000-0000-0000-000000000022'),
  true, 'Approved billing'
);
select release_project_billing_retention(
  '22222222-0000-0000-0000-000000000001',
  'a4000000-0000-0000-0000-000000000001',
  100, '2026-11-28', 'RET-1', null, 'Partial release',
  'a4000000-0000-0000-0000-000000000051'
);
select release_project_billing_retention(
  '22222222-0000-0000-0000-000000000001',
  'a4000000-0000-0000-0000-000000000001',
  100, '2026-11-28', 'RET-1', null, 'Partial release',
  'a4000000-0000-0000-0000-000000000051'
);
select tests.expect_error($$select release_project_billing_retention(
  '22222222-0000-0000-0000-000000000001',
  'a4000000-0000-0000-0000-000000000001',
  201, '2026-11-28', 'RET-2', null, 'Over cap',
  'a4000000-0000-0000-0000-000000000052'
)$$, 'exceeds the outstanding');
select tests.expect_true(
  (select count(*) = 1 and sum(amount) = 100 from project_billing_retention_releases
   where project_id = '22222222-0000-0000-0000-000000000001')
  and (select count(*) = 1 and sum(amount) = 300 from project_billing_adjustments
   where adjustment_type = 'retention' and approval_status = 'Approved'),
  'retention releases are independent, idempotent, and capped by retained balances');
select tests.expect_error($$insert into petty_cash_transactions(
  company_id, fund_id, transaction_type, amount, transaction_date
) values (
  '11111111-0000-0000-0000-000000000001',
  'a5000000-0000-0000-0000-000000000002',
  'Expense', 10, '2026-11-21'
)$$, 'foreign key constraint');
select tests.expect_error($$insert into project_attendance(
  company_id, project_id, worker_id, attendance_date
) values (
  '11111111-0000-0000-0000-000000000001',
  '22222222-0000-0000-0000-000000000001',
  'a5000000-0000-0000-0000-000000000012',
  '2026-11-21'
)$$, 'foreign key constraint');
select tests.expect_error($$insert into petty_cash_transactions(
  company_id, fund_id, transaction_type, amount, transaction_date
) values (
  '11111111-0000-0000-0000-000000000001',
  'a5000000-0000-0000-0000-000000000001',
  'Invalid', 10, '2026-11-21'
)$$, 'petty_cash_transaction_type_check');
select tests.expect_error($$insert into project_labor_costs(
  company_id, project_id, period_start, period_end, regular_pay, overtime_pay, holiday_pay, total_pay
) values (
  '11111111-0000-0000-0000-000000000001',
  '22222222-0000-0000-0000-000000000001',
  '2026-11-01', '2026-10-31', 100, 20, 10, 130
)$$, 'labor_cost_period_check');
select tests.expect_error($$insert into safety_records(
  company_id, project_id, record_date, description, severity, status
) values (
  '11111111-0000-0000-0000-000000000001',
  '22222222-0000-0000-0000-000000000001',
  '2026-11-21', 'Invalid status test', 'Medium', 'Unknown'
)$$, 'safety_record_status_check');
select tests.expect_error($$insert into project_billings(
  company_id, project_id, contract_id, billing_number, billing_date, net_amount
) values (
  '11111111-0000-0000-0000-000000000001',
  '22222222-0000-0000-0000-000000000001',
  'a4000000-0000-0000-0000-000000000002',
  'CROSS-BILL', '2026-11-21', 100
)$$, 'permission denied');
select tests.expect_error($$insert into project_billing_collections(company_id, billing_id, collection_date, amount)
  values ('11111111-0000-0000-0000-000000000001',
          'a4000000-0000-0000-0000-000000000012',
          '2026-11-21', 10)$$, 'permission denied');
select tests.expect_error($$select create_project_billing('{
  "idempotency_key":"a4000000-0000-0000-0000-000000000061",
  "project_id":"22222222-0000-0000-0000-000000000002",
  "gross_amount":10
}'::jsonb)$$, 'not available in this company');
select tests.expect_error($$select record_project_billing_payment(
  'a4000000-0000-0000-0000-000000000012',
  1, '2026-11-21', 'Cash', 'CROSS-PAY', null, null, null,
  'a4000000-0000-0000-0000-000000000062'
)$$, 'approved billing');
select tests.expect_error($$insert into billing_attachment_overrides(company_id, billing_id, reason)
  values ('11111111-0000-0000-0000-000000000001',
          'a4000000-0000-0000-0000-000000000012',
          'Cross-company override')$$, 'foreign key constraint');
select tests.expect_true((select outstanding_amount = 87000
  from project_billings
  where id = 'a4000000-0000-0000-0000-000000000011'),
  'billing outstanding receivable is net amount minus collections');
select tests.expect_error($$update project_billings
  set collected_amount = 112001
  where id = 'a4000000-0000-0000-0000-000000000011'$$, 'permission denied');
select tests.expect_error($$update project_billings
  set vat_rate = 101
  where id = 'a4000000-0000-0000-0000-000000000011'$$, 'permission denied');
select tests.expect_error($$insert into project_documents(company_id, project_id, category, document_name)
  values ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000002', 'Plan', 'Cross-company Plan')$$,
  'same company');
select tests.expect_error($$insert into project_closeout_records(company_id, project_id, certificate_type)
  values ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000002', 'Cross-company')$$,
  'same company');
insert into bids(id, company_id, bid_reference, agency_or_client, project_id)
values ('a2000000-0000-0000-0000-000000000001',
        '11111111-0000-0000-0000-000000000001', 'ACME-01', 'Acme Client',
        '22222222-0000-0000-0000-000000000001');
insert into cost_estimates(id, company_id, bid_id, project_id, name)
values ('a2000000-0000-0000-0000-000000000002',
        '11111111-0000-0000-0000-000000000001',
        'a2000000-0000-0000-0000-000000000001',
        '22222222-0000-0000-0000-000000000001', 'Acme Estimate');
insert into cost_estimate_items(company_id, estimate_id, description)
values ('11111111-0000-0000-0000-000000000001',
        'a2000000-0000-0000-0000-000000000002', 'Foundation');
select tests.expect_true((select count(*) = 1 from cost_estimate_items
  where estimate_id = 'a2000000-0000-0000-0000-000000000002'),
  'same-company bid and estimate relationships are allowed');
select tests.expect_error($$insert into cost_estimates(company_id, bid_id, name)
  values ('11111111-0000-0000-0000-000000000001',
          '33333333-0000-0000-0000-000000000010', 'Cross-company Estimate')$$,
  'foreign key constraint');
select tests.expect_error($$insert into cost_estimate_items(company_id, estimate_id, description)
  values ('11111111-0000-0000-0000-000000000001',
          '33333333-0000-0000-0000-000000000011', 'Cross-company item')$$,
  'foreign key constraint');
select tests.expect_error($$update cost_estimates set bid_id = '33333333-0000-0000-0000-000000000010'
  where id = 'a2000000-0000-0000-0000-000000000002'$$, 'foreign key constraint');
select tests.expect_error($$update cost_estimate_items
  set estimate_id = '33333333-0000-0000-0000-000000000011'
  where estimate_id = 'a2000000-0000-0000-0000-000000000002'$$, 'foreign key constraint');
delete from bids where id = 'a2000000-0000-0000-0000-000000000001';
select tests.expect_true((select bid_id is null from cost_estimates
  where id = 'a2000000-0000-0000-0000-000000000002'),
  'deleting a bid preserves its estimate and clears the optional bid reference');
delete from cost_estimates where id = 'a2000000-0000-0000-0000-000000000002';
select tests.expect_true((select count(*) = 0 from cost_estimate_items
  where estimate_id = 'a2000000-0000-0000-0000-000000000002'),
  'deleting an estimate cascades its items');
select tests.expect_true((select count(*) from activity_log where action = 'receipt.create') = 2, 'admin sees receipt.create log rows');
select tests.expect_true((select count(*) from activity_log where action like 'suppliers.%') >= 1, 'supplier changes are logged by trigger');
select tests.expect_error($$delete from suppliers where id = '11111111-0000-0000-0000-000000000001'$$, 'violates foreign key');
select tests.expect_error($$select admin_update_profile('a0000000-0000-0000-0000-000000000001', 'Ada', 'encoder', true)$$, 'last active administrator');
select tests.expect_error($$select admin_update_profile('a0000000-0000-0000-0000-000000000001', 'Ada', 'admin', false)$$, 'last active administrator');
select admin_update_profile('e0000000-0000-0000-0000-000000000002', 'Eli E.', 'encoder', true);
select tests.expect_true((select full_name from profiles where id = 'e0000000-0000-0000-0000-000000000002') = 'Eli E.', 'admin can rename a user');
select tests.expect_true((select array_length(delete_receipt((select id from receipts where receipt_no = 'OR-001' and supplier_id = '11111111-0000-0000-0000-000000000001')), 1)) = 1, 'admin delete_receipt returns the storage paths');
select tests.expect_true((select count(*) from receipts) = 1 and (select count(*) from receipt_items) = 2, 'delete cascades items of the deleted receipt only');
delete from storage.objects where bucket_id = 'receipts';
select tests.expect_true((select count(*) from storage.objects where bucket_id = 'receipts') = 0,
  'admin can delete stored files');
select tests.expect_true((select count(*) from activity_log where action = 'receipt.delete') = 1, 'receipt.delete is logged');
select tests.expect_true((select approve_ai_import_receipt(jsonb_set(
  jsonb_set(tests.payload('AI-001', '11111111-0000-0000-0000-000000000001'),
    '{company_id}', to_jsonb('33333333-0000-0000-0000-000000000003'::text), true),
  '{attachments}', '[]'::jsonb))) is not null, 'administrator can approve an AI import through the secured RPC');
select tests.expect_true((select company_id = '11111111-0000-0000-0000-000000000001'
  from receipts where receipt_no = 'AI-001'), 'AI import company comes from authenticated supplier scope, not the payload');
select tests.expect_true((select count(*) from receipt_attachments
  where receipt_id = (select id from receipts where receipt_no = 'AI-001')) = 0,
  'AI import cannot attach metadata before a successful receipt save');
insert into storage.objects(bucket_id, name)
select 'receipts', id::text || '/ai-source.pdf'
from receipts where receipt_no = 'AI-001';
select tests.expect_true((select approve_ai_import_receipt(jsonb_set(
  jsonb_set(jsonb_set(tests.payload('AI-001', '11111111-0000-0000-0000-000000000001'),
    '{id}', to_jsonb((select id from receipts where receipt_no = 'AI-001')::text), true),
    '{operation}', '"attachments"'::jsonb, true),
  '{attachments}', jsonb_build_array(jsonb_build_object(
    'file_name', 'ai-source.pdf',
    'storage_path', (select id::text || '/ai-source.pdf' from receipts where receipt_no = 'AI-001'))), true))
  = (select id from receipts where receipt_no = 'AI-001')),
  'AI import links only an existing private object to its saved receipt');
select tests.expect_true((select count(*) from receipt_attachments
  where receipt_id = (select id from receipts where receipt_no = 'AI-001')) = 1,
  'attachment metadata is linked after server-side receipt and object checks');
select tests.expect_error($$select approve_ai_import_receipt(tests.payload('AI-CROSS', '33333333-0000-0000-0000-000000000003'))$$,
  'supplier in your company');
select tests.expect_error($$select approve_ai_import_receipt(jsonb_set(
  tests.payload('AI-UPDATE', '11111111-0000-0000-0000-000000000001'),
  '{id}', to_jsonb('aaaaaaaa-0000-0000-0000-000000000001'::text), true))$$,
  'only create new receipts or attach files');
select tests.expect_true((select count(*) from activity_log
  where action = 'ai_receipt_import.approved') = 1, 'AI import approval is audited without receipt contents');
select tests.expect_true((select count(*) from activity_log
  where action = 'receipt.ai_import.created') = 1, 'AI-created receipt is audited');

-- ===== royalties =====
select tests.expect_error($$insert into royalty_records(
  company_id, client_name, billing_date, billing_amount, vat_treatment,
  royalty_rate, royalty_basis, withholding_rate, withholding_basis, idempotency_key
) values (
  '11111111-0000-0000-0000-000000000001', 'Direct write', current_date, 100,
  'NON_VAT', 3, 'VAT_EXCLUSIVE', 2, 'VAT_EXCLUSIVE',
  'a4400000-0000-0000-0000-000000000001'
)$$, 'permission denied');
select tests.expect_error($$insert into royalty_record_events(company_id, action)
  values ('11111111-0000-0000-0000-000000000001', 'forged')$$, 'permission denied');
select tests.expect_error($$select save_royalty_record(null, '{
  "idempotency_key":"a4400000-0000-0000-0000-000000000011",
  "client_name":"Cross-company project","project_id":"22222222-0000-0000-0000-000000000002",
  "billing_date":"2026-11-27","billing_amount":100,"vat_treatment":"NON_VAT",
  "royalty_rate":3,"royalty_basis":"VAT_EXCLUSIVE",
  "withholding_rate":2,"withholding_basis":"VAT_EXCLUSIVE"
}'::jsonb)$$, 'Choose a project in your company');
select tests.expect_error($$select save_royalty_record(null, '{
  "idempotency_key":"a4400000-0000-0000-0000-000000000012",
  "client_name":"Cross-company contract","project_id":"22222222-0000-0000-0000-000000000001",
  "contract_id":"a4000000-0000-0000-0000-000000000002",
  "billing_date":"2026-11-27","billing_amount":100,"vat_treatment":"NON_VAT",
  "royalty_rate":3,"royalty_basis":"VAT_EXCLUSIVE",
  "withholding_rate":2,"withholding_basis":"VAT_EXCLUSIVE"
}'::jsonb)$$, 'Choose a contract in your company');
select tests.expect_error($$select save_royalty_record(null, '{
  "idempotency_key":"a4400000-0000-0000-0000-000000000013",
  "client_name":"Cross-company supplier","supplier_id":"33333333-0000-0000-0000-000000000003",
  "billing_date":"2026-11-27","billing_amount":100,"vat_treatment":"NON_VAT",
  "royalty_rate":3,"royalty_basis":"VAT_EXCLUSIVE",
  "withholding_rate":2,"withholding_basis":"VAT_EXCLUSIVE"
}'::jsonb)$$, 'Choose a supplier in your company');
select save_royalty_company_settings('{
  "default_vat_rate":"12","default_royalty_rate":"4",
  "default_royalty_basis":"VAT_EXCLUSIVE","default_withholding_rate":"2",
  "default_withholding_basis":"BILLING_AMOUNT",
  "deduction_confirmation_threshold":"10000"
}'::jsonb);
update suppliers set tax_classification = 'VAT_REGISTERED'
where id = '11111111-0000-0000-0000-000000000001';
select save_royalty_record(null, '{
  "idempotency_key":"a4400000-0000-0000-0000-000000000021",
  "supplier_id":"11111111-0000-0000-0000-000000000001",
  "client_name":"Acme Royalty","project_id":"22222222-0000-0000-0000-000000000001",
  "contract_id":"a4000000-0000-0000-0000-000000000001",
  "billing_date":"2026-11-27","billing_amount":"1120",
  "vat_treatment":"VAT_INCLUSIVE","vat_rate":"12",
  "royalty_rate":"3","royalty_basis":"VAT_EXCLUSIVE",
  "withholding_rate":"2","withholding_basis":"BILLING_AMOUNT",
  "additional_withholding_rate":"1","additional_withholding_basis":"VAT_EXCLUSIVE",
  "remarks":"First royalty record"
}'::jsonb);
select tests.expect_true(
  (select count(*) = 1 from royalty_records
   where idempotency_key = 'a4400000-0000-0000-0000-000000000021')
  and (select royalty_base = 1000 and royalty_amount = 30
       and withholding_base = 1120 and withholding_amount = 22.40
       and additional_withholding_amount = 10 and gross_billing_amount = 1120
       and initial_net_amount = 1057.60 and contract_amount = 5000
       and supplier_tax_classification = 'VAT_REGISTERED'
       and company_id = '11111111-0000-0000-0000-000000000001'
       from royalty_records
       where idempotency_key = 'a4400000-0000-0000-0000-000000000021'),
  'royalty record stores independent rates, calculation bases, contract snapshot and net calculation');
select tests.expect_true((select (save_royalty_record(null, '{
  "idempotency_key":"a4400000-0000-0000-0000-000000000021",
  "supplier_id":"11111111-0000-0000-0000-000000000001",
  "client_name":"Acme Royalty","project_id":"22222222-0000-0000-0000-000000000001",
  "contract_id":"a4000000-0000-0000-0000-000000000001",
  "billing_date":"2026-11-27","billing_amount":"1120",
  "vat_treatment":"VAT_INCLUSIVE","vat_rate":"12",
  "royalty_rate":"3","royalty_basis":"VAT_EXCLUSIVE",
  "withholding_rate":"2","withholding_basis":"BILLING_AMOUNT",
  "additional_withholding_rate":"1","additional_withholding_basis":"VAT_EXCLUSIVE",
  "remarks":"First royalty record"
}'::jsonb)->>'idempotent')::boolean),
  'retrying a royalty record with the same request key is idempotent');
select tests.expect_true(
  (select count(*) = 1 from royalty_record_events
   where record_id = (select id from royalty_records
     where idempotency_key = 'a4400000-0000-0000-0000-000000000021')
     and action = 'record_created')
  and (select count(*) = 1 from royalty_record_events
       where action = 'company_settings_updated'),
  'royalty record and company setting changes are audited');
select tests.expect_true((select (record_royalty_return(
  (select id from royalty_records
   where idempotency_key = 'a4400000-0000-0000-0000-000000000021'),
  '{
    "idempotency_key":"a4400000-0000-0000-0000-000000000031",
    "amount":"7.40","return_date":"2026-11-28","reference":"RET-001"
  }'::jsonb)->>'outstanding_return')::numeric = 15),
  'partial royalty withholding return updates the outstanding balance');
select tests.expect_true((select (record_royalty_return(
  (select id from royalty_records
   where idempotency_key = 'a4400000-0000-0000-0000-000000000021'),
  '{
    "idempotency_key":"a4400000-0000-0000-0000-000000000031",
    "amount":"7.40","return_date":"2026-11-28","reference":"RET-001"
  }'::jsonb)->>'idempotent')::boolean),
  'retrying a withholding return does not duplicate its transaction');
select tests.expect_error($$select record_royalty_return(
  (select id from royalty_records
   where idempotency_key = 'a4400000-0000-0000-0000-000000000021'),
  '{
    "idempotency_key":"a4400000-0000-0000-0000-000000000032",
    "amount":"15.01","return_date":"2026-11-29"
  }'::jsonb
)$$, 'cannot exceed the outstanding withholding');
select record_royalty_return(
  (select id from royalty_records
   where idempotency_key = 'a4400000-0000-0000-0000-000000000021'),
  '{
    "idempotency_key":"a4400000-0000-0000-0000-000000000033",
    "amount":"15","return_date":"2026-11-29","reference":"RET-002"
  }'::jsonb
);
select tests.expect_true(
  (select returned_amount = 22.40 and outstanding_return = 0
       and final_net_amount = 1080 and status = 'completed'
   from royalty_records
   where idempotency_key = 'a4400000-0000-0000-0000-000000000021')
  and (select count(*) = 2 from royalty_returns
       where record_id = (select id from royalty_records
         where idempotency_key = 'a4400000-0000-0000-0000-000000000021'))
  and (select count(*) = 2 from royalty_record_events
       where record_id = (select id from royalty_records
         where idempotency_key = 'a4400000-0000-0000-0000-000000000021')
         and action = 'return_recorded'),
  'full royalty return preserves individual return transactions and audit history');
select tests.expect_error($$select save_royalty_record(null, '{
  "idempotency_key":"a4400000-0000-0000-0000-000000000021",
  "client_name":"Changed retry","billing_date":"2026-11-27",
  "billing_amount":1120,"vat_treatment":"VAT_INCLUSIVE",
  "vat_rate":12,"royalty_rate":3,"royalty_basis":"VAT_EXCLUSIVE",
  "withholding_rate":2,"withholding_basis":"BILLING_AMOUNT"
}'::jsonb)$$, 'cannot be reused for a different record');
select tests.expect_true((select count(*) = 0 from royalty_records
  where company_id = '33333333-0000-0000-0000-000000000003'),
  'company admin cannot create royalty records for another company');

select tests.login('e0000000-0000-0000-0000-000000000002');
select tests.expect_true((select count(*) = 1 from royalty_records)
  and (select count(*) = 2 from royalty_returns)
  and (select count(*) = 1 from royalty_company_settings),
  'encoder can read only same-company royalty records, returns and settings');
select tests.expect_error($$select save_royalty_company_settings(
  '{"default_royalty_rate":4}'::jsonb
)$$, 'Only a Creator or company Admin');
select tests.expect_error($$select save_royalty_record(null, '{
  "idempotency_key":"a4400000-0000-0000-0000-000000000042",
  "client_name":"Encoder attempt","billing_date":"2026-11-30",
  "billing_amount":100,"vat_treatment":"NON_VAT",
  "royalty_rate":3,"royalty_basis":"VAT_EXCLUSIVE",
  "withholding_rate":2,"withholding_basis":"VAT_EXCLUSIVE"
}'::jsonb)$$, 'Only a Creator or company Admin');
select tests.expect_error($$select record_royalty_return(
  (select id from royalty_records limit 1),
  '{"idempotency_key":"a4400000-0000-0000-0000-000000000041",
    "amount":"1","return_date":"2026-11-30"}'::jsonb
)$$, 'Only a Creator or company Admin');
select tests.login('a0000000-0000-0000-0000-000000000001');

-- ===== creator =====
select tests.login('c0000000-0000-0000-0000-000000000007');
select tests.expect_true(is_admin() and is_creator(), 'Creator has administrative permissions');
select tests.expect_true((select count(*) = 0 from royalty_records)
  and (select count(*) = 0 from royalty_returns)
  and (select count(*) = 0 from royalty_company_settings),
  'Creator royalty reads remain scoped to the Creator account company');
select save_royalty_record(null, '{
  "idempotency_key":"a4400000-0000-0000-0000-000000000051",
  "client_name":"Beta Royalty","project_id":"22222222-0000-0000-0000-000000000002",
  "contract_id":"a4000000-0000-0000-0000-000000000002",
  "billing_date":"2026-11-27","billing_amount":"100",
  "vat_treatment":"NON_VAT","royalty_rate":"4","royalty_basis":"BILLING_AMOUNT",
  "withholding_rate":"2","withholding_basis":"VAT_EXCLUSIVE"
}'::jsonb);
select tests.expect_true((select count(*) = 1 from royalty_records
  where company_id = '33333333-0000-0000-0000-000000000003'
    and client_name = 'Beta Royalty'),
  'Creator writes are restricted to the Creator account company');
select tests.expect_error($$select approve_ai_import_receipt(tests.payload('AI-CREATOR', '33333333-0000-0000-0000-000000000003'))$$,
  'administrator role required');
select tests.expect_true((select count(*) from companies) = 3, 'Creator can see every company');
select tests.expect_true((select count(*) from suppliers) = 4, 'Creator can see data across companies');
select tests.expect_true((select count(*) from profiles) = 7, 'Creator can see every account');
select tests.expect_true((select count(*) from bug_reports) = 1, 'Creator can see submitted bug reports');
select tests.expect_true((select count(*) from storage.objects where bucket_id = 'bug-reports') = 1,
  'Creator can view submitted report images');
update companies set name = 'Beta Ltd Updated'
where id = '33333333-0000-0000-0000-000000000003';
select tests.expect_true((select name from companies where id = '33333333-0000-0000-0000-000000000003') = 'Beta Ltd Updated',
  'Creator can edit a company across company scopes');
select tests.expect_error($$delete from companies where id = '33333333-0000-0000-0000-000000000003'$$,
  'violates foreign key');
select tests.expect_true(creator_broadcast(array[
  'a0000000-0000-0000-0000-000000000001'::uuid,
  'e0000000-0000-0000-0000-000000000002'::uuid,
  'c0000000-0000-0000-0000-000000000007'::uuid
], 'System notice') = 3, 'Creator broadcast includes the Creator and every selected recipient');
select tests.expect_true((select count(*) from custom_messages where is_broadcast and body = 'System notice') = 3,
  'broadcast rows are available to recipients and history');
select tests.expect_true((select count(*) from custom_messages
  where is_broadcast and body = 'System notice'
    and sender_id = recipient_id
    and recipient_id = 'c0000000-0000-0000-0000-000000000007') = 1,
  'Creator receives a persisted copy of an everyone broadcast');
insert into custom_messages(recipient_id, body)
values ('a0000000-0000-0000-0000-000000000001', 'Keep this conversation');
select tests.expect_true((select recipient_name from creator_message_history()
  where body = 'Keep this conversation') = 'Ada Admin', 'Creator history includes cross-company chats');

reset role;
delete from auth.users where id = 'a0000000-0000-0000-0000-000000000001';
set role authenticated;
select tests.login('c0000000-0000-0000-0000-000000000007');
select tests.expect_true((select recipient_id is null and recipient_name = 'Deleted user'
  and body = 'Keep this conversation' from creator_message_history()
  where body = 'Keep this conversation'), 'account deletion preserves anonymized chat history');

reset role;
set role service_role;
select register_company_admin_profile('d0000000-0000-0000-0000-000000000008',
  'New Company Admin', 'owner@newco.test', 'New Company');
select tests.expect_true((select role = 'admin' and account_status = 'APPROVED' and is_active
  and company_id = (select id from companies where name = 'New Company')
  from profiles where id = 'd0000000-0000-0000-0000-000000000008'),
  'public Admin registration creates an active account and company');
reset role;

create table public.cleanup_attachment_reference_probe(reference_data jsonb);
insert into public.cleanup_attachment_reference_probe(reference_data)
values ('{"details":{"object_path":"cleanup/other-table-ref.pdf"}}'::jsonb);

insert into receipt_attachments(receipt_id, file_name, storage_path)
select id, 'cleanup-receipt-ref.pdf', 'cleanup/receipt-ref.pdf'
from receipts where receipt_no = 'AI-001';
insert into project_billing_attachments(
  company_id, billing_id, attachment_name, document_path, attachment_type
)
select company_id, id, 'cleanup-billing-ref.pdf', 'cleanup/billing-ref.pdf', 'application/pdf'
from project_billings
where idempotency_key = 'a4000000-0000-0000-0000-000000000025';

insert into storage.objects(bucket_id, name, created_at) values
  ('receipts', 'cleanup/orphan.pdf', now() - interval '31 days'),
  ('receipts', 'cleanup/receipt-ref.pdf', now() - interval '31 days'),
  ('receipts', 'cleanup/billing-ref.pdf', now() - interval '31 days'),
  ('receipts', 'cleanup/other-table-ref.pdf', now() - interval '31 days'),
  ('receipts', 'cleanup/young-orphan.pdf', now() - interval '29 days');

create temp table cleanup_preview_result(result jsonb);
insert into cleanup_preview_result
select public.begin_receipt_storage_cleanup(30, 10, true);
select tests.expect_true((select (result->>'candidate_count')::integer = 1
  and (result->>'skipped_count')::integer = 3
  and result->>'status' = 'completed'
  and jsonb_array_length(result->'candidates') = 0
  from cleanup_preview_result),
  'preview finds only old unreferenced objects and reports referenced-object skips');
select tests.expect_true((select count(*) = 1
  from public.receipt_storage_cleanup_items i
  join public.receipt_storage_cleanup_runs r on r.id = i.run_id
  where r.dry_run and i.outcome = 'candidate'
    and i.object_path_hash ~ '^[0-9a-f]{64}$'),
  'cleanup audit stores a hashed identity rather than a raw object path');
select tests.expect_true((select count(*) = 1 from storage.objects
  where bucket_id = 'receipts' and name = 'cleanup/young-orphan.pdf'),
  'objects younger than the grace period remain untouched');
select tests.expect_error($$select public.begin_receipt_storage_cleanup(29, 1, true)$$,
  'Grace period must be between 30');
select tests.expect_error($$select public.begin_receipt_storage_cleanup(30, 101, true)$$,
  'Batch limit must be between 1 and 100');

create temp table cleanup_execution_result(result jsonb);
do $$
declare
  v_started jsonb;
  v_finished jsonb;
  v_run_id uuid;
  v_path text;
  v_write_blocked boolean := false;
begin
  v_started := public.begin_receipt_storage_cleanup(30, 1, false);
  v_run_id := (v_started->>'run_id')::uuid;
  v_path := v_started->'candidates'->>0;
  if v_path <> 'cleanup/orphan.pdf' then
    raise exception 'FAIL cleanup selected unexpected path';
  end if;
  begin
    insert into receipt_attachments(receipt_id, file_name, storage_path)
    select id, 'cleanup-claim-test.pdf', v_path
    from receipts where receipt_no = 'AI-001';
  exception when others then
    v_write_blocked := position('being cleaned up' in lower(sqlerrm)) > 0;
  end;
  if not v_write_blocked then
    raise exception 'FAIL cleanup did not protect the candidate from a concurrent attachment';
  end if;
  if not public.recheck_receipt_storage_cleanup_candidate(v_run_id, v_path) then
    raise exception 'FAIL cleanup rejected its still-unreferenced candidate';
  end if;
  delete from storage.objects where bucket_id = 'receipts' and name = v_path;
  perform public.record_receipt_storage_cleanup_result(v_run_id, v_path, true);
  v_finished := public.finish_receipt_storage_cleanup(v_run_id, array[v_path], '{}'::text[]);
  insert into cleanup_execution_result values (v_finished);
end $$;
select tests.expect_true((select (result->>'candidate_count')::integer = 1
  and (result->>'deleted_count')::integer = 1
  and (result->>'skipped_count')::integer = 3
  and result->>'status' = 'completed'
  from cleanup_execution_result),
  'bounded execution rechecks, deletes one candidate, and records referenced-object skips and final counts');
select tests.expect_true(not exists (
    select 1 from storage.objects
    where bucket_id = 'receipts' and name = 'cleanup/orphan.pdf'
  ) and exists (
    select 1 from storage.objects
    where bucket_id = 'receipts' and name = 'cleanup/receipt-ref.pdf'
  ) and exists (
    select 1 from storage.objects
    where bucket_id = 'receipts' and name = 'cleanup/billing-ref.pdf'
  ) and exists (
    select 1 from storage.objects
    where bucket_id = 'receipts' and name = 'cleanup/other-table-ref.pdf'
  ),
  'cleanup preserves receipt, billing, and other-table references');
select tests.expect_true(not has_function_privilege(
    'anon', 'public.begin_receipt_storage_cleanup(integer,integer,boolean)', 'EXECUTE')
  and not has_function_privilege(
    'authenticated', 'public.begin_receipt_storage_cleanup(integer,integer,boolean)', 'EXECUTE')
  and has_function_privilege(
    'service_role', 'public.begin_receipt_storage_cleanup(integer,integer,boolean)', 'EXECUTE')
  and not has_function_privilege(
    'authenticated', 'public.finish_receipt_storage_cleanup(uuid,text[],text[])', 'EXECUTE')
  and not has_function_privilege(
    'authenticated', 'public.record_receipt_storage_cleanup_result(uuid,text,boolean)', 'EXECUTE')
  and not has_table_privilege('authenticated', 'public.receipt_storage_cleanup_runs', 'SELECT')
  and not has_table_privilege('authenticated', 'public.receipt_storage_cleanup_items', 'SELECT'),
  'cleanup controls and audit tables are restricted to server-side service role');
drop table public.cleanup_attachment_reference_probe;

select tests.expect_true((select relrowsecurity from pg_class where oid = 'public.ducky_ai_memory'::regclass),
  'Ducky memory has row-level security enabled');
select tests.expect_true(not has_table_privilege('anon', 'public.ducky_ai_memory', 'SELECT')
  and not has_table_privilege('authenticated', 'public.ducky_ai_memory', 'SELECT')
  and has_table_privilege('service_role', 'public.ducky_ai_memory', 'SELECT,INSERT,UPDATE,DELETE'),
  'only the authenticated Edge Function service role can access Ducky memory');

select 'ALL ASSERTIONS PASSED' as result;
