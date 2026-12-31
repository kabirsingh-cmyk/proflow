-- Prove the stock-save function follows the current row rules and returns no money.
-- Run after 20270209010000_save_inventory_stock.sql. Role checks roll back.
-- Concurrent checks use two connections and clean up after themselves.
-- Expect only NOTICE lines that start with PASS.
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/save_inventory_stock.sql

begin;

-- Hosted already grants table access. Local Postgres does not replay that.
grant select on public.support_sessions to authenticated;
grant select on public.jobs to authenticated;
grant select on public.jobs_no_prices to authenticated;
grant select on public.organization_members to authenticated;
grant select on public.team_members to authenticated;
grant select, insert, update, delete on public.inventory_locations to authenticated;
grant select, insert, update, delete on public.inventory_items to authenticated;
grant select, insert, update, delete on public.inventory_balances to authenticated;
grant select, insert, update, delete on public.inventory_movements to authenticated;
grant select, insert, update, delete on public.inventory_transfers to authenticated;
grant select, insert, update, delete on public.inventory_counts to authenticated;
grant select, insert, update, delete on public.inventory_purchase_orders to authenticated;
grant select, insert, update, delete on public.inventory_suppliers to authenticated;
grant select on public.inventory_items_no_prices to authenticated;
grant execute on function public.save_inventory_stock(jsonb, jsonb, jsonb, jsonb, jsonb) to authenticated;

create function pg_temp.check(p_label text, p_ok boolean) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'FAIL %', p_label; end if;
  raise notice 'PASS %', p_label;
end $$;

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
end $$;

create function pg_temp.try_save(p_movements jsonb, p_po jsonb default null, p_transfer jsonb default null, p_count jsonb default null)
returns text language plpgsql as $$
declare
  reply jsonb;
begin
  reply := public.save_inventory_stock(p_movements, p_po, p_transfer, p_count, '[]'::jsonb);
  return reply::text;
exception
  when insufficient_privilege or raise_exception then
    return 'refused';
end $$;

create temp table ids as
select gen_random_uuid() as org,
       gen_random_uuid() as other_org,
       gen_random_uuid() as office,
       gen_random_uuid() as tech,
       gen_random_uuid() as other_tech,
       gen_random_uuid() as other_office;
grant select on ids to authenticated;
do $$ begin
  execute format('grant usage on schema %s to authenticated', pg_my_temp_schema()::regnamespace);
  execute format('grant execute on function %s.check(text, boolean) to authenticated', pg_my_temp_schema()::regnamespace);
  execute format('grant execute on function %s.act_as(uuid) to authenticated', pg_my_temp_schema()::regnamespace);
  execute format('grant execute on function %s.try_save(jsonb, jsonb, jsonb, jsonb) to authenticated', pg_my_temp_schema()::regnamespace);
end $$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'stock-' || n || '@example.com', 'x', now(), '{}', '{}', now(), now()
from ids, lateral (values
  (office, 'office'), (tech, 'tech'), (other_tech, 'other-tech'), (other_office, 'other-office')
) v(u, n);

insert into public.organizations (id, name, slug, settings)
select org, 'Stock Shop', 'stock-shop', '{}'::jsonb from ids
union all
select other_org, 'Other Stock Shop', 'other-stock-shop', '{}'::jsonb from ids;

insert into public.organization_members (organization_id, user_id, role)
select org, office, 'office' from ids
union all
select org, tech, 'tech' from ids
union all
select org, other_tech, 'tech' from ids
union all
select other_org, other_office, 'office' from ids;

insert into public.team_members (id, organization_id, full_name, auth_user_id)
select 'st-tech', org, 'Terry Tech', tech from ids
union all
select 'st-other', org, 'Other Tech', other_tech from ids;

insert into public.jobs (id, organization_id, kind, title, assignee_id, date, status)
select 'st-job', org, 'job', 'Assigned visit', 'st-tech', current_date, 'in_progress' from ids
union all
select 'st-other-job', org, 'job', 'Other visit', 'st-other', current_date, 'in_progress' from ids;

insert into public.inventory_suppliers (id, organization_id, name)
select 'st-sup', org, 'Supply' from ids;

