-- #6 Margin drift watch (Jobsflow AI layer plan §5.4 / feature #6).
-- Links price book sell prices to inventory cost; org target margin in settings.
-- `price_book_items.source` already shipped in 20261221010000_price_book_ai_draft.
-- Do NOT apply to hosted/prod Supabase without Kabir OK (house rule).
-- Apply after merge: supabase db push / dashboard SQL against the Proflow project,
-- or include in the next approved migration batch Kabir runs.
-- F6 equipment migration may still need a separate prod apply — do not block on that.

-- Cost link: which inventory SKU feeds this book's material cost.
alter table public.price_book_items
  add column if not exists inventory_item_id text
    references public.inventory_items (id) on delete set null;

create index if not exists price_book_items_inventory_item_idx
  on public.price_book_items (organization_id, inventory_item_id)
  where inventory_item_id is not null;

comment on column public.price_book_items.inventory_item_id is
  'Optional inventory SKU for #6 margin drift (cost from last_cost_cents / cost_cents).';

-- Org target margin lives in organizations.settings JSON as targetMarginBps
-- (integer basis points, e.g. 4000 = 40%). Nullable / absent → app default 4000.
-- No new column — settings jsonb is already the org prefs bag (#7 / labor / markup).

-- Demo link (simply-simp): Filter replacement book ↔ 20×25 filter inventory.
-- Does not change prices; proposals stay quiet until cost rises vs target.
do $$
declare
  org uuid;
  book_id text;
  inv_id text;
begin
  select id into org from public.organizations where slug = 'simply-simp' limit 1;
  if org is null then
    return;
  end if;

  select id into book_id
  from public.price_book_items
  where organization_id = org
    and (id = 'pbi-filter-replacement' or id like '%pbi-filter-replacement')
    and archived = false
  order by case when id = 'pbi-filter-replacement' then 0 else 1 end
  limit 1;

  select id into inv_id
  from public.inventory_items
  where organization_id = org
    and (id = 'item-filter-20' or id like '%item-filter-20' or sku = 'HVAC-FLT-20')
    and active = true
  order by case when id = 'item-filter-20' then 0 else 1 end
  limit 1;

  if book_id is not null and inv_id is not null then
    update public.price_book_items
    set inventory_item_id = inv_id
    where id = book_id
      and organization_id = org
      and inventory_item_id is null;
  end if;
end $$;
