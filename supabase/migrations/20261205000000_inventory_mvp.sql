-- Proflow inventory MVP: multi-location balances, movement ledger,
-- transfer workflow, cycle counts. Org-scoped RLS like other domain tables.

-- Locations -----------------------------------------------------------------

create table if not exists public.inventory_locations (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_type text not null default 'warehouse'
    check (location_type in ('warehouse', 'truck', 'online')),
  name text not null default '',
  tech_member_id text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists inventory_locations_org_idx
  on public.inventory_locations (organization_id);

create trigger inventory_locations_set_updated_at
  before update on public.inventory_locations
  for each row execute function public.set_updated_at();

-- Catalog items -------------------------------------------------------------

create table if not exists public.inventory_items (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  sku text not null,
  name text not null default '',
  unit text not null default 'ea' check (unit = 'ea'),
  category text not null default '',
  cost_cents integer not null default 0,
  price_cents integer not null default 0,
  reorder_at numeric not null default 0,
  supplier_sku text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, sku)
);

create index if not exists inventory_items_org_idx
  on public.inventory_items (organization_id);
create index if not exists inventory_items_org_sku_idx
  on public.inventory_items (organization_id, sku);
create index if not exists inventory_items_org_name_idx
  on public.inventory_items (organization_id, name);

create trigger inventory_items_set_updated_at
  before update on public.inventory_items
  for each row execute function public.set_updated_at();

-- Balances (qty on hand per location × item) --------------------------------

create table if not exists public.inventory_balances (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id text not null references public.inventory_locations (id) on delete cascade,
  item_id text not null references public.inventory_items (id) on delete cascade,
  qty numeric not null default 0,
  updated_at timestamptz not null default now(),
  primary key (location_id, item_id)
);

create index if not exists inventory_balances_org_idx
  on public.inventory_balances (organization_id);
create index if not exists inventory_balances_item_idx
  on public.inventory_balances (item_id);

create trigger inventory_balances_set_updated_at
  before update on public.inventory_balances
  for each row execute function public.set_updated_at();

-- Transfers (request → fulfill) ---------------------------------------------

