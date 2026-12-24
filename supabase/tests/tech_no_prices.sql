-- Prove a field tech cannot read a price, cost or margin, that owner, admin and
-- office still can, and that a tech's saved work is priced by the database.
-- Run after 20270124010000_tech_no_prices.sql. The whole script rolls back.
-- Expect NOTICE lines that start with PASS.
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/tech_no_prices.sql

begin;

-- Every money value below starts with 7770, so one text search finds a leak in
-- any table or view, including ones added later.
create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
end $$;

create function pg_temp.relations_showing_money() returns text[] language plpgsql as $$
declare
  r record;
  hit boolean;
  found_in text[] := '{}';
begin
  for r in
    select c.oid, c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p')
    order by c.relname
  loop
    begin
      execute format('select exists (select 1 from public.%I t where to_jsonb(t)::text like %L)', r.relname, '%7770%')
        into hit;
      if hit then found_in := found_in || r.relname::text; end if;
    exception when insufficient_privilege then
      -- Some columns are blocked for every login. Check the ones that are not.
      declare cols text;
      begin
        select string_agg(format('%I', a.attname), ',') into cols from pg_attribute a
        where a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
          and has_column_privilege(r.oid, a.attnum, 'select');
        if cols is not null then
          execute format('select exists (select 1 from (select %s from public.%I) t where to_jsonb(t)::text like %L)', cols, r.relname, '%7770%')
            into hit;
          if hit then found_in := found_in || r.relname::text; end if;
        end if;
      end;
    end;
  end loop;
  return found_in;
end $$;

do $$ begin
  execute format('grant usage on schema %s to authenticated', pg_my_temp_schema()::regnamespace);
end $$;

create temp table ids as select
  gen_random_uuid() as org, gen_random_uuid() as owner, gen_random_uuid() as admin,
  gen_random_uuid() as office, gen_random_uuid() as tech, gen_random_uuid() as portal;
grant select on ids to authenticated;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'tnp-' || n || '@example.com', 'x', now(), '{}', '{}', now(), now()
from ids, lateral (values (owner,'owner'),(admin,'admin'),(office,'office'),(tech,'tech'),(portal,'portal')) v(u, n);

insert into public.organizations (id, name, slug, settings)
select org, 'Tech Price Shop', 'tech-price-shop', '{
  "businessName": "Tech Price Shop", "timezone": "UTC", "laborRateCents": 777001,
  "partsMarkupTiers": [{"uptoCents": 777002}], "targetMarginBps": 777003,
  "quoteFeePackLines": [{"unitCents": 777004}]}'::jsonb
from ids;
insert into public.organization_members (organization_id, user_id, role)
select org, u, n from ids, lateral (values (owner,'owner'),(admin,'admin'),(office,'office'),(tech,'tech')) v(u, n);
insert into public.team_members (id, organization_id, full_name, auth_user_id, pay_type, pay_rate_cents)
select 'tnp-mem', org, 'Terry Tech', tech, 'hourly', 777005 from ids;
insert into public.team_members (id, organization_id, full_name)
select 'tnp-mem-2', org, 'Other Tech' from ids;

insert into public.customers (id, organization_id, first_name, last_name, unpaid_cents, labor_rate_cents, auth_user_id)
select 'tnp-cus', org, 'Pat', 'Portal', 777006, null, portal from ids;
insert into public.inventory_items (id, organization_id, sku, name, cost_cents, price_cents, last_cost_cents)
select 'tnp-item', org, 'CAP-45', 'Capacitor', 777007, 777008, 777009 from ids;
insert into public.price_book_items (id, organization_id, name, unit_cents, cost_cents, item_type, inventory_item_id)
select 'tnp-book', org, 'Capacitor', 777010, 777011, 'material', 'tnp-item' from ids
on conflict (id) do nothing;
insert into public.jobs (id, organization_id, kind, title, customer_id, assignee_id, date, status, price_cents, charges, price_book_lines)
select v.id, org, 'job', v.title, 'tnp-cus', v.who, current_date, 'scheduled', 777012,
  '[{"id":"chg-old","label":"Trip fee","kind":"charge","amountCents":777013,"priceBookItemId":null}]',
  '[{"id":"l1","priceBookItemId":"tnp-book","name":"Capacitor","quantity":2,"unitCents":777014,"itemType":"material"}]'
