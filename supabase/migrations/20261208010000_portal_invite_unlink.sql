-- Allow office to clear customers.auth_user_id (unlink portal) via null.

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

  -- When linking a non-null auth user, clear the same auth id from other
  -- customers in this org so one login maps to one portal account.
  if p_auth_user_id is not null then
    update public.customers
    set
      auth_user_id = null,
      updated_at = now()
    where organization_id = row.organization_id
      and id <> p_customer_id
      and auth_user_id = p_auth_user_id;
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
