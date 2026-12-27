-- Receipt files and shop-cost flag for expenses.
-- Safe to run twice. Do not apply this to a live database from the app.

alter table public.expenses
  add column if not exists receipt_path text;

alter table public.expenses
  add column if not exists is_shop_cost boolean not null default false;

grant select, insert, update on public.expenses to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'expense-receipts',
  'expense-receipts',
  false,
  10485760,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
    'application/pdf'
  ]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

alter table storage.objects enable row level security;

grant select, insert on storage.objects to authenticated;
grant select on storage.buckets to authenticated;

drop policy if exists expense_receipts_select on storage.objects;
create policy expense_receipts_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'expense-receipts'
    and (
      (storage.foldername(name))[1] in (
        select o::text from public.current_user_price_org_ids() o
      )
      or (
        (storage.foldername(name))[1] in (
          select o::text from public.current_user_org_ids() o
        )
        and (storage.foldername(name))[2] = (select auth.uid())::text
      )
    )
  );

drop policy if exists expense_receipts_insert on storage.objects;
create policy expense_receipts_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'expense-receipts'
    and (storage.foldername(name))[1] in (
      select o::text from public.current_user_org_ids() o
    )
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );
