-- Public customer links for quotes, invoices, and job reports.
-- Apply this before the matching app deploy. Do not apply from this change itself
-- until review. Links are read and written only by the server admin client.

create table if not exists public.customer_links (
  token text primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('quote', 'invoice', 'job')),
  record_id text not null,
  created_at timestamptz not null default now(),
  unique (kind, record_id)
);

alter table public.customer_links enable row level security;

revoke all on table public.customer_links from public, anon, authenticated;
grant all on table public.customer_links to service_role;

-- Shared quote reply rules used by the signed-in portal and by a record link.
create or replace function public.apply_quote_customer_reply(
  p_quote_id text,
  p_organization_id uuid,
  p_accept boolean,
  p_selected_service_ids text[] default null,
  p_expected_version bigint default null
)
returns public.quotes
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  row public.quotes;
  next_status text;
  next_services jsonb;
  chosen_tiers text[];
begin
  select q.* into row
  from public.quotes q
  where q.id = p_quote_id
    and q.organization_id = p_organization_id
  for update of q;

  if not found then
    raise exception 'Quote not found';
  end if;

  if row.status not in ('sent', 'expired') then
    raise exception 'Quote cannot be responded to';
  end if;

  if p_expected_version is not null and p_expected_version <> row.version then
    raise exception 'Quote changed';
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

  if p_accept and exists (
    select 1
    from jsonb_array_elements(coalesce(row.services, '[]'::jsonb)) as t(elem)
    where elem->>'tier' in ('good', 'better', 'best')
  ) then
    select array_agg(distinct elem->>'tier')
    into chosen_tiers
    from jsonb_array_elements(row.services) as t(elem)
    where elem->>'tier' in ('good', 'better', 'best')
      and (elem->>'id') = any (coalesce(p_selected_service_ids, '{}'::text[]));

    if coalesce(cardinality(chosen_tiers), 0) <> 1 then
      raise exception 'Pick one package';
    end if;

    select coalesce(
      jsonb_agg(elem || '{"tier": null}'::jsonb order by ord),
      '[]'::jsonb
    )
    into next_services
    from jsonb_array_elements(next_services)
      with ordinality as t(elem, ord)
    where coalesce(elem->>'tier', '') not in ('good', 'better', 'best')
       or elem->>'tier' = chosen_tiers[1];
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
    and organization_id = p_organization_id
  returning * into row;

  return row;
end;
$function$;

revoke all on function public.apply_quote_customer_reply(text, uuid, boolean, text[], bigint) from public, anon, authenticated, service_role;

create or replace function public.portal_respond_to_quote(
  p_quote_id text,
  p_accept boolean,
  p_selected_service_ids text[] default null,
  p_expected_version bigint default null
)
returns public.quotes
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  uid uuid := (select auth.uid());
  row public.quotes;
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  select q.* into row
  from public.quotes q
  join public.customers c on c.id = q.customer_id
  where q.id = p_quote_id
    and c.auth_user_id = uid
    and (select public.mfa_aal_ok())
  for update of q;

  if not found then
    raise exception 'Quote not found';
  end if;

  return public.apply_quote_customer_reply(
    p_quote_id,
    row.organization_id,
    p_accept,
    p_selected_service_ids,
    p_expected_version
  );
end;
$function$;

revoke all on function public.portal_respond_to_quote(text, boolean, text[], bigint) from public;
revoke all on function public.portal_respond_to_quote(text, boolean, text[], bigint) from anon;
grant execute on function public.portal_respond_to_quote(text, boolean, text[], bigint) to authenticated;

create or replace function public.customer_link_respond_to_quote(
  p_token text,
  p_accept boolean,
  p_selected_service_ids text[] default null,
  p_expected_version bigint default null
)
returns public.quotes
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  link public.customer_links;
begin
  select * into link
  from public.customer_links
  where token = p_token;

  if not found or link.kind <> 'quote' then
    raise exception 'Quote not found';
  end if;

  return public.apply_quote_customer_reply(
    link.record_id,
    link.organization_id,
    p_accept,
    p_selected_service_ids,
    p_expected_version
  );
end;
$function$;

revoke all on function public.customer_link_respond_to_quote(text, boolean, text[], bigint) from public, anon, authenticated;
grant execute on function public.customer_link_respond_to_quote(text, boolean, text[], bigint) to service_role;

notify pgrst, 'reload schema';