insert into public.inventory_locations (id, organization_id, location_type, name, tech_member_id)
select 'st-wh', org, 'warehouse', 'Shop', null from ids
union all
select 'st-truck', org, 'truck', 'Tech truck', 'st-tech' from ids
union all
select 'st-other-truck', org, 'truck', 'Other truck', 'st-other' from ids
union all
select 'st-other-wh', other_org, 'warehouse', 'Other shop', null from ids;

insert into public.inventory_items (id, organization_id, sku, name, cost_cents, price_cents, supplier_sku)
select 'st-cap', org, 'CAP-1', 'Capacitor', 777011, 777012, 'SKU-1' from ids
union all
select 'st-other-cap', other_org, 'CAP-2', 'Other cap', 777013, 777014, 'SKU-2' from ids;

insert into public.inventory_balances (organization_id, location_id, item_id, qty)
select org, 'st-wh', 'st-cap', 10 from ids
union all
select org, 'st-truck', 'st-cap', 5 from ids
union all
select org, 'st-other-truck', 'st-cap', 4 from ids
union all
select other_org, 'st-other-wh', 'st-other-cap', 8 from ids;

insert into public.inventory_purchase_orders (
  id, organization_id, po_number, supplier_id, status, location_id, lines
)
select 'st-po', org, 'PO-2001', 'st-sup', 'ordered', 'st-wh',
  '[{"itemId":"st-cap","qtyOrdered":5,"qtyReceived":0,"unitCostCents":777011,"supplierSku":"SKU-1"}]'::jsonb
from ids;

insert into public.inventory_transfers (
  id, organization_id, status, from_location_id, to_location_id, lines
)
select 'st-xfer', org, 'requested', 'st-wh', 'st-truck',
  '[{"itemId":"st-cap","qty":1}]'::jsonb
from ids;

insert into public.inventory_counts (id, organization_id, location_id, status, lines)
select 'st-count', org, 'st-wh', 'draft',
  '[{"itemId":"st-cap","systemQty":10,"countedQty":10}]'::jsonb
from ids;

