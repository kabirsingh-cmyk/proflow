-- Work requests: inbox records for inbound and office-created requests.
-- A request belongs to one customer and one organization. An assessment is an
-- optional visit scheduled from the request; a public form submit does not
-- create one. Convert keeps the request and links the quote or job.
-- Do NOT apply to hosted/prod Supabase without Kabir OK (house rule).

create table if not exists public.requests (
  id text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id text not null references public.customers (id) on delete cascade,
  site_id text not null default '',
  title text not null default '',
  details text not null default '',
  availability text not null default 'Any time',
  referral_source text not null default '',
  requested_on date not null default (timezone('utc', now()))::date,
  lifecycle text not null default 'open'
    check (lifecycle in ('open', 'needs_approval', 'converted', 'archived')),
  assessment_id text,
  quote_id text,
  job_id text,
  converted_at timestamptz,
  archived_at timestamptz,
  source text not null default 'manual'
    check (source in ('manual', 'contact_form')),
  history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists requests_org_created_idx
  on public.requests (organization_id, created_at desc);

create index if not exists requests_org_customer_idx
  on public.requests (organization_id, customer_id);

drop trigger if exists requests_set_updated_at on public.requests;
create trigger requests_set_updated_at
  before update on public.requests
  for each row execute function public.set_updated_at();

alter table public.requests enable row level security;

drop policy if exists requests_select on public.requests;
drop policy if exists requests_insert on public.requests;
drop policy if exists requests_update on public.requests;
drop policy if exists requests_delete on public.requests;

-- Office roles read the inbox. Field techs do not (same pattern as quotes).
create policy requests_select on public.requests
  for select to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy requests_insert on public.requests
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy requests_update on public.requests
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy requests_delete on public.requests
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

revoke all on public.requests from public, anon;
grant select, insert, update, delete on public.requests to authenticated;
grant all on public.requests to service_role;

-- Billing write locks for this table. Same shape as 20270107010000.
drop policy if exists billing_write_insert on public.requests;
drop policy if exists billing_write_update on public.requests;
drop policy if exists billing_write_delete on public.requests;

create policy billing_write_insert on public.requests
  as restrictive for insert to authenticated
  with check (
    public.workspace_billing_allows_access(requests.organization_id)
    or requests.organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = requests.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  );

create policy billing_write_update on public.requests
  as restrictive for update to authenticated
  using (
    public.workspace_billing_allows_access(requests.organization_id)
    or requests.organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = requests.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  )
  with check (
    public.workspace_billing_allows_access(requests.organization_id)
    or requests.organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = requests.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  );

create policy billing_write_delete on public.requests
  as restrictive for delete to authenticated
  using (
    public.workspace_billing_allows_access(requests.organization_id)
    or requests.organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = requests.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  );

-- Production is missing these on stripe_invoice_charges, so the assert below fails.
drop policy if exists billing_write_insert on public.stripe_invoice_charges;
drop policy if exists billing_write_update on public.stripe_invoice_charges;
drop policy if exists billing_write_delete on public.stripe_invoice_charges;

create policy billing_write_insert on public.stripe_invoice_charges
  as restrictive for insert to authenticated
  with check (
    public.workspace_billing_allows_access(stripe_invoice_charges.organization_id)
    or stripe_invoice_charges.organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = stripe_invoice_charges.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  );

create policy billing_write_update on public.stripe_invoice_charges
  as restrictive for update to authenticated
  using (
    public.workspace_billing_allows_access(stripe_invoice_charges.organization_id)
    or stripe_invoice_charges.organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = stripe_invoice_charges.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  )
  with check (
    public.workspace_billing_allows_access(stripe_invoice_charges.organization_id)
    or stripe_invoice_charges.organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = stripe_invoice_charges.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  );

create policy billing_write_delete on public.stripe_invoice_charges
  as restrictive for delete to authenticated
  using (
    public.workspace_billing_allows_access(stripe_invoice_charges.organization_id)
    or stripe_invoice_charges.organization_id in (select public.current_user_portal_org_ids())
    or exists (
      select 1 from public.support_sessions s
      where s.organization_id = stripe_invoice_charges.organization_id
        and s.operator_user_id = (select auth.uid())
        and s.ended_at is null
    )
  );

select public.assert_billing_write_policies();

comment on table public.requests is
  'Org-scoped work request. Stays after convert or archive. Assessment is optional and linked, not created by a form submit.';
comment on column public.requests.lifecycle is
  'Stored end state. List status Today/Upcoming/Overdue is derived from the linked assessment visit.';
comment on column public.requests.details is
  'Customer or office service notes. Reference only when converting; not copied into quote or job line items.';
