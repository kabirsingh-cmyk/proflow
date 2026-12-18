-- Apply this migration BEFORE merge and before deploying the app.
-- quoteToRow writes quotes.approved_via on every quote save. approve-on-behalf
-- also writes public.quote_office_approvals. Deploying first breaks quote saves.
--
-- Office can record a customer approval taken by phone, in person, email, or
-- otherwise. Existing accepted quotes stay approved_via = null — do not guess
-- whether they came from the portal or the office.
--
-- approved_via stays on quotes so the portal can show "Approved on <date>".
-- Office-only fields live in quote_office_approvals. Portal customers can
-- SELECT the quotes row, so those fields must not be columns on quotes.
-- quotes.activity is also readable by portal customers: keep the activity
-- label customer-safe and store the recorder name on the office-only row.

alter table public.quotes
  add column if not exists approved_via text;

alter table public.quotes
  drop constraint if exists quotes_approved_via_check;

alter table public.quotes
  add constraint quotes_approved_via_check
  check (
    approved_via is null
    or approved_via in ('customer_portal', 'office')
  );

comment on column public.quotes.approved_via is
  'How the quote was accepted: customer_portal, office, or null when unknown.';

create table if not exists public.quote_office_approvals (
  quote_id text primary key
    references public.quotes (id) on delete cascade,
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  approved_by_user_id uuid,
  approved_method text not null
    check (approved_method in ('phone', 'in_person', 'email', 'other')),
  approved_by_name text not null,
  approval_note text,
  recorded_by_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists quote_office_approvals_org_idx
  on public.quote_office_approvals (organization_id);

comment on table public.quote_office_approvals is
  'Office-only record of an on-behalf quote approval. Not readable by portal customers.';
comment on column public.quote_office_approvals.approved_by_user_id is
  'Office user who recorded the approval.';
comment on column public.quote_office_approvals.approved_method is
  'Office-recorded channel: phone, in_person, email, or other.';
comment on column public.quote_office_approvals.approved_by_name is
  'Name of the person who approved, as recorded by the office.';
comment on column public.quote_office_approvals.approval_note is
  'Optional office note. Not shown in the customer portal.';
comment on column public.quote_office_approvals.recorded_by_name is
  'Office user name shown as recorded by. Kept off quotes.activity.';

alter table public.quote_office_approvals enable row level security;

drop policy if exists quote_office_approvals_select on public.quote_office_approvals;
create policy quote_office_approvals_select on public.quote_office_approvals
  for select to authenticated
  using (public.current_user_is_office_or_above(organization_id));

drop policy if exists quote_office_approvals_insert on public.quote_office_approvals;
create policy quote_office_approvals_insert on public.quote_office_approvals
  for insert to authenticated
  with check (
    public.current_user_is_office_or_above(organization_id)
    and exists (
      select 1
      from public.quotes q
      where q.id = quote_office_approvals.quote_id
        and q.organization_id = quote_office_approvals.organization_id
    )
  );

drop policy if exists quote_office_approvals_update on public.quote_office_approvals;
create policy quote_office_approvals_update on public.quote_office_approvals
  for update to authenticated
  using (public.current_user_is_office_or_above(organization_id))
  with check (
    public.current_user_is_office_or_above(organization_id)
    and exists (
      select 1
      from public.quotes q
      where q.id = quote_office_approvals.quote_id
        and q.organization_id = quote_office_approvals.organization_id
    )
  );

drop policy if exists mfa_required_when_enrolled on public.quote_office_approvals;
create policy mfa_required_when_enrolled on public.quote_office_approvals
  as restrictive
  to authenticated
  using ((select public.mfa_aal_ok()))
  with check ((select public.mfa_aal_ok()));

revoke all on public.quote_office_approvals from public, anon;
grant select, insert, update on public.quote_office_approvals to authenticated;
grant select, insert, update, delete on public.quote_office_approvals to service_role;

-- Portal accept records the channel. Decline leaves approved_via unchanged.
create or replace function public.portal_respond_to_quote(
  p_quote_id text,
  p_accept boolean,
  p_selected_service_ids text[] default null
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
  next_services jsonb;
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
  next_services := row.services;

  if p_accept and p_selected_service_ids is not null then
    select coalesce(
      jsonb_agg(elem order by ord),
      '[]'::jsonb
    )
    into next_services
    from jsonb_array_elements(coalesce(row.services, '[]'::jsonb))
      with ordinality as t(elem, ord)
    where coalesce(elem->'optional', 'false'::jsonb) <> 'true'::jsonb
       or (elem->>'id') = any (p_selected_service_ids);
  end if;

  update public.quotes
  set
    status = next_status,
    services = next_services,
    accepted_at = case when p_accept then now() else null end,
    declined_at = case when p_accept then null else now() end,
    approved_via = case when p_accept then 'customer_portal' else approved_via end,
    updated_at = now()
  where id = p_quote_id
  returning * into row;

  return row;
end;
$$;

revoke all on function public.portal_respond_to_quote(text, boolean, text[]) from public;
revoke all on function public.portal_respond_to_quote(text, boolean, text[]) from anon;
grant execute on function public.portal_respond_to_quote(text, boolean, text[]) to authenticated;
