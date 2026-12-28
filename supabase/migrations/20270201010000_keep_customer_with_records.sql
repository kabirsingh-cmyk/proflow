create or replace function public.keep_customer_with_records()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Deleting a whole shop still removes its customers.
  if not exists (select 1 from organizations where id = old.organization_id) then
    return old;
  end if;
  if exists (select 1 from jobs where organization_id = old.organization_id and customer_id = old.id)
    or exists (select 1 from quotes where organization_id = old.organization_id and customer_id = old.id)
    or exists (select 1 from invoices where organization_id = old.organization_id and customer_id = old.id)
    or exists (select 1 from assessments where organization_id = old.organization_id and customer_id = old.id)
    or exists (select 1 from customer_staff where organization_id = old.organization_id and profile ->> 'parentCustomerId' = old.id)
  then
    raise exception 'customer_has_records' using errcode = 'P0001';
  end if;
  return old;
end;
$$;
revoke all on function public.keep_customer_with_records() from public, anon, authenticated;
create trigger customers_keep_with_records before delete on public.customers
  for each row execute function public.keep_customer_with_records();
