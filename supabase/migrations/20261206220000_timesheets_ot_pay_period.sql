-- Timesheets deepen: submitted status (tech submit → office approve),
-- pay-period / OT prep stays in-app (no live payroll). Flow entity + RLS.

-- Allow draft → submitted → approved → locked
alter table public.timesheet_entries
  drop constraint if exists timesheet_entries_status_check;

alter table public.timesheet_entries
  add constraint timesheet_entries_status_check
  check (status in ('draft', 'submitted', 'approved', 'locked'));

-- Tech: insert own drafts; update own drafts (including transition to submitted).
-- Office+: full mutate. SELECT stays org-wide (office prep + tech own view in app).
drop policy if exists timesheet_entries_insert on public.timesheet_entries;
drop policy if exists timesheet_entries_update on public.timesheet_entries;
drop policy if exists timesheet_entries_delete on public.timesheet_entries;

create policy timesheet_entries_insert on public.timesheet_entries
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or (
        member_id = public.current_user_team_member_id(organization_id)
        and status = 'draft'
      )
    )
  );

create policy timesheet_entries_update on public.timesheet_entries
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or (
        member_id = public.current_user_team_member_id(organization_id)
        and status = 'draft'
      )
    )
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or (
        member_id = public.current_user_team_member_id(organization_id)
        and status in ('draft', 'submitted')
      )
    )
  );

create policy timesheet_entries_delete on public.timesheet_entries
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or (
        member_id = public.current_user_team_member_id(organization_id)
        and status = 'draft'
      )
    )
  );

-- Flow bus: timesheet entity for submit / approve / lock events
alter table public.flow_events
  drop constraint if exists flow_events_entity_type_check;

alter table public.flow_events
  add constraint flow_events_entity_type_check
  check (entity_type in (
    'job', 'quote', 'invoice', 'assessment', 'customer', 'parts_request', 'timesheet'
  ));

comment on table public.timesheet_entries is
  'Labor time entries from visit timers + manual. Draft→submitted→approved→locked for OT/pay-period prep and job margin.';
