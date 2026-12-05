-- Parts request + return-visit loop on the same work order.
-- Extends jobs with visit slots / WO phase; adds parts_requests + lines.

-- Job / WO columns ----------------------------------------------------------

alter table public.jobs
  add column if not exists work_order_phase text not null default 'open'
    check (work_order_phase in (
      'open', 'parts_running', 'parts_ready', 'return_scheduled', 'completed', 'cancelled'
    ));

alter table public.jobs
  add column if not exists current_visit_index integer not null default 1
    check (current_visit_index >= 1 and current_visit_index <= 5);

alter table public.jobs
  add column if not exists visits jsonb not null default '[]'::jsonb;

alter table public.jobs
  add column if not exists parts_request_id text;

alter table public.jobs
  add column if not exists parts_quote_id text;

alter table public.jobs
  add column if not exists diagnose_notes text not null default '';

create index if not exists jobs_org_phase_idx
  on public.jobs (organization_id, work_order_phase);

-- Parts requests ------------------------------------------------------------

create table if not exists public.parts_requests (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  job_id text not null,
  status text not null default 'draft'
    check (status in (
      'draft', 'submitted', 'in_shop', 'ready', 'fulfilled_on_return', 'cancelled'
    )),
  problem_notes text not null default '',
  quote_id text,
  requested_by_name text not null default '',
  requested_by_role text not null default 'tech'
    check (requested_by_role in ('tech', 'office')),
  submitted_at timestamptz,
  ready_at timestamptz,
  fulfilled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists parts_requests_org_idx
  on public.parts_requests (organization_id);
create index if not exists parts_requests_org_status_idx
  on public.parts_requests (organization_id, status);
create index if not exists parts_requests_job_idx
  on public.parts_requests (job_id);

create trigger parts_requests_set_updated_at
  before update on public.parts_requests
  for each row execute function public.set_updated_at();

-- Lines ---------------------------------------------------------------------

create table if not exists public.parts_request_lines (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  request_id text not null references public.parts_requests (id) on delete cascade,
  item_id text,
  free_text_name text not null default '',
  sku_snapshot text not null default '',
  qty numeric not null default 1 check (qty > 0),
  unit_price_cents integer not null default 0,
  status text not null default 'needed'
    check (status in (
      'needed', 'pulled', 'ordered', 'received', 'staged', 'consumed', 'cancelled'
    )),
  fulfill_mode text not null default 'none'
    check (fulfill_mode in ('none', 'pull', 'order')),
  partner_name text not null default '',
  partner_order_note text not null default '',
  staged_location_id text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists parts_request_lines_org_idx
  on public.parts_request_lines (organization_id);
create index if not exists parts_request_lines_request_idx
  on public.parts_request_lines (request_id);

create trigger parts_request_lines_set_updated_at
  before update on public.parts_request_lines
  for each row execute function public.set_updated_at();

-- RLS -----------------------------------------------------------------------

alter table public.parts_requests enable row level security;
alter table public.parts_request_lines enable row level security;

create policy parts_requests_all on public.parts_requests
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

create policy parts_request_lines_all on public.parts_request_lines
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

-- Demo seed: diagnose → parts running WO for simply-simp --------------------

do $$
declare
  org uuid;
begin
  select id into org from public.organizations where slug = 'simply-simp' limit 1;
  if org is null then
    return;
  end if;

  -- Ensure a parts-running demo job exists (idempotent upsert of request only).
  insert into public.parts_requests (
    id, organization_id, job_id, status, problem_notes, quote_id,
    requested_by_name, requested_by_role, submitted_at, created_at, updated_at
  )
  values (
    'preq-chen-capacitor',
    org,
    'job-parts-demo-capacitor',
    'submitted',
    'Unit short-cycles; dual run cap swollen. Need 45/5 µF replacement + contactor if scorched.',
    'quo-parts-demo-capacitor',
    'Priya Nair',
    'tech',
    '2026-12-05T17:20:00.000Z',
    '2026-12-05T17:15:00.000Z',
    '2026-12-05T17:20:00.000Z'
  )
  on conflict (id) do nothing;

  insert into public.parts_request_lines (
    id, organization_id, request_id, item_id, free_text_name, sku_snapshot,
    qty, unit_price_cents, status, fulfill_mode, sort_order
  )
  values
    (
      'preql-cap', org, 'preq-chen-capacitor', 'item-capacitor', '',
      'HVAC-CAP-45', 1, 3800, 'needed', 'none', 0
    ),
    (
      'preql-cont', org, 'preq-chen-capacitor', 'item-contactor', '',
      'HVAC-CNT-40', 1, 4500, 'needed', 'none', 1
    ),
    (
      'preql-free', org, 'preq-chen-capacitor', null,
      'OEM board jumper harness (unmatched)', '',
      1, 0, 'needed', 'none', 2
    )
  on conflict (id) do nothing;
end $$;