from ids, lateral (values ('tnp-job','Fix AC','tnp-mem'),('tnp-job-other','Other visit','tnp-mem-2')) v(id, title, who);
insert into public.quotes (id, organization_id, number, customer_id, status, title, converted_job_id, services, deposit_cents)
select 'tnp-quote', org, 1, 'tnp-cus', 'accepted', 'Parts', 'tnp-job', '[{"unitCents":777015}]', 777016 from ids;
update public.quote_staff set activity = '[{"label":"Sent $7770.17"}]' where quote_id = 'tnp-quote';
insert into public.invoices (id, organization_id, number, customer_id, job_id, issue_date, due_date, status, line_items)
select 'tnp-inv', org, 1, 'tnp-cus', 'tnp-job', current_date, current_date, 'sent', '[{"id":"x","quantity":1,"unitCents":777018}]' from ids;
insert into public.inventory_locations (id, organization_id, location_type, name)
select 'tnp-loc', org, 'warehouse', 'Shop' from ids;
insert into public.inventory_purchase_orders (id, organization_id, po_number, location_id, lines)
select 'tnp-po', org, 'PO-1', 'tnp-loc', '[{"itemId":"tnp-item","qty":1,"unitCostCents":777019}]' from ids;
insert into public.timesheet_entries (id, organization_id, member_id, job_id, work_date, hours, status, cost_rate_cents, bill_rate_cents)
select 'tnp-ts-other', org, 'tnp-mem-2', 'tnp-job-other', current_date, 1, 'draft', 777020, 777021 from ids;
insert into public.expenses (id, organization_id, vendor, expense_date, total_cents)
select 'tnp-exp-office', org, 'Supply House', current_date, 777022 from ids;
insert into public.flow_events (id, organization_id, at, kind, entity_type, entity_id, summary, payload, source)
select 'tnp-flow', org, now(), 'invoice.created', 'invoice', 'tnp-inv', 'Invoice', '{"totalCents":777023}', 'app' from ids;
insert into public.customer_memory (id, organization_id, customer_id, summary, source_fingerprint, prompt_version, model)
select 'tnp-mem', org, 'tnp-cus', 'Owes $7770.24', 'f', 'v', 'm' from ids;
insert into public.customer_memory_tech (id, organization_id, customer_id, summary, source_fingerprint, prompt_version, model)
select 'tnp-mem', org, 'tnp-cus', 'Dog on site', 'f', 'v', 'm' from ids;
insert into public.parts_requests (id, organization_id, job_id, status) select 'tnp-req', org, 'tnp-job', 'submitted' from ids;
insert into public.parts_request_lines (id, organization_id, request_id, item_id, qty, unit_price_cents)
select 'tnp-line', org, 'tnp-req', 'tnp-item', 1, 777025 from ids;

-- 1. A tech finds no money anywhere.
do $$
declare
  hits text[];
  v jsonb;
begin
  perform pg_temp.act_as((select tech from ids));
  set local role authenticated;
  hits := pg_temp.relations_showing_money();
  if cardinality(hits) > 0 then raise exception 'FAIL tech can read money in %', hits; end if;

  select to_jsonb(j) into v from public.jobs_no_prices j where id = 'tnp-job';
  if v->>'title' <> 'Fix AC' or v->'charges'->0->>'label' <> 'Trip fee'
    or v->'price_book_lines'->0->>'name' <> 'Capacitor'
    or (v->'price_book_lines'->0->>'quantity')::int <> 2
  then raise exception 'FAIL tech lost visit details: %', v; end if;
  if (select name from public.inventory_items_no_prices where id = 'tnp-item') is distinct from 'Capacitor'
    or (select status from public.quotes_no_prices where id = 'tnp-quote') is distinct from 'accepted'
    or (select last_name from public.customers_no_prices where id = 'tnp-cus') is distinct from 'Portal'
    or (select inventory_item_id from public.price_book_items_no_prices where id = 'tnp-book') is distinct from 'tnp-item'
  then raise exception 'FAIL tech lost names or status'; end if;
  select settings into v from public.organizations_no_prices;
  if v is distinct from '{"businessName":"Tech Price Shop","timezone":"UTC"}'::jsonb
  then raise exception 'FAIL shop settings for tech: %', v; end if;

  if (public.invoice_json_with_staff(jsonb_populate_record(null::public.invoices,
        jsonb_build_object('id', 'tnp-inv', 'organization_id', (select org from ids)))) ? 'notes')
    or public.invoice_issued_credit_cents('tnp-inv') <> 0
  then raise exception 'FAIL invoice helper answered a tech'; end if;
  begin
    perform public.lock_job_retention('tnp-job');
    raise exception 'FAIL tech can call lock_job_retention';
  exception when no_data_found then null;
  end;
  reset role;
  raise notice 'PASS tech reads work details and no money';
