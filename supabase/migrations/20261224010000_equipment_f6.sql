-- F6: Equipment registry + job attach (Jobsflow AI layer plan §5.3).
-- Schema + org RLS only. Filled by manual UI now; #2 plate photo later.
-- Do NOT apply to hosted/prod Supabase without Kabir OK (house rule).
-- Apply after merge: supabase db push / dashboard SQL against the Proflow project,
-- or include in the next approved migration batch Kabir runs.

create table if not exists public.equipment (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id text not null references public.customers (id) on delete cascade,
  site_id text references public.sites (id) on delete set null,
  kind text not null default 'other'
    check (kind in (
      'furnace',
      'ac_condenser',
      'heat_pump',
      'water_heater',
      'boiler',
      'panel',
      'other'
    )),
  manufacturer text not null default '',
  model text not null default '',
  serial text not null default '',
  manufactured_on date,
  installed_on date,
  attributes jsonb not null default '{}'::jsonb,
  location_note text not null default '',
  source text not null default 'manual'
    check (source in ('manual', 'plate_photo', 'import')),
  source_photo_path text,
  ai_run_id text references public.ai_runs (id) on delete set null,
  verified_by text,
  verified_at timestamptz,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists equipment_org_idx
  on public.equipment (organization_id);

create index if not exists equipment_customer_idx
  on public.equipment (organization_id, customer_id)
  where archived = false;

create index if not exists equipment_site_idx
  on public.equipment (organization_id, site_id)
  where site_id is not null and archived = false;

create trigger equipment_set_updated_at
  before update on public.equipment
  for each row execute function public.set_updated_at();

alter table public.equipment enable row level security;

-- Org members read/write (manual entry + future tech plate-photo fills).
-- Matches expenses / checklists style — not money-gated.
create policy equipment_all on public.equipment
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

comment on table public.equipment is
  'Installed gear at a customer/site. Manual UI (F6); plate photo (#2) and memory (#8) fill later.';

create table if not exists public.job_equipment (
  job_id text not null references public.jobs (id) on delete cascade,
  equipment_id text not null references public.equipment (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  action text not null default 'serviced'
    check (action in ('serviced', 'installed', 'replaced', 'removed', 'inspected')),
  created_at timestamptz not null default now(),
  primary key (job_id, equipment_id)
);

create index if not exists job_equipment_org_job_idx
  on public.job_equipment (organization_id, job_id);

create index if not exists job_equipment_equipment_idx
  on public.job_equipment (equipment_id);

alter table public.job_equipment enable row level security;

create policy job_equipment_all on public.job_equipment
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

comment on table public.job_equipment is
  'Which equipment a job serviced/installed/replaced/removed/inspected. PK (job_id, equipment_id).';
