-- Invoice saves stop overwriting newer changes.
--
-- Before: the browser saved the whole invoice row from whatever copy it held
-- (upsert on id). A second tab or office user with an older copy could save
-- it back over a newer one — e.g. turn a sent invoice back into a draft.
-- updated_at can't detect this: invoices_set_updated_at rewrites it on every
-- update, so the browser's value never matches the database's.
--
-- version is bumped by the database on every update (the client can't set
-- it). The app updates `where version = <the version it loaded>`; zero rows
-- means someone else changed the invoice first, and the app reloads theirs
-- instead of overwriting it.

alter table public.invoices
  add column if not exists version bigint not null default 1;

create or replace function public.invoices_bump_version()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;

drop trigger if exists invoices_bump_version on public.invoices;
create trigger invoices_bump_version
  before update on public.invoices
  for each row execute function public.invoices_bump_version();

-- Live updates so open invoice screens see other users' changes (RLS still
-- decides who receives which rows). jobs is already published.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'invoices'
  ) then
    alter publication supabase_realtime add table public.invoices;
  end if;
end;
$$;
