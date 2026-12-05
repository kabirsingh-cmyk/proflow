-- Checklist templates: named forms with checkbox | number | short_text items.
-- Vertical-agnostic — shops create any; seed examples are starters, not trade locks.
-- Attached instances (answers) live on jobs.attached_checklists jsonb.

alter table public.jobs
  add column if not exists attached_checklists jsonb not null default '[]'::jsonb;

comment on column public.jobs.attached_checklists is
  'Checklist template instances attached to this visit, with snapped items + answers.';

create table if not exists public.checklist_templates (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null default '',
  description text not null default '',
  items jsonb not null default '[]'::jsonb,
  is_seed boolean not null default false,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists checklist_templates_org_idx
  on public.checklist_templates (organization_id);

create index if not exists checklist_templates_org_active_idx
  on public.checklist_templates (organization_id, archived);

create trigger checklist_templates_set_updated_at
  before update on public.checklist_templates
  for each row execute function public.set_updated_at();

alter table public.checklist_templates enable row level security;

create policy checklist_templates_all on public.checklist_templates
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

  insert into public.checklist_templates (
    id, organization_id, name, description, items, is_seed, archived, created_at, updated_at
  )
  values
    (
      'tpl-hvac-readings',
      org,
      'HVAC service readings',
      'Example readings form — shops can edit or replace for any trade.',
      '[
        {"id":"cq-system-serviced","label":"System serviced","type":"checkbox","required":true,"unit":"","sortOrder":0},
        {"id":"cq-filter-size","label":"Filter size","type":"short_text","required":false,"unit":"","sortOrder":1},
        {"id":"cq-temp-split","label":"Temperature split","type":"number","required":true,"unit":"°F","sortOrder":2},
        {"id":"cq-issues-notes","label":"Issues / notes","type":"short_text","required":false,"unit":"","sortOrder":3}
      ]'::jsonb,
      true,
      false,
      '2026-12-05T18:00:00.000Z',
      '2026-12-05T18:00:00.000Z'
    ),
    (
      'tpl-visit-safety',
      org,
      'Visit safety closeout',
      'Trade-neutral site safety and handoff checks before leaving.',
      '[
        {"id":"cq-hazards","label":"Site hazards reviewed","type":"checkbox","required":true,"unit":"","sortOrder":0},
        {"id":"cq-ppe","label":"PPE worn for the work","type":"checkbox","required":true,"unit":"","sortOrder":1},
        {"id":"cq-walkthrough","label":"Customer walkthrough done","type":"checkbox","required":false,"unit":"","sortOrder":2},
        {"id":"cq-follow-up","label":"Follow-up needed","type":"short_text","required":false,"unit":"","sortOrder":3}
      ]'::jsonb,
      true,
      false,
      '2026-12-05T18:00:00.000Z',
      '2026-12-05T18:00:00.000Z'
    ),
    (
      'tpl-materials-used',
      org,
      'Materials used',
      'Generic parts / materials capture for any visit.',
      '[
        {"id":"cq-parts","label":"Parts / materials installed","type":"short_text","required":true,"unit":"","sortOrder":0},
        {"id":"cq-qty","label":"Quantity","type":"number","required":false,"unit":"ea","sortOrder":1},
        {"id":"cq-warranty","label":"Warranty sticker applied","type":"checkbox","required":false,"unit":"","sortOrder":2},
        {"id":"cq-mat-notes","label":"Notes","type":"short_text","required":false,"unit":"","sortOrder":3}
      ]'::jsonb,
      true,
      false,
      '2026-12-05T18:00:00.000Z',
      '2026-12-05T18:00:00.000Z'
    )
  on conflict (id) do nothing;
end $$;
