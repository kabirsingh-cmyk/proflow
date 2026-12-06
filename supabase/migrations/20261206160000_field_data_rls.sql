-- Field-data RLS harden (jobs / customers / inventory / satellite field tables).
-- Reuses money helpers: current_user_is_office_or_above / current_user_org_role.
-- Techs: update assigned jobs, consume from own truck, parts on assigned WOs,
--        draft own timesheets. Cannot wholesale rewrite customers, warehouse
--        ledger, catalog, unassigned jobs, team, or checklist templates.
-- Office / admin / owner: full org write (unchanged).

-- Ensure money helpers exist (hosted may already have them) -----------------
create or replace function public.current_user_org_role(p_org uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select m.role
  from public.organization_members m
  where m.organization_id = p_org
    and m.user_id = (select auth.uid())
  limit 1;
$$;

revoke all on function public.current_user_org_role(uuid) from public;
revoke all on function public.current_user_org_role(uuid) from anon;
grant execute on function public.current_user_org_role(uuid) to authenticated;

create or replace function public.current_user_is_office_or_above(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = p_org
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'office')
  );
$$;

revoke all on function public.current_user_is_office_or_above(uuid) from public;
revoke all on function public.current_user_is_office_or_above(uuid) from anon;
grant execute on function public.current_user_is_office_or_above(uuid) to authenticated;

-- Field helpers -------------------------------------------------------------

create or replace function public.current_user_team_member_id(p_org uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select tm.id
  from public.team_members tm
  where tm.organization_id = p_org
    and tm.auth_user_id = (select auth.uid())
  limit 1;
$$;

revoke all on function public.current_user_team_member_id(uuid) from public;
revoke all on function public.current_user_team_member_id(uuid) from anon;
grant execute on function public.current_user_team_member_id(uuid) to authenticated;

create or replace function public.current_user_is_job_assignee(
  p_org uuid,
  p_assignee_id text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    p_assignee_id is not null
    and p_assignee_id = public.current_user_team_member_id(p_org);
$$;

revoke all on function public.current_user_is_job_assignee(uuid, text) from public;
revoke all on function public.current_user_is_job_assignee(uuid, text) from anon;
grant execute on function public.current_user_is_job_assignee(uuid, text) to authenticated;

create or replace function public.current_user_assigned_to_job(
  p_org uuid,
  p_job_id text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.jobs j
    where j.id = p_job_id
      and j.organization_id = p_org
      and public.current_user_is_job_assignee(p_org, j.assignee_id)
  );
$$;

revoke all on function public.current_user_assigned_to_job(uuid, text) from public;
revoke all on function public.current_user_assigned_to_job(uuid, text) from anon;
grant execute on function public.current_user_assigned_to_job(uuid, text) to authenticated;

create or replace function public.current_user_owns_truck_location(
  p_org uuid,
  p_location_id text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.inventory_locations l
    where l.id = p_location_id
      and l.organization_id = p_org
      and l.location_type = 'truck'
      and l.tech_member_id = public.current_user_team_member_id(p_org)
  );
$$;

revoke all on function public.current_user_owns_truck_location(uuid, text) from public;
revoke all on function public.current_user_owns_truck_location(uuid, text) from anon;
grant execute on function public.current_user_owns_truck_location(uuid, text) to authenticated;

-- Jobs ----------------------------------------------------------------------
drop policy if exists jobs_all on public.jobs;

create policy jobs_select on public.jobs
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy jobs_insert on public.jobs
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy jobs_update on public.jobs
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or public.current_user_is_job_assignee(organization_id, assignee_id)
    )
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or public.current_user_is_job_assignee(organization_id, assignee_id)
    )
  );

create policy jobs_delete on public.jobs
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

-- Customers / sites / notes (tech view-only) --------------------------------
drop policy if exists customers_all on public.customers;

create policy customers_select on public.customers
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy customers_insert on public.customers
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy customers_update on public.customers
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy customers_delete on public.customers
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

drop policy if exists sites_all on public.sites;

create policy sites_select on public.sites
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy sites_insert on public.sites
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy sites_update on public.sites
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy sites_delete on public.sites
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

drop policy if exists customer_notes_all on public.customer_notes;

create policy customer_notes_select on public.customer_notes
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy customer_notes_insert on public.customer_notes
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy customer_notes_update on public.customer_notes
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy customer_notes_delete on public.customer_notes
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

-- Team / crews (roster mutate office+) --------------------------------------
drop policy if exists crews_all on public.crews;

create policy crews_select on public.crews
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy crews_insert on public.crews
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy crews_update on public.crews
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy crews_delete on public.crews
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

drop policy if exists team_members_all on public.team_members;

create policy team_members_select on public.team_members
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy team_members_insert on public.team_members
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy team_members_update on public.team_members
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy team_members_delete on public.team_members
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

-- Assessments (sales pipeline — office+ write) ------------------------------
drop policy if exists assessments_all on public.assessments;

