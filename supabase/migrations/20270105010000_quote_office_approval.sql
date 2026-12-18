-- Office can record a customer approval taken by phone, in person, email, or
-- otherwise. Existing accepted quotes stay approved_via = null — do not guess
-- whether they came from the portal or the office.

alter table public.quotes
  add column if not exists approved_via text,
  add column if not exists approved_by_user_id uuid,
  add column if not exists approved_method text,
  add column if not exists approved_by_name text,
  add column if not exists approval_note text;

alter table public.quotes
  drop constraint if exists quotes_approved_via_check;

alter table public.quotes
  add constraint quotes_approved_via_check
  check (
    approved_via is null
    or approved_via in ('customer_portal', 'office')
  );

alter table public.quotes
  drop constraint if exists quotes_approved_method_check;

alter table public.quotes
  add constraint quotes_approved_method_check
  check (
    approved_method is null
    or approved_method in ('phone', 'in_person', 'email', 'other')
  );

comment on column public.quotes.approved_via is
  'How the quote was accepted: customer_portal, office, or null when unknown.';
comment on column public.quotes.approved_by_user_id is
  'Office user who recorded an on-behalf approval. Null for portal approvals.';
comment on column public.quotes.approved_method is
  'Office-recorded channel: phone, in_person, email, or other.';
comment on column public.quotes.approved_by_name is
  'Name of the person who approved, as recorded by the office.';
comment on column public.quotes.approval_note is
  'Optional office note about the approval. Not shown in the customer portal.';

-- Portal accept records the channel. Decline leaves approval columns unchanged.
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
    approved_by_user_id = case when p_accept then null else approved_by_user_id end,
    approved_method = case when p_accept then null else approved_method end,
    approved_by_name = case when p_accept then null else approved_by_name end,
    approval_note = case when p_accept then null else approval_note end,
    updated_at = now()
  where id = p_quote_id
  returning * into row;

  return row;
end;
$$;

revoke all on function public.portal_respond_to_quote(text, boolean, text[]) from public;
revoke all on function public.portal_respond_to_quote(text, boolean, text[]) from anon;
grant execute on function public.portal_respond_to_quote(text, boolean, text[]) to authenticated;
