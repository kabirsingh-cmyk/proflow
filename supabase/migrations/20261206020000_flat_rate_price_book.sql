-- Flat-rate price book: catalog of fixed P&S items + job billing mode.
-- Vertical-agnostic — shops create any; seed examples are starters, not trade locks.
-- Snapshotted lines live on jobs.price_book_lines jsonb and quote/invoice services.

alter table public.jobs
  add column if not exists billing_type text not null default 'time_and_materials';

alter table public.jobs
  add column if not exists price_book_lines jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'jobs_billing_type_check'
  ) then
    alter table public.jobs
      add constraint jobs_billing_type_check
      check (billing_type in ('flat_rate', 'time_and_materials'));
  end if;
end $$;

comment on column public.jobs.billing_type is
  'flat_rate = invoice from book/fixed price; time_and_materials = visit labor + charges.';

comment on column public.jobs.price_book_lines is
  'Price book items snapped onto this job (qty + unit price snapshots).';

create table if not exists public.price_book_items (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null default '',
  description text not null default '',
  category text not null default '',
  unit_cents integer not null default 0,
  item_type text not null default 'labor'
    check (item_type in ('labor', 'material', 'other')),
  is_seed boolean not null default false,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists price_book_items_org_idx
  on public.price_book_items (organization_id);

create index if not exists price_book_items_org_active_idx
  on public.price_book_items (organization_id, archived);

create trigger price_book_items_set_updated_at
  before update on public.price_book_items
  for each row execute function public.set_updated_at();

alter table public.price_book_items enable row level security;

create policy price_book_items_all on public.price_book_items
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

  insert into public.price_book_items (
    id, organization_id, name, description, category, unit_cents, item_type,
    is_seed, archived, created_at, updated_at
  )
  values
    (
      'pbi-diagnostic',
      org,
      'Diagnostic visit',
      'On-site diagnose — flat rate, waived if repair booked same trip.',
      'Service calls',
      9500,
      'labor',
      true,
      false,
      '2026-12-06T06:00:00.000Z',
      '2026-12-06T06:00:00.000Z'
    ),
    (
      'pbi-standard-service',
      org,
      'Standard service call',
      'First hour on site for routine service — materials billed separate.',
      'Service calls',
      18500,
      'labor',
      true,
      false,
      '2026-12-06T06:00:00.000Z',
      '2026-12-06T06:00:00.000Z'
    ),
    (
      'pbi-after-hours',
      org,
      'After-hours surcharge',
      'Flat add-on for nights / weekends / holidays.',
      'Surcharges',
      7500,
      'other',
      true,
      false,
      '2026-12-06T06:00:00.000Z',
      '2026-12-06T06:00:00.000Z'
    ),
    (
      'pbi-filter-replacement',
      org,
      'Filter replacement',
      'Standard filter change — each.',
      'Materials',
      4500,
      'material',
      true,
      false,
      '2026-12-06T06:00:00.000Z',
      '2026-12-06T06:00:00.000Z'
    ),
    (
      'pbi-flat-repair',
      org,
      'Flat-rate repair package',
      'Quoted repair package — labor + common parts included.',
      'Packages',
      34900,
      'labor',
      true,
      false,
      '2026-12-06T06:00:00.000Z',
      '2026-12-06T06:00:00.000Z'
    )
  on conflict (id) do nothing;
end $$;
