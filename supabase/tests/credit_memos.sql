-- Credit memo numbering, cap, issue lock, change-order idempotency, and RLS.
-- Run after 20270108010000_credit_memos.sql. The whole script rolls back.
-- Expect NOTICE lines that start with PASS.
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/credit_memos.sql

begin;

grant select on public.support_sessions to authenticated;

do $$
declare
  v_office uuid := gen_random_uuid();
  v_tech uuid := gen_random_uuid();
  v_portal uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_org uuid := gen_random_uuid();
  v_other_org uuid := gen_random_uuid();
  v_customer text := 'cus-credit-memo-check';
  v_invoice text := 'inv-credit-memo-check';
  v_memo text;
  v_memo2 text;
  v_created boolean;
  v_number integer;
  v_count bigint;
  v_notes text;
  v_status text;
  v_result jsonb;
  v_credits integer;
  v_deleted integer;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at
  ) values
    (v_office, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
     'office-credit-memo@example.com', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_tech, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
     'tech-credit-memo@example.com', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_portal, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
     'portal-credit-memo@example.com', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_other, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
     'other-credit-memo@example.com', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now());

  insert into public.organizations (id, name, slug, settings)
  values
    (v_org, 'Credit Shop', 'credit-shop-' || v_org::text, jsonb_build_object('nextCreditMemoNumber', 40)),
    (v_other_org, 'Other Shop', 'other-credit-shop-' || v_other_org::text, '{}'::jsonb);

  insert into public.organization_members (organization_id, user_id, role)
  values
    (v_org, v_office, 'office'),
    (v_org, v_tech, 'tech'),
    (v_other_org, v_other, 'office');

  insert into public.customers (
    id, organization_id, company_name, first_name, last_name, email, auth_user_id
  ) values (
    v_customer, v_org, 'Credit Co', 'Pat', 'Portal', 'pat@example.com', v_portal
  );

  insert into public.invoices (
    id, organization_id, number, customer_id, status, issue_date, due_date,
    line_items, tax_rate_bps
  ) values (
    v_invoice, v_org, 501, v_customer, 'sent', current_date, current_date + 14,
    '[{"id":"l1","description":"Service","quantity":1,"unitCents":10000}]'::jsonb,
    0
  );

  perform set_config('request.jwt.claim.sub', v_office::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_office, 'role', 'authenticated', 'aal', 'aal1')::text,
    true
  );
  execute 'set local role authenticated';

  v_result := public.create_credit_memo(jsonb_build_object(
    'id', 'cm-floor',
    'organization_id', v_org,
    'invoice_id', v_invoice,
    'line_items', '[{"id":"c1","description":"Credit","quantity":1,"unitCents":2500}]'::jsonb,
    'tax_rate_bps', 0,
    'notes', 'Staff only note'
  ));
  v_number := (v_result->'credit_memo'->>'number')::integer;
  if v_number <> 40 then
    raise exception 'FAIL: numbering floor expected 40, got %', v_number;
  end if;
  raise notice 'PASS numbering floor is 40';

  begin
    perform public.create_credit_memo(jsonb_build_object(
      'organization_id', v_org,
      'invoice_id', v_invoice,
      'line_items', '[{"id":"c2","description":"Too much","quantity":1,"unitCents":10001}]'::jsonb,
      'tax_rate_bps', 0
    ));
    raise exception 'FAIL: credit above the invoice amount was accepted';
  exception
    when others then
      if sqlerrm like 'FAIL:%' then raise; end if;
      if sqlerrm not like '%more than the invoice%' then
        raise exception 'FAIL: wrong cap error: %', sqlerrm;
      end if;
  end;
  raise notice 'PASS credit cannot exceed the invoice amount';

  v_result := public.create_credit_memo(jsonb_build_object(
    'id', 'cm-change-order',
    'organization_id', v_org,
    'invoice_id', v_invoice,
    'change_order_id', 'co-credit-check',
    'line_items', '[{"id":"c3","description":"Removed part","quantity":1,"unitCents":1200}]'::jsonb,
    'tax_rate_bps', 0
  ));
  v_created := (v_result->>'created')::boolean;
  if v_created is not true then
    raise exception 'FAIL: first change-order credit was not created';
  end if;
  v_result := public.create_credit_memo(jsonb_build_object(
    'id', 'cm-change-order-again',
    'organization_id', v_org,
    'invoice_id', v_invoice,
    'change_order_id', 'co-credit-check',
    'line_items', '[{"id":"c3","description":"Removed part","quantity":1,"unitCents":1200}]'::jsonb,
    'tax_rate_bps', 0
  ));
  if (v_result->>'created')::boolean is not false then
    raise exception 'FAIL: second change-order credit created another memo';
  end if;
  select count(*) into v_count
  from public.credit_memos
  where change_order_id = 'co-credit-check' and status <> 'void';
  if v_count <> 1 then
    raise exception 'FAIL: expected one live change-order credit, got %', v_count;
  end if;
  raise notice 'PASS change order creates exactly one draft credit memo';

  update public.credit_memos
  set status = 'issued', issued_at = now()
  where id = 'cm-floor' and status = 'draft';
  update public.credit_memos
  set status = 'issued'
  where id = 'cm-floor' and status = 'draft';
  if found then
    raise exception 'FAIL: issuing twice updated the credit memo again';
  end if;
  select status into v_status from public.credit_memos where id = 'cm-floor';
  if v_status <> 'issued' then
    raise exception 'FAIL: credit memo was not issued';
  end if;
  raise notice 'PASS issuing twice updates nothing (route returns 409)';

  -- Only a draft may be deleted. An issued memo stays, and can only be voided.
  v_result := public.create_credit_memo(jsonb_build_object(
    'id', 'cm-draft-delete',
    'organization_id', v_org,
    'invoice_id', v_invoice,
    'line_items', '[{"id":"c4","description":"Draft to delete","quantity":1,"unitCents":500}]'::jsonb,
    'tax_rate_bps', 0
  ));
  delete from public.credit_memos where id = 'cm-draft-delete';
  get diagnostics v_deleted = row_count;
  if v_deleted <> 1 then
    raise exception 'FAIL: office could not delete a draft credit memo';
  end if;
  delete from public.credit_memos where id = 'cm-floor';
  get diagnostics v_deleted = row_count;
  if v_deleted <> 0 then
    raise exception 'FAIL: office deleted an issued credit memo';
  end if;
  select count(*) into v_count from public.credit_memos where id = 'cm-floor' and status = 'issued';
  if v_count <> 1 then
    raise exception 'FAIL: issued credit memo is gone after delete';
  end if;
  raise notice 'PASS only a draft credit memo can be deleted';

  v_credits := public.invoice_issued_credit_cents(v_invoice);
  if v_credits <> 2500 then
    raise exception 'FAIL: office issued credit total expected 2500, got %', v_credits;
  end if;
  raise notice 'PASS office can read the invoice issued credit total';

  -- Portal: issued memo is readable, staff notes are not.
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', v_portal::text, true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_portal, 'role', 'authenticated', 'aal', 'aal1')::text,
    true
  );
  execute 'set local role authenticated';

  select count(*) into v_count from public.credit_memos where id = 'cm-floor';
  if v_count <> 1 then
    raise exception 'FAIL: portal could not read the issued credit memo';
  end if;
  select count(*) into v_count from public.credit_memos where id = 'cm-change-order';
  if v_count <> 0 then
    raise exception 'FAIL: portal read a draft credit memo';
  end if;
  begin
    select notes into v_notes from public.credit_memos where id = 'cm-floor';
    raise exception 'FAIL: credit_memos still has a notes column';
  exception
    when undefined_column then
      null;
  end;
  select count(*) into v_count from public.credit_memo_staff where credit_memo_id = 'cm-floor';
  if v_count <> 0 then
    raise exception 'FAIL: portal read staff-only credit memo fields';
  end if;
  raise notice 'PASS portal cannot read staff-only credit memo fields';

  v_credits := public.invoice_issued_credit_cents(v_invoice);
  if v_credits <> 2500 then
    raise exception 'FAIL: portal issued credit total expected 2500, got %', v_credits;
  end if;
  raise notice 'PASS portal customer can read the invoice issued credit total';

  -- Tech: no credit memo rows.
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', v_tech::text, true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_tech, 'role', 'authenticated', 'aal', 'aal1')::text,
    true
  );
  execute 'set local role authenticated';
  select count(*) into v_count from public.credit_memos;
  if v_count <> 0 then
    raise exception 'FAIL: tech read % credit memos', v_count;
  end if;
  select count(*) into v_count from public.credit_memo_staff;
  if v_count <> 0 then
    raise exception 'FAIL: tech read credit memo staff rows';
  end if;
  raise notice 'PASS tech cannot read credit memos';

  -- Another org sees nothing.
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_other, 'role', 'authenticated', 'aal', 'aal1')::text,
    true
  );
  execute 'set local role authenticated';
  select count(*) into v_count from public.credit_memos;
  if v_count <> 0 then
    raise exception 'FAIL: another org read % credit memos', v_count;
  end if;
  select count(*) into v_count from public.credit_memo_staff;
  if v_count <> 0 then
    raise exception 'FAIL: another org read credit memo staff rows';
  end if;
  raise notice 'PASS another org gets nothing';

  v_credits := public.invoice_issued_credit_cents(v_invoice);
  if v_credits = 2500 then
    raise exception 'FAIL: another org read the invoice issued credit total';
  end if;
  if v_credits <> 0 then
    raise exception 'FAIL: another org issued credit total expected 0, got %', v_credits;
  end if;
  raise notice 'PASS another org cannot read the invoice issued credit total';

  -- Backstop: even the table owner cannot delete an issued memo.
  execute 'reset role';
  begin
    delete from public.credit_memos where id = 'cm-floor';
    raise exception 'FAIL: issued credit memo was deleted';
  exception
    when others then
      if sqlerrm like 'FAIL:%' then raise; end if;
      if sqlerrm not like '%Only a draft credit memo can be deleted%' then
        raise exception 'FAIL: wrong delete guard error: %', sqlerrm;
      end if;
  end;
  select count(*) into v_count from public.credit_memos where id = 'cm-floor' and status = 'issued';
  if v_count <> 1 then
    raise exception 'FAIL: issued credit memo was removed by the table owner';
  end if;
  raise notice 'PASS delete trigger blocks a non-draft credit memo';
end;
$$;

rollback;
