-- Portal quote approve can keep/drop Jobber-style optional lines (jsonb services).
-- p_selected_service_ids: when accepting, keep only those ids (required lines
-- must be included by the client). Null = leave services unchanged (legacy).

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
    where (elem->>'id') = any (p_selected_service_ids);
  end if;

  update public.quotes
  set
    status = next_status,
    services = next_services,
    accepted_at = case when p_accept then now() else null end,
    declined_at = case when p_accept then null else now() end,
    updated_at = now()
  where id = p_quote_id
  returning * into row;

  return row;
end;
$$;

revoke all on function public.portal_respond_to_quote(text, boolean, text[]) from public;
revoke all on function public.portal_respond_to_quote(text, boolean, text[]) from anon;
grant execute on function public.portal_respond_to_quote(text, boolean, text[]) to authenticated;

-- Keep 2-arg signature callable (PostgREST may still hit the old overload).
create or replace function public.portal_respond_to_quote(
  p_quote_id text,
  p_accept boolean
)
returns public.quotes
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.portal_respond_to_quote(p_quote_id, p_accept, null);
end;
$$;

revoke all on function public.portal_respond_to_quote(text, boolean) from public;
revoke all on function public.portal_respond_to_quote(text, boolean) from anon;
grant execute on function public.portal_respond_to_quote(text, boolean) to authenticated;
