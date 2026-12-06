-- Flow automation event bus — durable named domain events for agents/workflows.
-- Verified-write friendly: every insert can be selected back by id.
-- Distinct from transactional customer notify (in-app mock / future Resend+Twilio).

create table if not exists public.flow_events (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  at timestamptz not null default now(),
  kind text not null,
  entity_type text not null
    check (entity_type in (
      'job', 'quote', 'invoice', 'assessment', 'customer', 'parts_request'
    )),
  entity_id text not null,
  related jsonb not null default '{}'::jsonb,
  summary text not null default '',
  payload jsonb not null default '{}'::jsonb,
  source text not null default 'app'
    check (source in ('app', 'agent', 'system')),
  verified boolean not null default false,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists flow_events_org_at_idx
  on public.flow_events (organization_id, at desc);

create index if not exists flow_events_org_kind_idx
  on public.flow_events (organization_id, kind);

create index if not exists flow_events_org_entity_idx
  on public.flow_events (organization_id, entity_type, entity_id);

alter table public.flow_events enable row level security;

-- All org members can read the Flow log (agents + office activity).
create policy flow_events_select on public.flow_events
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

-- Inserts: any authenticated org member (tech job-loop + office mutations).
create policy flow_events_insert on public.flow_events
  for insert to authenticated
  with check (organization_id in (select public.current_user_org_ids()));

-- Updates (verified / remote flags): office+ only — techs don't rewrite history.
create policy flow_events_update on public.flow_events
  for update to authenticated
  using (public.current_user_is_office_or_above(organization_id))
  with check (public.current_user_is_office_or_above(organization_id));

-- Deletes: office+ only (clear / retention).
create policy flow_events_delete on public.flow_events
  for delete to authenticated
  using (public.current_user_is_office_or_above(organization_id));

comment on table public.flow_events is
  'Flow layer durable event log — named job/quote/invoice/assessment events for agents; verified-write friendly.';
