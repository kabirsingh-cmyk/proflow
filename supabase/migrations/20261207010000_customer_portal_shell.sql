-- Customer portal shell:
-- 1) Link auth users to CRM customers (not organization_members)
-- 2) Stub payment method fields on invoices (no live processors)
-- 3) Portal-scoped RLS + RPCs for pay / quote respond

-- Columns -------------------------------------------------------------------

alter table public.customers
  add column if not exists auth_user_id uuid references auth.users (id) on delete set null;

create unique index if not exists customers_org_auth_user_uidx
  on public.customers (organization_id, auth_user_id)
  where auth_user_id is not null;

create index if not exists customers_auth_user_idx
  on public.customers (auth_user_id)
  where auth_user_id is not null;

alter table public.invoices
  add column if not exists payment_method text
    check (
      payment_method is null
      or payment_method in (
        'stripe',
        'venmo',
        'cashapp',
        'paypal',
        'zelle',
        'cash',
        'check',
        'manual'
      )
    );

alter table public.invoices
  add column if not exists payment_intent_id text;

-- Portal helpers ------------------------------------------------------------

create or replace function public.current_user_portal_customer_ids()
returns setof text
language sql
stable
security definer
set search_path = public
as $$
  select c.id
  from public.customers c
  where c.auth_user_id = (select auth.uid());
$$;

revoke all on function public.current_user_portal_customer_ids() from public;
revoke all on function public.current_user_portal_customer_ids() from anon;
grant execute on function public.current_user_portal_customer_ids() to authenticated;

create or replace function public.current_user_portal_org_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select distinct c.organization_id
  from public.customers c
  where c.auth_user_id = (select auth.uid());
$$;

revoke all on function public.current_user_portal_org_ids() from public;
revoke all on function public.current_user_portal_org_ids() from anon;
grant execute on function public.current_user_portal_org_ids() to authenticated;

create or replace function public.get_my_portal_links()
returns table (
  organization_id uuid,
  customer_id text,
  org_name text,
  org_slug text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    c.organization_id,
    c.id as customer_id,
    o.name as org_name,
    o.slug as org_slug
  from public.customers c
  join public.organizations o on o.id = c.organization_id
  where c.auth_user_id = (select auth.uid())
  order by c.updated_at desc;
$$;

revoke all on function public.get_my_portal_links() from public;
revoke all on function public.get_my_portal_links() from anon;
grant execute on function public.get_my_portal_links() to authenticated;

-- Portal SELECT policies (OR with membership policies) ----------------------

drop policy if exists customers_portal_select on public.customers;
create policy customers_portal_select on public.customers
  for select to authenticated
  using (id in (select public.current_user_portal_customer_ids()));

drop policy if exists sites_portal_select on public.sites;
create policy sites_portal_select on public.sites
  for select to authenticated
  using (customer_id in (select public.current_user_portal_customer_ids()));

drop policy if exists customer_notes_portal_select on public.customer_notes;
create policy customer_notes_portal_select on public.customer_notes
  for select to authenticated
  using (customer_id in (select public.current_user_portal_customer_ids()));

drop policy if exists jobs_portal_select on public.jobs;
create policy jobs_portal_select on public.jobs
  for select to authenticated
  using (customer_id in (select public.current_user_portal_customer_ids()));

drop policy if exists quotes_portal_select on public.quotes;
create policy quotes_portal_select on public.quotes
  for select to authenticated
  using (customer_id in (select public.current_user_portal_customer_ids()));

drop policy if exists invoices_portal_select on public.invoices;
create policy invoices_portal_select on public.invoices
  for select to authenticated
  using (customer_id in (select public.current_user_portal_customer_ids()));

drop policy if exists organizations_portal_select on public.organizations;
create policy organizations_portal_select on public.organizations
  for select to authenticated
  using (id in (select public.current_user_portal_org_ids()));

-- Portal mutations via DEFINER RPCs (mock pay / quote respond) --------------

create or replace function public.portal_record_invoice_payment(
  p_invoice_id text,
  p_payment_method text default 'manual'
)
returns public.invoices
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := (select auth.uid());
  row public.invoices;
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  if p_payment_method is null
    or p_payment_method not in (
      'stripe', 'venmo', 'cashapp', 'paypal', 'zelle', 'cash', 'check', 'manual'
    )
  then
    raise exception 'Invalid payment method';
  end if;

  select i.* into row
  from public.invoices i
  join public.customers c on c.id = i.customer_id
  where i.id = p_invoice_id
    and c.auth_user_id = uid
  for update of i;

  if not found then
    raise exception 'Invoice not found';
  end if;

  if row.status in ('void', 'draft') then
    raise exception 'Invoice is not payable';
  end if;

  if row.status = 'paid' then
    return row;
  end if;

  update public.invoices
  set
    status = 'paid',
    paid_at = now(),
    payment_method = p_payment_method,
    payment_intent_id = coalesce(
      payment_intent_id,
      'mock_' || p_payment_method || '_' || substr(md5(random()::text), 1, 10)
    ),
    updated_at = now()
  where id = p_invoice_id
  returning * into row;

  return row;
end;
$$;

revoke all on function public.portal_record_invoice_payment(text, text) from public;
revoke all on function public.portal_record_invoice_payment(text, text) from anon;
grant execute on function public.portal_record_invoice_payment(text, text) to authenticated;

create or replace function public.portal_respond_to_quote(
  p_quote_id text,
  p_accept boolean
)
returns public.quotes
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := (select auth.uid());
  row public.quotes;
  next_status text;
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  select q.* into row
  from public.quotes q
  join public.customers c on c.id = q.customer_id
  where q.id = p_quote_id
    and c.auth_user_id = uid
  for update of q;

  if not found then
    raise exception 'Quote not found';
  end if;

  if row.status not in ('sent', 'expired') then
    raise exception 'Quote cannot be responded to';
  end if;

  next_status := case when p_accept then 'accepted' else 'declined' end;

  update public.quotes
  set
    status = next_status,
    accepted_at = case when p_accept then now() else null end,
    declined_at = case when p_accept then null else now() end,
    updated_at = now()
  where id = p_quote_id
  returning * into row;

  return row;
end;
$$;

revoke all on function public.portal_respond_to_quote(text, boolean) from public;
revoke all on function public.portal_respond_to_quote(text, boolean) from anon;
grant execute on function public.portal_respond_to_quote(text, boolean) to authenticated;

-- Office can link / unlink a customer portal auth user ----------------------

create or replace function public.link_customer_portal_user(
  p_customer_id text,
  p_auth_user_id uuid
)
returns public.customers
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.customers;
begin
  select * into row from public.customers where id = p_customer_id;
  if not found then
    raise exception 'Customer not found';
  end if;

  if not public.current_user_is_office_or_above(row.organization_id) then
    raise exception 'Not allowed';
  end if;

  update public.customers
  set
    auth_user_id = p_auth_user_id,
    updated_at = now()
  where id = p_customer_id
  returning * into row;

  return row;
end;
$$;

revoke all on function public.link_customer_portal_user(text, uuid) from public;
revoke all on function public.link_customer_portal_user(text, uuid) from anon;
grant execute on function public.link_customer_portal_user(text, uuid) to authenticated;