create table if not exists public.inventory_transfers (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  status text not null default 'requested'
    check (status in ('requested', 'fulfilled', 'cancelled')),
  from_location_id text not null references public.inventory_locations (id),
  to_location_id text not null references public.inventory_locations (id),
  lines jsonb not null default '[]'::jsonb,
  note text not null default '',
  requested_by_name text not null default '',
  fulfilled_by_name text not null default '',
  requested_at timestamptz not null default now(),
  fulfilled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists inventory_transfers_org_idx
  on public.inventory_transfers (organization_id);
create index if not exists inventory_transfers_org_status_idx
  on public.inventory_transfers (organization_id, status);

create trigger inventory_transfers_set_updated_at
  before update on public.inventory_transfers
  for each row execute function public.set_updated_at();

-- Cycle counts --------------------------------------------------------------

create table if not exists public.inventory_counts (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  location_id text not null references public.inventory_locations (id),
  status text not null default 'draft'
    check (status in ('draft', 'posted')),
  lines jsonb not null default '[]'::jsonb,
  note text not null default '',
  counted_by_name text not null default '',
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists inventory_counts_org_idx
  on public.inventory_counts (organization_id);

create trigger inventory_counts_set_updated_at
  before update on public.inventory_counts
  for each row execute function public.set_updated_at();

-- Movement ledger -----------------------------------------------------------

create table if not exists public.inventory_movements (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  movement_type text not null
    check (movement_type in (
      'receive', 'transfer', 'adjust', 'consume', 'count_variance'
    )),
  item_id text not null references public.inventory_items (id),
  from_location_id text references public.inventory_locations (id),
  to_location_id text references public.inventory_locations (id),
  qty numeric not null check (qty > 0),
  job_id text,
  transfer_id text references public.inventory_transfers (id) on delete set null,
  count_id text references public.inventory_counts (id) on delete set null,
  actor_user_id uuid references auth.users (id) on delete set null,
  actor_name text not null default '',
  note text not null default '',
  shortage_reason text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists inventory_movements_org_created_idx
  on public.inventory_movements (organization_id, created_at desc);
create index if not exists inventory_movements_item_idx
  on public.inventory_movements (item_id, created_at desc);
create index if not exists inventory_movements_job_idx
  on public.inventory_movements (job_id)
  where job_id is not null;

-- RLS -----------------------------------------------------------------------

alter table public.inventory_locations enable row level security;
alter table public.inventory_items enable row level security;
alter table public.inventory_balances enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.inventory_transfers enable row level security;
alter table public.inventory_counts enable row level security;

create policy inventory_locations_all on public.inventory_locations
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

create policy inventory_items_all on public.inventory_items
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

create policy inventory_balances_all on public.inventory_balances
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

create policy inventory_movements_all on public.inventory_movements
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

create policy inventory_transfers_all on public.inventory_transfers
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

create policy inventory_counts_all on public.inventory_counts
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

-- Demo seed for simply-simp (idempotent) ------------------------------------

do $$
declare
  org uuid;
begin
  select id into org from public.organizations where slug = 'simply-simp' limit 1;
  if org is null then
    return;
  end if;

  insert into public.inventory_locations (id, organization_id, location_type, name, tech_member_id)
  values
    ('loc-wh', org, 'warehouse', 'Main warehouse', null),
    ('loc-truck-priya', org, 'truck', 'Van 1 · Sprinter · #N-14', 'mem-priya'),
    ('loc-truck-diego', org, 'truck', 'Van 2 · ProMaster · #B-07', 'mem-diego'),
    ('loc-truck-casey', org, 'truck', 'Van 6 · Transit · #S-02', 'mem-casey')
  on conflict (id) do nothing;

  insert into public.inventory_items (
    id, organization_id, sku, name, unit, category,
    cost_cents, price_cents, reorder_at, supplier_sku, active
  )
  values
    ('item-therm-wifi', org, 'HVAC-TH-WIFI', 'Wi‑Fi thermostat', 'ea', 'HVAC', 8900, 18900, 4, 'FER-T900', true),
    ('item-therm-std', org, 'HVAC-TH-STD', 'Standard thermostat', 'ea', 'HVAC', 3200, 7900, 6, 'FER-T100', true),
    ('item-filter-16', org, 'HVAC-FLT-16', '16×25×1 air filter', 'ea', 'HVAC', 450, 1800, 24, 'SUP-F1625', true),
    ('item-filter-20', org, 'HVAC-FLT-20', '20×25×1 air filter', 'ea', 'HVAC', 520, 2000, 18, 'SUP-F2025', true),
    ('item-contactor', org, 'HVAC-CNT-40', '40A contactor', 'ea', 'HVAC', 1800, 4500, 6, 'JOH-C40', true),
    ('item-capacitor', org, 'HVAC-CAP-45', '45/5 µF dual run capacitor', 'ea', 'HVAC', 1400, 3800, 8, 'JOH-CAP45', true),
    ('item-pvc-elbow', org, 'PLB-PVC-90', '¾″ PVC elbow 90°', 'ea', 'Plumbing', 85, 350, 40, '', true),
    ('item-ball-valve', org, 'PLB-BV-34', '¾″ ball valve', 'ea', 'Plumbing', 620, 1800, 12, '', true),
    ('item-pex-coupling', org, 'PLB-PEX-C', '½″ PEX coupling', 'ea', 'Plumbing', 95, 400, 50, '', true),
    ('item-wire-nuts', org, 'ELE-WN-R', 'Wire nut red (pack)', 'ea', 'Electrical', 220, 650, 20, '', true),
    ('item-romex-stub', org, 'ELE-RM-STUB', 'Romex stub kit', 'ea', 'Electrical', 1100, 2800, 8, '', true),
    ('item-silicone', org, 'GEN-SIL-W', 'White silicone tube', 'ea', 'General', 380, 1200, 15, '', true)
  on conflict (id) do nothing;

  insert into public.inventory_balances (organization_id, location_id, item_id, qty)
  values
    (org, 'loc-wh', 'item-therm-wifi', 12),
    (org, 'loc-wh', 'item-therm-std', 20),
    (org, 'loc-wh', 'item-filter-16', 80),
    (org, 'loc-wh', 'item-filter-20', 60),
    (org, 'loc-wh', 'item-contactor', 18),
    (org, 'loc-wh', 'item-capacitor', 22),
    (org, 'loc-wh', 'item-pvc-elbow', 120),
    (org, 'loc-wh', 'item-ball-valve', 36),
    (org, 'loc-wh', 'item-pex-coupling', 90),
    (org, 'loc-wh', 'item-wire-nuts', 48),
    (org, 'loc-wh', 'item-romex-stub', 14),
    (org, 'loc-wh', 'item-silicone', 30),
    (org, 'loc-truck-priya', 'item-therm-wifi', 2),
    (org, 'loc-truck-priya', 'item-filter-16', 8),
    (org, 'loc-truck-priya', 'item-capacitor', 3),
    (org, 'loc-truck-priya', 'item-silicone', 4),
    (org, 'loc-truck-diego', 'item-therm-std', 3),
    (org, 'loc-truck-diego', 'item-filter-20', 6),
    (org, 'loc-truck-diego', 'item-contactor', 2),
    (org, 'loc-truck-diego', 'item-wire-nuts', 6),
    (org, 'loc-truck-casey', 'item-therm-wifi', 1),
    (org, 'loc-truck-casey', 'item-therm-std', 2),
    (org, 'loc-truck-casey', 'item-filter-16', 4),
    (org, 'loc-truck-casey', 'item-capacitor', 2)
  on conflict (location_id, item_id) do nothing;

  insert into public.inventory_movements (
    id, organization_id, movement_type, item_id, from_location_id, to_location_id,
    qty, actor_name, note, created_at
  )
  values
    ('mov-seed-recv-1', org, 'receive', 'item-therm-wifi', null, 'loc-wh', 12, 'System seed', 'Opening warehouse stock', '2026-12-01T16:00:00.000Z'),
    ('mov-seed-xfer-1', org, 'transfer', 'item-therm-wifi', 'loc-wh', 'loc-truck-priya', 2, 'System seed', 'Load Van 1', '2026-12-02T15:00:00.000Z'),
    ('mov-seed-xfer-2', org, 'transfer', 'item-therm-wifi', 'loc-wh', 'loc-truck-casey', 1, 'System seed', 'Load Van 6', '2026-12-02T15:05:00.000Z')
  on conflict (id) do nothing;
end $$;
