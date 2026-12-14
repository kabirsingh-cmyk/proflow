-- #8 Customer memory cache (Jobsflow AI layer plan).
-- One short AI summary per customer; regenerate when source_fingerprint changes.
-- Do NOT apply to hosted/prod Supabase without Kabir OK (house rule).
-- Apply after merge: supabase db push / dashboard SQL against the Proflow project,
-- or include in the next approved migration batch Kabir runs.

create table if not exists public.customer_memory (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id text not null references public.customers (id) on delete cascade,
  summary text not null,
  source_fingerprint text not null,
  prompt_version text not null,
  model text not null default '',
  ai_run_id text references public.ai_runs (id) on delete set null,
  generated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, customer_id)
);

create index if not exists customer_memory_org_customer_idx
  on public.customer_memory (organization_id, customer_id);

create trigger customer_memory_set_updated_at
  before update on public.customer_memory
  for each row execute function public.set_updated_at();

alter table public.customer_memory enable row level security;

-- Org members can read (techs need the job-card summary). Writes via service role.
create policy customer_memory_select on public.customer_memory
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

comment on table public.customer_memory is
  '#8 AI customer memory: 3–5 line summary cached per customer. Read-only UI; regenerate on fingerprint change.';
