-- Inventory enrich: suppliers + purchase orders (PO receive / supplier costs).
-- In-app only — no barcode, no external supplier APIs.
-- RLS mirrors #39: org SELECT for all members; mutate office+.

-- Suppliers -----------------------------------------------------------------

create table if not exists public.inventory_suppliers (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null default '',
  account_code text not null default '',
  phone text not null default '',
  email text not null default '',
  notes text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists inventory_suppliers_org_idx
  on public.inventory_suppliers (organization_id);
create index if not exists inventory_suppliers_org_name_idx
  on public.inventory_suppliers (organization_id, name);

create trigger inventory_suppliers_set_updated_at
  before update on public.inventory_suppliers
  for each row execute function public.set_updated_at();

alter table public.inventory_suppliers enable row level security;

create policy inventory_suppliers_select on public.inventory_suppliers
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy inventory_suppliers_insert on public.inventory_suppliers
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy inventory_suppliers_update on public.inventory_suppliers
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy inventory_suppliers_delete on public.inventory_suppliers
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

-- Item supplier cost enrich -------------------------------------------------

alter table public.inventory_items
  add column if not exists supplier_id text
    references public.inventory_suppliers (id) on delete set null;

alter table public.inventory_items
  add column if not exists last_cost_cents integer not null default 0;

alter table public.inventory_items
  add column if not exists last_received_at timestamptz;

create index if not exists inventory_items_supplier_idx
  on public.inventory_items (supplier_id)
  where supplier_id is not null;

-- Purchase orders -----------------------------------------------------------

create table if not exists public.inventory_purchase_orders (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  po_number text not null,
  supplier_id text references public.inventory_suppliers (id) on delete set null,
  status text not null default 'draft'
    check (status in ('draft', 'ordered', 'partial', 'received', 'cancelled')),
  location_id text not null references public.inventory_locations (id),
  lines jsonb not null default '[]'::jsonb,
  note text not null default '',
  expected_at timestamptz,
  ordered_at timestamptz,
  received_at timestamptz,
  created_by_name text not null default '',
  received_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, po_number)
);

create index if not exists inventory_purchase_orders_org_idx
  on public.inventory_purchase_orders (organization_id);
create index if not exists inventory_purchase_orders_org_status_idx
  on public.inventory_purchase_orders (organization_id, status);
create index if not exists inventory_purchase_orders_supplier_idx
  on public.inventory_purchase_orders (supplier_id)
  where supplier_id is not null;

create trigger inventory_purchase_orders_set_updated_at
  before update on public.inventory_purchase_orders
  for each row execute function public.set_updated_at();

alter table public.inventory_purchase_orders enable row level security;

create policy inventory_purchase_orders_select on public.inventory_purchase_orders
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy inventory_purchase_orders_insert on public.inventory_purchase_orders
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy inventory_purchase_orders_update on public.inventory_purchase_orders
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy inventory_purchase_orders_delete on public.inventory_purchase_orders
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

-- Link receive movements to PO ----------------------------------------------

alter table public.inventory_movements
  add column if not exists purchase_order_id text
    references public.inventory_purchase_orders (id) on delete set null;

create index if not exists inventory_movements_po_idx
  on public.inventory_movements (purchase_order_id)
  where purchase_order_id is not null;

-- Demo seed for simply-simp -------------------------------------------------

do $$
declare
  org uuid;
begin
  select id into org from public.organizations where slug = 'simply-simp' limit 1;
  if org is null then
    return;
  end if;

  insert into public.inventory_suppliers (
    id, organization_id, name, account_code, phone, email, notes, active
  )
  values
    ('sup-ferguson', org, 'Ferguson', 'F-4412', '(512) 555-0144', 'orders@ferguson.example', 'Branch counter + will-call', true),
    ('sup-supplyhouse', org, 'SupplyHouse', 'SH-9081', '', 'pro@supplyhouse.example', 'Online catalog — enter costs by hand', true),
    ('sup-johnstone', org, 'Johnstone Supply', 'JS-220', '(512) 555-0198', '', 'HVAC wholesaler — walk-in', true)
  on conflict (id) do nothing;

  update public.inventory_items
  set
    supplier_id = case id
      when 'item-therm-wifi' then 'sup-ferguson'
      when 'item-therm-std' then 'sup-ferguson'
      when 'item-filter-16' then 'sup-supplyhouse'
      when 'item-filter-20' then 'sup-supplyhouse'
      when 'item-contactor' then 'sup-johnstone'
      when 'item-capacitor' then 'sup-johnstone'
      else supplier_id
    end,
    last_cost_cents = case
      when last_cost_cents = 0 then cost_cents
      else last_cost_cents
    end
  where organization_id = org
    and id in (
      'item-therm-wifi', 'item-therm-std', 'item-filter-16',
      'item-filter-20', 'item-contactor', 'item-capacitor'
    );

  insert into public.inventory_purchase_orders (
    id, organization_id, po_number, supplier_id, status, location_id, lines,
    note, expected_at, ordered_at, created_by_name, created_at
  )
  values (
    'po-seed-open-1',
    org,
    'PO-1042',
    'sup-ferguson',
    'ordered',
    'loc-wh',
    '[
      {"itemId":"item-therm-wifi","qtyOrdered":6,"qtyReceived":0,"unitCostCents":9100,"supplierSku":"FER-T900"},
      {"itemId":"item-therm-std","qtyOrdered":10,"qtyReceived":0,"unitCostCents":3350,"supplierSku":"FER-T100"},
      {"itemId":"item-filter-16","qtyOrdered":48,"qtyReceived":0,"unitCostCents":460,"supplierSku":"SUP-F1625"}
    ]'::jsonb,
    'Will-call Friday — confirm counter pricing on receive',
    '2026-12-08T17:00:00.000Z',
    '2026-12-04T15:30:00.000Z',
    'Maya Chen',
    '2026-12-04T15:30:00.000Z'
  )
  on conflict (id) do nothing;
end $$;