end $$;

-- 2. Tech writes: priced by the database, never by the caller.
do $$
declare
  v_org uuid := (select org from ids);
  v_job public.jobs;
  v_ts public.timesheet_entries;
  v_charge jsonb;
begin
  perform pg_temp.act_as((select tech from ids));
  set local role authenticated;

  perform public.save_tech_visit(v_org, '{
    "id":"tnp-job","status":"done","title":"Fix AC","price_cents":1,"assignee_id":"tnp-mem-2","invoice_id":"x",
    "charges":[
      {"id":"chg-old","label":"Trip fee","kind":"charge","amountCents":0},
      {"id":"chg-book","label":"Capacitor x 2","kind":"charge","amountCents":1,"quantity":2,"priceBookItemId":"tnp-book"},
      {"id":"chg-own","label":"Ladder rental","kind":"discount","amountCents":5}]}');
  -- Saving again (offline queue) must not add the charges twice.
  perform public.save_tech_visit(v_org, '{"id":"tnp-job","charges":[{"id":"chg-book","quantity":9,"priceBookItemId":"tnp-book"}]}');
  begin
    perform public.save_tech_visit(v_org, '{"id":"tnp-job-other","status":"done"}');
    raise exception 'FAIL tech saved a visit assigned to someone else';
  exception when insufficient_privilege then null;
  end;

  perform public.save_tech_timesheet_entries(v_org, jsonb_build_array(
    jsonb_build_object('id','tnp-ts','member_id','tnp-mem','job_id','tnp-job','work_date',current_date,
      'duration_ms',3600000,'hours',1,'source','visit','status','draft','notes','','cost_rate_cents',1,'bill_rate_cents',1),
    jsonb_build_object('id','tnp-ts-other','member_id','tnp-mem-2','work_date',current_date,'hours',9,'status','draft')));

  insert into public.parts_request_lines (id, organization_id, request_id, item_id, qty, unit_price_cents)
  values ('tnp-line-2', v_org, 'tnp-req', 'tnp-item', 1, 777026);
  insert into public.expenses (id, organization_id, vendor, expense_date, total_cents)
  values ('tnp-exp-tech', v_org, 'Gas', current_date, 4200);
  insert into public.flow_events (id, organization_id, at, kind, entity_type, entity_id, summary, payload, source)
  values ('tnp-flow-2', v_org, now(), 'job.completed', 'job', 'tnp-job', 'Done', '{}', 'app');
  update public.job_staff set visit_notes = 'Swapped cap' where job_id = 'tnp-job';
  insert into public.equipment (id, organization_id, customer_id, kind) values ('tnp-eq', v_org, 'tnp-cus', 'other');
  insert into public.job_equipment (organization_id, job_id, equipment_id) values (v_org, 'tnp-job', 'tnp-eq');
  if (select count(*) from public.expenses) <> 1 then raise exception 'FAIL tech should see only their own receipt'; end if;
  if (select count(*) from public.job_equipment where job_id = 'tnp-job') <> 1 then raise exception 'FAIL tech lost job equipment'; end if;

  update public.jobs set title = 'hacked';
  begin
    update public.jobs_no_prices set title = 'hacked';
    raise exception 'FAIL tech can write through a view';
  exception when insufficient_privilege then null;
  end;
  if cardinality(pg_temp.relations_showing_money()) > 0 then
    raise exception 'FAIL money shows after tech saves: %', pg_temp.relations_showing_money();
  end if;
  reset role;

  select * into v_job from public.jobs where id = 'tnp-job';
  if v_job.status <> 'done' or v_job.title <> 'Fix AC' or v_job.price_cents <> 777012
    or v_job.assignee_id <> 'tnp-mem' or v_job.invoice_id is not null
    or jsonb_array_length(v_job.charges) <> 3
    or v_job.price_book_lines->0->>'unitCents' <> '777014'
  then raise exception 'FAIL visit save: %', to_jsonb(v_job); end if;
  if v_job.charges->0->>'amountCents' <> '777013' then raise exception 'FAIL existing charge changed: %', v_job.charges; end if;
  select c into v_charge from jsonb_array_elements(v_job.charges) c where c->>'id' = 'chg-book';
  if v_charge->>'amountCents' <> (2 * 777010)::text then raise exception 'FAIL book charge price: %', v_charge; end if;
  select c into v_charge from jsonb_array_elements(v_job.charges) c where c->>'id' = 'chg-own';
  if v_charge->>'amountCents' <> '0' or v_charge->>'kind' <> 'charge' then raise exception 'FAIL own charge: %', v_charge; end if;

  select * into v_ts from public.timesheet_entries where id = 'tnp-ts';
  if v_ts.cost_rate_cents <> 777005 or v_ts.bill_rate_cents <> 777001 or v_ts.job_id <> 'tnp-job'
  then raise exception 'FAIL timesheet rates: %', to_jsonb(v_ts); end if;
  if (select hours from public.timesheet_entries where id = 'tnp-ts-other') <> 1
  then raise exception 'FAIL tech changed another person''s hours'; end if;
  if exists (select 1 from public.parts_request_lines where unit_price_cents <> 0)
  then raise exception 'FAIL a parts request line kept a price'; end if;
  if (select visit_notes from public.job_staff where job_id = 'tnp-job') <> 'Swapped cap'
  then raise exception 'FAIL visit notes not saved'; end if;
  raise notice 'PASS tech saves are priced by the database';
end $$;

-- 3. Owner, admin and office still read and write money.
do $$
declare
  v_role text;
  v_user uuid;
  hits text[];
  need text;
begin
  for v_role, v_user in select n, u from ids, lateral (values ('owner',owner),('admin',admin),('office',office)) v(n, u) loop
    perform pg_temp.act_as(v_user);
    set local role authenticated;
    hits := pg_temp.relations_showing_money();
    foreach need in array array['jobs','customers','inventory_items','organizations','timesheet_entries',
      'price_book_items','quotes','quote_staff','invoices','inventory_purchase_orders','flow_events',
      'customer_memory','expenses','team_members_visible'] loop
      if not need = any(hits) then raise exception 'FAIL % lost money in %', v_role, need; end if;
    end loop;
    update public.jobs set price_cents = price_cents where id = 'tnp-job';
    if not found then raise exception 'FAIL % cannot save a job', v_role; end if;
    update public.timesheet_entries set notes = 'ok' where id = 'tnp-ts';
    if not found then raise exception 'FAIL % cannot save hours', v_role; end if;
    -- create_invoice runs as the caller, so it breaks if the office loses a helper.
    begin
      perform public.create_invoice(jsonb_build_object(
        'id', 'tnp-new-inv', 'organization_id', (select org from ids),
        'customer_id', 'tnp-cus', 'job_id', 'tnp-job-other', 'status', 'draft',
        'issue_date', current_date, 'due_date', current_date, 'line_items', '[]'::jsonb));
      if not exists (select 1 from public.invoices where id = 'tnp-new-inv')
      then raise exception 'FAIL % created no invoice', v_role; end if;
      raise exception using errcode = 'TNP01';
    exception when sqlstate 'TNP01' then null; -- undo the test invoice
    end;
    reset role;
    raise notice 'PASS % still reads and writes money', v_role;
  end loop;
end $$;

-- 4. The portal customer keeps their own invoice and quote.
do $$
begin
  perform pg_temp.act_as((select portal from ids));
  set local role authenticated;
  if (select count(*) from public.invoices) <> 1 or (select count(*) from public.quotes) <> 1
    or (select count(*) from public.jobs) <> 2
  then raise exception 'FAIL portal customer lost their records'; end if;
  if (select count(*) from public.jobs_no_prices) <> 0 or (select count(*) from public.organizations_no_prices) <> 0
  then raise exception 'FAIL portal customer reads staff views'; end if;
  reset role;
  raise notice 'PASS portal unchanged';
end $$;

rollback;
