-- Role-aware RLS for money / config tables.
-- Techs keep SELECT (workspace boot + visit context) but cannot mutate
-- invoices, quotes, price book, or org settings. Office+ can write.
-- Jobs / customers / parts / checklists stay peer-level so field flow works.

create or replace function public.current_user_org_role(p_org uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select m.role
  from public.organization_members m
  where m.organization_id = p_org
    and m.user_id = (select auth.uid())
  limit 1;
$$;

revoke all on function public.current_user_org_role(uuid) from public;
revoke all on function public.current_user_org_role(uuid) from anon;
grant execute on function public.current_user_org_role(uuid) to authenticated;

create or replace function public.current_user_is_office_or_above(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = p_org
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'office')
  );
$$;

revoke all on function public.current_user_is_office_or_above(uuid) from public;
revoke all on function public.current_user_is_office_or_above(uuid) from anon;
grant execute on function public.current_user_is_office_or_above(uuid) to authenticated;

-- Invoices: members can read; only office+ write --------------------------------
drop policy if exists invoices_all on public.invoices;

create policy invoices_select on public.invoices
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy invoices_insert on public.invoices
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy invoices_update on public.invoices
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy invoices_delete on public.invoices
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

-- Quotes: same pattern ---------------------------------------------------------
drop policy if exists quotes_all on public.quotes;

create policy quotes_select on public.quotes
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy quotes_insert on public.quotes
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy quotes_update on public.quotes
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy quotes_delete on public.quotes
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

-- Price book: techs cannot mutate rates ----------------------------------------
drop policy if exists price_book_items_all on public.price_book_items;

create policy price_book_items_select on public.price_book_items
  for select to authenticated
  using (organization_id in (select public.current_user_org_ids()));

create policy price_book_items_insert on public.price_book_items
  for insert to authenticated
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy price_book_items_update on public.price_book_items
  for update to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  )
  with check (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

create policy price_book_items_delete on public.price_book_items
  for delete to authenticated
  using (
    organization_id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(organization_id)
  );

-- Org settings JSON: office+ only (profile logo, payments toggles, QBO cookies live here)
drop policy if exists organizations_update on public.organizations;

create policy organizations_update on public.organizations
  for update to authenticated
  using (
    id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(id)
  )
  with check (
    id in (select public.current_user_org_ids())
    and public.current_user_is_office_or_above(id)
  );

-- Invoice PDFs storage: tech can read; only office+ write -----------------------
drop policy if exists invoice_pdfs_insert on storage.objects;
drop policy if exists invoice_pdfs_update on storage.objects;
drop policy if exists invoice_pdfs_delete on storage.objects;

create policy invoice_pdfs_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'invoice-pdfs'
    and (storage.foldername(name))[1] in (
      select id::text from public.organizations
      where id in (select public.current_user_org_ids())
        and public.current_user_is_office_or_above(id)
    )
  );

create policy invoice_pdfs_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'invoice-pdfs'
    and (storage.foldername(name))[1] in (
      select id::text from public.organizations
      where id in (select public.current_user_org_ids())
        and public.current_user_is_office_or_above(id)
    )
  )
  with check (
    bucket_id = 'invoice-pdfs'
    and (storage.foldername(name))[1] in (
      select id::text from public.organizations
      where id in (select public.current_user_org_ids())
        and public.current_user_is_office_or_above(id)
    )
  );

create policy invoice_pdfs_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'invoice-pdfs'
    and (storage.foldername(name))[1] in (
      select id::text from public.organizations
      where id in (select public.current_user_org_ids())
        and public.current_user_is_office_or_above(id)
    )
  );