select pg_temp.check(
  'function is security invoker',
  (select prosecdef is false
     from pg_proc
    where oid = 'public.save_inventory_stock(jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure)
);

select pg_temp.check(
  'authenticated can execute, anon and public cannot',
  has_function_privilege('authenticated', 'public.save_inventory_stock(jsonb,jsonb,jsonb,jsonb,jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.save_inventory_stock(jsonb,jsonb,jsonb,jsonb,jsonb)', 'execute')
  and not has_function_privilege('public', 'public.save_inventory_stock(jsonb,jsonb,jsonb,jsonb,jsonb)', 'execute')
);

-- Tech uses a part from their own truck on their assigned job.
do $$
declare
  v_org uuid := (select org from ids);
  reply text;
begin
  perform pg_temp.act_as((select tech from ids));
  set local role authenticated;
  reply := pg_temp.try_save(jsonb_build_array(jsonb_build_object(
    'id', 'st-use-1',
    'organization_id', v_org,
    'movement_type', 'consume',
    'item_id', 'st-cap',
    'from_location_id', 'st-truck',
    'qty', 1,
    'job_id', 'st-job',
    'actor_name', 'Tech'
  )));
  reset role;
  perform pg_temp.check('tech can use a part from their own truck', reply <> 'refused');
  perform pg_temp.check(
    'tech reply has no money',
    reply !~* '(cost|price|cents|7770)'
  );
  perform pg_temp.check(
    'own-truck use subtracts one',
    (select qty = 4 from public.inventory_balances where location_id = 'st-truck' and item_id = 'st-cap')
  );
end $$;

-- Tech cannot use another truck, the warehouse, or a job that is not theirs.
do $$
declare
  v_org uuid := (select org from ids);
  reply text;
begin
  perform pg_temp.act_as((select tech from ids));
  set local role authenticated;
  reply := pg_temp.try_save(jsonb_build_array(jsonb_build_object(
    'id', 'st-use-other-truck',
    'organization_id', v_org,
    'movement_type', 'consume',
    'item_id', 'st-cap',
    'from_location_id', 'st-other-truck',
    'qty', 1,
    'job_id', 'st-job'
  )));
  reset role;
  perform pg_temp.check('tech cannot use another truck', reply = 'refused');
  perform pg_temp.check(
    'other truck stock stays',
    (select qty = 4 from public.inventory_balances where location_id = 'st-other-truck' and item_id = 'st-cap')
  );

  perform pg_temp.act_as((select tech from ids));
  set local role authenticated;
  reply := pg_temp.try_save(jsonb_build_array(jsonb_build_object(
    'id', 'st-use-wh',
    'organization_id', v_org,
    'movement_type', 'consume',
    'item_id', 'st-cap',
    'from_location_id', 'st-wh',
    'qty', 1,
    'job_id', 'st-job'
  )));
  reset role;
  perform pg_temp.check('tech cannot use the warehouse', reply = 'refused');
  perform pg_temp.check(
    'warehouse stock stays',
    (select qty = 10 from public.inventory_balances where location_id = 'st-wh' and item_id = 'st-cap')
  );

  perform pg_temp.act_as((select tech from ids));
  set local role authenticated;
  reply := pg_temp.try_save(jsonb_build_array(jsonb_build_object(
    'id', 'st-use-other-job',
    'organization_id', v_org,
    'movement_type', 'consume',
    'item_id', 'st-cap',
    'from_location_id', 'st-truck',
    'qty', 1,
    'job_id', 'st-other-job'
  )));
  reset role;
  perform pg_temp.check('tech cannot use a part on a job that is not theirs', reply = 'refused');
  perform pg_temp.check(
    'own truck stays after refused job',
    (select qty = 4 from public.inventory_balances where location_id = 'st-truck' and item_id = 'st-cap')
  );
end $$;

-- Tech cannot receive, adjust, transfer or count.
do $$
declare
  v_org uuid := (select org from ids);
  reply text;
begin
  perform pg_temp.act_as((select tech from ids));
  set local role authenticated;
  reply := pg_temp.try_save(jsonb_build_array(jsonb_build_object(
    'id', 'st-recv',
    'organization_id', v_org,
    'movement_type', 'receive',
    'item_id', 'st-cap',
    'to_location_id', 'st-wh',
    'qty', 2
  )));
  reset role;
  perform pg_temp.check('tech cannot receive', reply = 'refused');

  perform pg_temp.act_as((select tech from ids));
  set local role authenticated;
  reply := pg_temp.try_save(jsonb_build_array(jsonb_build_object(
    'id', 'st-adj',
    'organization_id', v_org,
    'movement_type', 'adjust',
    'item_id', 'st-cap',
    'to_location_id', 'st-wh',
    'qty', 1
  )));
  reset role;
  perform pg_temp.check('tech cannot adjust', reply = 'refused');

  perform pg_temp.act_as((select tech from ids));
  set local role authenticated;
  reply := pg_temp.try_save(
    jsonb_build_array(jsonb_build_object(
      'id', 'st-xfer-mov',
      'organization_id', v_org,
      'movement_type', 'transfer',
      'item_id', 'st-cap',
      'from_location_id', 'st-wh',
      'to_location_id', 'st-truck',
      'qty', 1,
      'transfer_id', 'st-xfer'
    )),
    null,
    jsonb_build_object(
      'id', 'st-xfer',
      'organization_id', v_org,
      'status', 'fulfilled',
      'fulfilled_by_name', 'Tech'
    )
  );
  reset role;
  perform pg_temp.check('tech cannot transfer', reply = 'refused');

  perform pg_temp.act_as((select tech from ids));
  set local role authenticated;
  reply := pg_temp.try_save(
    '[]'::jsonb,
    null,
    null,
    jsonb_build_object(
      'id', 'st-count',
      'organization_id', v_org,
      'location_id', 'st-wh',
      'status', 'posted',
      'lines', jsonb_build_array(jsonb_build_object(
        'itemId', 'st-cap', 'systemQty', 10, 'countedQty', 7, 'typed', true
      ))
    )
  );
  reset role;
  perform pg_temp.check('tech cannot count', reply = 'refused');
  perform pg_temp.check(
    'warehouse stock unchanged after refused office work',
    (select qty = 10 from public.inventory_balances where location_id = 'st-wh' and item_id = 'st-cap')
  );
end $$;

-- Another shop's user cannot change this shop.
do $$
declare
  v_org uuid := (select org from ids);
  reply text;
begin
  perform pg_temp.act_as((select other_office from ids));
  set local role authenticated;
  reply := pg_temp.try_save(jsonb_build_array(jsonb_build_object(
    'id', 'st-other-shop',
    'organization_id', v_org,
    'movement_type', 'adjust',
    'item_id', 'st-cap',
    'to_location_id', 'st-wh',
    'qty', 3
  )));
  reset role;
  perform pg_temp.check('another shop cannot change stock', reply = 'refused');
  perform pg_temp.check(
    'this shop stock stays after another shop tries',
    (select qty = 10 from public.inventory_balances where location_id = 'st-wh' and item_id = 'st-cap')
  );
end $$;

-- Office receive still works, and the same movement id does not apply twice.
do $$
declare
  v_org uuid := (select org from ids);
  reply text;
begin
  perform pg_temp.act_as((select office from ids));
  set local role authenticated;
  reply := pg_temp.try_save(jsonb_build_array(jsonb_build_object(
    'id', 'st-office-recv',
    'organization_id', v_org,
    'movement_type', 'receive',
    'item_id', 'st-cap',
    'to_location_id', 'st-wh',
    'qty', 5
  )));
  perform public.save_inventory_stock(jsonb_build_array(jsonb_build_object(
    'id', 'st-office-recv',
    'organization_id', v_org,
    'movement_type', 'receive',
    'item_id', 'st-cap',
    'to_location_id', 'st-wh',
    'qty', 5
  )));
  reset role;
  perform pg_temp.check('office can receive', reply <> 'refused');
  perform pg_temp.check(
    'same movement sent twice changes stock once',
    (select qty = 15 from public.inventory_balances where location_id = 'st-wh' and item_id = 'st-cap')
  );
end $$;

-- The same order receive, transfer, and count sent twice count once.
-- A partial receive keeps the received cost on the order line.
do $$
declare
  v_org uuid := (select org from ids);
  reply text;
  before_qty numeric;
begin
  perform pg_temp.act_as((select office from ids));
  set local role authenticated;
  perform public.save_inventory_stock(
    jsonb_build_array(jsonb_build_object(
      'id', 'st-po-recv',
      'organization_id', v_org,
      'movement_type', 'receive',
      'item_id', 'st-cap',
      'to_location_id', 'st-wh',
      'qty', 2,
      'purchase_order_id', 'st-po'
    )),
    jsonb_build_object(
      'id', 'st-po',
      'organization_id', v_org,
      'lines', jsonb_build_array(jsonb_build_object(
        'itemId', 'st-cap',
        'qtyOrdered', 5,
        'qtyReceived', 2,
        'unitCostCents', 5500,
        'supplierSku', 'SKU-NEW'
      ))
    ),
    null,
    null,
    jsonb_build_array(jsonb_build_object(
      'item_id', 'st-cap',
      'cost_cents', 5500,
      'last_cost_cents', 5500,
      'supplier_sku', 'SKU-NEW'
    ))
  );
  select qty into before_qty from public.inventory_balances
    where location_id = 'st-wh' and item_id = 'st-cap';
  reply := pg_temp.try_save(
    jsonb_build_array(jsonb_build_object(
      'id', 'st-po-recv',
      'organization_id', v_org,
      'movement_type', 'receive',
      'item_id', 'st-cap',
      'to_location_id', 'st-wh',
      'qty', 2,
      'purchase_order_id', 'st-po'
    )),
    jsonb_build_object('id', 'st-po', 'organization_id', v_org)
  );
  reset role;
  perform pg_temp.check('same order receive sent twice succeeds', reply <> 'refused');
  perform pg_temp.check(
    'same order receive sent twice changes stock once',
    (select qty = before_qty from public.inventory_balances where location_id = 'st-wh' and item_id = 'st-cap')
  );
  perform pg_temp.check(
    'order line keeps received quantity and cost',
    (select (lines->0->>'qtyReceived')::numeric = 2
        and (lines->0->>'qtyOrdered')::numeric = 5
        and (lines->0->>'unitCostCents')::integer = 5500
       from public.inventory_purchase_orders where id = 'st-po')
  );

  perform pg_temp.act_as((select office from ids));
  set local role authenticated;
  perform public.save_inventory_stock(
    jsonb_build_array(jsonb_build_object(
      'id', 'st-xfer-move',
      'organization_id', v_org,
      'movement_type', 'transfer',
      'item_id', 'st-cap',
      'from_location_id', 'st-wh',
      'to_location_id', 'st-truck',
      'qty', 1,
      'transfer_id', 'st-xfer'
    )),
    null,
    jsonb_build_object('id', 'st-xfer', 'organization_id', v_org, 'status', 'fulfilled'),
    null,
    '[]'::jsonb
  );
  select qty into before_qty from public.inventory_balances
    where location_id = 'st-truck' and item_id = 'st-cap';
  reply := pg_temp.try_save(
    jsonb_build_array(jsonb_build_object(
      'id', 'st-xfer-move',
      'organization_id', v_org,
      'movement_type', 'transfer',
      'item_id', 'st-cap',
      'from_location_id', 'st-wh',
      'to_location_id', 'st-truck',
      'qty', 1,
      'transfer_id', 'st-xfer'
    )),
    null,
    jsonb_build_object('id', 'st-xfer', 'organization_id', v_org, 'status', 'fulfilled')
  );
  reset role;
  perform pg_temp.check('same transfer sent twice succeeds', reply <> 'refused');
  perform pg_temp.check(
    'same transfer sent twice changes stock once',
    (select qty = before_qty from public.inventory_balances where location_id = 'st-truck' and item_id = 'st-cap')
  );

  perform pg_temp.act_as((select office from ids));
  set local role authenticated;
  perform public.save_inventory_stock(
    jsonb_build_array(jsonb_build_object(
      'id', 'st-count-move',
      'organization_id', v_org,
      'movement_type', 'count_variance',
      'item_id', 'st-cap',
      'from_location_id', 'st-wh',
      'qty', 1,
      'count_id', 'st-count'
    )),
    null,
    null,
    jsonb_build_object(
      'id', 'st-count',
      'organization_id', v_org,
      'location_id', 'st-wh',
      'status', 'posted',
      'lines', jsonb_build_array(jsonb_build_object(
        'itemId', 'st-cap', 'systemQty', 10, 'countedQty', 7, 'typed', true
      ))
    ),
    '[]'::jsonb
  );
  select qty into before_qty from public.inventory_balances
    where location_id = 'st-wh' and item_id = 'st-cap';
  reply := pg_temp.try_save(
    '[]'::jsonb,
    null,
    null,
    jsonb_build_object(
      'id', 'st-count',
      'organization_id', v_org,
      'location_id', 'st-wh',
      'status', 'posted',
      'lines', jsonb_build_array(jsonb_build_object(
        'itemId', 'st-cap', 'systemQty', 10, 'countedQty', 7, 'typed', true
      ))
    )
  );
  reset role;
  perform pg_temp.check('same count sent twice succeeds', reply <> 'refused');
  perform pg_temp.check(
    'same count sent twice leaves the counted stock',
    (select qty = before_qty from public.inventory_balances where location_id = 'st-wh' and item_id = 'st-cap')
  );

  perform pg_temp.act_as((select office from ids));
  set local role authenticated;
  reply := pg_temp.try_save(
    '[]'::jsonb,
    null,
    null,
    jsonb_build_object(
      'id', 'st-count',
      'organization_id', v_org,
      'location_id', 'st-wh',
      'status', 'posted',
      'lines', jsonb_build_array(jsonb_build_object(
        'itemId', 'st-cap', 'systemQty', 10, 'countedQty', 3, 'typed', true
      ))
    )
  );
  reset role;
  perform pg_temp.check('a different count is refused', reply = 'refused');
end $$;

rollback;

-- Same receive or transfer sent twice at once. Two connections must see
-- committed rows, so this block does not roll back with the checks above.
grant select on public.support_sessions to authenticated;
grant select on public.jobs to authenticated;
grant select on public.jobs_no_prices to authenticated;
grant select on public.organization_members to authenticated;
grant select on public.team_members to authenticated;
grant select, insert, update, delete on public.inventory_locations to authenticated;
grant select, insert, update, delete on public.inventory_items to authenticated;
grant select, insert, update, delete on public.inventory_balances to authenticated;
grant select, insert, update, delete on public.inventory_movements to authenticated;
grant select, insert, update, delete on public.inventory_transfers to authenticated;
grant select, insert, update, delete on public.inventory_counts to authenticated;
grant select, insert, update, delete on public.inventory_purchase_orders to authenticated;
grant select, insert, update, delete on public.inventory_suppliers to authenticated;
grant select on public.inventory_items_no_prices to authenticated;
grant execute on function public.save_inventory_stock(jsonb, jsonb, jsonb, jsonb, jsonb) to authenticated;

create extension if not exists dblink;

create function pg_temp.check(p_label text, p_ok boolean) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'FAIL %', p_label; end if;
  raise notice 'PASS %', p_label;
end $$;

delete from public.organizations where slug = 'stock-race-shop';
delete from auth.users where email like 'stock-race-%@example.com';

create temp table race_ids as
select gen_random_uuid() as org,
       gen_random_uuid() as office;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select office, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'stock-race-office@example.com', 'x', now(), '{}', '{}', now(), now()
from race_ids;

insert into public.organizations (id, name, slug, settings)
select org, 'Stock Race Shop', 'stock-race-shop', '{}'::jsonb from race_ids;

insert into public.organization_members (organization_id, user_id, role)
select org, office, 'office' from race_ids;

insert into public.inventory_suppliers (id, organization_id, name)
select 'race-sup', org, 'Supply' from race_ids;

insert into public.inventory_locations (id, organization_id, location_type, name, tech_member_id)
select 'race-wh', org, 'warehouse', 'Shop', null from race_ids
union all
select 'race-truck', org, 'truck', 'Truck', null from race_ids;

insert into public.inventory_items (id, organization_id, sku, name, cost_cents, price_cents, supplier_sku)
select 'race-cap', org, 'CAP-R', 'Capacitor', 100, 200, 'SKU-R' from race_ids;

insert into public.inventory_balances (organization_id, location_id, item_id, qty)
select org, 'race-wh', 'race-cap', 10 from race_ids
union all
select org, 'race-truck', 'race-cap', 5 from race_ids;

insert into public.inventory_purchase_orders (
  id, organization_id, po_number, supplier_id, status, location_id, lines
)
select 'race-po', org, 'PO-3001', 'race-sup', 'ordered', 'race-wh',
  '[{"itemId":"race-cap","qtyOrdered":10,"qtyReceived":0,"unitCostCents":100,"supplierSku":"SKU-R"}]'::jsonb
from race_ids;

insert into public.inventory_transfers (
  id, organization_id, status, from_location_id, to_location_id, lines
)
select 'race-xfer', org, 'requested', 'race-wh', 'race-truck',
  '[{"itemId":"race-cap","qty":1}]'::jsonb
from race_ids;

create function pg_temp.open_race(p_name text, p_user uuid) returns void language plpgsql as $$
begin
  perform dblink_connect(p_name, 'dbname=' || current_database());
  perform dblink_exec(p_name, format($cmd$
    do $inner$
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', %L, 'role', 'authenticated', 'aal', 'aal1')::text, false);
      perform set_config('request.jwt.claim.sub', %L, false);
      perform set_config('request.jwt.claim.role', 'authenticated', false);
      set role authenticated;
    end
    $inner$;
  $cmd$, p_user, p_user));
end $$;

create function pg_temp.wait_for_race_locks() returns void language plpgsql as $$
begin
  for i in 1..50 loop
    if (
      select count(*)
      from pg_stat_activity
      where datname = current_database()
        and pid <> pg_backend_pid()
        and wait_event_type = 'Lock'
    ) >= 2 then
      return;
    end if;
    perform pg_sleep(0.1);
  end loop;
  raise exception 'FAIL concurrent saves did not wait on the same row';
end $$;

-- Hold the order so both copies of the same partial receive wait together.
begin;
select id from public.inventory_purchase_orders where id = 'race-po' for update;
select pg_temp.open_race('race_po_a', (select office from race_ids));
select pg_temp.open_race('race_po_b', (select office from race_ids));
select dblink_send_query('race_po_a', format($q$
  select public.save_inventory_stock(
    jsonb_build_array(jsonb_build_object(
      'id', 'race-po-recv',
      'organization_id', %L,
      'movement_type', 'receive',
      'item_id', 'race-cap',
      'to_location_id', 'race-wh',
      'qty', 2,
      'purchase_order_id', 'race-po'
    )),
    jsonb_build_object('id', 'race-po', 'organization_id', %L),
    null,
    null,
    '[]'::jsonb
  )::text
$q$, (select org from race_ids), (select org from race_ids)));
select dblink_send_query('race_po_b', format($q$
  select public.save_inventory_stock(
    jsonb_build_array(jsonb_build_object(
      'id', 'race-po-recv',
      'organization_id', %L,
      'movement_type', 'receive',
      'item_id', 'race-cap',
      'to_location_id', 'race-wh',
      'qty', 2,
      'purchase_order_id', 'race-po'
    )),
    jsonb_build_object('id', 'race-po', 'organization_id', %L),
    null,
    null,
    '[]'::jsonb
  )::text
$q$, (select org from race_ids), (select org from race_ids)));
select pg_temp.wait_for_race_locks();
commit;

do $$
declare
  reply_a text;
  reply_b text;
begin
  select t.reply into reply_a from dblink_get_result('race_po_a') as t(reply text);
  perform * from dblink_get_result('race_po_a') as t(reply text);
  select t.reply into reply_b from dblink_get_result('race_po_b') as t(reply text);
  perform * from dblink_get_result('race_po_b') as t(reply text);
  perform dblink_disconnect('race_po_a');
  perform dblink_disconnect('race_po_b');
  perform pg_temp.check('same order receive sent twice at once succeeds', reply_a is not null and reply_b is not null);
  perform pg_temp.check(
    'same order receive sent twice at once leaves the line at 2 of 10',
    (select (lines->0->>'qtyReceived')::numeric = 2
        and (lines->0->>'qtyOrdered')::numeric = 10
       from public.inventory_purchase_orders where id = 'race-po')
  );
  perform pg_temp.check(
    'same order receive sent twice at once adds 2 to stock once',
    (select qty = 12 from public.inventory_balances where location_id = 'race-wh' and item_id = 'race-cap')
  );
end $$;

-- Hold the transfer so both copies of the same fulfill wait together.
begin;
select id from public.inventory_transfers where id = 'race-xfer' for update;
select pg_temp.open_race('race_xf_a', (select office from race_ids));
select pg_temp.open_race('race_xf_b', (select office from race_ids));
select dblink_send_query('race_xf_a', format($q$
  select public.save_inventory_stock(
    jsonb_build_array(jsonb_build_object(
      'id', 'race-xfer-move',
      'organization_id', %L,
      'movement_type', 'transfer',
      'item_id', 'race-cap',
      'from_location_id', 'race-wh',
      'to_location_id', 'race-truck',
      'qty', 1,
      'transfer_id', 'race-xfer'
    )),
    null,
    jsonb_build_object('id', 'race-xfer', 'organization_id', %L, 'status', 'fulfilled'),
    null,
    '[]'::jsonb
  )::text
$q$, (select org from race_ids), (select org from race_ids)));
select dblink_send_query('race_xf_b', format($q$
  select public.save_inventory_stock(
    jsonb_build_array(jsonb_build_object(
      'id', 'race-xfer-move',
      'organization_id', %L,
      'movement_type', 'transfer',
      'item_id', 'race-cap',
      'from_location_id', 'race-wh',
      'to_location_id', 'race-truck',
      'qty', 1,
      'transfer_id', 'race-xfer'
    )),
    null,
    jsonb_build_object('id', 'race-xfer', 'organization_id', %L, 'status', 'fulfilled'),
    null,
    '[]'::jsonb
  )::text
$q$, (select org from race_ids), (select org from race_ids)));
select pg_temp.wait_for_race_locks();
commit;

do $$
declare
  reply_a text;
  reply_b text;
begin
  select t.reply into reply_a from dblink_get_result('race_xf_a') as t(reply text);
  perform * from dblink_get_result('race_xf_a') as t(reply text);
  select t.reply into reply_b from dblink_get_result('race_xf_b') as t(reply text);
  perform * from dblink_get_result('race_xf_b') as t(reply text);
  perform dblink_disconnect('race_xf_a');
  perform dblink_disconnect('race_xf_b');
  perform pg_temp.check('same transfer sent twice at once both succeed', reply_a is not null and reply_b is not null);
  perform pg_temp.check(
    'same transfer sent twice at once moves stock once',
    (select qty = 11 from public.inventory_balances where location_id = 'race-wh' and item_id = 'race-cap')
    and (select qty = 6 from public.inventory_balances where location_id = 'race-truck' and item_id = 'race-cap')
  );
end $$;

delete from public.organizations where slug = 'stock-race-shop';
delete from auth.users where email like 'stock-race-%@example.com';

