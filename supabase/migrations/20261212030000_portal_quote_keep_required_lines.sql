-- Portal quote approve: the server, not the browser, decides which lines stay.
-- Before: services were filtered to whatever ids the client sent, so a customer
-- calling the RPC directly could drop required lines (or send [] and accept an
-- empty quote). Now required lines (optional is not true) always stay; only
-- optional lines are filtered by p_selected_service_ids.
--
-- Also drops the 2-arg overload: with the 3-arg version's default it made every
-- 2-arg call ambiguous ("function is not unique"). The 3-arg default keeps
-- 2-arg calls working.

drop function if exists public.portal_respond_to_quote(text, boolean);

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
    updated_at = now()
  where id = p_quote_id
  returning * into row;

  return row;
end;
$$;

revoke all on function public.portal_respond_to_quote(text, boolean, text[]) from public;
revoke all on function public.portal_respond_to_quote(text, boolean, text[]) from anon;
grant execute on function public.portal_respond_to_quote(text, boolean, text[]) to authenticated;
