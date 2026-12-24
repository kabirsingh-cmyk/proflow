-- Field techs never receive a price, cost or margin.
--
-- Office staff and techs share one Postgres role (authenticated), so hiding
-- single columns would hide them from the office too. Instead:
--   * The money tables are readable by owner, admin, office and support only.
--   * Techs read *_no_prices views: the same rows without the money columns.
--     Columns are listed by name, so a new column stays hidden until added here.
--   * Techs save visits and hours through functions that never return money
--     and fill prices from the price book, shop rates and member pay.
-- Portal customer policies are not touched.
--
-- Safe to run twice. Apply BEFORE deploying the code that reads these views:
-- owner, admin and office logins work the same before and after the deploy.
-- Do NOT apply to hosted/prod Supabase without Kabir OK.

-- ---------------------------------------------------------------------------
-- Who may read money
-- ---------------------------------------------------------------------------

create or replace function public.current_user_price_org_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select organization_id
  from public.organization_members
  where user_id = (select auth.uid())
    and role in ('owner', 'admin', 'office')
  union
  select s.organization_id
  from public.support_sessions s
  where s.operator_user_id = (select auth.uid())
    and s.ended_at is null
    and public.is_platform_admin();
$$;

revoke all on function public.current_user_price_org_ids() from public, anon;
grant execute on function public.current_user_price_org_ids() to authenticated, service_role;

do $$
declare
  t text;
begin
  foreach t in array array[
    'jobs', 'customers', 'inventory_items', 'timesheet_entries',
    'price_book_items', 'quotes', 'quote_staff', 'invoices', 'invoice_staff',
    'payments', 'inventory_purchase_orders', 'flow_events',
    'customer_memory', 'backoffice_proposals'
  ] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format(
      'create policy %I on public.%I for select to authenticated
         using (organization_id in (select public.current_user_price_org_ids()))',
      t || '_select', t
    );
  end loop;
end $$;

drop policy if exists organizations_select on public.organizations;
create policy organizations_select on public.organizations
  for select to authenticated
  using (id in (select public.current_user_price_org_ids()));

-- Techs keep the receipts they scanned themselves. Older receipts have no
-- recorded owner, so only the office sees those.
alter table public.expenses
  add column if not exists created_by_user_id uuid default auth.uid();

drop policy if exists expenses_all on public.expenses;
create policy expenses_all on public.expenses
  for all to authenticated
  using (
    organization_id in (select public.current_user_price_org_ids())
    or (
      organization_id in (select public.current_user_org_ids())
      and created_by_user_id = (select auth.uid())
    )
  )
  with check (
    organization_id in (select public.current_user_price_org_ids())
    or (
      organization_id in (select public.current_user_org_ids())
      and created_by_user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- Price-free copies
-- ---------------------------------------------------------------------------

create or replace function public.charges_no_prices(p_charges jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c->'id',
    'label', c->'label',
    'kind', c->'kind',
    'priceBookItemId', c->'priceBookItemId'
  ) order by n), '[]'::jsonb)
  from jsonb_array_elements(
    case when jsonb_typeof(p_charges) = 'array' then p_charges else '[]'::jsonb end
  ) with ordinality as x(c, n);
$$;

create or replace function public.price_book_lines_no_prices(p_lines jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l->'id',
    'priceBookItemId', l->'priceBookItemId',
    'name', l->'name',
    'description', l->'description',
    'quantity', l->'quantity',
    'itemType', l->'itemType'
  ) order by n), '[]'::jsonb)
  from jsonb_array_elements(
    case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]'::jsonb end
  ) with ordinality as x(l, n);
$$;

-- These views run as their owner, so each one repeats the org check and the
-- two-step login check that the base table policies make.
create or replace view public.jobs_no_prices with (security_barrier = true) as
select
  id, organization_id, kind, title, service, customer_id, site_id, address,
  crew_id, assignee_id, date, start_time, duration_minutes, status, priority,
  recurrence, sort_order, drive_minutes, lat, lng, on_demand, rescheduled_from,
  notes, started_at, paused_at, on_site_accumulated_ms, customer_report_notes,
  checklist_items, public.charges_no_prices(charges) as charges, before_photos,
  after_photos, invoice_id, completed_at, created_at, updated_at,
  work_order_phase, current_visit_index, visits, parts_request_id,
  parts_quote_id, live_eta_minutes, live_eta_updated_at, live_eta_status,
  attached_checklists, billing_type,
  public.price_book_lines_no_prices(price_book_lines) as price_book_lines,
  series_id, recurrence_end_date, visit_billing_mode, overage_invoice_pending
from public.jobs
where organization_id in (select public.current_user_org_ids())
  and (select public.mfa_aal_ok());

create or replace view public.customers_no_prices with (security_barrier = true) as
select
  id, organization_id, company_name, customer_type, first_name, last_name,
  phone, email, contact_preference, delivery_preference, archived, from_import,
  has_job, last_visit_at, next_visit_at, created_at, updated_at, auth_user_id
from public.customers
where organization_id in (select public.current_user_org_ids())
  and (select public.mfa_aal_ok());

create or replace view public.inventory_items_no_prices with (security_barrier = true) as
select
  id, organization_id, sku, name, unit, category, reorder_at, supplier_sku,
  active, created_at, updated_at, supplier_id, last_received_at, barcode
from public.inventory_items
where organization_id in (select public.current_user_org_ids())
  and (select public.mfa_aal_ok());

create or replace view public.price_book_items_no_prices with (security_barrier = true) as
select
  id, organization_id, name, description, category, item_type, is_seed,
  archived, created_at, updated_at, source, inventory_item_id, sku
from public.price_book_items
where organization_id in (select public.current_user_org_ids())
  and (select public.mfa_aal_ok());

-- Techs need to know whether a parts quote was approved, nothing more.
create or replace view public.quotes_no_prices with (security_barrier = true) as
select
  id, organization_id, number, customer_id, site_id, status, title, sent_at,
  accepted_at, declined_at, created_at, updated_at, kind, job_id,
  parent_quote_id, change_order_number, converted_job_id
from public.quotes
where organization_id in (select public.current_user_org_ids())
  and (select public.mfa_aal_ok());

create or replace view public.timesheet_entries_no_prices with (security_barrier = true) as
select
  id, organization_id, member_id, job_id, visit_index, work_date, started_at,
  ended_at, duration_ms, hours, source, status, notes, created_at, updated_at
from public.timesheet_entries
where organization_id in (select public.current_user_org_ids())
  and (select public.mfa_aal_ok());

-- Shop settings are one JSON value. Drop every key named after money
-- (laborRateCents, partsMarkupTiers, targetMarginBps, quoteFeePackLines, ...).
create or replace view public.organizations_no_prices with (security_barrier = true) as
select
  id, name, slug, seeded_at, created_at, updated_at,
  (
    select coalesce(jsonb_object_agg(s.key, s.value), '{}'::jsonb)
    from jsonb_each(
      case when jsonb_typeof(settings) = 'object' then settings else '{}'::jsonb end
    ) s
    where s.key !~* '(cents|price|cost|margin|markup|rate|fee|bps)'
  ) as settings
from public.organizations
where id in (select public.current_user_org_ids())
  and (select public.mfa_aal_ok());

-- Read only: simple views accept writes, and these skip the base policies.
do $$
declare
  v text;
begin
  foreach v in array array[
    'jobs_no_prices', 'customers_no_prices', 'inventory_items_no_prices',
    'price_book_items_no_prices', 'quotes_no_prices',
    'timesheet_entries_no_prices', 'organizations_no_prices'
  ] loop
    execute format('revoke all on public.%I from public, anon, authenticated', v);
    execute format('grant select on public.%I to authenticated, service_role', v);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Policies that looked rows up in the tables hidden above
-- ---------------------------------------------------------------------------

drop policy if exists equipment_all on public.equipment;
create policy equipment_all on public.equipment
  for all to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and exists (
      select 1 from public.customers_no_prices c
      where c.id = equipment.customer_id
        and c.organization_id = equipment.organization_id
    )
    and (
      site_id is null
      or exists (
        select 1 from public.sites s
        where s.id = equipment.site_id
          and s.organization_id = equipment.organization_id
      )
    )
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and exists (
      select 1 from public.customers_no_prices c
      where c.id = equipment.customer_id
        and c.organization_id = equipment.organization_id
    )
    and (
      site_id is null
      or exists (
        select 1 from public.sites s
        where s.id = equipment.site_id
          and s.organization_id = equipment.organization_id
      )
    )
  );

drop policy if exists job_equipment_all on public.job_equipment;
create policy job_equipment_all on public.job_equipment
  for all to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and exists (
      select 1 from public.jobs_no_prices j
      where j.id = job_equipment.job_id
        and j.organization_id = job_equipment.organization_id
    )
    and exists (
      select 1 from public.equipment e
      where e.id = job_equipment.equipment_id
        and e.organization_id = job_equipment.organization_id
    )
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and exists (
      select 1 from public.jobs_no_prices j
      where j.id = job_equipment.job_id
        and j.organization_id = job_equipment.organization_id
    )
    and exists (
      select 1 from public.equipment e
      where e.id = job_equipment.equipment_id
        and e.organization_id = job_equipment.organization_id
    )
  );

drop policy if exists job_staff_update on public.job_staff;
create policy job_staff_update on public.job_staff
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

drop policy if exists visit_photos_select on storage.objects;
create policy visit_photos_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'visit-photos'
    and (storage.foldername(name))[1] in (select o::text from public.current_user_org_ids() o)
  );

drop policy if exists visit_photos_insert on storage.objects;
create policy visit_photos_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'visit-photos'
    and (storage.foldername(name))[1] in (select o::text from public.current_user_org_ids() o)
  );

drop policy if exists visit_photos_update on storage.objects;
create policy visit_photos_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'visit-photos'
    and (storage.foldername(name))[1] in (select o::text from public.current_user_org_ids() o)
  )
  with check (
    bucket_id = 'visit-photos'
    and (storage.foldername(name))[1] in (select o::text from public.current_user_org_ids() o)
  );

drop policy if exists visit_photos_delete on storage.objects;
create policy visit_photos_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'visit-photos'
    and (storage.foldername(name))[1] in (select o::text from public.current_user_org_ids() o)
  );

drop policy if exists invoice_pdfs_select on storage.objects;
create policy invoice_pdfs_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'invoice-pdfs'
    and (storage.foldername(name))[1] in (select o::text from public.current_user_price_org_ids() o)
  );

-- ---------------------------------------------------------------------------
-- Functions that handed money to any member
-- ---------------------------------------------------------------------------

-- Returns the whole job row, so it answers only people who may see prices.
-- create_invoice and save_invoice_with_retention call it as the signed-in
-- user, so the office must keep permission to run it.
create or replace function public.lock_job_retention(p_job_id text)
returns public.jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.jobs;
  v_role text := coalesce(auth.role(), '');
begin
  if p_job_id is null or p_job_id = '' then
    raise exception 'job id is required' using errcode = '22023';
  end if;

  select * into v_job
  from public.jobs
  where id = p_job_id
  for update;

  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v_role <> 'service_role'
    and v_job.organization_id not in (select public.current_user_price_org_ids())
  then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  return v_job;
end;
$$;

create or replace function public.invoice_issued_credit_cents(p_invoice_id text)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case
    when coalesce(auth.role(), '') = 'service_role'
      or exists (
        select 1
        from public.invoices i
        where i.id = p_invoice_id
          and (
            i.organization_id in (select public.current_user_price_org_ids())
            or i.customer_id in (select public.current_user_portal_customer_ids())
          )
      )
    then (
      select coalesce(sum(public.credit_memo_total_cents(m.line_items, m.tax_rate_bps)), 0)::integer
      from public.credit_memos m
      where m.invoice_id = p_invoice_id
        and m.status = 'issued'
    )
    else 0
  end;
$$;

create or replace function public.invoice_json_with_staff(p_invoice public.invoices)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_invoice.organization_id in (select public.current_user_price_org_ids()) then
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

-- ---------------------------------------------------------------------------
-- Parts requests: the price book is the only selling price
-- ---------------------------------------------------------------------------

-- Techs read and write these lines, so they must not carry a price. The office
-- screen and the parts quote both use the price book price instead.
create or replace function public.parts_request_lines_no_price()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.unit_price_cents := 0;
  return new;
end;
$$;

drop trigger if exists parts_request_lines_no_price on public.parts_request_lines;
create trigger parts_request_lines_no_price
  before insert or update on public.parts_request_lines
  for each row execute function public.parts_request_lines_no_price();

update public.parts_request_lines
set unit_price_cents = 0
where unit_price_cents <> 0;

-- ---------------------------------------------------------------------------
-- Tech saves
-- ---------------------------------------------------------------------------

create or replace function public.assert_member_can_write(p_org uuid)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_org is null
    or p_org not in (select public.current_user_org_ids())
    or not public.mfa_aal_ok()
  then
    raise exception 'Not a member of this organization' using errcode = '42501';
  end if;
  if not public.workspace_billing_allows_access(p_org) then
    raise exception 'This workspace is read only until billing is fixed' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.assert_member_can_write(uuid) from public, anon, authenticated;

-- Save a visit the caller is assigned to. Prices, billing and the assignment
-- are never read from the caller. Charges can be added, not changed: a new one
-- linked to the price book gets the price book price, any other is saved at 0
-- for the office to price.
create or replace function public.save_tech_visit(p_org uuid, p_job jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id text := p_job->>'id';
  v_old public.jobs;
  v_new public.jobs;
  v_added jsonb;
begin
  perform public.assert_member_can_write(p_org);
  if not public.current_user_assigned_to_job(p_org, v_id) then
    raise exception 'You are not assigned to this job' using errcode = '42501';
  end if;

  select * into v_old
  from public.jobs
  where id = v_id and organization_id = p_org
  for update;
  v_new := jsonb_populate_record(v_old, p_job);

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c->>'id',
    'label', left(coalesce(c->>'label', ''), 500),
    'kind', 'charge',
    'priceBookItemId', b.id,
    'amountCents', coalesce(round(abs(b.unit_cents) * q.qty), 0)
  ) order by n), '[]'::jsonb)
  into v_added
  from jsonb_array_elements(
    case when jsonb_typeof(p_job->'charges') = 'array' then p_job->'charges' else '[]'::jsonb end
  ) with ordinality as x(c, n)
  cross join lateral (
    select case
      when jsonb_typeof(c->'quantity') = 'number' and (c->>'quantity')::numeric > 0
      then least((c->>'quantity')::numeric, 10000)
      else 1
    end as qty
  ) q
  left join public.price_book_items b
    on b.id = c->>'priceBookItemId'
    and b.organization_id = p_org
    and not b.archived
  where coalesce(c->>'id', '') <> ''
    and not exists (
      select 1 from jsonb_array_elements(coalesce(v_old.charges, '[]'::jsonb)) o
      where o->>'id' = c->>'id'
    );

  update public.jobs
  set
    title = v_new.title,
    service = v_new.service,
    address = v_new.address,
    date = v_new.date,
    start_time = v_new.start_time,
    duration_minutes = v_new.duration_minutes,
    status = v_new.status,
    priority = v_new.priority,
    sort_order = v_new.sort_order,
    drive_minutes = v_new.drive_minutes,
    live_eta_minutes = v_new.live_eta_minutes,
    live_eta_updated_at = v_new.live_eta_updated_at,
    live_eta_status = v_new.live_eta_status,
    lat = v_new.lat,
    lng = v_new.lng,
    on_demand = v_new.on_demand,
    rescheduled_from = v_new.rescheduled_from,
    notes = v_new.notes,
    started_at = v_new.started_at,
    paused_at = v_new.paused_at,
    on_site_accumulated_ms = v_new.on_site_accumulated_ms,
    customer_report_notes = v_new.customer_report_notes,
    checklist_items = v_new.checklist_items,
    attached_checklists = v_new.attached_checklists,
    before_photos = v_new.before_photos,
    after_photos = v_new.after_photos,
    completed_at = v_new.completed_at,
    work_order_phase = v_new.work_order_phase,
    current_visit_index = v_new.current_visit_index,
    visits = v_new.visits,
    parts_request_id = v_new.parts_request_id,
    parts_quote_id = v_new.parts_quote_id,
    charges = coalesce(v_old.charges, '[]'::jsonb) || v_added
  where id = v_id and organization_id = p_org;
end;
$$;

revoke all on function public.save_tech_visit(uuid, jsonb) from public, anon;
grant execute on function public.save_tech_visit(uuid, jsonb) to authenticated;

-- Save the caller's own hours. Entries for other people, and entries already
-- submitted, are skipped. Pay cost and bill rate are filled in here because a
-- tech's browser has neither.
create or replace function public.save_tech_timesheet_entries(p_org uuid, p_entries jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member public.team_members;
  v_shop_rate integer;
begin
  perform public.assert_member_can_write(p_org);
  select * into v_member
  from public.team_members
  where id = public.current_user_team_member_id(p_org);
  if not found then
    raise exception 'Your login is not linked to a team member' using errcode = '42501';
  end if;

  select case
    when jsonb_typeof(settings->'laborRateCents') = 'number'
    then round((settings->>'laborRateCents')::numeric)::integer
  end
  into v_shop_rate
  from public.organizations
  where id = p_org;

  insert into public.timesheet_entries as t (
    id, organization_id, member_id, job_id, visit_index, work_date, started_at,
    ended_at, duration_ms, hours, source, status, notes, cost_rate_cents,
    bill_rate_cents, created_at, updated_at
  )
  select
    e.id, p_org, v_member.id, j.id, e.visit_index, e.work_date, e.started_at,
    e.ended_at, coalesce(e.duration_ms, 0), coalesce(e.hours, 0),
    coalesce(e.source, 'manual'), e.status, coalesce(e.notes, ''),
    case v_member.pay_type
      when 'hourly' then v_member.pay_rate_cents
      when 'salary' then round(v_member.pay_rate_cents / 2080.0)::integer
    end,
    coalesce(c.labor_rate_cents, v_shop_rate),
    coalesce(e.created_at, now()), now()
  from jsonb_populate_recordset(null::public.timesheet_entries, p_entries) e
  left join public.jobs j on j.id = e.job_id and j.organization_id = p_org
  left join public.customers c on c.id = j.customer_id and c.organization_id = p_org
  where e.member_id = v_member.id
    and e.status in ('draft', 'submitted')
  on conflict (id) do update
  set
    job_id = excluded.job_id,
    visit_index = excluded.visit_index,
    work_date = excluded.work_date,
    started_at = excluded.started_at,
    ended_at = excluded.ended_at,
    duration_ms = excluded.duration_ms,
    hours = excluded.hours,
    source = excluded.source,
    status = excluded.status,
    notes = excluded.notes,
    cost_rate_cents = excluded.cost_rate_cents,
    bill_rate_cents = excluded.bill_rate_cents
  where t.organization_id = p_org
    and t.member_id = v_member.id
    and t.status = 'draft';
end;
$$;

revoke all on function public.save_tech_timesheet_entries(uuid, jsonb) from public, anon;
grant execute on function public.save_tech_timesheet_entries(uuid, jsonb) to authenticated;

-- With the functions in place, direct writes to these tables are office only.
drop policy if exists jobs_update on public.jobs;
create policy jobs_update on public.jobs
  for update to authenticated
  using (public.current_user_is_office_or_above(organization_id))
  with check (public.current_user_is_office_or_above(organization_id));

drop policy if exists timesheet_entries_insert on public.timesheet_entries;
create policy timesheet_entries_insert on public.timesheet_entries
  for insert to authenticated
  with check (public.current_user_is_office_or_above(organization_id));

drop policy if exists timesheet_entries_update on public.timesheet_entries;
create policy timesheet_entries_update on public.timesheet_entries
  for update to authenticated
  using (public.current_user_is_office_or_above(organization_id))
  with check (public.current_user_is_office_or_above(organization_id));

-- ---------------------------------------------------------------------------
-- Customer memory for techs
-- ---------------------------------------------------------------------------

-- The office summary can mention an unpaid balance. Techs get their own
-- summary, written without it. Server only: no policy, so no login reads it.
create table if not exists public.customer_memory_tech (
  like public.customer_memory including defaults including indexes
);
alter table public.customer_memory_tech enable row level security;
revoke all on public.customer_memory_tech from public, anon, authenticated;
grant all on public.customer_memory_tech to service_role;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'customer_memory_tech_customer_id_fkey'
      and conrelid = 'public.customer_memory_tech'::regclass
  ) then
    alter table public.customer_memory_tech
      add constraint customer_memory_tech_customer_id_fkey
        foreign key (customer_id) references public.customers (id) on delete cascade,
      add constraint customer_memory_tech_organization_id_fkey
        foreign key (organization_id) references public.organizations (id) on delete cascade;
  end if;
end $$;

-- Every workspace table carries these two rules (see billing_write_policies.sql).
drop policy if exists mfa_required_when_enrolled on public.customer_memory_tech;
create policy mfa_required_when_enrolled on public.customer_memory_tech
  as restrictive for all to authenticated
  using ((select public.mfa_aal_ok()))
  with check ((select public.mfa_aal_ok()));

drop policy if exists billing_write_insert on public.customer_memory_tech;
create policy billing_write_insert on public.customer_memory_tech
  as restrictive for insert to authenticated
  with check (public.workspace_billing_allows_access(organization_id));
drop policy if exists billing_write_update on public.customer_memory_tech;
create policy billing_write_update on public.customer_memory_tech
  as restrictive for update to authenticated
  using (public.workspace_billing_allows_access(organization_id))
  with check (public.workspace_billing_allows_access(organization_id));
drop policy if exists billing_write_delete on public.customer_memory_tech;
create policy billing_write_delete on public.customer_memory_tech
  as restrictive for delete to authenticated
  using (public.workspace_billing_allows_access(organization_id));

notify pgrst, 'reload schema';
