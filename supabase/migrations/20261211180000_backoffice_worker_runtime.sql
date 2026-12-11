-- Backoffice Agent runtime (step 2): Render worker consumes flow_events and
-- runs timed sweeps that write backoffice_proposals with the service role.

-- 1) Durable, server-assigned event order. flow_events.id / at / created_at
--    are all client-supplied, so none of them is a safe polling cursor.
alter table public.flow_events
  add column if not exists seq bigint generated always as identity;

create unique index if not exists flow_events_seq_uidx
  on public.flow_events (seq);

-- 2) Worker cursors (one row per consumer). Service role only: RLS on,
--    no policies, so browsers can neither read nor move a cursor.
create table if not exists public.worker_cursors (
  name text primary key,
  last_seq bigint not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.worker_cursors enable row level security;

comment on table public.worker_cursors is
  'Render worker durable cursors over flow_events.seq. Service role only (RLS, no policies).';

-- 3) Who created a proposal. Worker writes source = agent; browser-side
--    heuristics (parts transfer sync) keep the default app. Sweeps only
--    expire proposals they own (source = agent).
alter table public.backoffice_proposals
  add column if not exists source text not null default 'app';

alter table public.backoffice_proposals
  drop constraint if exists backoffice_proposals_source_check;

alter table public.backoffice_proposals
  add constraint backoffice_proposals_source_check
  check (source in ('app', 'agent', 'system'));

-- 4) Timesheet skill (unsubmitted timesheets for a closed pay period).
alter table public.backoffice_proposals
  drop constraint if exists backoffice_proposals_skill_check;

alter table public.backoffice_proposals
  add constraint backoffice_proposals_skill_check
  check (skill in ('en_route', 'parts', 'quote', 'invoice', 'expense', 'timesheet'));

-- 5) Decided-proposal lookup by fingerprint (any status). The partial unique
--    index only covers pending; sweeps also check confirmed/rejected so a
--    rejected proposal is not re-created on the next sweep.
create index if not exists backoffice_proposals_org_fingerprint_idx
  on public.backoffice_proposals (organization_id, fingerprint);
