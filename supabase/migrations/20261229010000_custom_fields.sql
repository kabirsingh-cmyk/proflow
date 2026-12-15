-- Custom fields v1 (Jobber-style): org-level definitions + JSONB values on
-- customers / jobs / quotes. Members can read; office+ mutate definitions.
-- Entity value writes follow existing customers / jobs / quotes RLS.

alter table public.customers
  add column if not exists custom_field_values jsonb not null default '{}'::jsonb;

alter table public.jobs
  add column if not exists custom_field_values jsonb not null default '{}'::jsonb;

alter table public.quotes
  add column if not exists custom_field_values jsonb not null default '{}'::jsonb;

comment on column public.customers.custom_field_values is
  'Map of custom_field_definitions.id → scalar value (text/number/bool/date/select).';
comment on column public.jobs.custom_field_values is
  'Map of custom_field_definitions.id → scalar value (text/number/bool/date/select).';
comment on column public.quotes.custom_field_values is
  'Map of custom_field_definitions.id → scalar value (text/number/bool/date/select).';

create table if not exists public.custom_field_definitions (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null default '',
  field_type text not null default 'text'
    check (field_type in ('text', 'number', 'boolean', 'date', 'select')),
  applies_to text[] not null default array['customer']::text[],
  options jsonb not null default '[]'::jsonb,
  required boolean not null default false,
  sort_order integer not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists custom_field_definitions_org_idx
  on public.custom_field_definitions (organization_id);

create index if not exists custom_field_definitions_org_active_idx
  on public.custom_field_definitions (organization_id, archived);

create trigger custom_field_definitions_set_updated_at
  before update on public.custom_field_definitions
  for each row execute function public.set_updated_at();

alter table public.custom_field_definitions enable row level security;

drop policy if exists custom_field_definitions_select on public.custom_field_definitions;
drop policy if exists custom_field_definitions_insert on public.custom_field_definitions;
drop policy if exists custom_field_definitions_update on public.custom_field_definitions;
drop policy if exists custom_field_definitions_delete on public.custom_field_definitions;

create policy custom_field_definitions_select on public.custom_field_definitions
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy custom_field_definitions_insert on public.custom_field_definitions
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy custom_field_definitions_update on public.custom_field_definitions
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy custom_field_definitions_delete on public.custom_field_definitions
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

-- Starter defs for simply-simp demo (idempotent) -----------------------------

do $$
declare
  org uuid;
begin
  select id into org from public.organizations where slug = 'simply-simp' limit 1;
  if org is null then
    return;
  end if;

  insert into public.custom_field_definitions (
    id, organization_id, name, field_type, applies_to, options, required,
    sort_order, archived, created_at, updated_at
  )
  values
    (
      'cfd-account-number',
      org,
      'Account number',
      'text',
      array['customer']::text[],
      '[]'::jsonb,
      false,
      0,
      false,
      '2026-12-15T18:00:00.000Z',
      '2026-12-15T18:00:00.000Z'
    ),
    (
      'cfd-gate-code',
      org,
      'Gate code',
      'text',
      array['customer', 'job']::text[],
      '[]'::jsonb,
      false,
      1,
      false,
      '2026-12-15T18:00:00.000Z',
      '2026-12-15T18:00:00.000Z'
    ),
    (
      'cfd-priority-tier',
      org,
      'Priority tier',
      'select',
      array['customer', 'job', 'quote']::text[],
      '["Standard","Preferred","VIP"]'::jsonb,
      false,
      2,
      false,
      '2026-12-15T18:00:00.000Z',
      '2026-12-15T18:00:00.000Z'
    ),
    (
      'cfd-po-number',
      org,
      'PO number',
      'text',
      array['job', 'quote']::text[],
      '[]'::jsonb,
      false,
      3,
      false,
      '2026-12-15T18:00:00.000Z',
      '2026-12-15T18:00:00.000Z'
    )
  on conflict (id) do nothing;
end $$;
