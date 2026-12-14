-- #7 Cold-start price book: provenance on book items + feature flag.
-- Do NOT apply to hosted prod until Kabir OKs (house rule). Include in PR only.

-- Provenance: manual | ai_draft | import | seed
alter table public.price_book_items
  add column if not exists source text not null default 'manual';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'price_book_items_source_check'
  ) then
    alter table public.price_book_items
      add constraint price_book_items_source_check
      check (source in ('manual', 'ai_draft', 'import', 'seed'));
  end if;
end $$;

-- Backfill seeded starters so provenance is honest.
update public.price_book_items
set source = 'seed'
where is_seed = true
  and source = 'manual';

comment on column public.price_book_items.source is
  'How the row entered the book: manual, ai_draft (#7 confirm), import, or seed.';

-- Org/global feature flag (default on globally so new orgs can use #7).
insert into public.feature_flags (key, organization_id, enabled, description)
select
  'ai_price_book_draft',
  null,
  true,
  'AI cold-start price book draft (propose → confirm; #7)'
where not exists (
  select 1
  from public.feature_flags f
  where f.key = 'ai_price_book_draft'
    and f.organization_id is null
);
