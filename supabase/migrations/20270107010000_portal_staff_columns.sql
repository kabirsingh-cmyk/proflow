-- Apply 20270107005000_capture_agent_functions.sql first, then this migration,
-- BEFORE merge and before deploying the app.
-- The app stops writing staff-only columns on quotes, jobs, invoices,
-- customers, and sites, and reads them from the staff tables below.
-- Deploying first breaks those saves. Portal customers can SELECT the
-- parent rows, so staff-only values must not stay on those rows.
--
-- Customer-visible and left in place:
--   jobs.notes, jobs.customer_report_notes, invoices.memo, quotes.customer_message
--
-- organizations.settings stays on the org row for members. Portal customers
-- no longer SELECT organizations. get_portal_organization returns only the
-- keys the portal shows.

-- Visit notes live inside jobs.visits. Strip them from the customer-readable
-- array and keep the notes on job_staff.visit_slot_notes.
create or replace function public.job_visits_without_notes(p_visits jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select coalesce(
    (
      select jsonb_agg(elem - 'notes' order by ord)
      from jsonb_array_elements(
        case when jsonb_typeof(p_visits) = 'array' then p_visits else '[]'::jsonb end
      ) with ordinality as t(elem, ord)
    ),
    '[]'::jsonb
  );
$$;

create or replace function public.job_visit_slot_notes(p_visits jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select coalesce(
    (
      select jsonb_object_agg(elem->>'index', coalesce(elem->>'notes', ''))
      from jsonb_array_elements(
        case when jsonb_typeof(p_visits) = 'array' then p_visits else '[]'::jsonb end
      ) as t(elem)
      where coalesce(elem->>'index', '') <> ''
    ),
    '{}'::jsonb
  );
$$;

revoke all on function public.job_visits_without_notes(jsonb) from public, anon, authenticated;
revoke all on function public.job_visit_slot_notes(jsonb) from public, anon, authenticated;

-- Staff tables --------------------------------------------------------------

create table if not exists public.customer_staff (
  customer_id text primary key
    references public.customers (id) on delete cascade,
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  tags text[] not null default '{}',
  custom_field_values jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.site_staff (
  site_id text primary key
    references public.sites (id) on delete cascade,
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  access_notes text not null default '',
  note text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.quote_staff (
  quote_id text primary key
    references public.quotes (id) on delete cascade,
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  private_notes text not null default '',
  activity jsonb not null default '[]'::jsonb,
  custom_field_values jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.job_staff (
  job_id text primary key
    references public.jobs (id) on delete cascade,
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  internal_notes text not null default '',
  visit_notes text not null default '',
  diagnose_notes text not null default '',
  access_notes text not null default '',
  activity jsonb not null default '[]'::jsonb,
  custom_field_values jsonb not null default '{}'::jsonb,
  visit_slot_notes jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.invoice_staff (
  invoice_id text primary key
    references public.invoices (id) on delete cascade,
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  notes text not null default '',
  activity jsonb not null default '[]'::jsonb,
  qbo_push_error text,
  reminders_paused_reason text,
  updated_at timestamptz not null default now()
);

create index if not exists customer_staff_org_idx on public.customer_staff (organization_id);
create index if not exists site_staff_org_idx on public.site_staff (organization_id);
create index if not exists quote_staff_org_idx on public.quote_staff (organization_id);
create index if not exists job_staff_org_idx on public.job_staff (organization_id);
create index if not exists invoice_staff_org_idx on public.invoice_staff (organization_id);

comment on table public.customer_staff is
  'Staff-only customer tags and custom fields. Not readable by portal customers.';
comment on table public.site_staff is
  'Staff-only site access notes and site note. Not readable by portal customers.';
comment on table public.quote_staff is
  'Staff-only quote private notes, activity, and custom fields. Not readable by portal customers.';
comment on table public.job_staff is
  'Staff-only job notes, activity, custom fields, and per-visit notes. Not readable by portal customers.';
comment on table public.invoice_staff is
  'Staff-only invoice notes, activity, QuickBooks push error, and reminder pause reason. Not readable by portal customers.';

-- Backfill from the columns portal customers can still read today.
insert into public.customer_staff (customer_id, organization_id, tags, custom_field_values)
select c.id, c.organization_id, coalesce(c.tags, '{}'), coalesce(c.custom_field_values, '{}'::jsonb)
from public.customers c
on conflict (customer_id) do nothing;

insert into public.site_staff (site_id, organization_id, access_notes, note)
select s.id, s.organization_id, coalesce(s.access_notes, ''), coalesce(s.note, '')
from public.sites s
on conflict (site_id) do nothing;

insert into public.quote_staff (quote_id, organization_id, private_notes, activity, custom_field_values)
select q.id, q.organization_id, coalesce(q.private_notes, ''), coalesce(q.activity, '[]'::jsonb), coalesce(q.custom_field_values, '{}'::jsonb)
from public.quotes q
on conflict (quote_id) do nothing;

insert into public.job_staff (
  job_id, organization_id, internal_notes, visit_notes, diagnose_notes,
  access_notes, activity, custom_field_values, visit_slot_notes
)
select
  j.id,
  j.organization_id,
  coalesce(j.internal_notes, ''),
  coalesce(j.visit_notes, ''),
  coalesce(j.diagnose_notes, ''),
  coalesce(j.access_notes, ''),
  coalesce(j.activity, '[]'::jsonb),
  coalesce(j.custom_field_values, '{}'::jsonb),
  public.job_visit_slot_notes(j.visits)
from public.jobs j
on conflict (job_id) do nothing;

insert into public.invoice_staff (
  invoice_id, organization_id, notes, activity, qbo_push_error, reminders_paused_reason
)
select
  i.id,
  i.organization_id,
  coalesce(i.notes, ''),
  coalesce(i.activity, '[]'::jsonb),
  i.qbo_push_error,
  i.reminders_paused_reason
from public.invoices i
on conflict (invoice_id) do nothing;

update public.jobs
set visits = public.job_visits_without_notes(visits)
where visits is distinct from public.job_visits_without_notes(visits);

-- A new parent row always gets its staff row, including when a tech cannot
-- insert staff. Saves then UPDATE the staff row. Upsert is not used: Postgres
-- checks the INSERT policy on ON CONFLICT DO UPDATE even when the row exists.
create or replace function public.ensure_customer_staff_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.customer_staff (customer_id, organization_id)
  values (new.id, new.organization_id)
  on conflict (customer_id) do nothing;
  return new;
end;
$$;

create or replace function public.ensure_site_staff_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.site_staff (site_id, organization_id)
  values (new.id, new.organization_id)
  on conflict (site_id) do nothing;
  return new;
end;
$$;

create or replace function public.ensure_quote_staff_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.quote_staff (quote_id, organization_id)
  values (new.id, new.organization_id)
  on conflict (quote_id) do nothing;
  return new;
end;
$$;

create or replace function public.ensure_job_staff_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.job_staff (job_id, organization_id)
  values (new.id, new.organization_id)
  on conflict (job_id) do nothing;
  return new;
end;
$$;

create or replace function public.ensure_invoice_staff_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.invoice_staff (invoice_id, organization_id)
  values (new.id, new.organization_id)
  on conflict (invoice_id) do nothing;
  return new;
end;
$$;

revoke all on function public.ensure_customer_staff_row() from public, anon, authenticated;
revoke all on function public.ensure_site_staff_row() from public, anon, authenticated;
revoke all on function public.ensure_quote_staff_row() from public, anon, authenticated;
revoke all on function public.ensure_job_staff_row() from public, anon, authenticated;
revoke all on function public.ensure_invoice_staff_row() from public, anon, authenticated;

drop trigger if exists customers_ensure_staff_row on public.customers;
create trigger customers_ensure_staff_row
  after insert on public.customers
  for each row execute function public.ensure_customer_staff_row();

drop trigger if exists sites_ensure_staff_row on public.sites;
create trigger sites_ensure_staff_row
  after insert on public.sites
  for each row execute function public.ensure_site_staff_row();

drop trigger if exists quotes_ensure_staff_row on public.quotes;
create trigger quotes_ensure_staff_row
  after insert on public.quotes
  for each row execute function public.ensure_quote_staff_row();

drop trigger if exists jobs_ensure_staff_row on public.jobs;
create trigger jobs_ensure_staff_row
  after insert on public.jobs
  for each row execute function public.ensure_job_staff_row();

drop trigger if exists invoices_ensure_staff_row on public.invoices;
create trigger invoices_ensure_staff_row
  after insert on public.invoices
  for each row execute function public.ensure_invoice_staff_row();

-- Invoice notes moved to invoice_staff. The push still sends them as
-- PrivateNote, so a notes change marks a linked invoice pending. Same
-- conditions as the invoice trigger: qbo_push_state is set, and this
-- transaction is not already changing qbo_push_state.
create or replace function public.invoices_qbo_mark_pending()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.qbo_push_state is distinct from old.qbo_push_state then
    perform set_config('app.qbo_push_state_invoice', new.id, true);
    return new;
  end if;
  if old.qbo_push_state is null then
    return new;
  end if;
  if new.customer_id is distinct from old.customer_id
    or new.number is distinct from old.number
    or new.issue_date is distinct from old.issue_date
    or new.due_date is distinct from old.due_date
    or new.line_items is distinct from old.line_items
    or new.tax_rate_bps is distinct from old.tax_rate_bps
    or new.memo is distinct from old.memo
    or (new.status = 'void') is distinct from (old.status = 'void')
  then
    new.qbo_push_state := 'pending';
  end if;
  return new;
end;
$$;

-- The flag lasts only for the invoice statement that changed qbo_push_state.
create or replace function public.invoices_qbo_clear_state_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  perform set_config('app.qbo_push_state_invoice', '', true);
  return null;
end;
$$;

drop trigger if exists invoices_qbo_clear_state_write on public.invoices;
create trigger invoices_qbo_clear_state_write
  after update on public.invoices
  for each row execute function public.invoices_qbo_clear_state_write();

create or replace function public.invoice_staff_qbo_mark_pending()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.notes is not distinct from old.notes then
    return new;
  end if;
  if tg_op = 'INSERT' and coalesce(new.notes, '') = '' then
    return new;
  end if;
  if current_setting('app.qbo_push_state_invoice', true) = new.invoice_id then
    return new;
  end if;
  update public.invoices
  set qbo_push_state = 'pending'
  where id = new.invoice_id
    and organization_id = new.organization_id
    and qbo_push_state is not null
    and qbo_push_state is distinct from 'pending';
  return new;
end;
$$;

revoke all on function public.invoice_staff_qbo_mark_pending() from public, anon, authenticated;

drop trigger if exists invoice_staff_qbo_mark_pending on public.invoice_staff;
create trigger invoice_staff_qbo_mark_pending
  after insert or update of notes on public.invoice_staff
  for each row execute function public.invoice_staff_qbo_mark_pending();

-- 20270107005000 captured the production agent_patch_job, which writes
-- jobs.internal_notes. Recreate that function so p_internal_notes writes
-- job_staff after jobs.internal_notes is dropped. Same signature and return type.
create or replace function public.agent_patch_job(
  p_key text,
  p_job_id text,
  p_crew_id text default null,
  p_assignee_id text default null,
  p_clear_crew boolean default false,
  p_clear_assignee boolean default false,
  p_date date default null,
  p_status text default null,
  p_started_at timestamptz default null,
  p_paused_at timestamptz default null,
  p_on_site_accumulated_ms integer default null,
  p_completed_at timestamptz default null,
  p_sort_order integer default null,
  p_on_demand boolean default null,
  p_internal_notes text default null
)
returns public.jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid;
  v_job public.jobs;
begin
  v_org := public.agent_auth_org(p_key);
  if v_org is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;

  select * into v_job
  from public.jobs
  where id = p_job_id
    and organization_id = v_org
  for update;

  if not found then
    raise exception 'job_not_found' using errcode = 'P0002';
  end if;

  if p_status is not null and p_status not in (
    'scheduled', 'en_route', 'in_progress', 'paused', 'done', 'cancelled', 'rescheduled'
  ) then
    raise exception 'invalid_status' using errcode = '22023';
  end if;

  update public.jobs
  set
    crew_id = case
      when p_clear_crew then null
      when p_crew_id is not null then p_crew_id
      else crew_id
    end,
    assignee_id = case
      when p_clear_assignee then null
      when p_assignee_id is not null then p_assignee_id
      else assignee_id
    end,
    date = coalesce(p_date, date),
    status = coalesce(p_status, status),
    started_at = case
      when p_started_at is not null then p_started_at
      else started_at
    end,
    paused_at = case
      when p_status = 'in_progress' then null
      when p_paused_at is not null then p_paused_at
      else paused_at
    end,
    on_site_accumulated_ms = coalesce(p_on_site_accumulated_ms, on_site_accumulated_ms),
    completed_at = case
      when p_status in ('scheduled', 'en_route', 'in_progress', 'paused') then null
      when p_completed_at is not null then p_completed_at
      else completed_at
    end,
    sort_order = coalesce(p_sort_order, sort_order),
    on_demand = coalesce(p_on_demand, on_demand),
    updated_at = now()
  where id = p_job_id
    and organization_id = v_org
  returning * into v_job;

  if p_internal_notes is not null then
    insert into public.job_staff (job_id, organization_id, internal_notes)
    values (p_job_id, v_org, p_internal_notes)
    on conflict (job_id) do update
    set
      internal_notes = excluded.internal_notes,
      updated_at = now();
  end if;

  return v_job;
end;
$$;

revoke all on function public.agent_patch_job(
  text, text, text, text, boolean, boolean, date, text,
  timestamptz, timestamptz, integer, timestamptz, integer, boolean, text
) from public, anon, authenticated;
grant execute on function public.agent_patch_job(
  text, text, text, text, boolean, boolean, date, text,
  timestamptz, timestamptz, integer, timestamptz, integer, boolean, text
) to service_role;

-- Drop the customer-readable copies. jobs.notes and jobs.customer_report_notes stay.
alter table public.customers drop column if exists tags;
alter table public.customers drop column if exists custom_field_values;
alter table public.sites drop column if exists access_notes;
alter table public.sites drop column if exists note;
alter table public.quotes drop column if exists private_notes;
alter table public.quotes drop column if exists activity;
alter table public.quotes drop column if exists custom_field_values;
alter table public.jobs drop column if exists internal_notes;
alter table public.jobs drop column if exists visit_notes;
alter table public.jobs drop column if exists diagnose_notes;
alter table public.jobs drop column if exists access_notes;
alter table public.jobs drop column if exists activity;
alter table public.jobs drop column if exists custom_field_values;
alter table public.invoices drop column if exists notes;
alter table public.invoices drop column if exists activity;
alter table public.invoices drop column if exists qbo_push_error;
alter table public.invoices drop column if exists reminders_paused_reason;

-- RLS: org members only. No portal policy.
alter table public.customer_staff enable row level security;
alter table public.site_staff enable row level security;
alter table public.quote_staff enable row level security;
alter table public.job_staff enable row level security;
alter table public.invoice_staff enable row level security;

create policy customer_staff_select on public.customer_staff
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));
create policy customer_staff_insert on public.customer_staff
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
    and exists (
      select 1 from public.customers c
      where c.id = customer_staff.customer_id
        and c.organization_id = customer_staff.organization_id
    )
  );
create policy customer_staff_update on public.customer_staff
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
    and exists (
      select 1 from public.customers c
      where c.id = customer_staff.customer_id
        and c.organization_id = customer_staff.organization_id
    )
  );
create policy customer_staff_delete on public.customer_staff
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy site_staff_select on public.site_staff
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));
create policy site_staff_insert on public.site_staff
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
    and exists (
      select 1 from public.sites s
      where s.id = site_staff.site_id
        and s.organization_id = site_staff.organization_id
    )
  );
