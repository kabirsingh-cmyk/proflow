-- Timesheet entries: visit on-site time → labor cost ledger for job costing.
-- OT rules and payroll export are intentionally out of scope for v1.

create table if not exists public.timesheet_entries (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  member_id text references public.team_members (id) on delete set null,
  job_id text references public.jobs (id) on delete set null,
  visit_index integer,
  work_date date not null,
  started_at timestamptz,
  ended_at timestamptz,
  duration_ms integer not null default 0,
  hours numeric(8, 2) not null default 0,
  source text not null default 'visit'
    check (source in ('visit', 'manual')),
  status text not null default 'draft'
    check (status in ('draft', 'approved', 'locked')),
  notes text not null default '',
  cost_rate_cents integer,
  bill_rate_cents integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists timesheet_entries_org_idx
  on public.timesheet_entries (organization_id);

create index if not exists timesheet_entries_org_date_idx
  on public.timesheet_entries (organization_id, work_date desc);

create index if not exists timesheet_entries_job_idx
  on public.timesheet_entries (job_id);

create index if not exists timesheet_entries_member_idx
  on public.timesheet_entries (member_id);

create trigger timesheet_entries_set_updated_at
  before update on public.timesheet_entries
  for each row execute function public.set_updated_at();

alter table public.timesheet_entries enable row level security;

create policy timesheet_entries_all on public.timesheet_entries
  for all to authenticated
  using (organization_id in (select public.current_user_org_ids()))
  with check (organization_id in (select public.current_user_org_ids()));

comment on table public.timesheet_entries is
  'Labor time entries synced from visit timers (and manual). Used for job margin vs billable.';
