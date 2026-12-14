-- F2: AI call + outcome logging (Jobsflow AI layer plan §5.1–5.2).
-- Do not apply to prod until Kabir OKs (house rule).

create table if not exists public.ai_runs (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  feature text not null,
  prompt_version text not null,
  provider text not null default 'openai',
  model text not null,
  entity_type text,
  entity_id text,
  input_tokens int,
  output_tokens int,
  audio_seconds numeric,
  image_count int,
  cost_micros bigint,
  latency_ms int,
  status text not null
    check (status in ('ok', 'schema_fail', 'provider_error', 'refused', 'timeout')),
  error text,
  output jsonb,
  created_by text,
  created_at timestamptz not null default now()
);

create index if not exists ai_runs_org_created_idx
  on public.ai_runs (organization_id, created_at desc);

create index if not exists ai_runs_org_feature_created_idx
  on public.ai_runs (organization_id, feature, created_at desc);

alter table public.ai_runs enable row level security;

-- Office+ can read; inserts via service role / server only (no insert policy).
create policy ai_runs_select on public.ai_runs
  for select to authenticated
  using (public.current_user_is_office_or_above(organization_id));

comment on table public.ai_runs is
  'One row per model call. Prompts not stored (PII). Retention: delete after 180 days (D11).';

create table if not exists public.ai_outcomes (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  ai_run_id text not null references public.ai_runs (id) on delete cascade,
  outcome text not null
    check (outcome in ('accepted', 'edited', 'discarded', 'expired')),
  reason_code text,
  reason_note text,
  original jsonb,
  final jsonb,
  diff_summary jsonb,
  decided_by text,
  decided_at timestamptz not null default now()
);

create index if not exists ai_outcomes_org_decided_idx
  on public.ai_outcomes (organization_id, decided_at desc);

create index if not exists ai_outcomes_run_idx
  on public.ai_outcomes (ai_run_id);

alter table public.ai_outcomes enable row level security;

create policy ai_outcomes_select on public.ai_outcomes
  for select to authenticated
  using (public.current_user_is_office_or_above(organization_id));

create policy ai_outcomes_insert on public.ai_outcomes
  for insert to authenticated
  with check (public.current_user_is_office_or_above(organization_id));

comment on table public.ai_outcomes is
  'What the human did with an AI draft (accepted / edited / discarded).';

-- Link proposals to AI runs + richer reject / edit capture (thin F2).
alter table public.backoffice_proposals
  add column if not exists ai_run_id text;

alter table public.backoffice_proposals
  add column if not exists reject_reason text;

alter table public.backoffice_proposals
  add column if not exists original_payload jsonb;

create index if not exists backoffice_proposals_ai_run_idx
  on public.backoffice_proposals (ai_run_id)
  where ai_run_id is not null;
