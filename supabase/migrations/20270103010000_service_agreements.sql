-- Service agreements: commercial record a recurring visit series belongs to.
-- One series belongs to at most one agreement. Office+ writes; members and the
-- signed-in portal customer can read. Do NOT apply to hosted/prod Supabase
-- without Kabir OK (house rule).

create table if not exists public.service_agreements (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id text not null references public.customers (id) on delete cascade,
  site_id text,
  name text not null default '',
  start_date date not null,
  term_start_date date,
  end_date date not null,
  visit_allowance integer not null default 0
    check (visit_allowance >= 0),
  status text not null default 'active'
    check (status in ('active', 'ended')),
  series_id text,
  renewed_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);

create index if not exists service_agreements_org_customer_idx
  on public.service_agreements (organization_id, customer_id);

create unique index if not exists service_agreements_org_series_uidx
  on public.service_agreements (organization_id, series_id)
  where series_id is not null;

drop trigger if exists service_agreements_set_updated_at on public.service_agreements;
create trigger service_agreements_set_updated_at
  before update on public.service_agreements
  for each row execute function public.set_updated_at();

alter table public.service_agreements enable row level security;

drop policy if exists service_agreements_select on public.service_agreements;
drop policy if exists service_agreements_insert on public.service_agreements;
drop policy if exists service_agreements_update on public.service_agreements;
drop policy if exists service_agreements_delete on public.service_agreements;
drop policy if exists service_agreements_portal_select on public.service_agreements;

create policy service_agreements_select on public.service_agreements
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy service_agreements_insert on public.service_agreements
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy service_agreements_update on public.service_agreements
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy service_agreements_delete on public.service_agreements
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy service_agreements_portal_select on public.service_agreements
  for select to authenticated
  using (customer_id in (select public.current_user_portal_customer_ids()));

comment on table public.service_agreements is
  'Customer service agreement: promised visits at a site for a date range. Recurring series is the calendar rule; this row is why the series exists.';
comment on column public.service_agreements.series_id is
  'Linked recurring series. At most one agreement per series per org.';
comment on column public.service_agreements.visit_allowance is
  'Completed visits included in the agreement. Scheduled visits do not count.';
comment on column public.service_agreements.term_start_date is
  'First day of the current term. Create uses start_date. Renew sets the renewal day so earlier visits stop counting.';
