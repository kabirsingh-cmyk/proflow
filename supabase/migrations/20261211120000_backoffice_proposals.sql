-- Backoffice Agent proposals (propose→confirm) — server-side source of truth.
-- Replaces the browser-only localStorage store (proflow.backoffice.proposals.v1)
-- so proposals are shared across the office, survive tab close, and can be
-- created by the worker (service role) when nobody has the app open.
-- Mirrors src/lib/backoffice/types.ts.

create table if not exists public.backoffice_proposals (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  skill text not null
    check (skill in ('en_route', 'parts', 'quote', 'invoice', 'expense')),
  type text not null,
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'rejected', 'expired', 'superseded')),
  fingerprint text not null,
  payload jsonb not null default '{}'::jsonb,
  reason text not null default '',
  confidence numeric not null default 0.7
    check (confidence >= 0 and confidence <= 1),
  source_flow_event_id text,
  entity_type text,
  entity_id text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by text,
  decision_note text
);

create index if not exists backoffice_proposals_org_status_created_idx
  on public.backoffice_proposals (organization_id, status, created_at desc);

-- One pending proposal per fingerprint per org (ensurePendingProposal is
-- idempotent; concurrent browsers/worker race → 23505, caller re-reads).
create unique index if not exists backoffice_proposals_org_fingerprint_pending_uniq
  on public.backoffice_proposals (organization_id, fingerprint)
  where status = 'pending';

alter table public.backoffice_proposals enable row level security;

-- All org members can read (techs may see what the office is deciding).
create policy backoffice_proposals_select on public.backoffice_proposals
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

-- Create / decide / delete: office+ only. Techs trigger source events
-- elsewhere; they never confirm money/stock proposals.
create policy backoffice_proposals_insert on public.backoffice_proposals
  for insert to authenticated
  with check (public.current_user_is_office_or_above(organization_id));

create policy backoffice_proposals_update on public.backoffice_proposals
  for update to authenticated
  using (public.current_user_is_office_or_above(organization_id))
  with check (public.current_user_is_office_or_above(organization_id));

create policy backoffice_proposals_delete on public.backoffice_proposals
  for delete to authenticated
  using (public.current_user_is_office_or_above(organization_id));

alter publication supabase_realtime add table public.backoffice_proposals;

comment on table public.backoffice_proposals is
  'Jobsflow Backoffice Agent proposals (propose→confirm). Office confirms via Exception desk; worker writes with service role and must filter by organization_id.';
