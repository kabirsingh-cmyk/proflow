-- One item, one price. price_book_items.unit_cents is the only selling price.
-- Every stock part gets one linked price book item holding its price.
-- inventory_items.price_cents stays but the app no longer reads or writes it.
-- Additive and safe to run twice. Apply BEFORE deploying the code that reads
-- these columns. Do NOT apply to hosted/prod Supabase without Kabir OK.

alter table public.price_book_items
  add column if not exists sku text not null default '',
  add column if not exists cost_cents integer;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'price_book_items_cost_cents_check'
      and conrelid = 'public.price_book_items'::regclass
  ) then
    alter table public.price_book_items
      add constraint price_book_items_cost_cents_check
      check (cost_cents is null or cost_cents >= 0);
  end if;
end $$;

insert into public.price_book_items (
  id, organization_id, name, category, unit_cents, item_type,
  is_seed, source, inventory_item_id, archived
)
select
  'pbi-inv-' || i.id,
  i.organization_id,
  coalesce(nullif(btrim(i.name), ''), i.sku),
  i.category,
  greatest(i.price_cents, 0),
  'material',
  false,
  'import',
  i.id,
  not i.active
from public.inventory_items i
where not exists (
  select 1 from public.price_book_items p
  where p.inventory_item_id = i.id
)
on conflict (id) do nothing;

-- One price per part. Fails loudly if a part is already linked twice.
create unique index if not exists price_book_items_one_per_part_idx
  on public.price_book_items (organization_id, inventory_item_id)
  where inventory_item_id is not null;

create unique index if not exists price_book_items_org_sku_idx
  on public.price_book_items (organization_id, lower(sku))
  where sku <> '' and not archived;