create policy assessments_select on public.assessments
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy assessments_insert on public.assessments
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy assessments_update on public.assessments
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy assessments_delete on public.assessments
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

-- Checklist templates (library mutate office+; job checklist lives on jobs) -
drop policy if exists checklist_templates_all on public.checklist_templates;

create policy checklist_templates_select on public.checklist_templates
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy checklist_templates_insert on public.checklist_templates
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy checklist_templates_update on public.checklist_templates
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy checklist_templates_delete on public.checklist_templates
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

-- Parts requests (tech on assigned WO; office+ always) ----------------------
drop policy if exists parts_requests_all on public.parts_requests;

create policy parts_requests_select on public.parts_requests
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy parts_requests_insert on public.parts_requests
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or public.current_user_assigned_to_job(organization_id, job_id)
    )
  );

create policy parts_requests_update on public.parts_requests
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or public.current_user_assigned_to_job(organization_id, job_id)
    )
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or public.current_user_assigned_to_job(organization_id, job_id)
    )
  );

create policy parts_requests_delete on public.parts_requests
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

drop policy if exists parts_request_lines_all on public.parts_request_lines;

create policy parts_request_lines_select on public.parts_request_lines
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy parts_request_lines_insert on public.parts_request_lines
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or exists (
        select 1
        from public.parts_requests pr
        where pr.id = request_id
          and pr.organization_id = organization_id
          and public.current_user_assigned_to_job(pr.organization_id, pr.job_id)
      )
    )
  );

create policy parts_request_lines_update on public.parts_request_lines
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or exists (
        select 1
        from public.parts_requests pr
        where pr.id = request_id
          and pr.organization_id = organization_id
          and public.current_user_assigned_to_job(pr.organization_id, pr.job_id)
      )
    )
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or exists (
        select 1
        from public.parts_requests pr
        where pr.id = request_id
          and pr.organization_id = organization_id
          and public.current_user_assigned_to_job(pr.organization_id, pr.job_id)
      )
    )
  );

create policy parts_request_lines_delete on public.parts_request_lines
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

-- Timesheets (own draft rows for tech; office+ full) ------------------------
drop policy if exists timesheet_entries_all on public.timesheet_entries;

create policy timesheet_entries_select on public.timesheet_entries
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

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
        and status = 'draft'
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

-- Inventory catalog / warehouse (office+ mutate) ----------------------------
drop policy if exists inventory_locations_all on public.inventory_locations;

create policy inventory_locations_select on public.inventory_locations
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy inventory_locations_insert on public.inventory_locations
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy inventory_locations_update on public.inventory_locations
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy inventory_locations_delete on public.inventory_locations
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

drop policy if exists inventory_items_all on public.inventory_items;

create policy inventory_items_select on public.inventory_items
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy inventory_items_insert on public.inventory_items
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy inventory_items_update on public.inventory_items
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy inventory_items_delete on public.inventory_items
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

-- Balances: tech may mutate own truck only ----------------------------------
drop policy if exists inventory_balances_all on public.inventory_balances;

create policy inventory_balances_select on public.inventory_balances
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy inventory_balances_insert on public.inventory_balances
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or public.current_user_owns_truck_location(organization_id, location_id)
    )
  );

create policy inventory_balances_update on public.inventory_balances
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or public.current_user_owns_truck_location(organization_id, location_id)
    )
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or public.current_user_owns_truck_location(organization_id, location_id)
    )
  );

create policy inventory_balances_delete on public.inventory_balances
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

-- Movements: tech insert consume from own truck on assigned job -------------
drop policy if exists inventory_movements_all on public.inventory_movements;

create policy inventory_movements_select on public.inventory_movements
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy inventory_movements_insert on public.inventory_movements
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or (
        movement_type = 'consume'
        and from_location_id is not null
        and public.current_user_owns_truck_location(organization_id, from_location_id)
        and job_id is not null
        and public.current_user_assigned_to_job(organization_id, job_id)
      )
    )
  );

create policy inventory_movements_update on public.inventory_movements
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy inventory_movements_delete on public.inventory_movements
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

-- Transfers: tech may request into own truck; fulfill stays office+ ---------
drop policy if exists inventory_transfers_all on public.inventory_transfers;

create policy inventory_transfers_select on public.inventory_transfers
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy inventory_transfers_insert on public.inventory_transfers
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or (
        status = 'requested'
        and public.current_user_owns_truck_location(organization_id, to_location_id)
      )
    )
  );

create policy inventory_transfers_update on public.inventory_transfers
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy inventory_transfers_delete on public.inventory_transfers
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

-- Cycle counts: warehouse ledger — office+ only -----------------------------
drop policy if exists inventory_counts_all on public.inventory_counts;

create policy inventory_counts_select on public.inventory_counts
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy inventory_counts_insert on public.inventory_counts
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy inventory_counts_update on public.inventory_counts
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy inventory_counts_delete on public.inventory_counts
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );
