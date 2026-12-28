-- Stop an old copy from overwriting a newer customer, team member, crew,
-- job, quote, request, or shop settings row.
--
-- updated_at is rewritten on every update, so the browser's value cannot be
-- the check. version starts at 1 and the database adds 1 on every update.
-- The app updates only when version still matches the copy it loaded.
--
-- Apply this before the matching app deploy. Do not apply it from the app,
-- and do not apply it to a live database from this change.

alter table public.customers
  add column if not exists version bigint not null default 1;

alter table public.team_members
  add column if not exists version bigint not null default 1;

alter table public.crews
  add column if not exists version bigint not null default 1;

alter table public.jobs
  add column if not exists version bigint not null default 1;

alter table public.quotes
  add column if not exists version bigint not null default 1;

alter table public.requests
  add column if not exists version bigint not null default 1;

alter table public.organizations
  add column if not exists version bigint not null default 1;

-- Addresses, notes, and staff rows have no version yet. Two saves close
-- together need the same check as the parent record.
alter table public.sites
  add column if not exists version bigint not null default 1;

alter table public.customer_notes
  add column if not exists version bigint not null default 1;

alter table public.customer_staff
  add column if not exists version bigint not null default 1;

alter table public.site_staff
  add column if not exists version bigint not null default 1;

alter table public.quote_staff
  add column if not exists version bigint not null default 1;

create or replace function public.bump_row_version()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;

drop trigger if exists customers_bump_version on public.customers;
create trigger customers_bump_version
  before update on public.customers
  for each row execute function public.bump_row_version();

drop trigger if exists team_members_bump_version on public.team_members;
create trigger team_members_bump_version
  before update on public.team_members
  for each row execute function public.bump_row_version();

drop trigger if exists crews_bump_version on public.crews;
create trigger crews_bump_version
  before update on public.crews
  for each row execute function public.bump_row_version();

drop trigger if exists jobs_bump_version on public.jobs;
create trigger jobs_bump_version
  before update on public.jobs
  for each row execute function public.bump_row_version();

drop trigger if exists quotes_bump_version on public.quotes;
create trigger quotes_bump_version
  before update on public.quotes
  for each row execute function public.bump_row_version();

drop trigger if exists requests_bump_version on public.requests;
create trigger requests_bump_version
  before update on public.requests
  for each row execute function public.bump_row_version();

drop trigger if exists organizations_bump_version on public.organizations;
create trigger organizations_bump_version
  before update on public.organizations
  for each row execute function public.bump_row_version();

drop trigger if exists sites_bump_version on public.sites;
create trigger sites_bump_version
  before update on public.sites
  for each row execute function public.bump_row_version();

drop trigger if exists customer_notes_bump_version on public.customer_notes;
create trigger customer_notes_bump_version
  before update on public.customer_notes
  for each row execute function public.bump_row_version();

drop trigger if exists customer_staff_bump_version on public.customer_staff;
create trigger customer_staff_bump_version
  before update on public.customer_staff
  for each row execute function public.bump_row_version();

drop trigger if exists site_staff_bump_version on public.site_staff;
create trigger site_staff_bump_version
  before update on public.site_staff
  for each row execute function public.bump_row_version();

drop trigger if exists quote_staff_bump_version on public.quote_staff;
create trigger quote_staff_bump_version
  before update on public.quote_staff
  for each row execute function public.bump_row_version();

-- Pay stays hidden. version is readable so a save can name the copy it loaded.
grant select (version) on table public.team_members to anon, authenticated;