create policy site_staff_update on public.site_staff
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
    and exists (
      select 1 from public.sites s
      where s.id = site_staff.site_id
        and s.organization_id = site_staff.organization_id
    )
  );
create policy site_staff_delete on public.site_staff
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy quote_staff_select on public.quote_staff
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));
create policy quote_staff_insert on public.quote_staff
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
    and exists (
      select 1 from public.quotes q
      where q.id = quote_staff.quote_id
        and q.organization_id = quote_staff.organization_id
    )
  );
create policy quote_staff_update on public.quote_staff
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
    and exists (
      select 1 from public.quotes q
      where q.id = quote_staff.quote_id
        and q.organization_id = quote_staff.organization_id
    )
  );
create policy quote_staff_delete on public.quote_staff
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

-- Techs read every org job today, and update jobs assigned to them.
create policy job_staff_select on public.job_staff
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));
create policy job_staff_insert on public.job_staff
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
    and exists (
      select 1 from public.jobs j
      where j.id = job_staff.job_id
        and j.organization_id = job_staff.organization_id
    )
  );
create policy job_staff_update on public.job_staff
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or exists (
        select 1 from public.jobs j
        where j.id = job_staff.job_id
          and j.organization_id = job_staff.organization_id
          and public.current_user_is_job_assignee(j.organization_id, j.assignee_id)
      )
    )
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and (
      public.current_user_is_office_or_above(organization_id)
      or exists (
        select 1 from public.jobs j
        where j.id = job_staff.job_id
          and j.organization_id = job_staff.organization_id
          and public.current_user_is_job_assignee(j.organization_id, j.assignee_id)
      )
    )
  );