create or replace view public.team_members_visible
with (security_barrier = true)
as
select
  m.id,
  m.organization_id,
  m.full_name,
  m.title,
  m.email,
  m.phone,
  m.secondary_phone,
  m.preferred_contact,
  m.photo_data_url,
  m.home_address,
  m.sms_opt_in,
  m.employee_id,
  m.employment_type,
  m.employment_status,
  m.hire_date,
  m.skills,
  m.credentials,
  m.availability_days,
  m.preferred_shift,
  m.max_jobs_per_day,
  case
    when public.current_user_is_office_or_above(m.organization_id) then m.pay_type
    else 'none'
  end as pay_type,
  case
    when public.current_user_is_office_or_above(m.organization_id) then m.pay_rate_cents
    else null
  end as pay_rate_cents,
  case
    when public.current_user_is_office_or_above(m.organization_id) then m.pay_notes
    else ''
  end as pay_notes,
  m.vehicle_label,
  m.equipment_notes,
  m.emergency_name,
  m.emergency_phone,
  m.emergency_relation,
  m.activity,
  m.role_id,
  m.status,
  m.crew_ids,
  m.auth_user_id,
  m.invited_at,
  m.joined_at,
  m.notes,
  m.created_at,
  m.updated_at,
  m.version
from public.team_members m
where m.organization_id in (select public.current_user_org_ids());

revoke all on table public.team_members_visible from public, anon;
grant select on table public.team_members_visible to authenticated;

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
  series_id, recurrence_end_date, visit_billing_mode, overage_invoice_pending,
  version
from public.jobs
where organization_id in (select public.current_user_org_ids())
  and (select public.mfa_aal_ok());

create or replace view public.customers_no_prices with (security_barrier = true) as
select
  id, organization_id, company_name, customer_type, first_name, last_name,
  phone, email, contact_preference, delivery_preference, archived, from_import,
  has_job, last_visit_at, next_visit_at, created_at, updated_at, auth_user_id,
  version
from public.customers
where organization_id in (select public.current_user_org_ids())
  and (select public.mfa_aal_ok());

create or replace view public.quotes_no_prices with (security_barrier = true) as
select
  id, organization_id, number, customer_id, site_id, status, title, sent_at,
  accepted_at, declined_at, created_at, updated_at, kind, job_id,
  parent_quote_id, change_order_number, converted_job_id, version
from public.quotes
where organization_id in (select public.current_user_org_ids())
  and (select public.mfa_aal_ok());

create or replace view public.organizations_no_prices with (security_barrier = true) as
select
  id, name, slug, seeded_at, created_at, updated_at,
  (
    select coalesce(jsonb_object_agg(s.key, s.value), '{}'::jsonb)
    from jsonb_each(
      case when jsonb_typeof(settings) = 'object' then settings else '{}'::jsonb end
    ) s
    where s.key !~* '(cents|price|cost|margin|markup|rate|fee|bps)'
  ) as settings,
  version
from public.organizations
where id in (select public.current_user_org_ids())
  and (select public.mfa_aal_ok());

revoke all on public.jobs_no_prices from public, anon, authenticated;
revoke all on public.customers_no_prices from public, anon, authenticated;
revoke all on public.quotes_no_prices from public, anon, authenticated;
revoke all on public.organizations_no_prices from public, anon, authenticated;
grant select on public.jobs_no_prices to authenticated, service_role;
grant select on public.customers_no_prices to authenticated, service_role;
grant select on public.quotes_no_prices to authenticated, service_role;
grant select on public.organizations_no_prices to authenticated, service_role;

-- Settings saves send only the keys that changed. The row updates only when
-- version still matches. A null name leaves the shop name alone.
-- jsonb, not the organizations row: a refused composite comes back as an
-- object whose fields are all null, which looks like a saved row.
drop function if exists public.save_organization_settings(uuid, bigint, jsonb, text);

create function public.save_organization_settings(
  p_org uuid,
  p_expected_version bigint,
  p_patch jsonb,
  p_name text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_row public.organizations;
begin
  update public.organizations
  set
    settings = coalesce(settings, '{}'::jsonb) || coalesce(p_patch, '{}'::jsonb),
    name = case
      when p_name is null or btrim(p_name) = '' then name
      else p_name
    end
  where id = p_org
    and version = p_expected_version
  returning * into v_row;

  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'id', v_row.id,
    'version', v_row.version,
    'name', v_row.name,
    'settings', v_row.settings
  );
end;
$$;

revoke all on function public.save_organization_settings(uuid, bigint, jsonb, text) from public, anon;
grant execute on function public.save_organization_settings(uuid, bigint, jsonb, text) to authenticated;