create policy job_staff_delete on public.job_staff
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy invoice_staff_select on public.invoice_staff
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));
create policy invoice_staff_insert on public.invoice_staff
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
    and exists (
      select 1 from public.invoices i
      where i.id = invoice_staff.invoice_id
        and i.organization_id = invoice_staff.organization_id
    )
  );
create policy invoice_staff_update on public.invoice_staff
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
    and exists (
      select 1 from public.invoices i
      where i.id = invoice_staff.invoice_id
        and i.organization_id = invoice_staff.organization_id
    )
  );
create policy invoice_staff_delete on public.invoice_staff
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'customer_staff', 'site_staff', 'quote_staff', 'job_staff', 'invoice_staff'
  ]
  loop
    execute format('drop policy if exists mfa_required_when_enrolled on public.%I', tbl);
    execute format(
      $policy$
        create policy mfa_required_when_enrolled on public.%I
          as restrictive
          to authenticated
          using ((select public.mfa_aal_ok()))
          with check ((select public.mfa_aal_ok()))
      $policy$,
      tbl
    );
  end loop;
end $$;

-- Tables added after the last billing pass still need the write locks before
-- assert_billing_write_policies(). Same rule as 20270102010000.
do $$
declare
  tbl text;
begin
  for tbl in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join information_schema.columns col
      on col.table_schema = 'public'
     and col.table_name = c.relname
     and col.column_name = 'organization_id'
    where n.nspname = 'public'
      and c.relkind = 'r'
      and c.relname not in (
        'organization_members',
        'workspace_subscriptions',
        'support_sessions',
        'organizations',
        'feature_flags',
        'platform_audit_log'
      )
  loop
    execute format('drop policy if exists billing_write_insert on public.%I', tbl);
    execute format('drop policy if exists billing_write_update on public.%I', tbl);
    execute format('drop policy if exists billing_write_delete on public.%I', tbl);
    execute format(
      $policy$
        create policy billing_write_insert on public.%I
          as restrictive for insert to authenticated
          with check (
            public.workspace_billing_allows_access(%I.organization_id)
            or %I.organization_id in (select public.current_user_portal_org_ids())
            or exists (
              select 1 from public.support_sessions s
              where s.organization_id = %I.organization_id
                and s.operator_user_id = (select auth.uid())
                and s.ended_at is null
            )
          )
      $policy$,
      tbl, tbl, tbl, tbl
    );
    execute format(
      $policy$
        create policy billing_write_update on public.%I
          as restrictive for update to authenticated
          using (
            public.workspace_billing_allows_access(%I.organization_id)
            or %I.organization_id in (select public.current_user_portal_org_ids())
            or exists (
              select 1 from public.support_sessions s
              where s.organization_id = %I.organization_id
                and s.operator_user_id = (select auth.uid())
                and s.ended_at is null
            )
          )
          with check (
            public.workspace_billing_allows_access(%I.organization_id)
            or %I.organization_id in (select public.current_user_portal_org_ids())
            or exists (
              select 1 from public.support_sessions s
              where s.organization_id = %I.organization_id
                and s.operator_user_id = (select auth.uid())
                and s.ended_at is null
            )
          )
      $policy$,
      tbl, tbl, tbl, tbl, tbl, tbl, tbl
    );
    execute format(
      $policy$
        create policy billing_write_delete on public.%I
          as restrictive for delete to authenticated
          using (
            public.workspace_billing_allows_access(%I.organization_id)
            or %I.organization_id in (select public.current_user_portal_org_ids())
            or exists (
              select 1 from public.support_sessions s
              where s.organization_id = %I.organization_id
                and s.operator_user_id = (select auth.uid())
                and s.ended_at is null
            )
          )
      $policy$,
      tbl, tbl, tbl, tbl
    );
  end loop;
end $$;

revoke all on public.customer_staff from public, anon;
revoke all on public.site_staff from public, anon;
revoke all on public.quote_staff from public, anon;
revoke all on public.job_staff from public, anon;
revoke all on public.invoice_staff from public, anon;
grant select, insert, update, delete on public.customer_staff to authenticated;
grant select, insert, update, delete on public.site_staff to authenticated;
grant select, insert, update, delete on public.quote_staff to authenticated;
grant select, insert, update, delete on public.job_staff to authenticated;
grant select, insert, update, delete on public.invoice_staff to authenticated;
grant select, insert, update, delete on public.customer_staff to service_role;
grant select, insert, update, delete on public.site_staff to service_role;
grant select, insert, update, delete on public.quote_staff to service_role;
grant select, insert, update, delete on public.job_staff to service_role;
grant select, insert, update, delete on public.invoice_staff to service_role;

-- Portal reads of customer notes and the full organization row stop here.
drop policy if exists customer_notes_portal_select on public.customer_notes;
drop policy if exists organizations_portal_select on public.organizations;

create or replace function public.get_portal_organization(p_org_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  org public.organizations;
  src jsonb;
begin
  if p_org_id is null
    or p_org_id not in (select public.current_user_portal_org_ids())
  then
    return null;
  end if;

  select * into org from public.organizations where id = p_org_id;
  if not found then
    return null;
  end if;

  src := coalesce(org.settings, '{}'::jsonb);
  return jsonb_build_object(
    'id', org.id,
    'name', org.name,
    'slug', org.slug,
    'settings', jsonb_strip_nulls(jsonb_build_object(
      'businessName', src->'businessName',
      'businessPhone', src->'businessPhone',
      'businessEmail', src->'businessEmail',
      'businessAddress', src->'businessAddress',
      'logoDataUrl', src->'logoDataUrl',
      'venmoEnabled', src->'venmoEnabled',
      'venmoUsername', src->'venmoUsername',
      'cashAppEnabled', src->'cashAppEnabled',
      'cashAppTag', src->'cashAppTag',
      'paypalEnabled', src->'paypalEnabled',
      'paypalHandle', src->'paypalHandle',
      'quoteTerms', src->'quoteTerms',
      'tipMode', src->'tipMode',
      'showOverdueToCustomers', src->'showOverdueToCustomers',
      'showUpcomingVisitsOnCustomerPages', src->'showUpcomingVisitsOnCustomerPages'
    ))
  );
end;
$$;

revoke all on function public.get_portal_organization(uuid) from public, anon;
grant execute on function public.get_portal_organization(uuid) to authenticated;

-- Merge staff invoice fields into a jsonb row returned to office callers.
create or replace function public.invoice_json_with_staff(p_invoice public.invoices)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_invoice.organization_id in (select public.current_user_org_ids()) then
      coalesce(
        (
          select to_jsonb(p_invoice) || jsonb_build_object(
            'notes', coalesce(s.notes, ''),
            'activity', coalesce(s.activity, '[]'::jsonb),
            'qbo_push_error', s.qbo_push_error,
            'reminders_paused_reason', s.reminders_paused_reason
          )
          from public.invoice_staff s
          where s.invoice_id = p_invoice.id
        ),
        to_jsonb(p_invoice) || jsonb_build_object(
          'notes', '',
          'activity', '[]'::jsonb,
          'qbo_push_error', null,
          'reminders_paused_reason', null
        )
      )
    else to_jsonb(p_invoice)
  end;
$$;

revoke all on function public.invoice_json_with_staff(public.invoices) from public, anon;
grant execute on function public.invoice_json_with_staff(public.invoices) to authenticated;

create or replace function public.invoice_apply_payments(p_invoice_id text, p_label text)
returns public.invoices
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.invoices;
  v_paid bigint;
  v_total bigint;
  v_status text;
  v_paid_at timestamptz;
begin
  select * into inv from public.invoices where id = p_invoice_id;
  select coalesce(sum(amount_cents), 0) into v_paid
  from public.payments where invoice_id = p_invoice_id;
  v_total := public.invoice_total_cents(inv.line_items, inv.tax_rate_bps);

  if v_paid > 0 and v_paid >= v_total then
    v_status := 'paid';
    v_paid_at := case when inv.status = 'paid' then coalesce(inv.paid_at, now()) else now() end;
  else
    v_status := case
      when inv.status = 'paid' then case when inv.sent_at is null then 'draft' else 'sent' end
      else inv.status
    end;
    v_paid_at := null;
  end if;

  perform set_config('app.invoice_payment_write', 'on', true);
  update public.invoices
  set
    amount_paid_cents = v_paid,
    status = v_status,
    paid_at = v_paid_at,
    updated_at = now()
  where id = p_invoice_id
  returning * into inv;
  perform set_config('app.invoice_payment_write', '', true);

  insert into public.invoice_staff (invoice_id, organization_id, activity)
  values (
    inv.id,
    inv.organization_id,
    jsonb_build_array(jsonb_build_object(
      'id', 'iact_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12),
      'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'label', p_label
    ))
  )
  on conflict (invoice_id) do update
  set
    activity = coalesce(public.invoice_staff.activity, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'id', 'iact_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12),
      'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'label', p_label
    )),
    updated_at = now();

  return inv;
end;
$$;

revoke all on function public.invoice_apply_payments(text, text) from public, anon, authenticated;

create or replace function public.record_invoice_payment(
  p_invoice_id text,
  p_method text,
  p_amount_cents bigint,
  p_received_on date,
  p_reference text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.invoices;
  pay public.payments;
  v_paid bigint;
begin
  inv := public.invoice_for_payment(p_invoice_id);
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'Enter an amount above zero';
  end if;
  if p_received_on is null then
    raise exception 'Enter the date the payment was received';
  end if;
  if inv.status = 'paid' then
    raise exception 'This invoice is already paid';
  end if;

  select coalesce(sum(amount_cents), 0) into v_paid
  from public.payments where invoice_id = inv.id;
  if v_paid + p_amount_cents > public.invoice_total_cents(inv.line_items, inv.tax_rate_bps) then
    raise exception 'That''s more than the $% still owed',
      to_char(greatest(public.invoice_total_cents(inv.line_items, inv.tax_rate_bps) - v_paid, 0) / 100.0, 'FM999,999,999,990.00');
  end if;

  insert into public.payments (
    id, organization_id, invoice_id, method, amount_cents, received_on, reference
  ) values (
    'pay_' || replace(gen_random_uuid()::text, '-', ''),
    inv.organization_id, inv.id, p_method, p_amount_cents, p_received_on,
    trim(coalesce(p_reference, ''))
  )
  returning * into pay;

  inv := public.invoice_apply_payments(inv.id, 'Payment recorded · ' || public.payment_summary(pay));
  return jsonb_build_object('invoice', public.invoice_json_with_staff(inv), 'payment', to_jsonb(pay));
end;
$$;

create or replace function public.update_invoice_payment(
  p_payment_id text,
  p_method text,
  p_amount_cents bigint,
  p_received_on date,
  p_reference text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  old_pay public.payments;
  pay public.payments;
  inv public.invoices;
  v_others bigint;
  v_total bigint;
begin
  select * into old_pay from public.payments where id = p_payment_id;
  if not found then
    raise exception 'Payment not found';
  end if;
  inv := public.invoice_for_payment(old_pay.invoice_id);
  if old_pay.source = 'quickbooks' then
    raise exception 'This payment came from QuickBooks — change or delete it in QuickBooks';
  end if;
  select * into old_pay from public.payments where id = p_payment_id for update;
  if not found then
    raise exception 'Payment not found';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'Enter an amount above zero';
  end if;
  if p_received_on is null then
    raise exception 'Enter the date the payment was received';
  end if;

  select coalesce(sum(amount_cents), 0) into v_others
  from public.payments where invoice_id = inv.id and id <> p_payment_id;
  v_total := public.invoice_total_cents(inv.line_items, inv.tax_rate_bps);
  if v_others + p_amount_cents > v_total then
    raise exception 'That''s more than the $% still owed',
      to_char(greatest(v_total - v_others, 0) / 100.0, 'FM999,999,999,990.00');
  end if;

  update public.payments
  set
    method = p_method,
    amount_cents = p_amount_cents,
    received_on = p_received_on,
    reference = trim(coalesce(p_reference, '')),
    updated_at = now()
  where id = p_payment_id
  returning * into pay;

  inv := public.invoice_apply_payments(
    inv.id,
    'Payment edited · was ' || public.payment_summary(old_pay) || ' → now ' || public.payment_summary(pay)
  );
  return jsonb_build_object('invoice', public.invoice_json_with_staff(inv), 'payment', to_jsonb(pay));
end;
$$;

create or replace function public.delete_invoice_payment(p_payment_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  old_pay public.payments;
  inv public.invoices;
begin
  select * into old_pay from public.payments where id = p_payment_id;
  if not found then
    raise exception 'Payment not found';
  end if;
  inv := public.invoice_for_payment(old_pay.invoice_id);
  if old_pay.source = 'quickbooks' then
    raise exception 'This payment came from QuickBooks — change or delete it in QuickBooks';
  end if;
  delete from public.payments where id = p_payment_id returning * into old_pay;
  if not found then
    raise exception 'Payment not found';
  end if;

  if old_pay.qbo_push_state is not null or old_pay.qbo_payment_id is not null then
    insert into public.quickbooks_payment_deletes (
      payment_id, organization_id, qbo_payment_id, qbo_invoice_id, invoice_id, summary
    ) values (
      old_pay.id, old_pay.organization_id, old_pay.qbo_payment_id, inv.qbo_invoice_id,
      inv.id, public.payment_summary(old_pay)
    )
    on conflict (payment_id) do nothing;
  end if;

  inv := public.invoice_apply_payments(inv.id, 'Payment deleted · ' || public.payment_summary(old_pay));
  return jsonb_build_object('invoice', public.invoice_json_with_staff(inv), 'payment', to_jsonb(old_pay));
end;
$$;

revoke all on function public.record_invoice_payment(text, text, bigint, date, text) from public, anon;
revoke all on function public.update_invoice_payment(text, text, bigint, date, text) from public, anon;
revoke all on function public.delete_invoice_payment(text) from public, anon;
grant execute on function public.record_invoice_payment(text, text, bigint, date, text) to authenticated;
grant execute on function public.update_invoice_payment(text, text, bigint, date, text) to authenticated;
grant execute on function public.delete_invoice_payment(text) to authenticated;

create or replace function public.create_invoice(p_invoice jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_org uuid := (p_invoice->>'organization_id')::uuid;
  v_job text := nullif(p_invoice->>'job_id', '');
  v_change_order text := nullif(p_invoice->>'change_order_id', '');
  v_existing public.invoices;
  v_row public.invoices;
  v_floor integer;
  v_highest integer;
begin
  if v_org is null then
    raise exception 'organization_id is required' using errcode = '22023';
  end if;
  if not public.current_user_is_office_or_above(v_org) then
    raise exception 'Only office staff can create invoices' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('create_invoice:' || v_org::text, 0));

  if v_change_order is not null then
    select * into v_existing
    from public.invoices
    where organization_id = v_org
      and change_order_id = v_change_order
      and status <> 'void'
    limit 1;
    if found then
      return jsonb_build_object(
        'invoice', public.invoice_json_with_staff(v_existing),
        'created', false
      );
    end if;
  elsif v_job is not null then
    select * into v_existing
    from public.invoices
    where organization_id = v_org
      and job_id = v_job
      and status <> 'void'
      and change_order_id is null
    order by created_at
    limit 1;
    if found then
      update public.jobs
      set invoice_id = v_existing.id
      where id = v_job and organization_id = v_org
        and invoice_id is distinct from v_existing.id;
      return jsonb_build_object(
        'invoice', public.invoice_json_with_staff(v_existing),
        'created', false
      );
    end if;
  end if;

  select nullif(settings->>'nextInvoiceNumber', '')::integer into v_floor
  from public.organizations where id = v_org;
  select max(number) into v_highest
  from public.invoices where organization_id = v_org;

  insert into public.invoices (
    id, organization_id, number, customer_id, site_id, job_id, change_order_id, status,
    issue_date, due_date, line_items, tax_rate_bps, memo,
    sent_via, sent_at, paid_at, payment_method, payment_intent_id,
    created_at, updated_at
  ) values (
    p_invoice->>'id',
    v_org,
    greatest(coalesce(v_floor, 1), coalesce(v_highest, 0) + 1),
    coalesce(p_invoice->>'customer_id', ''),
    nullif(p_invoice->>'site_id', ''),
    v_job,
    v_change_order,
    coalesce(p_invoice->>'status', 'draft'),
    (p_invoice->>'issue_date')::date,
    (p_invoice->>'due_date')::date,
    coalesce(p_invoice->'line_items', '[]'::jsonb),
    coalesce((p_invoice->>'tax_rate_bps')::integer, 0),
    coalesce(p_invoice->>'memo', ''),
    nullif(p_invoice->>'sent_via', ''),
    (p_invoice->>'sent_at')::timestamptz,
    (p_invoice->>'paid_at')::timestamptz,
    nullif(p_invoice->>'payment_method', ''),
    nullif(p_invoice->>'payment_intent_id', ''),
    coalesce((p_invoice->>'created_at')::timestamptz, now()),
    coalesce((p_invoice->>'updated_at')::timestamptz, now())
  )
  returning * into v_row;

  insert into public.invoice_staff (
    invoice_id, organization_id, notes, activity, reminders_paused_reason
  ) values (
    v_row.id,
    v_org,
    coalesce(p_invoice->>'notes', ''),
    coalesce(p_invoice->'activity', '[]'::jsonb),
    nullif(p_invoice->>'reminders_paused_reason', '')
  )
  on conflict (invoice_id) do update
  set
    notes = excluded.notes,
    activity = excluded.activity,
    reminders_paused_reason = excluded.reminders_paused_reason,
    updated_at = now();

  if v_job is not null and v_change_order is null then
    update public.jobs
    set invoice_id = v_row.id
    where id = v_job and organization_id = v_org;
  end if;

  return jsonb_build_object(
    'invoice', public.invoice_json_with_staff(v_row),
    'created', true
  );
end;
$$;

revoke all on function public.create_invoice(jsonb) from public, anon;
grant execute on function public.create_invoice(jsonb) to authenticated;

create or replace function public.create_change_order_invoice(p_invoice jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid := (p_invoice->>'organization_id')::uuid;
  v_job text := nullif(p_invoice->>'job_id', '');
  v_change_order text := nullif(p_invoice->>'change_order_id', '');
  v_existing public.invoices;
  v_row public.invoices;
  v_floor integer;
  v_highest integer;
  v_quote public.quotes;
  v_staff public.invoice_staff;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the service role can create a change-order invoice'
      using errcode = '42501';
  end if;
  if v_org is null then
    raise exception 'organization_id is required' using errcode = '22023';
  end if;
  if v_change_order is null or v_job is null then
    raise exception 'change_order_id and job_id are required' using errcode = '22023';
  end if;

  select * into v_quote
  from public.quotes
  where id = v_change_order
    and organization_id = v_org;
  if not found
    or v_quote.kind <> 'change_order'
    or v_quote.status <> 'accepted'
    or v_quote.job_id is distinct from v_job
  then
    raise exception 'Change order is not an accepted change order on this job'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('create_invoice:' || v_org::text, 0));

  select * into v_existing
  from public.invoices
  where organization_id = v_org
    and change_order_id = v_change_order
    and status <> 'void'
  limit 1;
  if found then
    select * into v_staff from public.invoice_staff where invoice_id = v_existing.id;
    return jsonb_build_object(
      'invoice',
      to_jsonb(v_existing) || jsonb_build_object(
        'notes', coalesce(v_staff.notes, ''),
        'activity', coalesce(v_staff.activity, '[]'::jsonb),
        'qbo_push_error', v_staff.qbo_push_error,
        'reminders_paused_reason', v_staff.reminders_paused_reason
      ),
      'created', false
    );
  end if;

  select nullif(settings->>'nextInvoiceNumber', '')::integer into v_floor
  from public.organizations where id = v_org;
  select max(number) into v_highest
  from public.invoices where organization_id = v_org;

  insert into public.invoices (
    id, organization_id, number, customer_id, site_id, job_id, change_order_id, status,
    issue_date, due_date, line_items, tax_rate_bps, memo,
    created_at, updated_at
  ) values (
    p_invoice->>'id',
    v_org,
    greatest(coalesce(v_floor, 1), coalesce(v_highest, 0) + 1),
    coalesce(p_invoice->>'customer_id', ''),
    nullif(p_invoice->>'site_id', ''),
    v_job,
    v_change_order,
    'draft',
    (p_invoice->>'issue_date')::date,
    (p_invoice->>'due_date')::date,
    coalesce(p_invoice->'line_items', '[]'::jsonb),
    coalesce((p_invoice->>'tax_rate_bps')::integer, 0),
    coalesce(p_invoice->>'memo', ''),
    coalesce((p_invoice->>'created_at')::timestamptz, now()),
    coalesce((p_invoice->>'updated_at')::timestamptz, now())
  )
  returning * into v_row;

  insert into public.invoice_staff (invoice_id, organization_id, notes, activity)
  values (
    v_row.id,
    v_org,
    coalesce(p_invoice->>'notes', ''),
    coalesce(p_invoice->'activity', '[]'::jsonb)
  )
  on conflict (invoice_id) do update
  set
    notes = excluded.notes,
    activity = excluded.activity,
    updated_at = now()
  returning * into v_staff;

  return jsonb_build_object(
    'invoice',
    to_jsonb(v_row) || jsonb_build_object(
      'notes', v_staff.notes,
      'activity', v_staff.activity,
      'qbo_push_error', v_staff.qbo_push_error,
      'reminders_paused_reason', v_staff.reminders_paused_reason
    ),
    'created', true
  );
end;
$$;

revoke all on function public.create_change_order_invoice(jsonb) from public, anon, authenticated;
grant execute on function public.create_change_order_invoice(jsonb) to service_role;

select public.assert_billing_write_policies();
